import { describe, it, expect } from 'vitest';
import { calculateSettlements } from '../settlement-engine.js';

describe('SettlementEngine', () => {
  it('minimizes transfers across multiple expenses and multiple collectors', () => {
    const transfers = calculateSettlements({
      payers: [
        { userId: 'ana', amountPaidCents: 10000, pixKeyId: 'pix-ana' },
        { userId: 'bruno', amountPaidCents: 5000, pixKeyId: 'pix-bruno' },
      ],
      splits: [
        { userId: 'ana', amountOwedCents: 5000 },
        { userId: 'bruno', amountOwedCents: 5000 },
        { userId: 'carla', amountOwedCents: 5000 },
      ],
      primaryPixKeyByUser: {
        ana: 'pix-ana-default',
        bruno: 'pix-bruno-default',
      },
    });

    expect(transfers).toEqual([
      {
        fromUserId: 'carla',
        toUserId: 'ana',
        amountCents: 5000,
        receiverPixKeyId: 'pix-ana',
      },
    ]);
  });

  it('returns empty transfers when all net balances are zero', () => {
    const transfers = calculateSettlements({
      payers: [
        { userId: 'ana', amountPaidCents: 5000, pixKeyId: null },
        { userId: 'bruno', amountPaidCents: 5000, pixKeyId: null },
      ],
      splits: [
        { userId: 'ana', amountOwedCents: 5000 },
        { userId: 'bruno', amountOwedCents: 5000 },
      ],
      primaryPixKeyByUser: {},
    });

    expect(transfers).toEqual([]);
  });

  it('matches multiple creditors and debtors and preserves each collector Pix key', () => {
    const transfers = calculateSettlements({
      payers: [
        { userId: 'ana', amountPaidCents: 9000, pixKeyId: null },
        { userId: 'bruno', amountPaidCents: 7000, pixKeyId: 'pix-bruno-exp' },
      ],
      splits: [
        { userId: 'ana', amountOwedCents: 3000 }, // net +6000
        { userId: 'bruno', amountOwedCents: 3000 }, // net +4000
        { userId: 'carla', amountOwedCents: 7000 }, // net -7000
        { userId: 'diego', amountOwedCents: 3000 }, // net -3000
      ],
      primaryPixKeyByUser: {
        ana: 'pix-ana-primary',
        bruno: 'pix-bruno-primary',
      },
    });

    expect(transfers).toEqual([
      { fromUserId: 'carla', toUserId: 'ana', amountCents: 6000, receiverPixKeyId: 'pix-ana-primary' },
      { fromUserId: 'carla', toUserId: 'bruno', amountCents: 1000, receiverPixKeyId: 'pix-bruno-exp' },
      { fromUserId: 'diego', toUserId: 'bruno', amountCents: 3000, receiverPixKeyId: 'pix-bruno-exp' },
    ]);
    expect(transfers.reduce((sum, t) => sum + t.amountCents, 0)).toBe(10000);
  });
});
