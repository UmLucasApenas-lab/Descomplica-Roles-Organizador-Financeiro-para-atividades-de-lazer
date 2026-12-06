import React from 'react';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  helperText?: string;
}

export function Input({ label, id, error, helperText, className = '', ...props }: InputProps) {
  const inputId = id ?? `field-${label.toLowerCase().replace(/\s+/g, '-')}`;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-xs font-semibold tracking-wide uppercase" style={{ color: 'var(--color-text-muted)' }}>
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${inputId}-error` : helperText ? `${inputId}-help` : undefined}
        className={`min-h-[44px] rounded-xl border px-3.5 py-2 text-sm transition-colors ${className}`}
        style={{
          backgroundColor: 'var(--color-surface-subtle)',
          borderColor: error ? 'var(--color-error)' : 'var(--color-border-strong)',
          color: 'var(--color-text)',
        }}
        {...props}
      />
      {error && (
        <span id={`${inputId}-error`} role="alert" className="text-xs font-medium" style={{ color: 'var(--color-error)' }}>
          {error}
        </span>
      )}
      {!error && helperText && (
        <span id={`${inputId}-help`} className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
          {helperText}
        </span>
      )}
    </div>
  );
}
