import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2, Upload, CheckCircle2 } from 'lucide-react';
import { formatCents, parseCurrencyToCents, type SplitType } from '@descomplica/shared';
import { apiFetch, ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { useToast } from '../../lib/toast-context';
import { Modal } from '../../components/ui/Modal';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import type { GroupMemberItem } from '../groups/ParticipantsTab';

interface ItemDraft {
  name: string;
  priceText: string;
  consumerIds: string[];
}

export interface EditableExpense {
  id: string;
  title: string;
  establishment: string;
  splitType: SplitType;
  subtotalCents: number;
  serviceFeeCents: number;
  discountCents: number;
  totalCents: number;
  receiptImageUrl?: string | null;
  payers: Array<{ userId: string; amountPaidCents: number }>;
  splits: Array<{ userId: string; amountOwedCents: number; isCustomFixed: boolean }>;
  items?: Array<{
    name: string;
    totalCents: number;
    consumers: Array<{ userId: string; shareWeight: number }>;
  }>;
}

function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}

export function ExpenseFormModal({
  open,
  onOpenChange,
  groupId,
  members,
  initialExpense = null,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupId: string;
  members: GroupMemberItem[];
  initialExpense?: EditableExpense | null;
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { notify } = useToast();

  const allIds = useMemo(() => members.map((m) => m.userId), [members]);
  const isEditing = Boolean(initialExpense);

  const [title, setTitle] = useState('');
  const [establishment, setEstablishment] = useState('');
  const [splitType, setSplitType] = useState<SplitType>('equal');
  const [subtotalText, setSubtotalText] = useState('');
  const [serviceFeeText, setServiceFeeText] = useState('0,00');
  const [discountText, setDiscountText] = useState('0,00');
  const [payerUserId, setPayerUserId] = useState(user?.id ?? members[0]?.userId ?? '');
  const [participantIds, setParticipantIds] = useState<string[]>(allIds);
  const [customFixedMap, setCustomFixedMap] = useState<Record<string, string>>({});
  const [items, setItems] = useState<ItemDraft[]>([{ name: '', priceText: '', consumerIds: allIds }]);
  const [receiptFile, setReceiptFile] = useState<File | null>(null);
  const [existingReceiptUrl, setExistingReceiptUrl] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setReceiptFile(null);

    if (initialExpense) {
      setTitle(initialExpense.title);
      setEstablishment(initialExpense.establishment ?? '');
      setSplitType(initialExpense.splitType);
      setSubtotalText(centsToInput(initialExpense.subtotalCents));
      setServiceFeeText(centsToInput(initialExpense.serviceFeeCents));
      setDiscountText(centsToInput(initialExpense.discountCents));
      setPayerUserId(initialExpense.payers[0]?.userId ?? user?.id ?? members[0]?.userId ?? '');
      setParticipantIds(initialExpense.splits.map((s) => s.userId));
      const fixed: Record<string, string> = {};
      for (const s of initialExpense.splits) {
        if (s.isCustomFixed) fixed[s.userId] = centsToInput(s.amountOwedCents);
      }
      setCustomFixedMap(fixed);
      if (initialExpense.items && initialExpense.items.length > 0) {
        setItems(
          initialExpense.items.map((it) => ({
            name: it.name,
            priceText: centsToInput(it.totalCents),
            consumerIds: it.consumers.map((c) => c.userId),
          })),
        );
      } else {
        setItems([{ name: '', priceText: '', consumerIds: allIds }]);
      }
      setExistingReceiptUrl(initialExpense.receiptImageUrl ?? null);
    } else {
      setTitle('');
      setEstablishment('');
      setSplitType('equal');
      setSubtotalText('');
      setServiceFeeText('0,00');
      setDiscountText('0,00');
      setPayerUserId(user?.id ?? members[0]?.userId ?? '');
      setParticipantIds(allIds);
      setCustomFixedMap({});
      setItems([{ name: '', priceText: '', consumerIds: allIds }]);
      setExistingReceiptUrl(null);
    }
  }, [open, initialExpense, allIds, members, user?.id]);

  const subtotalCents =
    splitType === 'by_item'
      ? items.reduce((sum, i) => sum + parseCurrencyToCents(i.priceText), 0)
      : parseCurrencyToCents(subtotalText);
  const serviceFeeCents = parseCurrencyToCents(serviceFeeText);
  const discountCents = parseCurrencyToCents(discountText);
  const totalCents = Math.max(0, subtotalCents + serviceFeeCents - discountCents);

  const saveMut = useMutation({
    mutationFn: async () => {
      let receiptImageUrl = existingReceiptUrl;

      if (receiptFile) {
        const fd = new FormData();
        fd.append('file', receiptFile);
        const uploaded = await apiFetch<{ receiptImageUrl: string }>(
          `/api/groups/${groupId}/receipts/upload`,
          { method: 'POST', body: fd },
        );
        receiptImageUrl = uploaded.receiptImageUrl;
      }

      if (!receiptImageUrl) {
        throw new Error('Anexe a foto ou PDF do comprovante da despesa para garantir o valor.');
      }

      const payload: Record<string, unknown> = {
        title,
        establishment,
        splitType,
        subtotalCents,
        serviceFeeCents,
        discountCents,
        totalCents,
        receiptImageUrl,
        payers: [{ userId: payerUserId || user?.id, amountPaidCents: totalCents }],
      };

      if (splitType === 'equal') {
        payload.participantIds = participantIds;
      } else if (splitType === 'custom_fixed') {
        payload.participantIds = participantIds;
        payload.customFixedSplits = Object.entries(customFixedMap)
          .filter(([, val]) => val.trim() !== '')
          .map(([userId, val]) => ({
            userId,
            amountOwedCents: parseCurrencyToCents(val),
          }));
      } else {
        payload.items = items.map((item) => {
          const cents = parseCurrencyToCents(item.priceText);
          return {
            name: item.name.trim() || 'Item',
            quantity: 1,
            unitPriceCents: cents,
            totalCents: cents,
            consumers: item.consumerIds.map((uid) => ({ userId: uid, shareWeight: 1 })),
          };
        });
      }

      if (isEditing && initialExpense) {
        return apiFetch(`/api/groups/${groupId}/expenses/${initialExpense.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
      }

      return apiFetch(`/api/groups/${groupId}/expenses`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['expenses', groupId] });
      qc.invalidateQueries({ queryKey: ['group', groupId] });
      onOpenChange(false);
      notify(
        isEditing ? 'Despesa e divisão atualizadas com sucesso!' : 'Despesa lançada com sucesso!',
        'success',
      );
    },
    onError: (err) => {
      setError(err instanceof ApiError || err instanceof Error ? err.message : 'Erro ao salvar despesa.');
    },
  });

  const toggleParticipant = (uid: string) => {
    setParticipantIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid],
    );
  };

  const toggleItemConsumer = (idx: number, uid: string) => {
    setItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        const exists = item.consumerIds.includes(uid);
        return {
          ...item,
          consumerIds: exists
            ? item.consumerIds.filter((id) => id !== uid)
            : [...item.consumerIds, uid],
        };
      }),
    );
  };

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={isEditing ? 'Editar despesa e divisão' : 'Nova despesa / nota'}
      description={
        isEditing
          ? 'Atualize valores ou marque novos integrantes que entraram no rolê.'
          : 'Anexe o comprovante da compra, informe quem pagou e como dividir.'
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError('');
          saveMut.mutate();
        }}
        className="flex flex-col gap-4"
      >
        {/* Mandatory Receipt/Proof Upload (visible to all group members) */}
        <div
          className="flex flex-col gap-2 rounded-xl border p-3.5"
          style={{ borderColor: 'var(--color-border-strong)', backgroundColor: 'var(--color-surface-subtle)' }}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wide">
              Comprovante da despesa {!existingReceiptUrl ? '(obrigatório)' : '(anexado)'}
            </span>
            {(receiptFile || existingReceiptUrl) && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold" style={{ color: 'var(--color-positive)' }}>
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                {receiptFile ? receiptFile.name : 'Comprovante salvo'}
              </span>
            )}
          </div>
          <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
            A foto ou PDF da nota ficará visível para todos os integrantes conferirem o valor.
          </p>
          <label
            className="inline-flex min-h-[44px] w-fit cursor-pointer items-center gap-2 rounded-xl border px-3.5 text-xs font-semibold"
            style={{
              backgroundColor: 'var(--color-surface)',
              borderColor: 'var(--color-border-strong)',
              color: 'var(--color-text)',
            }}
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            {receiptFile || existingReceiptUrl ? 'Trocar comprovante' : 'Anexar foto ou PDF'}
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                if (f) setReceiptFile(f);
              }}
              className="sr-only"
            />
          </label>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Título da despesa"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Ex.: Mercado, Açougue, Bar"
          />
          <Input
            label="Estabelecimento (opcional)"
            value={establishment}
            onChange={(e) => setEstablishment(e.target.value)}
            placeholder="Ex.: Supermercado Central"
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="payer-select" className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>
            Quem pagou a conta?
          </label>
          <select
            id="payer-select"
            value={payerUserId}
            onChange={(e) => setPayerUserId(e.target.value)}
            className="min-h-[44px] rounded-xl border px-3 text-sm"
            style={{
              backgroundColor: 'var(--color-surface-subtle)',
              borderColor: 'var(--color-border-strong)',
              color: 'var(--color-text)',
            }}
          >
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name} {m.isCollector ? '(Cobrador)' : ''}
              </option>
            ))}
          </select>
        </div>

        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-semibold">Modo de divisão</legend>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ['equal', 'Igualitário'],
                ['custom_fixed', 'Valor Fixo'],
                ['by_item', 'Por Item'],
              ] as const
            ).map(([mode, label]) => (
              <Button
                key={mode}
                type="button"
                variant={splitType === mode ? 'primary' : 'secondary'}
                onClick={() => setSplitType(mode)}
              >
                {label}
              </Button>
            ))}
          </div>
        </fieldset>

        {splitType !== 'by_item' ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <Input
              label="Subtotal (R$)"
              required
              value={subtotalText}
              onChange={(e) => setSubtotalText(e.target.value)}
              placeholder="120,00"
            />
            <Input
              label="Taxa / 10% (R$)"
              value={serviceFeeText}
              onChange={(e) => setServiceFeeText(e.target.value)}
              placeholder="0,00"
            />
            <Input
              label="Desconto (R$)"
              value={discountText}
              onChange={(e) => setDiscountText(e.target.value)}
              placeholder="0,00"
            />
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold">Itens da nota</span>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setItems((prev) => [...prev, { name: '', priceText: '', consumerIds: allIds }])}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Item
              </Button>
            </div>
            {items.map((item, idx) => (
              <div
                key={idx}
                className="flex flex-col gap-2.5 rounded-xl border p-3"
                style={{ borderColor: 'var(--color-border)' }}
              >
                <div className="grid gap-2 sm:grid-cols-[1fr_130px_auto]">
                  <Input
                    label={`Item ${idx + 1}`}
                    required
                    value={item.name}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, name: e.target.value } : it)),
                      )
                    }
                    placeholder="Ex.: Picanha, Refrigerante"
                  />
                  <Input
                    label="Valor (R$)"
                    required
                    value={item.priceText}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, priceText: e.target.value } : it)),
                      )
                    }
                    placeholder="45,00"
                  />
                  {items.length > 1 && (
                    <Button
                      type="button"
                      variant="danger"
                      className="self-end"
                      aria-label={`Remover item ${idx + 1}`}
                      onClick={() => setItems((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {members.map((m) => {
                    const checked = item.consumerIds.includes(m.userId);
                    return (
                      <label
                        key={m.userId}
                        className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border px-3 text-xs font-semibold"
                        style={{
                          borderColor: checked ? 'var(--color-primary)' : 'var(--color-border)',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleItemConsumer(idx, m.userId)}
                          className="h-4 w-4"
                        />
                        {m.name}
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
            <div className="grid gap-3 sm:grid-cols-2">
              <Input
                label="Taxa de serviço proporcional (R$)"
                value={serviceFeeText}
                onChange={(e) => setServiceFeeText(e.target.value)}
                placeholder="0,00"
              />
              <Input
                label="Desconto proporcional (R$)"
                value={discountText}
                onChange={(e) => setDiscountText(e.target.value)}
                placeholder="0,00"
              />
            </div>
          </div>
        )}

        {splitType !== 'by_item' && (
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold">Quem entra nesta divisão?</span>
            <div className="flex flex-col gap-2">
              {members.map((m) => {
                const checked = participantIds.includes(m.userId);
                return (
                  <div
                    key={m.userId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2"
                    style={{ borderColor: 'var(--color-border)' }}
                  >
                    <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 text-sm font-medium">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleParticipant(m.userId)}
                        className="h-5 w-5"
                      />
                      {m.name}
                    </label>
                    {splitType === 'custom_fixed' && checked && (
                      <input
                        type="text"
                        aria-label={`Valor fixo para ${m.name}`}
                        placeholder="Valor fixo (opcional)"
                        value={customFixedMap[m.userId] ?? ''}
                        onChange={(e) =>
                          setCustomFixedMap((prev) => ({ ...prev, [m.userId]: e.target.value }))
                        }
                        className="min-h-[44px] w-40 rounded-xl border px-3 text-sm"
                        style={{
                          backgroundColor: 'var(--color-bg)',
                          borderColor: 'var(--color-border)',
                          color: 'var(--color-text)',
                        }}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div
          className="flex items-center justify-between rounded-xl border p-3.5"
          style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface-subtle)' }}
        >
          <span className="text-sm font-semibold">Total da despesa</span>
          <span className="tabular-nums-money text-lg font-bold">{formatCents(totalCents)}</span>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-xl p-3 text-sm font-medium"
            style={{ backgroundColor: 'var(--color-error-bg)', color: 'var(--color-error)' }}
          >
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={saveMut.isPending || totalCents <= 0}>
            {saveMut.isPending
              ? 'Salvando...'
              : isEditing
                ? 'Salvar alterações'
                : 'Salvar despesa'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
