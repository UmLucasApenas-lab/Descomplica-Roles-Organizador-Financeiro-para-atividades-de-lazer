import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Star, Copy } from 'lucide-react';
import { validatePixKey, type PixKeyType } from '@descomplica/shared';
import { apiFetch, ApiError } from '../../lib/api';
import { useToast } from '../../lib/toast-context';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Badge } from '../../components/ui/Badge';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { AppIcon } from '../../components/ui/AppIcon';

interface PixKeyItem {
  id: string;
  keyType: PixKeyType;
  pixKey: string;
  holderName: string;
  isPrimary: boolean;
}

const KEY_TYPE_LABELS: Record<PixKeyType, string> = {
  cpf: 'CPF (somente números)',
  cnpj: 'CNPJ (somente números)',
  email: 'E-mail',
  phone: 'Telefone (+5511999998888)',
  random: 'Chave aleatória (UUID)',
};

export function PixKeysPage() {
  const qc = useQueryClient();
  const { notify } = useToast();

  const [keyType, setKeyType] = useState<PixKeyType>('email');
  const [pixKey, setPixKey] = useState('');
  const [holderName, setHolderName] = useState('');
  const [isPrimary, setIsPrimary] = useState(true);
  const [formError, setFormError] = useState('');
  const [deleteId, setDeleteId] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['pix-keys'],
    queryFn: () => apiFetch<{ pixKeys: PixKeyItem[] }>('/api/pix-keys'),
  });

  const createMut = useMutation({
    mutationFn: (payload: { keyType: PixKeyType; pixKey: string; holderName: string; isPrimary: boolean }) =>
      apiFetch('/api/pix-keys', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['pix-keys'] });
      setPixKey('');
      setHolderName('');
      setFormError('');
      notify('Chave Pix cadastrada com sucesso!', 'success');
    },
    onError: (err) => {
      setFormError(err instanceof ApiError ? err.message : 'Erro ao cadastrar chave Pix.');
    },
  });

  const primaryMut = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/pix-keys/${id}`, { method: 'PATCH', body: JSON.stringify({ isPrimary: true }) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['pix-keys'] });
      notify('Chave Pix principal atualizada.', 'success');
    },
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/pix-keys/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['pix-keys'] });
      setDeleteId(null);
      notify('Chave Pix removida.', 'info');
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validatePixKey(keyType, pixKey)) {
      setFormError(`Formato inválido para ${KEY_TYPE_LABELS[keyType]}.`);
      return;
    }
    createMut.mutate({ keyType, pixKey, holderName, isPrimary });
  };

  const copyKey = async (value: string) => {
    await navigator.clipboard.writeText(value);
    notify('Chave Pix copiada!', 'success');
  };

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold">Minhas Chaves Pix</h1>
        <p className="mt-1 text-sm" style={{ color: 'var(--color-text-muted)' }}>
          Sua chave principal é usada automaticamente quando você paga despesas do rolê.
        </p>
      </div>

      <Card>
        <h2 className="mb-4 text-lg font-bold">Adicionar nova chave</h2>
        <form onSubmit={handleSubmit} className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="pix-type" className="text-sm font-medium">
              Tipo de chave
            </label>
            <select
              id="pix-type"
              value={keyType}
              onChange={(e) => setKeyType(e.target.value as PixKeyType)}
              className="min-h-[44px] rounded-xl border px-3.5 text-sm"
              style={{
                backgroundColor: 'var(--color-surface)',
                borderColor: 'var(--color-border)',
                color: 'var(--color-text)',
              }}
            >
              {(Object.keys(KEY_TYPE_LABELS) as PixKeyType[]).map((t) => (
                <option key={t} value={t}>
                  {KEY_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>

          <Input
            label="Chave Pix"
            required
            value={pixKey}
            onChange={(e) => setPixKey(e.target.value)}
            placeholder={keyType === 'phone' ? '+5511999998888' : 'Digite sua chave'}
          />

          <Input
            label="Nome do titular"
            required
            value={holderName}
            onChange={(e) => setHolderName(e.target.value)}
            placeholder="Como aparece no banco"
          />

          <label className="flex min-h-[44px] items-center gap-3 self-end text-sm font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={isPrimary}
              onChange={(e) => setIsPrimary(e.target.checked)}
              className="h-5 w-5"
            />
            Definir como chave principal
          </label>

          {formError && (
            <div
              role="alert"
              className="sm:col-span-2 rounded-xl p-3 text-sm font-medium"
              style={{ backgroundColor: 'var(--color-error-bg)', color: 'var(--color-error)' }}
            >
              {formError}
            </div>
          )}

          <div className="sm:col-span-2">
            <Button type="submit" disabled={createMut.isPending}>
              <AppIcon name="plus" size={18} />
              {createMut.isPending ? 'Salvando...' : 'Salvar chave Pix'}
            </Button>
          </div>
        </form>
      </Card>

      <section aria-labelledby="saved-keys-heading" className="flex flex-col gap-3">
        <h2 id="saved-keys-heading" className="text-lg font-bold">
          Chaves cadastradas
        </h2>
        {isLoading ? (
          <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>
            Carregando chaves...
          </p>
        ) : !data?.pixKeys.length ? (
          <Card>
            <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>
              Você ainda não cadastrou nenhuma chave Pix.
            </p>
          </Card>
        ) : (
          data.pixKeys.map((k) => (
            <Card key={k.id} className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold">{k.pixKey}</span>
                  <Badge tone="neutral">{k.keyType.toUpperCase()}</Badge>
                  {k.isPrimary && <Badge tone="positive">Principal</Badge>}
                </div>
                <p className="mt-1 text-xs" style={{ color: 'var(--color-text-muted)' }}>
                  Titular: {k.holderName}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" type="button" onClick={() => copyKey(k.pixKey)}>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  Copiar
                </Button>
                {!k.isPrimary && (
                  <Button variant="secondary" type="button" onClick={() => primaryMut.mutate(k.id)}>
                    <Star className="h-4 w-4" aria-hidden="true" />
                    Tornar principal
                  </Button>
                )}
                <Button
                  variant="danger"
                  type="button"
                  aria-label={`Remover chave ${k.pixKey}`}
                  onClick={() => setDeleteId(k.id)}
                >
                  <AppIcon name="trash" size={16} />
                </Button>
              </div>
            </Card>
          ))
        )}
      </section>

      <ConfirmDialog
        open={Boolean(deleteId)}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title="Remover chave Pix?"
        description="Esta chave não poderá mais ser selecionada em novas despesas."
        confirmLabel="Remover"
        loading={deleteMut.isPending}
        onConfirm={() => deleteId && deleteMut.mutate(deleteId)}
      />
    </div>
  );
}
