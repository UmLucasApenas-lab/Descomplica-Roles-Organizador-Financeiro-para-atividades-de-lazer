import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../app.js';
import { createTestDb } from '../../../db/test-db.js';

function buildMultipart(fieldName: string, filename: string, mimeType: string, content: Buffer) {
  const boundary = '----DescomplicaBoundary123';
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

describe('ReceiptAI Module (RF12–RF14)', () => {
  let app: FastifyInstance;
  let closeDb: () => Promise<void>;

  beforeAll(async () => {
    const testDb = await createTestDb();
    closeDb = testDb.close;
    app = await buildApp({
      db: testDb.db,
      env: { NODE_ENV: 'test', UPLOAD_DIR: './.test-uploads-receipts' },
    });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await closeDb();
  });

  it('scans a receipt image via AI, validates math, saves expense with receiptImageUrl and serves receipt only to group members', async () => {
    const ana = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { name: 'Ana', email: 'ana-rec@teste.com', password: 'password123' },
      })
    ).json();

    const outsider = (
      await app.inject({
        method: 'POST',
        url: '/api/auth/register',
        payload: { name: 'Intruso', email: 'out-rec@teste.com', password: 'password123' },
      })
    ).json();

    const group = (
      await app.inject({
        method: 'POST',
        url: '/api/groups',
        headers: { authorization: `Bearer ${ana.accessToken}` },
        payload: { name: 'Churrasco IA' },
      })
    ).json().group;

    const fakeImage = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const mp = buildMultipart('file', 'nota.png', 'image/png', fakeImage);

    const scanRes = await app.inject({
      method: 'POST',
      url: `/api/groups/${group.id}/receipts/scan`,
      headers: {
        authorization: `Bearer ${ana.accessToken}`,
        ...mp.headers,
      },
      payload: mp.payload,
    });

    expect(scanRes.statusCode).toBe(200);
    const scanBody = scanRes.json();
    expect(scanBody.receiptImageUrl).toMatch(/^receipts\/.+\.png$/);
    expect(scanBody.extracted.items.length).toBeGreaterThan(0);
    expect(scanBody.aiMode).toBe('demo');

    // Save expense using extracted data + receiptImageUrl
    const saveRes = await app.inject({
      method: 'POST',
      url: `/api/groups/${group.id}/expenses`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
      payload: {
        title: scanBody.extracted.establishment,
        establishment: scanBody.extracted.establishment,
        splitType: 'by_item',
        subtotalCents: scanBody.extracted.subtotalCents,
        serviceFeeCents: scanBody.extracted.serviceFeeCents,
        discountCents: scanBody.extracted.discountCents,
        totalCents: scanBody.extracted.totalCents,
        receiptImageUrl: scanBody.receiptImageUrl,
        aiRawJson: scanBody.extracted,
        payers: [{ userId: ana.user.id, amountPaidCents: scanBody.extracted.totalCents }],
        items: scanBody.extracted.items.map((it: any) => ({
          name: it.name,
          quantity: it.quantity,
          unitPriceCents: it.unitPriceCents,
          totalCents: it.totalCents,
          consumers: [{ userId: ana.user.id, shareWeight: 1 }],
        })),
      },
    });
    expect(saveRes.statusCode).toBe(201);
    const expenseId = saveRes.json().expense.id;

    // Member can download receipt image
    const dlMember = await app.inject({
      method: 'GET',
      url: `/api/groups/${group.id}/expenses/${expenseId}/receipt`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
    });
    expect(dlMember.statusCode).toBe(200);
    expect(dlMember.headers['content-type']).toBe('image/png');

    // Outsider receives 403
    const dlOutsider = await app.inject({
      method: 'GET',
      url: `/api/groups/${group.id}/expenses/${expenseId}/receipt`,
      headers: { authorization: `Bearer ${outsider.accessToken}` },
    });
    expect(dlOutsider.statusCode).toBe(403);
  });
});
