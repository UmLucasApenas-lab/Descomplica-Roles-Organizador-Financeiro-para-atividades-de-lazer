import React, { useMemo, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Camera, Upload, Sparkles, AlertTriangle, Plus, Trash2, CheckCircle2 } from 'lucide-react';
import { formatCents, parseCurrencyToCents } from '@descomplica/shared';
import { apiFetch, ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { useToast } from '../../lib/toast-context';
import { Modal } from '../../components/ui/Modal';
import { Input } from '../../components/ui/Input';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import type { GroupMemberItem } from '../groups/ParticipantsTab';

interface ScannedItem {
  name: string;
  quantity: number;
  priceText: string;
  lowConfidence: boolean;
  consumerIds: string[];
}

interface ScanResponse {
  receiptImageUrl: string;
  aiMode: 'gemini' | 'demo';
  warnings: string[];
  extracted: {
    establishment: string;
    items: Array<{
      name: string;
      quantity: number;
      unitPriceCents: number;
      totalCents: number;
      lowConfidence?: boolean;
    }>;
    subtotalCents: number;
    serviceFeeCents: number;
    discountCents: number;
    totalCents: number;
  };
}

function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2).replace('.', ',');
}

export function ReceiptScannerModal({
  open,
  onOpenChange,
  groupId,
  members,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groupId: string;
  members: GroupMemberItem[];
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { notify } = useToast();

  const allIds = useMemo(() => members.map((m) => m.userId), [members]);

  const [step, setStep] = useState<1 | 2>(1);
  const [liveStatus, setLiveStatus] = useState('');
  const [error, setError] = useState('');
  const [scanMeta, setScanMeta] = useState<{
    receiptImageUrl: string;
    aiMode: 'gemini' | 'demo';
    warnings: string[];
    raw: unknown;
  } | null>(null);

  const [establishment, setEstablishment] = useState('');
  const [payerUserId, setPayerUserId] = useState(user?.id ?? members[0]?.userId ?? '');
  const [serviceFeeText, setServiceFeeText] = useState('0,00');
  const [discountText, setDiscountText] = useState('0,00');
  const [items, setItems] = useState<ScannedItem[]>([]);

  const subtotalCents = items.reduce((s, i) => s + parseCurrencyToCents(i.priceText), 0);
  const serviceFeeCents = parseCurrencyToCents(serviceFeeText);
  const discountCents = parseCurrencyToCents(discountText);
  const totalCents = Math.max(0, subtotalCents + serviceFeeCents - discountCents);

  const scanMut = useMutation({
    mutationFn: async (file: File) => {
      setLiveStatus('Enviando nota fiscal para leitura com inteligência artificial...');
      const fd = new FormData();
      fd.append('file', file);
      return apiFetch<ScanResponse>(`/api/groups/${groupId}/receipts/scan`, {
        method: 'POST',
        body: fd,
      });
    },
    onSuccess: (res) => {
      setError('');
      setScanMeta({
        receiptImageUrl: res.receiptImageUrl,
        aiMode: res.aiMode,
        warnings: res.warnings,
        raw: res.extracted,
      });
      setEstablishment(res.extracted.establishment || 'Nota Fiscal');
      setServiceFeeText(centsToInput(res.extracted.serviceFeeCents));
      setDiscountText(centsToInput(res.extracted.discountCents));
      setItems(
        res.extracted.items.map((it) => ({
          name: it.name,
          quantity: it.quantity,
          priceText: centsToInput(it.totalCents),
          lowConfidence: Boolean(it.lowConfidence),
          consumerIds: allIds,
        })),
      );
      setStep(2);
      setLiveStatus(
        `Leitura concluída! ${res.extracted.items.length} itens extraídos. Revise e confirme quem consumiu cada item.`,
      );
    },
    onError: (err) => {
      const msg = err instanceof ApiError ? err.message : 'Erro ao processar a nota fiscal.';
      setError(msg);
      setLiveStatus(msg);
    },
  });

  const saveMut = useMutation({
    mutationFn: () =>
      apiFetch(`/api/groups/${groupId}/expenses`, {
        method: 'POST',
        body: JSON.stringify({
          title: establishment.trim() || 'Nota Fiscal',
          establishment: establishment.trim(),
          splitType: 'by_item',
          subtotalCents,
          serviceFeeCents,
          discountCents,
          totalCents,
          receiptImageUrl: scanMeta?.receiptImageUrl ?? null,
          aiRawJson: scanMeta?.raw ?? null,
          payers: [{ userId: payerUserId || user?.id, amountPaidCents: totalCents }],
          items: items.map((it) => {
            const cents = parseCurrencyToCents(it.priceText);
            return {
              name: it.name.trim() || 'Item',
              quantity: it.quantity || 1,
              unitPriceCents: cents,
              totalCents: cents,
              consumers: it.consumerIds.map((uid) => ({ userId: uid, shareWeight: 1 })),
            };
          }),
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['expenses', groupId] });
      qc.invalidateQueries({ queryKey: ['group', groupId] });
      onOpenChange(false);
      setStep(1);
      setScanMeta(null);
      notify('Nota fiscal revisada e lançada com sucesso!', 'success');
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : 'Erro ao salvar despesa.');
    },
  });

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    scanMut.mutate(file);
  };

  const toggleConsumer = (idx: number, uid: string) => {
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
      onOpenChange={(next) => {
        if (!next) {
          setStep(1);
          setError('');
        }
        onOpenChange(next);
      }}
      title={step === 1 ? '1. Enviar Nota Fiscal (IA)' : '2. Revisar Itens Extraídos'}
      description={
        step === 1
          ? 'Tire uma foto do cupom fiscal ou selecione uma imagem/PDF para extração automática.'
          : 'Corrija valores se necessário e marque quem consumiu cada item antes de salvar.'
      }
    >
      <div role="status" aria-live="polite" className="sr-only">
        {liveStatus}
      </div>

      {step === 1 ? (
        <div className="flex flex-col gap-4">
          <div
            className="flex flex-col items-center justify-center gap-3 rounded-2xl border-2 border-dashed p-8 text-center"
            style={{
              borderColor: 'color-mix(in srgb, var(--color-ai) 50%, transparent)',
              backgroundColor: 'var(--color-ai-soft)',
            }}
          >
            <div
              className="flex h-14 w-14 items-center justify-center rounded-2xl"
              style={{ backgroundColor: 'var(--color-ai)', color: '#ffffff' }}
            >
              <Sparkles className="h-7 w-7" aria-hidden="true" />
            </div>
            <div>
              <p className="text-base font-bold">Leitura Inteligente de Cupom Fiscal</p>
              <p className="mt-1 text-xs" style={{ color: 'var(--color-text-muted)' }}>
                Aceita foto da câmera, JPG, PNG, WEBP ou PDF (até 10 MB).
              </p>
            </div>

            {scanMut.isPending ? (
              <p className="mt-2 text-sm font-semibold" style={{ color: 'var(--color-ai)' }}>
                Lendo itens da nota com IA... aguarde alguns segundos.
              </p>
            ) : (
              <div className="mt-2 flex flex-wrap justify-center gap-2.5">
                <label className="inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-xl px-4 text-sm font-semibold text-white" style={{ backgroundColor: 'var(--color-ai)' }}>
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  Tirar foto / Câmera
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    onChange={handleFileChange}
                    className="sr-only"
                  />
                </label>
                <label
                  className="inline-flex min-h-[48px] cursor-pointer items-center gap-2 rounded-xl border px-4 text-sm font-semibold"
                  style={{
                    backgroundColor: 'var(--color-surface)',
                    borderColor: 'var(--color-border-strong)',
                    color: 'var(--color-text)',
                  }}
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  Escolher arquivo / PDF
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={handleFileChange}
                    className="sr-only"
                  />
                </label>
              </div>
            )}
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
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setError('');
            saveMut.mutate();
          }}
          className="flex flex-col gap-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="ai">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {scanMeta?.aiMode === 'gemini' ? 'Extraído via Gemini Flash' : 'Modo Demonstração IA'}
            </Badge>
            {scanMeta?.aiMode === 'demo' && (
              <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                Configure GEMINI_API_KEY no .env para OCR real.
              </span>
            )}
          </div>

          {scanMeta?.warnings && scanMeta.warnings.length > 0 && (
            <div
              className="flex flex-col gap-1 rounded-xl border p-3 text-xs"
              style={{
                backgroundColor: 'var(--color-warning-bg)',
                borderColor: 'var(--color-warning)',
                color: 'var(--color-warning)',
              }}
            >
              {scanMeta.warnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-2 font-medium">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Estabelecimento / Título"
              required
              value={establishment}
              onChange={(e) => setEstablishment(e.target.value)}
            />
            <div className="flex flex-col gap-1.5">
              <label htmlFor="scan-payer" className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>
                Quem pagou a nota?
              </label>
              <select
                id="scan-payer"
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
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-bold">Itens da nota ({items.length})</span>
              <Button
                type="button"
                variant="secondary"
                onClick={() =>
                  setItems((prev) => [
                    ...prev,
                    { name: '', quantity: 1, priceText: '0,00', lowConfidence: false, consumerIds: allIds },
                  ])
                }
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                Adicionar item
              </Button>
            </div>

            {items.map((item, idx) => (
              <div
                key={idx}
                className="flex flex-col gap-2.5 rounded-xl border p-3"
                style={{
                  borderColor: item.lowConfidence ? 'var(--color-warning)' : 'var(--color-border)',
                  backgroundColor: item.lowConfidence
                    ? 'var(--color-warning-bg)'
                    : 'var(--color-surface-subtle)',
                }}
              >
                {item.lowConfidence && (
                  <span className="inline-flex items-center gap-1 text-xs font-bold" style={{ color: 'var(--color-warning)' }}>
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                    Baixa confiança na leitura — confira este item
                  </span>
                )}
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
                  />
                  <Input
                    label="Total (R$)"
                    required
                    value={item.priceText}
                    onChange={(e) =>
                      setItems((prev) =>
                        prev.map((it, i) => (i === idx ? { ...it, priceText: e.target.value } : it)),
                      )
                    }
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
                          backgroundColor: 'var(--color-surface)',
                          borderColor: checked ? 'var(--color-primary)' : 'var(--color-border)',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleConsumer(idx, m.userId)}
                          className="h-4 w-4"
                        />
                        {m.name}
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Taxa de serviço (R$)"
              value={serviceFeeText}
              onChange={(e) => setServiceFeeText(e.target.value)}
            />
            <Input
              label="Desconto (R$)"
              value={discountText}
              onChange={(e) => setDiscountText(e.target.value)}
            />
          </div>

          <div
            className="flex items-center justify-between rounded-xl border p-3.5"
            style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface-subtle)' }}
          >
            <span className="text-sm font-semibold">Total revisado</span>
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

          <div className="flex justify-between gap-2">
            <Button type="button" variant="secondary" onClick={() => setStep(1)}>
              Voltar
            </Button>
            <Button type="submit" disabled={saveMut.isPending || totalCents <= 0}>
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              {saveMut.isPending ? 'Salvando...' : 'Confirmar e salvar despesa'}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}
