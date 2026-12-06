import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { apiFetch, ApiError } from '../../lib/api';
import { useToast } from '../../lib/toast-context';
import { Modal } from '../../components/ui/Modal';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';

export function JoinGroupModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { notify } = useToast();

  const [inviteCode, setInviteCode] = useState('');
  const [error, setError] = useState('');

  const joinMut = useMutation({
    mutationFn: () =>
      apiFetch<{ group: { id: string; name: string } }>('/api/groups/join', {
        method: 'POST',
        body: JSON.stringify({ inviteCode: inviteCode.trim().toUpperCase() }),
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      onOpenChange(false);
      setInviteCode('');
      notify(`Você entrou em ${res.group.name}!`, 'success');
      navigate(`/grupos/${res.group.id}`);
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : 'Não foi possível entrar no rolê.');
    },
  });

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Entrar em um rolê"
      description="Digite o código compartilhado pelo organizador (ex.: CHURRAS-84K2)."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError('');
          joinMut.mutate();
        }}
        className="flex flex-col gap-4"
      >
        <Input
          label="Código de acesso"
          required
          value={inviteCode}
          onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
          placeholder="CHURRAS-84K2"
        />
        {error && (
          <p role="alert" className="text-sm font-medium" style={{ color: 'var(--color-error)' }}>
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={joinMut.isPending}>
            {joinMut.isPending ? 'Entrando...' : 'Entrar no rolê'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
