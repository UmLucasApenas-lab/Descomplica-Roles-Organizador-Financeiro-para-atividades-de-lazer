import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useThemePrefs } from '../../lib/theme-context';

export function ThemeToggleButton() {
  const { resolvedTheme, toggleTheme } = useThemePrefs();
  const isDark = resolvedTheme === 'dark';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Alternar para modo claro' : 'Alternar para modo noturno'}
      title={isDark ? 'Modo Claro' : 'Modo Noturno'}
      className="inline-flex h-11 items-center gap-2 rounded-full border px-3.5 text-xs font-semibold transition-all hover:opacity-90 active:scale-[0.98]"
      style={{
        backgroundColor: 'var(--color-surface-subtle)',
        borderColor: 'var(--color-border-strong)',
        color: 'var(--color-text)',
        boxShadow: 'var(--shadow-xs)',
      }}
    >
      {isDark ? (
        <>
          <Sun className="h-4 w-4" style={{ color: 'var(--color-warning)' }} aria-hidden="true" />
          <span className="hidden sm:inline">Claro</span>
        </>
      ) : (
        <>
          <Moon className="h-4 w-4" style={{ color: 'var(--color-primary)' }} aria-hidden="true" />
          <span className="hidden sm:inline">Noturno</span>
        </>
      )}
    </button>
  );
}
