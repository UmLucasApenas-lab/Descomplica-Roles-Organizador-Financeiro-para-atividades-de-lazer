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
      if (res.group.status === 'closed') {
        notify('Saldos já estavam zerados — rolê encerrado!', 'success');
      } else if (res.group.status === 'settling') {
        notify('Acerto iniciado! Cada participante agora vê suas transferências privadas.', 'success');
      } else {
        notify('Rolê reaberto para novas despesas.', 'info');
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
    <div className="flex flex-col gap-5">
      <div>
        <Link
          to="/"
          className="mb-3 inline-flex min-h-[44px] items-center gap-1.5 text-sm font-semibold hover:underline"
          style={{ color: 'var(--color-primary)' }}
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Voltar ao Início
        </Link>

        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-bold">{group.name}</h1>
              <Badge tone={badge.tone}>{badge.label}</Badge>
            </div>
            {group.description && (
              <p className="mt-1 text-sm" style={{ color: 'var(--color-text-muted)' }}>
                {group.description}
              </p>
            )}
            <p className="mt-1.5 text-sm" style={{ color: 'var(--color-text-muted)' }}>
              Total gasto:{' '}
              <strong className="tabular-nums-money" style={{ color: 'var(--color-text)' }}>
                {formatCents(totalSpentCents)}
              </strong>{' '}
              • {expensesCount} {expensesCount === 1 ? 'despesa' : 'despesas'} • {members.length}{' '}
              participantes
            </p>
          </div>

          {isAdmin && (
            <div className="flex flex-wrap items-center gap-2">
              {group.status === 'open' && (
                <Button onClick={() => statusMut.mutate('settling')} disabled={statusMut.isPending}>
                  <AppIcon name="transfers" size={18} />
                  Iniciar Acerto
                </Button>
              )}
              {group.status === 'settling' && (
                <Button variant="secondary" onClick={() => statusMut.mutate('open')} disabled={statusMut.isPending}>
                  <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  Reabrir despesas
                </Button>
              )}
              <Button variant="secondary" onClick={() => setEditOpen(true)}>
                <AppIcon name="pencil" size={16} />
                Editar
              </Button>
              <Button
                variant="danger"
                aria-label="Excluir rolê"
                onClick={() => setDeleteOpen(true)}
              >
                <AppIcon name="trash" size={16} />
                Excluir
              </Button>
            </div>
          )}
        </div>
      </div>

      <Tabs.Root defaultValue={group.status === 'open' ? 'expenses' : 'settlements'}>
        <Tabs.List
          aria-label="Seções do rolê"
          className="mb-4 flex gap-1.5 overflow-x-auto rounded-2xl border p-1.5"
          style={{ backgroundColor: 'var(--color-surface)', borderColor: 'var(--color-border)' }}
        >
          {[
            { value: 'settlements', label: 'Resumo / Acertos' },
            { value: 'expenses', label: 'Despesas / Notas' },
            { value: 'participants', label: 'Participantes' },
          ].map((tab) => (
            <Tabs.Trigger
              key={tab.value}
              value={tab.value}
              className="min-h-[44px] flex-1 whitespace-nowrap rounded-xl px-4 text-sm font-semibold transition-colors data-[state=active]:shadow-xs"
              style={{
                color: 'var(--color-text)',
              }}
            >
              {tab.label}
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        <Tabs.Content value="settlements">
          <SettlementsTab groupId={group.id} groupStatus={group.status} />
        </Tabs.Content>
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
        description="Todas as despesas, rateios e acertos deste rolê serão removidos permanentemente."
        confirmLabel="Excluir rolê"
        loading={deleteMut.isPending}
        onConfirm={() => deleteMut.mutate()}
      />
    </div>
  );
}
