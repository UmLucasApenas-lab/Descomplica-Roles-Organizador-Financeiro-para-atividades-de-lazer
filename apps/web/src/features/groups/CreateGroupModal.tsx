import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { apiFetch, ApiError } from '../../lib/api';
import { useToast } from '../../lib/toast-context';
import { Modal } from '../../components/ui/Modal';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';

export function CreateGroupModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { notify } = useToast();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [error, setError] = useState('');

  const createMut = useMutation({
    mutationFn: () =>
      apiFetch<{ group: { id: string } }>('/api/groups', {
        method: 'POST',
        body: JSON.stringify({
          name,
          description,
          ...(eventDate ? { eventDate } : {}),
        }),
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      onOpenChange(false);
      setName('');
      setDescription('');
      setEventDate('');
      notify('Rolê criado com sucesso!', 'success');
      navigate(`/grupos/${res.group.id}`);
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : 'Erro ao criar rolê.');
    },
  });

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Criar novo rolê"
      description="Gere um código único para convidar a galera e lançar despesas."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError('');
          createMut.mutate();
        }}
        className="flex flex-col gap-4"
      >
        <Input
          label="Nome do rolê"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Ex.: Churrasco de Sábado"
        />
        <Input
          label="Descrição (opcional)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Ex.: Casa do João, bebidas e carne"
        />
        <Input
          label="Data do evento (opcional)"
          type="date"
          value={eventDate}
          onChange={(e) => setEventDate(e.target.value)}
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
          <Button type="submit" disabled={createMut.isPending}>
            {createMut.isPending ? 'Criando...' : 'Criar rolê'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
