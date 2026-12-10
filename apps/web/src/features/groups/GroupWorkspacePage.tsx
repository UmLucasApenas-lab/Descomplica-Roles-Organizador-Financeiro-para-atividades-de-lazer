import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import * as Tabs from '@radix-ui/react-tabs';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import { formatCents, type GroupStatus } from '@descomplica/shared';
import { apiFetch, ApiError } from '../../lib/api';
import { useToast } from '../../lib/toast-context';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { AppIcon } from '../../components/ui/AppIcon';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ExpensesTab } from '../expenses/ExpensesTab';
import { SettlementsTab } from '../settlements/SettlementsTab';
import { ParticipantsTab, type GroupMemberItem } from './ParticipantsTab';
import { EditGroupModal } from './EditGroupModal';

interface GroupDetailsResponse {
  group: {
    id: string;
    name: string;
    description: string;
    inviteCode: string;
    status: GroupStatus;
    eventDate: string | null;
  };
  myMembership: {
    role: 'admin' | 'member';
    isCollector: boolean;
  };
  members: GroupMemberItem[];
  totalSpentCents: number;
  expensesCount: number;
}

const STATUS_LABEL: Record<GroupStatus, { label: string; tone: 'primary' | 'warning' | 'positive' }> = {
  open: { label: 'Aberto', tone: 'primary' },
  settling: { label: 'Em Acerto', tone: 'warning' },
  closed: { label: 'Encerrado', tone: 'positive' },
};

export function GroupWorkspacePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { notify } = useToast();
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [settleConfirmOpen, setSettleConfirmOpen] = useState(false);
  const [reopenConfirmOpen, setReopenConfirmOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'settlements' | 'expenses' | 'participants'>('expenses');

  const { data, isLoading } = useQuery({
    queryKey: ['group', id],
    queryFn: () => apiFetch<GroupDetailsResponse>(`/api/groups/${id}`),
    enabled: Boolean(id),
  });

  const deleteMut = useMutation({
    mutationFn: () => apiFetch(`/api/groups/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      setDeleteOpen(false);
      notify('Rolê excluído com sucesso.', 'info');
      navigate('/', { replace: true });
    },
    onError: (err) => {
      setDeleteOpen(false);
      notify(err instanceof ApiError ? err.message : 'Erro ao excluir rolê.', 'error');
    },
  });

  const statusMut = useMutation({
    mutationFn: (status: GroupStatus) =>
      apiFetch<{ group: { status: GroupStatus } }>(`/api/groups/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['group', id] });
      qc.invalidateQueries({ queryKey: ['settlements', id] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      setSettleConfirmOpen(false);
      setReopenConfirmOpen(false);
      if (res.group.status === 'closed') {
        setActiveTab('settlements');
        notify('Saldos já estavam zerados — rolê encerrado!', 'success');
      } else if (res.group.status === 'settling') {
        setActiveTab('settlements');
        notify('Rolê finalizado! Confira a aba Acertos com os valores líquidos e chaves Pix.', 'success');
      } else {
        setActiveTab('expenses');
        notify('Rolê reaberto para edição de despesas.', 'info');
      }
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Não foi possível alterar o status.', 'error');
    },
  });

  if (isLoading || !data) {
    return (
      <p className="text-sm" style={{ color: 'var(--color-text-muted)' }}>
        Carregando rolê...
      </p>
    );
  }

  const { group, myMembership, members, totalSpentCents, expensesCount } = data;
  const isAdmin = myMembership.role === 'admin';
  const badge = STATUS_LABEL[group.status];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-4">
        <Link
          to="/"
          className="inline-flex min-h-[40px] w-fit items-center gap-1.5 text-sm font-semibold hover:underline"
          style={{ color: 'var(--color-primary)' }}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Voltar ao Início
        </Link>

        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold leading-tight sm:text-3xl">{group.name}</h1>
              <Badge tone={badge.tone}>{badge.label}</Badge>
            </div>
            {group.description && (
              <p className="mt-1.5 text-sm" style={{ color: 'var(--color-text-muted)' }}>
                {group.description}
              </p>
            )}
            <p className="mt-2 text-sm" style={{ color: 'var(--color-text-muted)' }}>
              Total gasto:{' '}
              <strong className="tabular-nums-money" style={{ color: 'var(--color-text)' }}>
                {formatCents(totalSpentCents)}
              </strong>{' '}
              • {expensesCount} {expensesCount === 1 ? 'despesa' : 'despesas'} • {members.length}{' '}
              participantes
            </p>
          </div>

          {isAdmin && (
            <div className="flex w-full items-center gap-2.5 sm:w-auto">
              {group.status === 'open' && (
                <Button
                  className="flex-1 sm:flex-none"
                  onClick={() => setSettleConfirmOpen(true)}
                  disabled={statusMut.isPending}
                >
                  <AppIcon name="transfers" size={18} />
                  Finalizar Rolê
                </Button>
              )}
              {(group.status === 'settling' || group.status === 'closed') && (
                <Button
                  variant="secondary"
                  className="flex-1 sm:flex-none"
                  onClick={() => setReopenConfirmOpen(true)}
                  disabled={statusMut.isPending}
                >
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Reabrir rolê
                </Button>
              )}
              <Button
                variant="secondary"
                aria-label="Editar rolê"
                title="Editar rolê"
                onClick={() => setEditOpen(true)}
                className="px-3 sm:px-4"
              >
                <AppIcon name="pencil" size={16} />
                <span className="hidden sm:inline">Editar</span>
              </Button>
              <Button
                variant="danger"
                aria-label="Excluir rolê"
                title="Excluir rolê"
                onClick={() => setDeleteOpen(true)}
                className="px-3 sm:px-4"
              >
                <AppIcon name="trash" size={16} />
                <span className="hidden sm:inline">Excluir</span>
              </Button>
            </div>
          )}
        </div>
      </div>

      {group.status === 'open' && (
        <div
          role="note"
          className="flex items-start gap-3 rounded-2xl border px-4 py-3.5 text-sm leading-relaxed"
          style={{
            backgroundColor: 'var(--color-warning-bg)',
            borderColor: 'color-mix(in srgb, var(--color-warning) 45%, transparent)',
            color: 'var(--color-text)',
          }}
        >
          <AppIcon name="info" size={20} className="mt-0.5" />
          <span>Os valores serão distribuídos quando todos os integrantes estiverem presentes.</span>
        </div>
      )}

      <Tabs.Root
        value={group.status === 'open' && activeTab === 'settlements' ? 'expenses' : activeTab}
        onValueChange={(v) => setActiveTab(v as 'settlements' | 'expenses' | 'participants')}
      >
        <Tabs.List
          aria-label="Seções do rolê"
          className={`mb-5 grid ${group.status === 'open' ? 'grid-cols-2' : 'grid-cols-3'} gap-1.5 rounded-2xl border p-1.5`}
          style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}
        >
          {[
            ...(group.status !== 'open'
              ? [{ value: 'settlements', label: 'Acertos', desktopLabel: 'Resumo / Acertos' }]
              : []),
            { value: 'expenses', label: 'Despesas', desktopLabel: 'Despesas / Notas' },
            { value: 'participants', label: 'Galera', desktopLabel: 'Participantes' },
          ].map((tab) => (
            <Tabs.Trigger
              key={tab.value}
              value={tab.value}
              className="min-h-[44px] rounded-xl px-2 text-xs font-semibold transition-colors sm:px-4 sm:text-sm data-[state=active]:shadow-xs"
              style={{
                color: 'var(--color-text)',
              }}
            >
              <span className="sm:hidden">{tab.label}</span>
              <span className="hidden sm:inline">{tab.desktopLabel}</span>
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        {group.status !== 'open' && (
          <Tabs.Content value="settlements">
            <SettlementsTab groupId={group.id} groupStatus={group.status} />
          </Tabs.Content>
        )}
        <Tabs.Content value="expenses">
          <ExpensesTab
            groupId={group.id}
            groupStatus={group.status}
            isAdmin={isAdmin}
            members={members}
          />
        </Tabs.Content>
        <Tabs.Content value="participants">
          <ParticipantsTab
            groupId={group.id}
            inviteCode={group.inviteCode}
            isAdmin={isAdmin}
            members={members}
          />
        </Tabs.Content>
      </Tabs.Root>

      <EditGroupModal group={group} open={editOpen} onOpenChange={setEditOpen} />
      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title={`Excluir "${group.name}"?`}
        description="Todas as despesas, divisões e acertos deste rolê serão removidos permanentemente."
        confirmLabel="Excluir rolê"
        loading={deleteMut.isPending}
        onConfirm={() => deleteMut.mutate()}
      />
      <ConfirmDialog
        open={settleConfirmOpen}
        onOpenChange={setSettleConfirmOpen}
        title="Deseja encerrar o rolê?"
        description="Ao confirmar, as despesas serão fechadas, as dívidas entre cobradores serão abatidas automaticamente e a aba Acertos será liberada com as chaves Pix."
        confirmLabel="Sim, encerrar e calcular acertos"
        loading={statusMut.isPending}
        onConfirm={() => statusMut.mutate('settling')}
      />
      <ConfirmDialog
        open={reopenConfirmOpen}
        onOpenChange={setReopenConfirmOpen}
        title="Reabrir este rolê?"
        description="O rolê voltará para o status Aberto para você adicionar ou editar despesas e divisões. Os acertos atuais serão recalculados quando finalizar novamente."
        confirmLabel="Sim, reabrir rolê"
        loading={statusMut.isPending}
        onConfirm={() => statusMut.mutate('open')}
      />
    </div>
  );
}
