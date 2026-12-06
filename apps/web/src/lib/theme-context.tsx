import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { AccessibilityPrefs } from '@descomplica/shared';
import { apiFetch, getAccessToken } from './api';

interface ThemeContextValue {
  prefs: AccessibilityPrefs;
  resolvedTheme: 'light' | 'dark';
  reducedMotion: boolean;
  setPrefs: (next: AccessibilityPrefs) => void;
  updatePrefs: (patch: Partial<AccessibilityPrefs>) => void;
  toggleTheme: () => void;
  setReducedMotion: (enabled: boolean) => void;
}

const DEFAULT_PREFS: AccessibilityPrefs = {
  theme: 'system',
  highContrast: false,
  fontSize: 'normal',
};

const ThemeContext = createContext<ThemeContextValue>({
  prefs: DEFAULT_PREFS,
  resolvedTheme: 'light',
  reducedMotion: false,
  setPrefs: () => {},
  updatePrefs: () => {},
  toggleTheme: () => {},
  setReducedMotion: () => {},
});

function resolveTheme(theme: AccessibilityPrefs['theme']): 'light' | 'dark' {
  if (theme === 'dark' || theme === 'light') return theme;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [prefs, setPrefsState] = useState<AccessibilityPrefs>(() => {
    try {
      const saved = localStorage.getItem('dr-a11y-prefs');
      return saved ? { ...DEFAULT_PREFS, ...JSON.parse(saved) } : DEFAULT_PREFS;
    } catch {
      return DEFAULT_PREFS;
    }
  });

  const [reducedMotion, setReducedMotionState] = useState<boolean>(() => {
    try {
      return localStorage.getItem('dr-reduced-motion') === 'true';
    } catch {
      return false;
    }
  });

  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() =>
    resolveTheme(prefs.theme),
  );

  useEffect(() => {
    try {
      localStorage.setItem('dr-a11y-prefs', JSON.stringify(prefs));
    } catch {
      // ignore storage quota errors
    }

    const nextResolved = resolveTheme(prefs.theme);
    setResolvedTheme(nextResolved);

    const root = document.documentElement;
    root.classList.toggle('dark', nextResolved === 'dark');
    root.classList.toggle('high-contrast', prefs.highContrast);
    root.classList.toggle('font-large', prefs.fontSize === 'large');
  }, [prefs]);

  useEffect(() => {
    try {
      localStorage.setItem('dr-reduced-motion', String(reducedMotion));
    } catch {
      // ignore
    }
    document.documentElement.classList.toggle('reduced-motion', reducedMotion);
  }, [reducedMotion]);

  const persistRemote = useCallback((next: AccessibilityPrefs) => {
    if (!getAccessToken()) return;
    apiFetch('/api/users/me', {
      method: 'PATCH',
      body: JSON.stringify({ accessibilityPrefs: next }),
    }).catch(() => {
      // non-blocking sync
    });
  }, []);

  const setPrefs = useCallback((next: AccessibilityPrefs) => {
    setPrefsState(next);
  }, []);

  const updatePrefs = useCallback(
    (patch: Partial<AccessibilityPrefs>) => {
      setPrefsState((prev) => {
        const next = { ...prev, ...patch };
        persistRemote(next);
        return next;
      });
    },
    [persistRemote],
  );

  const toggleTheme = useCallback(() => {
    const nextTheme = resolvedTheme === 'dark' ? 'light' : 'dark';
    updatePrefs({ theme: nextTheme });
  }, [resolvedTheme, updatePrefs]);

  const setReducedMotion = useCallback((enabled: boolean) => {
    setReducedMotionState(enabled);
  }, []);

  return (
    <ThemeContext.Provider
      value={{
        prefs,
        resolvedTheme,
        reducedMotion,
        setPrefs,
        updatePrefs,
        toggleTheme,
        setReducedMotion,
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useThemePrefs() {
  return useContext(ThemeContext);
}
