import React, { useEffect, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { LogOut, KeyRound } from 'lucide-react';
import { apiFetch, ApiError } from '../../lib/api';
import { useAuth, type AuthUser } from '../../lib/auth-context';
import { useToast } from '../../lib/toast-context';
import { Modal } from '../ui/Modal';
import { Input } from '../ui/Input';
import { Button } from '../ui/Button';

export function AccountModal({
  open,
  onOpenChange,
  onLogout,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLogout: () => void;
}) {
  const { user, updateUser } = useAuth();
  const { notify } = useToast();
  const [name, setName] = useState(user?.name ?? '');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [formError, setFormError] = useState('');

  useEffect(() => {
    if (open) {
      setName(user?.name ?? '');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setFormError('');
    }
  }, [open, user]);

  const saveMut = useMutation({
    mutationFn: () => {
      const payload: { name: string; currentPassword?: string; password?: string } = {
        name: name.trim(),
      };
      if (newPassword.trim()) {
        payload.currentPassword = currentPassword;
        payload.password = newPassword;
      }
      return apiFetch<{ user: AuthUser }>('/api/users/me', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: (res) => {
      updateUser(res.user);
      onOpenChange(false);
      notify(
        newPassword.trim() ? 'Conta e senha atualizadas com sucesso!' : 'Nome atualizado com sucesso!',
        'success',
      );
    },
    onError: (err) => {
      const msg = err instanceof ApiError ? err.message : 'Erro ao atualizar conta.';
      setFormError(msg);
      notify(msg, 'error');
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (newPassword.trim()) {
      if (!currentPassword) {
        setFormError('Informe sua senha atual para alterar a senha.');
        return;
      }
      if (newPassword.length < 6) {
        setFormError('A nova senha deve ter pelo menos 6 caracteres.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setFormError('A confirmação da nova senha não confere.');
        return;
      }
    }

    saveMut.mutate();
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Minha conta"
      description={user?.email}
    >
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <Input
          label="Nome de exibição"
          required
          minLength={2}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />

        <div
          className="flex flex-col gap-3 rounded-xl border p-3.5"
          style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface-subtle)' }}
        >
          <div className="flex items-center gap-2">
            <KeyRound className="h-4 w-4" style={{ color: 'var(--color-primary)' }} aria-hidden="true" />
            <span className="text-xs font-bold uppercase tracking-wide">Alterar senha (opcional)</span>
          </div>
          <Input
            label="Senha atual"
            type="password"
            autoComplete="current-password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Digite sua senha atual"
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Nova senha"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Mínimo 6 caracteres"
            />
            <Input
              label="Confirmar nova senha"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Repita a nova senha"
            />
          </div>
        </div>

        {formError && (
          <div
            role="alert"
            className="rounded-xl p-3 text-sm font-medium"
            style={{ backgroundColor: 'var(--color-error-bg)', color: 'var(--color-error)' }}
          >
            {formError}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <Button
            type="button"
            variant="danger"
            onClick={() => {
              onOpenChange(false);
              onLogout();
            }}
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Sair da conta
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={saveMut.isPending}>
              {saveMut.isPending ? 'Salvando...' : 'Salvar'}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}
