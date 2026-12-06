export interface SettlementPayerRecord {
  userId: string;
  amountPaidCents: number;
  pixKeyId: string | null;
}

export interface SettlementSplitRecord {
  userId: string;
  amountOwedCents: number;
}

export interface SettlementInput {
  payers: SettlementPayerRecord[];
  splits: SettlementSplitRecord[];
  primaryPixKeyByUser: Record<string, string | null | undefined>;
}

export interface PlannedTransfer {
  fromUserId: string;
  toUserId: string;
  amountCents: number;
  receiverPixKeyId: string | null;
}

export function calculateSettlements(input: SettlementInput): PlannedTransfer[] {
  const balances = new Map<string, number>();
  const preferredPixKeyByUser = new Map<string, string>();

  for (const payer of input.payers) {
    balances.set(payer.userId, (balances.get(payer.userId) ?? 0) + payer.amountPaidCents);
    if (payer.pixKeyId) {
      preferredPixKeyByUser.set(payer.userId, payer.pixKeyId);
    }
  }

  for (const split of input.splits) {
    balances.set(split.userId, (balances.get(split.userId) ?? 0) - split.amountOwedCents);
  }

  const creditors: Array<{ userId: string; amount: number }> = [];
  const debtors: Array<{ userId: string; amount: number }> = [];

  for (const [userId, net] of balances.entries()) {
    if (net > 0) {
      creditors.push({ userId, amount: net });
    } else if (net < 0) {
      debtors.push({ userId, amount: -net });
    }
  }

  const sortDesc = (a: { userId: string; amount: number }, b: { userId: string; amount: number }) => {
    if (b.amount !== a.amount) return b.amount - a.amount;
    return a.userId.localeCompare(b.userId);
  };

  creditors.sort(sortDesc);
  debtors.sort(sortDesc);

  const transfers: PlannedTransfer[] = [];
  let cIdx = 0;
  let dIdx = 0;

  while (cIdx < creditors.length && dIdx < debtors.length) {
    const creditor = creditors[cIdx];
    const debtor = debtors[dIdx];
    const amount = Math.min(creditor.amount, debtor.amount);

    if (amount > 0) {
      const receiverPixKeyId =
        preferredPixKeyByUser.get(creditor.userId) ??
        input.primaryPixKeyByUser[creditor.userId] ??
        null;

      transfers.push({
        fromUserId: debtor.userId,
        toUserId: creditor.userId,
        amountCents: amount,
        receiverPixKeyId,
      });

      creditor.amount -= amount;
      debtor.amount -= amount;
    }

    if (creditor.amount === 0) cIdx++;
    if (debtor.amount === 0) dIdx++;
  }

  return transfers;
}
