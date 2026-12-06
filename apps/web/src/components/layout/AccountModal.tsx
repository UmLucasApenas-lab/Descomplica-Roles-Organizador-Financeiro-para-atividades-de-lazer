import React, { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { LogOut } from 'lucide-react';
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

  const saveMut = useMutation({
    mutationFn: () =>
      apiFetch<{ user: AuthUser }>('/api/users/me', {
        method: 'PATCH',
        body: JSON.stringify({ name }),
      }),
    onSuccess: (res) => {
      updateUser(res.user);
      onOpenChange(false);
      notify('Nome atualizado com sucesso!', 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Erro ao atualizar conta.', 'error');
    },
  });

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Minha conta"
      description={user?.email}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          saveMut.mutate();
        }}
        className="flex flex-col gap-4"
      >
        <Input
          label="Nome de exibição"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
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
