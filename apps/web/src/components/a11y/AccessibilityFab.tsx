import React, { useEffect, useRef, useState } from 'react';
import * as Switch from '@radix-ui/react-switch';
import { Accessibility, X, Sun, Moon, Monitor, Type, Contrast, Sparkles } from 'lucide-react';
import { useThemePrefs } from '../../lib/theme-context';

export function AccessibilityFab() {
  const { prefs, updatePrefs, reducedMotion, setReducedMotion } = useThemePrefs();
  const [open, setOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onClickOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onClickOutside);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onClickOutside);
    };
  }, [open]);

  return (
    <div ref={panelRef} className="fixed bottom-20 right-3.5 z-40 lg:bottom-6 lg:right-6">
      {open && (
        <div
          role="dialog"
          aria-label="Painel de acessibilidade"
          className="astryx-surface-elevated mb-3 w-[min(20rem,calc(100vw-2rem))] rounded-2xl p-4"
        >
          <div className="mb-3 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div
                className="flex h-8 w-8 items-center justify-center rounded-xl"
                style={{ backgroundColor: 'var(--color-primary-soft)', color: 'var(--color-primary)' }}
              >
                <Accessibility className="h-4 w-4" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-sm font-bold leading-tight">Acessibilidade</h2>
                <p className="text-[11px]" style={{ color: 'var(--color-text-muted)' }}>
                  Ajustes imediatos (WCAG AA)
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Fechar painel de acessibilidade"
              className="flex h-9 w-9 items-center justify-center rounded-xl border"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="flex flex-col gap-3.5">
            {/* Theme Segmented Control */}
            <div>
              <span className="mb-1.5 block text-xs font-semibold" style={{ color: 'var(--color-text-muted)' }}>
                Aparência
              </span>
              <div
                className="grid grid-cols-3 gap-1 rounded-xl p-1"
                style={{ backgroundColor: 'var(--color-surface-subtle)' }}
              >
                {(
                  [
                    ['system', 'Auto', Monitor],
                    ['light', 'Claro', Sun],
                    ['dark', 'Escuro', Moon],
                  ] as const
                ).map(([value, label, Icon]) => {
                  const active = prefs.theme === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => updatePrefs({ theme: value })}
                      className="flex min-h-[38px] items-center justify-center gap-1 rounded-lg text-xs font-semibold transition-all"
                      style={
                        active
                          ? {
                              backgroundColor: 'var(--color-surface)',
                              color: 'var(--color-text)',
                              boxShadow: 'var(--shadow-xs)',
                            }
                          : { color: 'var(--color-text-muted)' }
                      }
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Font Size Segmented Control */}
            <div>
              <span className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--color-text-muted)' }}>
                <Type className="h-3.5 w-3.5" aria-hidden="true" />
                Tamanho da fonte
              </span>
              <div
                className="grid grid-cols-2 gap-1 rounded-xl p-1"
                style={{ backgroundColor: 'var(--color-surface-subtle)' }}
              >
                {(
                  [
                    ['normal', 'Padrão'],
                    ['large', 'Ampliada'],
                  ] as const
                ).map(([value, label]) => {
                  const active = prefs.fontSize === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => updatePrefs({ fontSize: value })}
                      className="min-h-[38px] rounded-lg text-xs font-semibold transition-all"
                      style={
                        active
                          ? {
                              backgroundColor: 'var(--color-surface)',
                              color: 'var(--color-text)',
                              boxShadow: 'var(--shadow-xs)',
                            }
                          : { color: 'var(--color-text-muted)' }
                      }
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* High Contrast Switch */}
            <div
              className="flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <label htmlFor="a11y-hc" className="flex cursor-pointer items-center gap-2 text-xs font-semibold">
                <Contrast className="h-4 w-4" style={{ color: 'var(--color-primary)' }} aria-hidden="true" />
                Alto Contraste
              </label>
              <Switch.Root
                id="a11y-hc"
                checked={prefs.highContrast}
                onCheckedChange={(checked) => updatePrefs({ highContrast: checked })}
                className="relative h-6 w-11 rounded-full transition-colors"
                style={{
                  backgroundColor: prefs.highContrast
                    ? 'var(--color-primary)'
                    : 'var(--color-surface-hover)',
                }}
              >
                <Switch.Thumb className="block h-5 w-5 translate-x-0.5 rounded-full bg-white shadow-xs transition-transform data-[state=checked]:translate-x-[22px]" />
              </Switch.Root>
            </div>

            {/* Reduced Motion Switch */}
            <div
              className="flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5"
              style={{ borderColor: 'var(--color-border)' }}
            >
              <label htmlFor="a11y-rm" className="flex cursor-pointer items-center gap-2 text-xs font-semibold">
                <Sparkles className="h-4 w-4" style={{ color: 'var(--color-ai)' }} aria-hidden="true" />
                Reduzir animações
              </label>
              <Switch.Root
                id="a11y-rm"
                checked={reducedMotion}
                onCheckedChange={setReducedMotion}
                className="relative h-6 w-11 rounded-full transition-colors"
                style={{
                  backgroundColor: reducedMotion
                    ? 'var(--color-primary)'
                    : 'var(--color-surface-hover)',
                }}
              >
                <Switch.Thumb className="block h-5 w-5 translate-x-0.5 rounded-full bg-white shadow-xs transition-transform data-[state=checked]:translate-x-[22px]" />
              </Switch.Root>
            </div>
          </div>
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Abrir opções de acessibilidade"
        title="Acessibilidade"
        className="flex h-13 w-13 items-center justify-center rounded-full border transition-transform hover:scale-105 active:scale-95"
        style={{
          backgroundColor: 'var(--color-primary)',
          color: 'var(--color-primary-fg)',
          borderColor: 'var(--color-border-strong)',
          boxShadow: 'var(--shadow-lg)',
        }}
      >
        <Accessibility className="h-6 w-6" aria-hidden="true" />
      </button>
    </div>
  );
}
