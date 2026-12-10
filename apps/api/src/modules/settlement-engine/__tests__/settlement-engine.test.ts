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

  it('nets mutual debts between two collectors (e.g. Lucas 175.40 vs Arthur 35.46 among 5)', () => {
    const transfers = calculateSettlements({
      payers: [
        { userId: 'lucas', amountPaidCents: 17540, pixKeyId: 'pix-lucas' },
        { userId: 'arthur', amountPaidCents: 3546, pixKeyId: 'pix-arthur' },
      ],
      splits: [
        { userId: 'lucas', amountOwedCents: 3508 },
        { userId: 'arthur', amountOwedCents: 3508 },
        { userId: 'gustavo', amountOwedCents: 3508 },
        { userId: 'natan', amountOwedCents: 3508 },
        { userId: 'andreina', amountOwedCents: 3508 },
        { userId: 'lucas', amountOwedCents: 709 },
        { userId: 'arthur', amountOwedCents: 709 },
        { userId: 'gustavo', amountOwedCents: 710 },
        { userId: 'natan', amountOwedCents: 709 },
        { userId: 'andreina', amountOwedCents: 709 },
      ],
      primaryPixKeyByUser: {},
    });

    // Arthur owes Lucas only R$ 6,71 (35.08 + 7.09 - 35.46 = 6.71) instead of R$ 35,08
    const arthurToLucas = transfers.find((t) => t.fromUserId === 'arthur' && t.toUserId === 'lucas');
    expect(arthurToLucas?.amountCents).toBe(671);
    expect(transfers.find((t) => t.fromUserId === 'lucas')).toBeUndefined();
  });
});
