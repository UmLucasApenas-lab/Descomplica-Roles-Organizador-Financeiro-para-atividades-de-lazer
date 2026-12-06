import React, { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch, ApiError } from '../../lib/api';
import { useToast } from '../../lib/toast-context';
import { Modal } from '../../components/ui/Modal';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';

export interface EditableGroup {
  id: string;
  name: string;
  description: string;
  eventDate: string | null;
}

export function EditGroupModal({
  group,
  open,
  onOpenChange,
}: {
  group: EditableGroup | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const qc = useQueryClient();
  const { notify } = useToast();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (group) {
      setName(group.name);
      setDescription(group.description ?? '');
      setEventDate(group.eventDate ?? '');
      setError('');
    }
  }, [group]);

  const updateMut = useMutation({
    mutationFn: () =>
      apiFetch(`/api/groups/${group!.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name,
          description,
          eventDate: eventDate || null,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      if (group) qc.invalidateQueries({ queryKey: ['group', group.id] });
      onOpenChange(false);
      notify('Rolê atualizado com sucesso!', 'success');
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : 'Erro ao atualizar rolê.');
    },
  });

  if (!group) return null;

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="Editar rolê"
      description="Atualize o nome, descrição ou data deste rolê."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError('');
          updateMut.mutate();
        }}
        className="flex flex-col gap-4"
      >
        <Input
          label="Nome do rolê"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Input
          label="Descrição (opcional)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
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
          <Button type="submit" disabled={updateMut.isPending}>
            {updateMut.isPending ? 'Salvando...' : 'Salvar alterações'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
