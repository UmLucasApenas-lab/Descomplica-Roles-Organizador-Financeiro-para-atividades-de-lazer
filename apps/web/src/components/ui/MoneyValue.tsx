import React from 'react';
import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { formatCents } from '@descomplica/shared';

interface MoneyValueProps {
  amountCents: number;
  variant?: 'neutral' | 'receive' | 'pay';
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

/**
 * Accessible monetary display: enforces tabular-nums and colorblind-safe
 * redundant indicators (color + icon + +/- sign).
 */
export function MoneyValue({ amountCents, variant = 'neutral', size = 'md' }: MoneyValueProps) {
  const sizeClass =
    size === 'xl'
      ? 'text-3xl font-bold tracking-tight'
      : size === 'lg'
        ? 'text-2xl font-bold tracking-tight'
        : size === 'sm'
          ? 'text-sm font-semibold'
          : 'text-base font-semibold';

  const iconClass = size === 'xl' ? 'h-6 w-6 shrink-0' : size === 'lg' ? 'h-5 w-5 shrink-0' : 'h-4 w-4 shrink-0';

  if (variant === 'receive') {
    return (
      <span
        className={`tabular-nums-money inline-flex items-center gap-1.5 ${sizeClass}`}
        style={{ color: 'var(--color-positive)' }}
      >
        <ArrowDownLeft className={iconClass} aria-hidden="true" />
        <span>+{formatCents(amountCents)}</span>
      </span>
    );
  }

  if (variant === 'pay') {
    return (
      <span
        className={`tabular-nums-money inline-flex items-center gap-1.5 ${sizeClass}`}
        style={{ color: 'var(--color-debt)' }}
      >
        <ArrowUpRight className={iconClass} aria-hidden="true" />
        <span>-{formatCents(amountCents)}</span>
      </span>
    );
  }

  return <span className={`tabular-nums-money ${sizeClass}`}>{formatCents(amountCents)}</span>;
}
