import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { AccessibilityPrefs } from '@descomplica/shared';
import { apiFetch, setAccessToken } from './api';
import { useThemePrefs } from './theme-context';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  accessibilityPrefs: AccessibilityPrefs;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  updateUser: (user: AuthUser) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const { setPrefs } = useThemePrefs();

  const applyUser = useCallback(
    (u: AuthUser | null) => {
      setUser(u);
      if (u?.accessibilityPrefs) {
        setPrefs(u.accessibilityPrefs);
      }
    },
    [setPrefs],
  );

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch<{ user: AuthUser; accessToken: string }>('/api/auth/refresh', {
          method: 'POST',
          skipAuthRefresh: true,
        });
        if (!active) return;
        setAccessToken(res.accessToken);
        applyUser(res.user);
      } catch {
        setAccessToken(null);
        applyUser(null);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [applyUser]);

  const login = async (email: string, password: string) => {
    const res = await apiFetch<{ user: AuthUser; accessToken: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
      skipAuthRefresh: true,
    });
    setAccessToken(res.accessToken);
    applyUser(res.user);
  };

  const register = async (name: string, email: string, password: string) => {
    const res = await apiFetch<{ user: AuthUser; accessToken: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({ name, email, password }),
      skipAuthRefresh: true,
    });
    setAccessToken(res.accessToken);
    applyUser(res.user);
  };

  const logout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST', skipAuthRefresh: true });
    } finally {
      setAccessToken(null);
      applyUser(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, register, logout, updateUser: applyUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
