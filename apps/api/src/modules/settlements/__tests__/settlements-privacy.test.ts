import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../app.js';
import { createTestDb } from '../../../db/test-db.js';

describe('Settlements, Dashboard & Strict Privacy API', () => {
  let app: FastifyInstance;
  let closeDb: () => Promise<void>;

  beforeAll(async () => {
    const testDb = await createTestDb();
    closeDb = testDb.close;
    app = await buildApp({ db: testDb.db, env: { NODE_ENV: 'test' } });
    await app.ready();
  });

  afterAll(async () => {
    await app.close();
    await closeDb();
  });

  async function registerUser(name: string, email: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { name, email, password: 'password123' },
    });
    return res.json() as { user: { id: string; name: string }; accessToken: string };
  }

  it('enforces strict privacy, handles reject/resubmit, blocks premature closing and auto-closes at 100%', async () => {
    const ana = await registerUser('Ana Cobradora', 'ana-s@teste.com');
    const bruno = await registerUser('Bruno Devedor', 'bruno-s@teste.com');
    const carla = await registerUser('Carla Devedora', 'carla-s@teste.com');

    // Ana registers primary Pix key
    const pixRes = await app.inject({
      method: 'POST',
      url: '/api/pix-keys',
      headers: { authorization: `Bearer ${ana.accessToken}` },
      payload: {
        keyType: 'email',
        pixKey: 'ana-pix@teste.com',
        holderName: 'Ana Cobradora',
        isPrimary: true,
      },
    });
    const anaPixId = pixRes.json().pixKey.id;

    // Create group & join Bruno + Carla
    const groupRes = await app.inject({
      method: 'POST',
      url: '/api/groups',
      headers: { authorization: `Bearer ${ana.accessToken}` },
      payload: { name: 'Churrasco Privado' },
    });
    const group = groupRes.json().group;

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

    // Ana pays R$ 90,00 equally among 3 (Bruno owes 3000, Carla owes 3000)
    await app.inject({
      method: 'POST',
      url: `/api/groups/${group.id}/expenses`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
      payload: {
        title: 'Carne',
        splitType: 'equal',
        subtotalCents: 9000,
        serviceFeeCents: 0,
        discountCents: 0,
        totalCents: 9000,
        payers: [{ userId: ana.user.id, pixKeyId: anaPixId, amountPaidCents: 9000 }],
        participantIds: [ana.user.id, bruno.user.id, carla.user.id],
      },
    });

    // Start settling
    const startSettle = await app.inject({
      method: 'PATCH',
      url: `/api/groups/${group.id}`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
      payload: { status: 'settling' },
    });
    expect(startSettle.statusCode).toBe(200);
    expect(startSettle.json().group.status).toBe('settling');

    // RF18 PRIVACY: Bruno sees ONLY his own debt to Ana (with Pix + BR Code), never Carla
    const brunoSettlements = await app.inject({
      method: 'GET',
      url: `/api/groups/${group.id}/settlements`,
      headers: { authorization: `Bearer ${bruno.accessToken}` },
    });
    expect(brunoSettlements.statusCode).toBe(200);
    const brunoBody = brunoSettlements.json();
    expect(brunoBody.myDebts).toHaveLength(1);
    expect(brunoBody.myReceivables).toHaveLength(0);
    expect(brunoBody.myDebts[0].amountCents).toBe(3000);
    expect(brunoBody.myDebts[0].pixKey.pixKey).toBe('ana-pix@teste.com');
    expect(brunoBody.myDebts[0].brCode).toContain('BR.GOV.BCB.PIX');
    expect(JSON.stringify(brunoBody)).not.toContain(carla.user.id);
    expect(JSON.stringify(brunoBody)).not.toContain('Carla');

    // Dashboard for Bruno shows R$ 30,00 owed and R$ 0 to receive
    const brunoDash = await app.inject({
      method: 'GET',
      url: '/api/dashboard',
      headers: { authorization: `Bearer ${bruno.accessToken}` },
    });
    expect(brunoDash.statusCode).toBe(200);
    expect(brunoDash.json().totalOwedCents).toBe(3000);
    expect(brunoDash.json().totalToReceiveCents).toBe(0);

    // Ana (collector) sees both receivables
    const anaSettlements = await app.inject({
      method: 'GET',
      url: `/api/groups/${group.id}/settlements`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
    });
    expect(anaSettlements.json().myReceivables).toHaveLength(2);

    const brunoDebtId = brunoBody.myDebts[0].id as string;
    const carlaDebtId = anaSettlements
      .json()
      .myReceivables.find((s: any) => s.fromUserId === carla.user.id).id as string;

    // Third-party Carla cannot mutate Bruno's settlement (403)
    const hijackMark = await app.inject({
      method: 'POST',
      url: `/api/settlements/${brunoDebtId}/mark-paid`,
      headers: { authorization: `Bearer ${carla.accessToken}` },
    });
    expect(hijackMark.statusCode).toBe(403);

    const hijackConfirm = await app.inject({
      method: 'POST',
      url: `/api/settlements/${brunoDebtId}/confirm`,
      headers: { authorization: `Bearer ${carla.accessToken}` },
    });
    expect(hijackConfirm.statusCode).toBe(403);

    // Review Focus #4: Bruno marks paid -> Ana rejects -> Bruno re-submits
    const mark1 = await app.inject({
      method: 'POST',
      url: `/api/settlements/${brunoDebtId}/mark-paid`,
      headers: { authorization: `Bearer ${bruno.accessToken}` },
    });
    expect(mark1.statusCode).toBe(200);
    expect(mark1.json().settlement.status).toBe('awaiting_collector_review');

    const reject1 = await app.inject({
      method: 'POST',
      url: `/api/settlements/${brunoDebtId}/reject`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
      payload: { reason: 'Valor ainda não caiu na conta' },
    });
    expect(reject1.statusCode).toBe(200);
    expect(reject1.json().settlement.status).toBe('rejected');
    expect(reject1.json().settlement.rejectionReason).toBe('Valor ainda não caiu na conta');

    const mark2 = await app.inject({
      method: 'POST',
      url: `/api/settlements/${brunoDebtId}/mark-paid`,
      headers: { authorization: `Bearer ${bruno.accessToken}` },
    });
    expect(mark2.statusCode).toBe(200);
    expect(mark2.json().settlement.status).toBe('awaiting_collector_review');
    expect(mark2.json().settlement.rejectionReason).toBeNull();

    // RF19: Manual close while settlements pending must return 409
    const prematureClose = await app.inject({
      method: 'PATCH',
      url: `/api/groups/${group.id}`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
      payload: { status: 'closed' },
    });
    expect(prematureClose.statusCode).toBe(409);

    // Confirm Bruno -> still settling (50%)
    const confirmBruno = await app.inject({
      method: 'POST',
      url: `/api/settlements/${brunoDebtId}/confirm`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
    });
    expect(confirmBruno.statusCode).toBe(200);
    expect(confirmBruno.json().groupStatus).toBe('settling');

    // Confirm Carla -> 100% paid -> auto-closes group!
    const confirmCarla = await app.inject({
      method: 'POST',
      url: `/api/settlements/${carlaDebtId}/confirm`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
    });
    expect(confirmCarla.statusCode).toBe(200);
    expect(confirmCarla.json().groupStatus).toBe('closed');
  });
});
