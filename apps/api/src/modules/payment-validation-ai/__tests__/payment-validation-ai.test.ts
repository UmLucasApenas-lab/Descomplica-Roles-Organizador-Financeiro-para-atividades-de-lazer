import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../app.js';
import { createTestDb } from '../../../db/test-db.js';
import type { AiProvider, ExtractedPixProof } from '../../ai/gemini-client.js';

function buildMultipart(fieldName: string, filename: string, mimeType: string, content: Buffer) {
  const boundary = '----DescomplicaProofBoundary';
  const payload = Buffer.concat([
    Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\nContent-Type: ${mimeType}\r\n\r\n`,
    ),
    content,
    Buffer.from(`\r\n--${boundary}--\r\n`),
  ]);
  return {
    payload,
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

describe('PaymentValidationAI & Anti-Fraud (RF17 / RNF04)', () => {
  let app: FastifyInstance;
  let closeDb: () => Promise<void>;
  let nextMockProof: ExtractedPixProof | null = null;

  beforeAll(async () => {
    const testDb = await createTestDb();
    closeDb = testDb.close;

    const mockAi: AiProvider = {
      mode: 'demo',
      async extractReceipt() {
        throw new Error('not used');
      },
      async validatePixProof(_buf, _mime, expected) {
        if (nextMockProof) return nextMockProof;
        return {
          amountCents: expected.amountCents,
          receiverName: expected.receiverName,
          receiverPixKey: expected.receiverPixKey,
          transactionDateTime: '2026-12-06T12:00:00Z',
          paymentStatus: 'completed',
          pixE2eId: 'E20261206UNIQUE0001',
          confidenceScore: 0.95,
        };
      },
    };

    app = await buildApp({
      db: testDb.db,
      env: { NODE_ENV: 'test', UPLOAD_DIR: './.test-uploads-proofs' },
      aiProvider: mockAi,
    });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await closeDb();
  });

  it('auto-confirms high-confidence proof, blocks duplicate file/E2E ID (409), routes low-confidence to collector review, and enforces proof privacy (403)', async () => {
    const register = async (name: string, email: string) =>
      (
        await app.inject({
          method: 'POST',
          url: '/api/auth/register',
          payload: { name, email, password: 'password123' },
        })
      ).json();

    const ana = await register('Ana Cobradora', 'ana-pf@teste.com');
    const bruno = await register('Bruno', 'bruno-pf@teste.com');
    const carla = await register('Carla', 'carla-pf@teste.com');

    const pixId = (
      await app.inject({
        method: 'POST',
        url: '/api/pix-keys',
        headers: { authorization: `Bearer ${ana.accessToken}` },
        payload: { keyType: 'email', pixKey: 'ana@pix.com', holderName: 'Ana Cobradora', isPrimary: true },
      })
    ).json().pixKey.id;

    const group = (
      await app.inject({
        method: 'POST',
        url: '/api/groups',
        headers: { authorization: `Bearer ${ana.accessToken}` },
        payload: { name: 'Role Proof IA' },
      })
    ).json().group;

    await app.inject({
      method: 'POST',
      url: '/api/groups/join',
      headers: { authorization: `Bearer ${bruno.accessToken}` },
      payload: { inviteCode: group.inviteCode },
    });
    await app.inject({
      method: 'POST',
      url: '/api/groups/join',
      headers: { authorization: `Bearer ${carla.accessToken}` },
      payload: { inviteCode: group.inviteCode },
    });

    await app.inject({
      method: 'POST',
      url: `/api/groups/${group.id}/expenses`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
      payload: {
        title: 'Bebidas',
        splitType: 'equal',
        subtotalCents: 9000,
        serviceFeeCents: 0,
        discountCents: 0,
        totalCents: 9000,
        payers: [{ userId: ana.user.id, pixKeyId: pixId, amountPaidCents: 9000 }],
        participantIds: [ana.user.id, bruno.user.id, carla.user.id],
      },
    });

    await app.inject({
      method: 'PATCH',
      url: `/api/groups/${group.id}`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
      payload: { status: 'settling' },
    });

    const brunoDebtId = (
      await app.inject({
        method: 'GET',
        url: `/api/groups/${group.id}/settlements`,
        headers: { authorization: `Bearer ${bruno.accessToken}` },
      })
    ).json().myDebts[0].id as string;

    const carlaDebtId = (
      await app.inject({
        method: 'GET',
        url: `/api/groups/${group.id}/settlements`,
        headers: { authorization: `Bearer ${carla.accessToken}` },
      })
    ).json().myDebts[0].id as string;

    // 1. Bruno uploads valid high-confidence proof -> auto-confirmed by AI!
    const proofFile1 = Buffer.from('fake-pix-proof-bruno-bytes-12345');
    const mp1 = buildMultipart('file', 'comp-bruno.png', 'image/png', proofFile1);
    const res1 = await app.inject({
      method: 'POST',
      url: `/api/settlements/${brunoDebtId}/proof`,
      headers: { authorization: `Bearer ${bruno.accessToken}`, ...mp1.headers },
      payload: mp1.payload,
    });
    expect(res1.statusCode).toBe(200);
    expect(res1.json().settlement.status).toBe('confirmed');
    expect(res1.json().settlement.validatedBy).toBe('ai');
    expect(res1.json().groupStatus).toBe('settling');

    // 2. Privacy: Carla cannot view Bruno's proof (403), Ana (collector) can (200)
    const carlaSpy = await app.inject({
      method: 'GET',
      url: `/api/settlements/${brunoDebtId}/proof`,
      headers: { authorization: `Bearer ${carla.accessToken}` },
    });
    expect(carlaSpy.statusCode).toBe(403);

    const anaView = await app.inject({
      method: 'GET',
      url: `/api/settlements/${brunoDebtId}/proof`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
    });
    expect(anaView.statusCode).toBe(200);

    // 3. Anti-fraud: Carla tries to reuse the exact same file -> 409 DUPLICATE_PROOF_FILE
    const mpReuseFile = buildMultipart('file', 'comp-reuse.png', 'image/png', proofFile1);
    const resReuseFile = await app.inject({
      method: 'POST',
      url: `/api/settlements/${carlaDebtId}/proof`,
      headers: { authorization: `Bearer ${carla.accessToken}`, ...mpReuseFile.headers },
      payload: mpReuseFile.payload,
    });
    expect(resReuseFile.statusCode).toBe(409);
    expect(resReuseFile.json().error.code).toBe('DUPLICATE_PROOF_FILE');

    // 4. Anti-fraud: Carla sends a different file with the same E2E ID -> 409 DUPLICATE_PIX_E2E_ID
    const proofFile2 = Buffer.from('different-file-same-e2e-67890');
    const mpReuseE2e = buildMultipart('file', 'comp-e2e.png', 'image/png', proofFile2);
    const resReuseE2e = await app.inject({
      method: 'POST',
      url: `/api/settlements/${carlaDebtId}/proof`,
      headers: { authorization: `Bearer ${carla.accessToken}`, ...mpReuseE2e.headers },
      payload: mpReuseE2e.payload,
    });
    expect(resReuseE2e.statusCode).toBe(409);
    expect(resReuseE2e.json().error.code).toBe('DUPLICATE_PIX_E2E_ID');

    // 5. Low confidence / mismatched amount -> awaiting_collector_review
    nextMockProof = {
      amountCents: 2500, // wrong amount
      receiverName: 'Ana Cobradora',
      receiverPixKey: 'ana@pix.com',
      transactionDateTime: '2026-12-06T12:05:00Z',
      paymentStatus: 'completed',
      pixE2eId: 'E20261206CARLA0002',
      confidenceScore: 0.72,
    };
    const proofFile3 = Buffer.from('blurry-proof-carla-abcde');
    const mpBlur = buildMultipart('file', 'comp-blur.png', 'image/png', proofFile3);
    const resBlur = await app.inject({
      method: 'POST',
      url: `/api/settlements/${carlaDebtId}/proof`,
      headers: { authorization: `Bearer ${carla.accessToken}`, ...mpBlur.headers },
      payload: mpBlur.payload,
    });
    expect(resBlur.statusCode).toBe(200);
    expect(resBlur.json().settlement.status).toBe('awaiting_collector_review');
  });
});
