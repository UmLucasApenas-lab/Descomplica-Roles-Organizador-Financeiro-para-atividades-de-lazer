import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../../app.js';
import { createTestDb } from '../../../db/test-db.js';

describe('Expenses API', () => {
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

  it('creates expenses in all 3 split modes with multiple payers, validates payer sum (422) and blocks edits when settling (409)', async () => {
    const ana = await registerUser('Ana', 'ana-e@teste.com');
    const bruno = await registerUser('Bruno', 'bruno-e@teste.com');
    const carla = await registerUser('Carla', 'carla-e@teste.com');

    const groupRes = await app.inject({
      method: 'POST',
      url: '/api/groups',
      headers: { authorization: `Bearer ${ana.accessToken}` },
      payload: { name: 'Praia', description: 'FDS' },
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

    // Review Focus #1: payer sum mismatch -> 422
    const badPayers = await app.inject({
      method: 'POST',
      url: `/api/groups/${group.id}/expenses`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
      payload: {
        title: 'Mercado',
        splitType: 'equal',
        subtotalCents: 10000,
        serviceFeeCents: 0,
        discountCents: 0,
        totalCents: 10000,
        payers: [{ userId: ana.user.id, amountPaidCents: 5000 }],
        participantIds: [ana.user.id, bruno.user.id],
      },
    });
    expect(badPayers.statusCode).toBe(422);

    // 1. Equal split with 2 payers on the same receipt
    const equalExp = await app.inject({
      method: 'POST',
      url: `/api/groups/${group.id}/expenses`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
      payload: {
        title: 'Açougue',
        establishment: 'Boi Bom',
        splitType: 'equal',
        subtotalCents: 9000,
        serviceFeeCents: 0,
        discountCents: 0,
        totalCents: 9000,
        payers: [
          { userId: ana.user.id, amountPaidCents: 6000 },
          { userId: bruno.user.id, amountPaidCents: 3000 },
        ],
        participantIds: [ana.user.id, bruno.user.id, carla.user.id],
      },
    });
    expect(equalExp.statusCode).toBe(201);
    expect(equalExp.json().expense.splits).toHaveLength(3);
    expect(equalExp.json().expense.payers).toHaveLength(2);

    // 2. By-item split with service fee
    const itemExp = await app.inject({
      method: 'POST',
      url: `/api/groups/${group.id}/expenses`,
      headers: { authorization: `Bearer ${bruno.accessToken}` },
      payload: {
        title: 'Barzinho',
        splitType: 'by_item',
        subtotalCents: 10000,
        serviceFeeCents: 1000,
        discountCents: 0,
        totalCents: 11000,
        payers: [{ userId: bruno.user.id, amountPaidCents: 11000 }],
        items: [
          {
            name: 'Porção',
            quantity: 1,
            unitPriceCents: 6000,
            totalCents: 6000,
            consumers: [
              { userId: ana.user.id, shareWeight: 1 },
              { userId: bruno.user.id, shareWeight: 1 },
              { userId: carla.user.id, shareWeight: 1 },
            ],
          },
          {
            name: 'Refrigerante',
            quantity: 2,
            unitPriceCents: 2000,
            totalCents: 4000,
            consumers: [
              { userId: ana.user.id, shareWeight: 1 },
              { userId: bruno.user.id, shareWeight: 1 },
            ],
          },
        ],
      },
    });
    expect(itemExp.statusCode).toBe(201);
    const itemSplits = itemExp.json().expense.splits as Array<{ userId: string; amountOwedCents: number }>;
    expect(itemSplits.reduce((s, x) => s + x.amountOwedCents, 0)).toBe(11000);
    // Carla didn't drink soda: 2000 + 10% = 2200
    expect(itemSplits.find((s) => s.userId === carla.user.id)?.amountOwedCents).toBe(2200);

    // 3. Edit expense (custom_fixed)
    const expId = equalExp.json().expense.id;
    const patchExp = await app.inject({
      method: 'PATCH',
      url: `/api/groups/${group.id}/expenses/${expId}`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
      payload: {
        title: 'Açougue Editado',
        splitType: 'custom_fixed',
        subtotalCents: 9000,
        serviceFeeCents: 0,
        discountCents: 0,
        totalCents: 9000,
        payers: [{ userId: ana.user.id, amountPaidCents: 9000 }],
        participantIds: [ana.user.id, bruno.user.id, carla.user.id],
        customFixedSplits: [{ userId: carla.user.id, amountOwedCents: 1000 }],
      },
    });
    expect(patchExp.statusCode).toBe(200);
    expect(
      patchExp.json().expense.splits.find((s: any) => s.userId === carla.user.id)?.amountOwedCents,
    ).toBe(1000);

    // Move group to settling -> adding expense must return 409
    await app.inject({
      method: 'PATCH',
      url: `/api/groups/${group.id}`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
      payload: { status: 'settling' },
    });

    const blocked = await app.inject({
      method: 'POST',
      url: `/api/groups/${group.id}/expenses`,
      headers: { authorization: `Bearer ${ana.accessToken}` },
      payload: {
        title: 'Extra',
        splitType: 'equal',
        subtotalCents: 1000,
        serviceFeeCents: 0,
        discountCents: 0,
        totalCents: 1000,
        payers: [{ userId: ana.user.id, amountPaidCents: 1000 }],
        participantIds: [ana.user.id],
      },
    });
    expect(blocked.statusCode).toBe(409);
  });
});
