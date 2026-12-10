import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { formatCents, type GroupStatus, type SplitType } from '@descomplica/shared';
import { apiFetch, apiFetchBlobUrl, ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { useToast } from '../../lib/toast-context';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { AppIcon } from '../../components/ui/AppIcon';
import { Modal } from '../../components/ui/Modal';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ExpenseFormModal, type EditableExpense } from './ExpenseFormModal';
import { ReceiptScannerModal } from './ReceiptScannerModal';
import type { GroupMemberItem } from '../groups/ParticipantsTab';

interface ExpenseItem extends EditableExpense {
  createdBy: string;
  payers: Array<{ userId: string; userName: string; amountPaidCents: number }>;
  splits: Array<{ userId: string; userName: string; amountOwedCents: number; isCustomFixed: boolean }>;
}

const SPLIT_LABELS: Record<SplitType, string> = {
  equal: 'Igualitário',
  custom_fixed: 'Valor Fixo',
  by_item: 'Por Item',
};

export function ExpensesTab({
  groupId,
  groupStatus,
  isAdmin,
  members,
}: {
  groupId: string;
  groupStatus: GroupStatus;
  isAdmin: boolean;
  members: GroupMemberItem[];
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const { notify } = useToast();
  const [modalOpen, setModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<EditableExpense | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [receiptPreview, setReceiptPreview] = useState<{ url: string; mimeType: string; title: string } | null>(null);

  const openReceipt = async (exp: ExpenseItem) => {
    try {
      const file = await apiFetchBlobUrl(`/api/groups/${groupId}/expenses/${exp.id}/receipt`);
      setReceiptPreview({ ...file, title: exp.title });
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Erro ao abrir nota fiscal.', 'error');
    }
  };

  const { data, isLoading } = useQuery({
    queryKey: ['expenses', groupId],
    queryFn: () => apiFetch<{ expenses: ExpenseItem[] }>(`/api/groups/${groupId}/expenses`),
  });

  const deleteMut = useMutation({
    mutationFn: (expenseId: string) =>
      apiFetch(`/api/groups/${groupId}/expenses/${expenseId}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['expenses', groupId] });
      qc.invalidateQueries({ queryKey: ['group', groupId] });
      setDeleteId(null);
      notify('Despesa removida.', 'info');
    },
    onError: (err) => {
      setDeleteId(null);
      notify(err instanceof ApiError ? err.message : 'Erro ao remover despesa.', 'error');
    },
  });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Despesas e Notas</h2>
          <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
            {groupStatus === 'open'
              ? 'Adicione quantas notas fiscais e despesas quiser antes de iniciar o acerto.'
              : 'Despesas bloqueadas enquanto o rolê está em acerto ou encerrado.'}
          </p>
        </div>
        {groupStatus === 'open' && (
          <div className="grid w-full grid-cols-2 gap-2.5 sm:flex sm:w-auto">
            <Button
              onClick={() => {
                setEditingExpense(null);
                setModalOpen(true);
              }}
              className="w-full sm:w-auto"
            >
              <AppIcon name="plus" size={18} />
              Nova despesa
            </Button>
            <Button variant="ai" type="button" onClick={() => setScannerOpen(true)} className="w-full sm:w-auto">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              Ler Nota (IA)
            </Button>
          </div>
        )}
      </div>

      {isLoading ? (
        <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>
          Carregando despesas...
        </p>
      ) : !data?.expenses.length ? (
        <Card>
          <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>
            Nenhuma despesa lançada neste rolê ainda.
          </p>
        </Card>
      ) : (
        data.expenses.map((exp) => {
          const canDelete = groupStatus === 'open' && (isAdmin || exp.createdBy === user?.id);
          return (
            <Card key={exp.id} className="flex flex-col gap-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-base font-bold">{exp.title}</h3>
                    <Badge tone="neutral">{SPLIT_LABELS[exp.splitType]}</Badge>
                  </div>
                  {exp.establishment && (
                    <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                      {exp.establishment}
                    </p>
                  )}
                  <p className="mt-1 text-xs" style={{ color: 'var(--color-text-muted)' }}>
                    Pago por:{' '}
                    {exp.payers.map((p) => `${p.userName} (${formatCents(p.amountPaidCents)})`).join(', ')}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <span className="tabular-nums-money text-lg font-bold">
                    {formatCents(exp.totalCents)}
                  </span>
                  {canDelete && (
                    <>
                      <Button
                        variant="secondary"
                        type="button"
                        aria-label={`Editar divisão de ${exp.title}`}
                        title="Editar despesa / divisão"
                        onClick={() => {
                          setEditingExpense(exp);
                          setModalOpen(true);
                        }}
                      >
                        <AppIcon name="pencil" size={16} />
                      </Button>
                      <Button
                        variant="danger"
                        type="button"
                        aria-label={`Remover despesa ${exp.title}`}
                        onClick={() => setDeleteId(exp.id)}
                      >
                        <AppIcon name="trash" size={16} />
                      </Button>
                    </>
                  )}
                </div>
              </div>

              <div
                className="rounded-xl border p-3 text-xs"
                style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
              >
                <span className="font-semibold">Divisão:</span>
                <div className="mt-1.5 flex flex-wrap gap-2">
                  {exp.splits.map((s) => (
                    <span
                      key={s.userId}
                      className="tabular-nums-money rounded-lg border px-2 py-1"
                      style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-surface)' }}
                    >
                      {s.userName}: <strong>{formatCents(s.amountOwedCents)}</strong>
                    </span>
                  ))}
                </div>
              </div>

              {exp.receiptImageUrl ? (
                <div className="flex items-center justify-between gap-2 pt-1">
                  <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                    Comprovante anexado para conferência do grupo
                  </span>
                  <Button
                    variant="secondary"
                    type="button"
                    onClick={() => openReceipt(exp)}
                    aria-label={`Ver comprovante de ${exp.title}`}
                  >
                    <AppIcon name="receipt" size={16} />
                    Ver comprovante
                  </Button>
                </div>
              ) : (
                <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                  Despesa anterior sem comprovante anexado.
                </p>
              )}
            </Card>
          );
        })
      )}

      <ExpenseFormModal
        open={modalOpen}
        onOpenChange={(next) => {
          setModalOpen(next);
          if (!next) setEditingExpense(null);
        }}
        groupId={groupId}
        members={members}
        initialExpense={editingExpense}
      />

      <ReceiptScannerModal
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        groupId={groupId}
        members={members}
      />

      <Modal
        open={Boolean(receiptPreview)}
        onOpenChange={(open) => {
          if (!open && receiptPreview) {
            URL.revokeObjectURL(receiptPreview.url);
            setReceiptPreview(null);
          }
        }}
        title={`Nota fiscal — ${receiptPreview?.title ?? ''}`}
      >
        {receiptPreview?.mimeType === 'application/pdf' ? (
          <iframe src={receiptPreview.url} title="Nota fiscal PDF" className="h-[65vh] w-full rounded-xl" />
        ) : (
          receiptPreview && (
            <img
              src={receiptPreview.url}
              alt={`Nota fiscal ${receiptPreview.title}`}
              className="max-h-[70vh] w-full rounded-xl object-contain"
            />
          )
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteId)}
        onOpenChange={(open) => !open && setDeleteId(null)}
        title="Remover despesa?"
        description="Esta ação remove a despesa e recalcula os saldos do rolê."
        confirmLabel="Remover"
        loading={deleteMut.isPending}
        onConfirm={() => deleteId && deleteMut.mutate(deleteId)}
      />
    </div>
  );
}
