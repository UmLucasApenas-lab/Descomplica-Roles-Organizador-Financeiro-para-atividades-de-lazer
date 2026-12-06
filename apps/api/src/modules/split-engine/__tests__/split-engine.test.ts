import { describe, it, expect } from 'vitest';
import { calculateSplits, SplitValidationError } from '../split-engine.js';

describe('SplitEngine', () => {
  it('divides equally with deterministic cent remainder distribution', () => {
    const splits = calculateSplits({
      splitType: 'equal',
      subtotalCents: 10000,
      serviceFeeCents: 0,
      discountCents: 0,
      totalCents: 10000,
      participantIds: ['u3', 'u1', 'u2'],
    });

    expect(splits).toEqual([
      { userId: 'u1', amountOwedCents: 3334, isCustomFixed: false },
      { userId: 'u2', amountOwedCents: 3333, isCustomFixed: false },
      { userId: 'u3', amountOwedCents: 3333, isCustomFixed: false },
    ]);
    expect(splits.reduce((acc, s) => acc + s.amountOwedCents, 0)).toBe(10000);
  });

  it('calculates custom_fixed splits and redistributes remainder equally', () => {
    const splits = calculateSplits({
      splitType: 'custom_fixed',
      subtotalCents: 10000,
      serviceFeeCents: 0,
      discountCents: 0,
      totalCents: 10000,
      participantIds: ['u1', 'u2', 'u3'],
      customFixedSplits: [{ userId: 'u3', amountOwedCents: 2000 }],
    });

    expect(splits).toEqual([
      { userId: 'u1', amountOwedCents: 4000, isCustomFixed: false },
      { userId: 'u2', amountOwedCents: 4000, isCustomFixed: false },
      { userId: 'u3', amountOwedCents: 2000, isCustomFixed: true },
    ]);
  });

  it('rejects custom_fixed when fixed sum exceeds total or leaves mismatch', () => {
    expect(() =>
      calculateSplits({
        splitType: 'custom_fixed',
        subtotalCents: 5000,
        serviceFeeCents: 0,
        discountCents: 0,
        totalCents: 5000,
        participantIds: ['u1', 'u2'],
        customFixedSplits: [{ userId: 'u1', amountOwedCents: 6000 }],
      }),
    ).toThrow(SplitValidationError);

    expect(() =>
      calculateSplits({
        splitType: 'custom_fixed',
        subtotalCents: 5000,
        serviceFeeCents: 0,
        discountCents: 0,
        totalCents: 5000,
        participantIds: ['u1', 'u2'],
        customFixedSplits: [
          { userId: 'u1', amountOwedCents: 2000 },
          { userId: 'u2', amountOwedCents: 2000 },
        ],
      }),
    ).toThrow(SplitValidationError);
  });

  it('calculates by_item with proportional service fee and discount using Hamilton rounding', () => {
    const splits = calculateSplits({
      splitType: 'by_item',
      subtotalCents: 10000,
      serviceFeeCents: 1000,
      discountCents: 0,
      totalCents: 11000,
      items: [
        {
          totalCents: 9000,
          consumers: [
            { userId: 'u1', shareWeight: 1 },
            { userId: 'u2', shareWeight: 1 },
            { userId: 'u3', shareWeight: 1 },
          ],
        },
        {
          totalCents: 1000,
          consumers: [
            { userId: 'u1', shareWeight: 1 },
            { userId: 'u2', shareWeight: 1 },
          ],
        },
      ],
    });

    // Subtotals: u1=3500, u2=3500, u3=3000 -> +10% fee: u1=3850, u2=3850, u3=3300
    expect(splits).toEqual([
      { userId: 'u1', amountOwedCents: 3850, isCustomFixed: false },
      { userId: 'u2', amountOwedCents: 3850, isCustomFixed: false },
      { userId: 'u3', amountOwedCents: 3300, isCustomFixed: false },
    ]);
    expect(splits.reduce((acc, s) => acc + s.amountOwedCents, 0)).toBe(11000);
  });

  it('rejects by_item when discount exceeds subtotal or item has no consumers', () => {
    expect(() =>
      calculateSplits({
        splitType: 'by_item',
        subtotalCents: 5000,
        serviceFeeCents: 0,
        discountCents: 6000,
        totalCents: 0,
        items: [{ totalCents: 5000, consumers: [{ userId: 'u1', shareWeight: 1 }] }],
      }),
    ).toThrow(SplitValidationError);

    expect(() =>
      calculateSplits({
        splitType: 'by_item',
        subtotalCents: 5000,
        serviceFeeCents: 0,
        discountCents: 0,
        totalCents: 5000,
        items: [{ totalCents: 5000, consumers: [] }],
      }),
    ).toThrow(SplitValidationError);
  });
});
