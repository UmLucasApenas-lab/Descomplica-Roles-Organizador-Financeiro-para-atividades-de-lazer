import type { SplitType } from '@descomplica/shared';

export class SplitValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SplitValidationError';
  }
}

export interface CustomFixedSplitInput {
  userId: string;
  amountOwedCents: number;
}

export interface SplitItemConsumerInput {
  userId: string;
  shareWeight: number;
}

export interface SplitItemInput {
  totalCents: number;
  consumers: SplitItemConsumerInput[];
}

export interface SplitInput {
  splitType: SplitType;
  subtotalCents: number;
  serviceFeeCents: number;
  discountCents: number;
  totalCents: number;
  participantIds?: string[];
  customFixedSplits?: CustomFixedSplitInput[];
  items?: SplitItemInput[];
}

export interface SplitResult {
  userId: string;
  amountOwedCents: number;
  isCustomFixed: boolean;
}

/**
 * Distributes an integer amount in cents proportionally across weighted entries
 * using Hamilton's largest-remainder method with deterministic tie-breaking by userId.
 */
function distributeProportionally(
  totalCents: number,
  entries: Array<{ userId: string; weight: number }>,
): Map<string, number> {
  if (entries.length === 0) {
    throw new SplitValidationError('É necessário informar ao menos um participante para o rateio.');
  }
  const totalWeight = entries.reduce((sum, e) => sum + e.weight, 0);
  if (totalWeight <= 0) {
    throw new SplitValidationError('Os pesos do rateio devem ser maiores que zero.');
  }

  const sorted = [...entries].sort((a, b) => a.userId.localeCompare(b.userId));
  const allocations = sorted.map((entry) => {
    const exact = (totalCents * entry.weight) / totalWeight;
    const floor = Math.floor(exact);
    return {
      userId: entry.userId,
      floor,
      remainder: exact - floor,
    };
  });

  let remaining = totalCents - allocations.reduce((sum, a) => sum + a.floor, 0);
  const byRemainder = [...allocations].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    return a.userId.localeCompare(b.userId);
  });

  for (let i = 0; i < remaining; i++) {
    byRemainder[i % byRemainder.length].floor += 1;
  }

  const result = new Map<string, number>();
  for (const a of allocations) {
    result.set(a.userId, a.floor);
  }
  return result;
}

function distributeEqually(totalCents: number, userIds: string[]): Map<string, number> {
  const unique = Array.from(new Set(userIds)).sort((a, b) => a.localeCompare(b));
  if (unique.length === 0) {
    throw new SplitValidationError('Informe pelo menos um participante para o rateio.');
  }
  const base = Math.floor(totalCents / unique.length);
  const remainder = totalCents % unique.length;
  const result = new Map<string, number>();
  unique.forEach((userId, index) => {
    result.set(userId, base + (index < remainder ? 1 : 0));
  });
  return result;
}

export function calculateSplits(input: SplitInput): SplitResult[] {
  const { subtotalCents, serviceFeeCents, discountCents, totalCents } = input;
  if (
    !Number.isInteger(subtotalCents) ||
    !Number.isInteger(serviceFeeCents) ||
    !Number.isInteger(discountCents) ||
    !Number.isInteger(totalCents)
  ) {
    throw new SplitValidationError('Todos os valores monetários devem ser inteiros em centavos.');
  }

  if (discountCents > subtotalCents + serviceFeeCents) {
    throw new SplitValidationError('O desconto não pode ser maior que o subtotal mais taxas.');
  }

  const expectedTotal = subtotalCents + serviceFeeCents - discountCents;
  if (expectedTotal !== totalCents || totalCents <= 0) {
    throw new SplitValidationError(
      'O valor total da despesa deve ser positivo e igual a subtotal + taxa de serviço - desconto.',
    );
  }

  if (input.splitType === 'equal') {
    const participants = input.participantIds ?? [];
    const map = distributeEqually(totalCents, participants);
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([userId, amountOwedCents]) => ({
        userId,
        amountOwedCents,
        isCustomFixed: false,
      }));
  }

  if (input.splitType === 'custom_fixed') {
    const fixedList = input.customFixedSplits ?? [];
    const fixedMap = new Map<string, number>();
    let fixedSum = 0;

    for (const item of fixedList) {
      if (!Number.isInteger(item.amountOwedCents) || item.amountOwedCents < 0) {
        throw new SplitValidationError('Valores fixos devem ser inteiros não negativos.');
      }
      fixedMap.set(item.userId, item.amountOwedCents);
      fixedSum += item.amountOwedCents;
    }

    if (fixedSum > totalCents) {
      throw new SplitValidationError('A soma dos valores fixos excede o total da despesa.');
    }

    const allParticipants = Array.from(
      new Set([...(input.participantIds ?? []), ...fixedList.map((f) => f.userId)]),
    );
    const variableParticipants = allParticipants.filter((id) => !fixedMap.has(id));
    const remaining = totalCents - fixedSum;

    if (variableParticipants.length === 0) {
      if (remaining !== 0) {
        throw new SplitValidationError(
          'Quando todos os participantes possuem valor fixo, a soma deve ser exatamente igual ao total.',
        );
      }
      return Array.from(fixedMap.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([userId, amountOwedCents]) => ({
          userId,
          amountOwedCents,
          isCustomFixed: true,
        }));
    }

    const variableMap = distributeEqually(remaining, variableParticipants);
    const combined: SplitResult[] = [];
    for (const userId of allParticipants.sort((a, b) => a.localeCompare(b))) {
      if (fixedMap.has(userId)) {
        combined.push({
          userId,
          amountOwedCents: fixedMap.get(userId)!,
          isCustomFixed: true,
        });
      } else {
        combined.push({
          userId,
          amountOwedCents: variableMap.get(userId) ?? 0,
          isCustomFixed: false,
        });
      }
    }
    return combined;
  }

  // by_item
  const items = input.items ?? [];
  if (items.length === 0) {
    throw new SplitValidationError('Informe pelo menos um item para o rateio por item.');
  }

  const subtotalByUser = new Map<string, number>();
  let itemsSum = 0;

  for (const item of items) {
    if (!Number.isInteger(item.totalCents) || item.totalCents <= 0) {
      throw new SplitValidationError('Cada item deve ter valor total inteiro positivo.');
    }
    if (!item.consumers || item.consumers.length === 0) {
      throw new SplitValidationError('Cada item precisa ter pelo menos um consumidor.');
    }
    itemsSum += item.totalCents;
    const itemDist = distributeProportionally(
      item.totalCents,
      item.consumers.map((c) => ({ userId: c.userId, weight: c.shareWeight })),
    );
    for (const [userId, cents] of itemDist.entries()) {
      subtotalByUser.set(userId, (subtotalByUser.get(userId) ?? 0) + cents);
    }
  }

  if (itemsSum !== subtotalCents) {
    throw new SplitValidationError(
      'A soma dos itens deve ser igual ao subtotal informado na despesa.',
    );
  }

  const weights = Array.from(subtotalByUser.entries()).map(([userId, subtotal]) => ({
    userId,
    weight: subtotal,
  }));

  const feeMap =
    serviceFeeCents > 0 ? distributeProportionally(serviceFeeCents, weights) : new Map<string, number>();
  const discountMap =
    discountCents > 0 ? distributeProportionally(discountCents, weights) : new Map<string, number>();

  return Array.from(subtotalByUser.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([userId, sub]) => {
      const owed = sub + (feeMap.get(userId) ?? 0) - (discountMap.get(userId) ?? 0);
      if (owed < 0) {
        throw new SplitValidationError('O desconto resultou em saldo negativo para um participante.');
      }
      return {
        userId,
        amountOwedCents: owed,
        isCustomFixed: false,
      };
    });
}
