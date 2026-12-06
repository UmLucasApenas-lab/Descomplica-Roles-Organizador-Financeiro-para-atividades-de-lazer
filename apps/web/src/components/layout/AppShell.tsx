import React, { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown } from 'lucide-react';
import { useAuth } from '../../lib/auth-context';
import { apiFetch } from '../../lib/api';
import { ThemeToggleButton } from '../a11y/ThemeToggleButton';
import { AccountModal } from './AccountModal';
import { AppIcon, AppLogo, type AppIconName } from '../ui/AppIcon';

interface SidebarGroup {
  id: string;
  name: string;
  status: 'open' | 'settling' | 'closed';
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [accountOpen, setAccountOpen] = useState(false);

  const { data: dashData } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => apiFetch<{ groups: SidebarGroup[] }>('/api/dashboard'),
    staleTime: 30_000,
  });

  const navItems: Array<{ to: string; label: string; icon: AppIconName }> = [
    { to: '/', label: 'Início', icon: 'home' },
    { to: '/pix', label: 'Chaves Pix', icon: 'wallet' },
  ];

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const initials = (user?.name ?? 'U')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');

  const quickGroups = (dashData?.groups ?? []).slice(0, 6);

  return (
    <div className="min-h-screen lg:flex">
      {/* Desktop Sidebar (>= 1024px) */}
      <aside
        className="hidden lg:flex lg:w-72 lg:shrink-0 lg:flex-col lg:border-r lg:p-5"
        style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}
      >
        <div className="mb-7 flex items-center gap-3">
          <AppLogo size={44} />
          <div>
            <span className="block text-base font-bold tracking-tight leading-tight">
              Descomplica Rolês
            </span>
            <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
              Finanças em grupo
            </span>
          </div>
        </div>

        <nav aria-label="Navegação principal" className="flex flex-col gap-1.5">
          <span
            className="mb-1 px-3 text-[11px] font-bold uppercase tracking-wider"
            style={{ color: 'var(--color-text-muted)' }}
          >
            Menu
          </span>
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className="flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-all"
              style={({ isActive }) =>
                isActive
                  ? {
                      backgroundColor: 'var(--color-primary-soft)',
                      color: 'var(--color-primary)',
                    }
                  : { color: 'var(--color-text-muted)' }
              }
            >
              <AppIcon name={item.icon} size={22} />
              {item.label}
            </NavLink>
          ))}
        </nav>

        {/* Quick access to user's groups */}
        <div className="mt-7 flex flex-1 flex-col gap-1.5 overflow-y-auto">
          <span
            className="mb-1 px-3 text-[11px] font-bold uppercase tracking-wider"
            style={{ color: 'var(--color-text-muted)' }}
          >
            Meus Rolês ({dashData?.groups?.length ?? 0})
          </span>
          {quickGroups.length === 0 ? (
            <p className="px-3 text-xs" style={{ color: 'var(--color-text-muted)' }}>
              Nenhum rolê criado ainda.
            </p>
          ) : (
            quickGroups.map((g) => {
              const dotColor =
                g.status === 'open'
                  ? 'var(--color-primary)'
                  : g.status === 'settling'
                    ? 'var(--color-warning)'
                    : 'var(--color-positive)';
              return (
                <NavLink
                  key={g.id}
                  to={`/grupos/${g.id}`}
                  className="flex min-h-[42px] items-center justify-between gap-2 rounded-xl px-3.5 py-2 text-sm font-medium transition-all"
                  style={({ isActive }) =>
                    isActive
                      ? {
                          backgroundColor: 'var(--color-surface-subtle)',
                          color: 'var(--color-text)',
                          fontWeight: 600,
                        }
                      : { color: 'var(--color-text-muted)' }
                  }
                >
                  <span className="flex min-w-0 items-center gap-2.5">
                    <AppIcon name="users" size={18} />
                    <span className="truncate">{g.name}</span>
                  </span>
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: dotColor }}
                    aria-hidden="true"
                  />
                </NavLink>
              );
            })
          )}
        </div>

        <div
          className="mt-5 rounded-2xl border p-4"
          style={{
            backgroundColor: 'var(--color-surface-subtle)',
            borderColor: 'var(--color-border)',
          }}
        >
          <div className="flex items-center gap-2">
            <AppIcon name="shield" size={18} />
            <p className="text-xs font-bold">Privacidade Garantida</p>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--color-text-muted)' }}>
            Cada pessoa vê apenas o próprio acerto. Zero exposição de quem pagou ou deve.
          </p>
        </div>
      </aside>

      {/* Main Column with Unified Topbar */}
      <div className="flex min-w-0 flex-1 flex-col pb-24 lg:pb-10">
        <header
          className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b px-4 py-3.5 backdrop-blur-md sm:px-6 lg:px-10"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--color-surface) 88%, transparent)',
            borderColor: 'var(--color-border)',
          }}
        >
          {/* Mobile Brand */}
          <div className="flex items-center gap-2.5 lg:hidden">
            <AppLogo size={36} />
            <span className="text-base font-bold tracking-tight">Descomplica</span>
          </div>

          <div className="hidden lg:block">
            <span className="text-sm font-medium" style={{ color: 'var(--color-text-muted)' }}>
              Bem-vindo de volta, <strong style={{ color: 'var(--color-text)' }}>{user?.name}</strong>
            </span>
          </div>

          {/* Top-right Controls: Theme Toggle + User Account Chip */}
          <div className="flex items-center gap-2.5">
            <ThemeToggleButton />
            <button
              type="button"
              onClick={() => setAccountOpen(true)}
              aria-label="Abrir configurações da conta"
              className="inline-flex h-11 items-center gap-2 rounded-full border pl-1.5 pr-3.5 text-xs font-semibold transition-all hover:opacity-90"
              style={{
                backgroundColor: 'var(--color-surface-subtle)',
                borderColor: 'var(--color-border-strong)',
                color: 'var(--color-text)',
              }}
            >
              <span
                className="flex h-8 w-8 items-center justify-center rounded-full text-xs font-bold"
                style={{
                  backgroundColor: 'var(--color-primary)',
                  color: 'var(--color-primary-fg)',
                }}
              >
                {initials}
              </span>
              <span className="hidden max-w-[140px] truncate sm:inline">{user?.name}</span>
              <ChevronDown className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
            </button>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6 lg:px-10">{children}</main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Navegação inferior"
        className="fixed bottom-0 left-0 right-0 z-30 flex items-center justify-around border-t py-1.5 backdrop-blur-md lg:hidden"
        style={{
          backgroundColor: 'color-mix(in srgb, var(--color-surface) 92%, transparent)',
          borderColor: 'var(--color-border)',
        }}
      >
        {navItems.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.to === '/'}
            className="flex min-h-[48px] min-w-[84px] flex-col items-center justify-center gap-0.5 rounded-xl px-4 py-1 text-xs font-semibold"
            style={({ isActive }) => ({
              color: isActive ? 'var(--color-primary)' : 'var(--color-text-muted)',
              backgroundColor: isActive ? 'var(--color-primary-soft)' : 'transparent',
            })}
          >
            <AppIcon name={item.icon} size={22} />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>

      <AccountModal open={accountOpen} onOpenChange={setAccountOpen} onLogout={handleLogout} />
    </div>
  );
}
