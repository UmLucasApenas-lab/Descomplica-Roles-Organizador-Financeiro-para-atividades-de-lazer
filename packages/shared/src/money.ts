const brlFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

export function formatCents(cents: number): string {
  if (!Number.isInteger(cents)) {
    throw new Error('Monetary values must be integer cents');
  }
  return brlFormatter.format(cents / 100);
}

export function parseCurrencyToCents(raw: string): number {
  const cleaned = raw.replace(/[^\d,-]/g, '').replace(',', '.');
  const parsed = Number.parseFloat(cleaned);
  if (Number.isNaN(parsed)) return 0;
  return Math.round(parsed * 100);
}
