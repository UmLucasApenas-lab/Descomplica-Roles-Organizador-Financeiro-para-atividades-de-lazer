import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  XCircle,
  Clock,
  Sparkles,
} from 'lucide-react';
import { formatCents, type GroupStatus, type SettlementStatus } from '@descomplica/shared';
import { apiFetch, apiFetchBlobUrl, ApiError } from '../../lib/api';
import { useToast } from '../../lib/toast-context';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { MoneyValue } from '../../components/ui/MoneyValue';
import { AppIcon } from '../../components/ui/AppIcon';
import { Modal } from '../../components/ui/Modal';
import { Input } from '../../components/ui/Input';
import { PixQrModal } from './PixQrModal';

interface AiExtractedProof {
  amountCents?: number;
  receiverName?: string;
  pixE2eId?: string | null;
  confidenceScore?: number;
}

interface SettlementItem {
  id: string;
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  amountCents: number;
  status: SettlementStatus;
  validatedBy: 'ai' | 'collector' | null;
  hasProof: boolean;
  aiConfidenceScore: number | null;
  aiExtractedJson: AiExtractedProof | null;
  rejectionReason: string | null;
  pixKey: { pixKey: string; holderName: string; keyType: string } | null;
  brCode: string | null;
}

interface SettlementsResponse {
  groupStatus: GroupStatus;
  myDebts: SettlementItem[];
  myReceivables: SettlementItem[];
  closedSummary: { message: string } | null;
}

interface UploadProofResponse {
  settlement: { status: SettlementStatus; validatedBy: 'ai' | 'collector' | null };
  groupStatus: GroupStatus;
  aiMode: 'gemini' | 'demo';
  aiDecision: {
    autoApproved: boolean;
    confidenceScore: number;
    reasons: string[];
  };
}

const SETTLEMENT_BADGE: Record<
  SettlementStatus,
  { label: string; tone: 'debt' | 'warning' | 'positive' | 'error' }
> = {
  pending: { label: 'Pendente', tone: 'debt' },
  ai_validating: { label: 'Validando via IA', tone: 'warning' },
  awaiting_collector_review: { label: 'Aguardando confirmação', tone: 'warning' },
  confirmed: { label: 'Confirmado', tone: 'positive' },
  rejected: { label: 'Rejeitado', tone: 'error' },
};

export function SettlementsTab({ groupId, groupStatus }: { groupId: string; groupStatus: GroupStatus }) {
  const qc = useQueryClient();
  const { notify } = useToast();
  const [qrItem, setQrItem] = useState<SettlementItem | null>(null);
  const [rejectTarget, setRejectTarget] = useState<SettlementItem | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [proofPreview, setProofPreview] = useState<{ url: string; mimeType: string; label: string } | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['settlements', groupId],
    queryFn: () => apiFetch<SettlementsResponse>(`/api/groups/${groupId}/settlements`),
    enabled: groupStatus !== 'open',
  });

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ['settlements', groupId] });
    qc.invalidateQueries({ queryKey: ['group', groupId] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const markPaidMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/settlements/${id}/mark-paid`, { method: 'POST' }),
    onSuccess: () => {
      invalidateAll();
      notify('Pagamento informado! Aguardando confirmação do cobrador.', 'success');
    },
    onError: (err) => notify(err instanceof ApiError ? err.message : 'Erro ao informar pagamento.', 'error'),
  });

  const uploadProofMut = useMutation({
    mutationFn: async ({ id, file }: { id: string; file: File }) => {
      setUploadingId(id);
      const fd = new FormData();
      fd.append('file', file);
      return apiFetch<UploadProofResponse>(`/api/settlements/${id}/proof`, {
        method: 'POST',
        body: fd,
      });
    },
    onSuccess: (res) => {
      setUploadingId(null);
      invalidateAll();
      if (res.aiDecision.autoApproved) {
        if (res.groupStatus === 'closed') {
          notify('Comprovante validado pela IA e 100% quitado! Rolê encerrado!', 'success');
        } else {
          notify('Comprovante validado e confirmado automaticamente pela IA!', 'success');
        }
      } else {
        notify(
          `Comprovante enviado para revisão manual do cobrador (${res.aiDecision.reasons.join('; ')}).`,
          'warning',
        );
      }
    },
    onError: (err) => {
      setUploadingId(null);
      notify(err instanceof ApiError ? err.message : 'Erro ao validar comprovante.', 'error');
    },
  });

  const cancelPaidMut = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/settlements/${id}/mark-paid`, { method: 'DELETE' }),
    onSuccess: () => {
      invalidateAll();
      notify('Envio de pagamento cancelado.', 'info');
    },
  });

  const confirmMut = useMutation({
    mutationFn: (id: string) =>
      apiFetch<{ groupStatus: GroupStatus }>(`/api/settlements/${id}/confirm`, { method: 'POST' }),
    onSuccess: (res) => {
      invalidateAll();
      if (res.groupStatus === 'closed') {
        notify('100% quitado! O rolê foi encerrado automaticamente.', 'success');
      } else {
        notify('Recebimento confirmado!', 'success');
      }
    },
    onError: (err) => notify(err instanceof ApiError ? err.message : 'Erro ao confirmar.', 'error'),
  });

  const rejectMut = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      apiFetch(`/api/settlements/${id}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }),
    onSuccess: () => {
      invalidateAll();
      setRejectTarget(null);
      setRejectReason('');
      notify('Pagamento rejeitado com justificativa.', 'warning');
    },
    onError: (err) => notify(err instanceof ApiError ? err.message : 'Erro ao rejeitar.', 'error'),
  });

  const openProof = async (item: SettlementItem) => {
    try {
      const file = await apiFetchBlobUrl(`/api/settlements/${item.id}/proof`);
      setProofPreview({ ...file, label: `${item.fromUserName} → ${item.toUserName}` });
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Não foi possível abrir o comprovante.', 'error');
    }
  };

  if (groupStatus === 'open') {
    return (
      <Card>
        <h2 className="text-base font-bold">Rolê ainda aberto para despesas</h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--color-text-muted)' }}>
          Quando todas as notas forem lançadas, um administrador pode clicar em{' '}
          <strong>Iniciar Acerto</strong> no topo da página para calcular quem paga para quem.
        </p>
      </Card>
    );
  }

  if (isLoading) {
    return (
      <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>
        Carregando seus acertos privados...
      </p>
    );
  }

  const copyPix = async (key: string) => {
    await navigator.clipboard.writeText(key);
    notify('Chave Pix copiada!', 'success');
  };

  return (
    <div className="flex flex-col gap-6">
      <div
        className="flex items-center gap-2.5 rounded-xl border p-3 text-xs"
        style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
      >
        <AppIcon name="shield" size={20} />
        <span>
          <strong>Privacidade & Antifraude ativos:</strong> você visualiza apenas suas próprias
          obrigações e recebíveis. Comprovantes são verificados por hash SHA-256 e E2E ID único.
        </span>
      </div>

      {data?.closedSummary && (
        <Card
          style={{
            backgroundColor: 'var(--color-positive-bg)',
            borderColor: 'var(--color-positive)',
          }}
        >
          <div className="flex items-center gap-2.5">
            <AppIcon name="trophy" size={28} />
            <div>
              <h2 className="text-base font-bold" style={{ color: 'var(--color-positive)' }}>
                Rolê Encerrado!
              </h2>
              <p className="text-sm">{data.closedSummary.message}</p>
            </div>
          </div>
        </Card>
      )}

      {/* Debtor View */}
      <section aria-labelledby="my-debts-heading" className="flex flex-col gap-3">
        <h2 id="my-debts-heading" className="text-lg font-bold">
          Meus pagamentos
        </h2>
        {!data?.myDebts.length ? (
          <Card>
            <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>
              Você não tem nenhum valor a pagar neste rolê.
            </p>
          </Card>
        ) : (
          data.myDebts.map((debt) => {
            const badge = SETTLEMENT_BADGE[debt.status];
            const isUploading = uploadingId === debt.id;
            return (
              <Card key={debt.id} className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold">Pagar para {debt.toUserName}</p>
                    {debt.pixKey ? (
                      <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                        Chave Pix ({debt.pixKey.keyType.toUpperCase()}): <strong>{debt.pixKey.pixKey}</strong>
                      </p>
                    ) : (
                      <p className="text-xs" style={{ color: 'var(--color-warning)' }}>
                        Cobrador ainda não cadastrou chave Pix.
                      </p>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <MoneyValue amountCents={debt.amountCents} variant="pay" />
                    <Badge tone={badge.tone}>{badge.label}</Badge>
                    {debt.validatedBy === 'ai' && (
                      <Badge tone="ai">
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        Validado por IA
                      </Badge>
                    )}
                  </div>
                </div>

                {debt.status === 'rejected' && debt.rejectionReason && (
                  <div
                    role="alert"
                    className="rounded-xl p-3 text-xs font-medium"
                    style={{ backgroundColor: 'var(--color-error-bg)', color: 'var(--color-error)' }}
                  >
                    Motivo da rejeição: {debt.rejectionReason}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {debt.pixKey && (
                    <Button variant="secondary" onClick={() => copyPix(debt.pixKey!.pixKey)}>
                      <Copy className="h-4 w-4" aria-hidden="true" />
                      Copiar Chave Pix
                    </Button>
                  )}
                  {debt.brCode && debt.pixKey && (
                    <Button variant="secondary" onClick={() => setQrItem(debt)}>
                      <AppIcon name="qr" size={18} />
                      QR Code / Copia e Cola
                    </Button>
                  )}
                  {(debt.status === 'pending' || debt.status === 'rejected') && (
                    <>
                      <label
                        className="inline-flex min-h-[44px] cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition-all hover:brightness-105"
                        style={{ backgroundColor: 'var(--color-ai)' }}
                      >
                        <Sparkles className="h-4 w-4" aria-hidden="true" />
                        {isUploading ? 'Validando comprovante...' : 'Enviar comprovante (IA)'}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,application/pdf"
                          disabled={isUploading}
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) uploadProofMut.mutate({ id: debt.id, file: f });
                            e.target.value = '';
                          }}
                          className="sr-only"
                        />
                      </label>
                      <Button variant="secondary" onClick={() => markPaidMut.mutate(debt.id)} disabled={markPaidMut.isPending}>
                        <AppIcon name="check" size={18} />
                        Avisar sem comprovante
                      </Button>
                    </>
                  )}
                  {debt.hasProof && (
                    <Button variant="secondary" onClick={() => openProof(debt)}>
                      <AppIcon name="eye" size={18} />
                      Ver meu comprovante
                    </Button>
                  )}
                  {debt.status === 'awaiting_collector_review' && (
                    <Button
                      variant="secondary"
                      onClick={() => cancelPaidMut.mutate(debt.id)}
                      disabled={cancelPaidMut.isPending}
                    >
                      <Clock className="h-4 w-4" aria-hidden="true" />
                      Cancelar envio
                    </Button>
                  )}
                </div>
              </Card>
            );
          })
        )}
      </section>

      {/* Collector View */}
      {(data?.myReceivables.length ?? 0) > 0 && (
        <section aria-labelledby="my-receivables-heading" className="flex flex-col gap-3">
          <h2 id="my-receivables-heading" className="text-lg font-bold">
            Meus recebíveis (Visão do Cobrador)
          </h2>
          {data!.myReceivables.map((rec) => {
            const badge = SETTLEMENT_BADGE[rec.status];
            return (
              <Card key={rec.id} className="flex flex-col gap-3">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold">{rec.fromUserName}</span>
                      <Badge tone={badge.tone}>{badge.label}</Badge>
                      {rec.validatedBy === 'ai' && (
                        <Badge tone="ai">
                          <Sparkles className="h-3 w-3" aria-hidden="true" />
                          Confirmado pela IA
                        </Badge>
                      )}
                    </div>
                    <div className="mt-1">
                      <MoneyValue amountCents={rec.amountCents} variant="receive" size="sm" />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {rec.hasProof && (
                      <Button variant="secondary" onClick={() => openProof(rec)}>
                        <AppIcon name="eye" size={18} />
                        Ver comprovante
                      </Button>
                    )}
                    {rec.status !== 'confirmed' && (
                      <>
                        <Button onClick={() => confirmMut.mutate(rec.id)} disabled={confirmMut.isPending}>
                          <AppIcon name="check" size={18} />
                          Confirmar
                        </Button>
                        <Button variant="danger" onClick={() => setRejectTarget(rec)}>
                          <XCircle className="h-4 w-4" aria-hidden="true" />
                          Rejeitar
                        </Button>
                      </>
                    )}
                  </div>
                </div>

                {rec.aiExtractedJson && (
                  <div
                    className="rounded-xl border p-3 text-xs"
                    style={{
                      borderColor: 'var(--color-border)',
                      backgroundColor: 'var(--color-surface-subtle)',
                    }}
                  >
                    <span className="font-bold">Resumo extraído pela IA:</span>{' '}
                    Valor lido:{' '}
                    <strong className="tabular-nums-money">
                      {rec.aiExtractedJson.amountCents !== undefined
                        ? formatCents(rec.aiExtractedJson.amountCents)
                        : '—'}
                    </strong>{' '}
                    • Confiança:{' '}
                    <strong>
                      {rec.aiConfidenceScore !== null ? `${Math.round(rec.aiConfidenceScore * 100)}%` : '—'}
                    </strong>
                    {rec.aiExtractedJson.pixE2eId && (
                      <> • E2E: <code>{rec.aiExtractedJson.pixE2eId}</code></>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </section>
      )}

      {qrItem && qrItem.brCode && qrItem.pixKey && (
        <PixQrModal
          open={Boolean(qrItem)}
          onOpenChange={(open) => !open && setQrItem(null)}
          receiverName={qrItem.toUserName}
          pixKey={qrItem.pixKey.pixKey}
          brCode={qrItem.brCode}
          amountCents={qrItem.amountCents}
        />
      )}

      <Modal
        open={Boolean(proofPreview)}
        onOpenChange={(open) => {
          if (!open && proofPreview) {
            URL.revokeObjectURL(proofPreview.url);
            setProofPreview(null);
          }
        }}
        title={`Comprovante Pix — ${proofPreview?.label ?? ''}`}
      >
        {proofPreview?.mimeType === 'application/pdf' ? (
          <iframe src={proofPreview.url} title="Comprovante Pix PDF" className="h-[65vh] w-full rounded-xl" />
        ) : (
          proofPreview && (
            <img
              src={proofPreview.url}
              alt={`Comprovante Pix ${proofPreview.label}`}
              className="max-h-[70vh] w-full rounded-xl object-contain"
            />
          )
        )}
      </Modal>

      <Modal
        open={Boolean(rejectTarget)}
        onOpenChange={(open) => !open && setRejectTarget(null)}
        title="Rejeitar pagamento"
        description={`Informe para ${rejectTarget?.fromUserName ?? ''} o motivo da rejeição.`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (rejectTarget) rejectMut.mutate({ id: rejectTarget.id, reason: rejectReason });
          }}
          className="flex flex-col gap-4"
        >
          <Input
            label="Motivo"
            required
            minLength={3}
            value={rejectReason}
            onChange={(e) => setRejectReason(e.target.value)}
            placeholder="Ex.: Valor incorreto ou transferência ainda não recebida"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setRejectTarget(null)}>
              Cancelar
            </Button>
            <Button type="submit" variant="danger" disabled={rejectMut.isPending}>
              Rejeitar pagamento
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
