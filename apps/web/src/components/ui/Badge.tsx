import React from 'react';

type BadgeTone = 'primary' | 'positive' | 'debt' | 'warning' | 'error' | 'ai' | 'neutral';

export function Badge({
  children,
  tone = 'neutral',
}: {
  children: React.ReactNode;
  tone?: BadgeTone;
}) {
  const styles: Record<BadgeTone, React.CSSProperties> = {
    primary: { backgroundColor: 'var(--color-primary)', color: 'var(--color-primary-fg)' },
    positive: { backgroundColor: 'var(--color-positive-bg)', color: 'var(--color-positive)' },
    debt: { backgroundColor: 'var(--color-debt-bg)', color: 'var(--color-debt)' },
    warning: { backgroundColor: 'var(--color-warning-bg)', color: 'var(--color-warning)' },
    error: { backgroundColor: 'var(--color-error-bg)', color: 'var(--color-error)' },
    ai: { backgroundColor: 'var(--color-ai)', color: '#ffffff' },
    neutral: {
      backgroundColor: 'var(--color-bg)',
      color: 'var(--color-text-muted)',
      border: '1px solid var(--color-border)',
    },
  };

  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold"
      style={styles[tone]}
    >
      {children}
    </span>
  );
}
