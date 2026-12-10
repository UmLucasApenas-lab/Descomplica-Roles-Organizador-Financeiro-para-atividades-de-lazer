import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Copy,
  ChevronRight,
  Circle,
} from 'lucide-react';
import { formatCents, type GroupStatus } from '@descomplica/shared';
import { apiFetch, ApiError } from '../../lib/api';
import { useToast } from '../../lib/toast-context';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { MoneyValue } from '../../components/ui/MoneyValue';
import { AppIcon } from '../../components/ui/AppIcon';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { CreateGroupModal } from '../groups/CreateGroupModal';
import { JoinGroupModal } from '../groups/JoinGroupModal';
import { EditGroupModal, type EditableGroup } from '../groups/EditGroupModal';

interface SettlementSummary {
  id: string;
  groupId: string;
  groupName: string;
  fromUserName: string;
  toUserName: string;
  amountCents: number;
  status: string;
  pixKey: { pixKey: string; holderName: string } | null;
}

interface DashboardGroup {
  id: string;
  name: string;
  description: string;
  inviteCode: string;
  status: GroupStatus;
  eventDate: string | null;
  myRole: 'admin' | 'member';
  myIsCollector: boolean;
}

interface DashboardResponse {
  totalOwedCents: number;
  totalToReceiveCents: number;
  myDebts: SettlementSummary[];
  myReceivables: SettlementSummary[];
  groups: DashboardGroup[];
}

interface PixKeySummary {
  id: string;
  keyType: string;
  pixKey: string;
  holderName: string;
  isPrimary: boolean;
}

const STATUS_BADGE: Record<GroupStatus, { label: string; tone: 'primary' | 'warning' | 'positive' }> = {
  open: { label: 'Aberto', tone: 'primary' },
  settling: { label: 'Em Acerto', tone: 'warning' },
  closed: { label: 'Encerrado', tone: 'positive' },
};

export function DashboardPage() {
  const qc = useQueryClient();
  const { notify } = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [joinOpen, setJoinOpen] = useState(false);
  const [editGroup, setEditGroup] = useState<EditableGroup | null>(null);
  const [deleteGroup, setDeleteGroup] = useState<DashboardGroup | null>(null);
  const [groupFilter, setGroupFilter] = useState<'all' | 'active' | 'closed'>('all');

  const deleteMut = useMutation({
    mutationFn: (groupId: string) => apiFetch(`/api/groups/${groupId}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      setDeleteGroup(null);
      notify('Rolê excluído com sucesso.', 'info');
    },
    onError: (err) => {
      setDeleteGroup(null);
      notify(err instanceof ApiError ? err.message : 'Erro ao excluir rolê.', 'error');
    },
  });

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => apiFetch<DashboardResponse>('/api/dashboard'),
    refetchOnMount: 'always',
  });

  const { data: pixData } = useQuery({
    queryKey: ['pix-keys'],
    queryFn: () => apiFetch<{ pixKeys: PixKeySummary[] }>('/api/pix-keys'),
  });

  const copyText = async (text: string, label: string) => {
    await navigator.clipboard.writeText(text);
    notify(`${label} copiado!`, 'success');
  };

  const allGroups = data?.groups ?? [];
  const activeGroups = allGroups.filter((g) => g.status !== 'closed');
  const closedGroups = allGroups.filter((g) => g.status === 'closed');
  const filteredGroups =
    groupFilter === 'active' ? activeGroups : groupFilter === 'closed' ? closedGroups : allGroups;

  const totalOwed = data?.totalOwedCents ?? 0;
  const totalReceive = data?.totalToReceiveCents ?? 0;
  const netBalance = totalReceive - totalOwed;

  const primaryPix = pixData?.pixKeys.find((k) => k.isPrimary) ?? pixData?.pixKeys[0] ?? null;

  const steps = [
    {
      done: Boolean(primaryPix),
      label: 'Cadastrar sua chave Pix principal',
      hint: 'Usada automaticamente quando você pagar despesas do grupo.',
      to: '/pix',
    },
    {
      done: allGroups.length > 0,
      label: 'Criar um rolê ou entrar por código',
      hint: 'Convide amigos com um código único tipo CHURRAS-84K2.',
      action: () => setCreateOpen(true),
    },
    {
      done: allGroups.some((g) => g.status !== 'open'),
      label: 'Lançar despesas e iniciar o acerto',
      hint: 'Cada pessoa recebe apenas sua cobrança privada com QR Code Pix.',
    },
  ];

  return (
    <div className="flex flex-col gap-7">
      {/* Hero Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Resumo Financeiro</h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--color-text-muted)' }}>
            Acompanhe seus rolês, saldos privados e acertos Pix em um só lugar.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="secondary" onClick={() => setJoinOpen(true)}>
            <AppIcon name="ticket" size={18} />
            Entrar por código
          </Button>
          <Button onClick={() => setCreateOpen(true)}>
            <AppIcon name="plus" size={18} />
            Novo rolê
          </Button>
        </div>
      </div>

      {/* 4-Column KPI Strip (responsive 1 -> 2 -> 4 cols) */}
      <section aria-label="Indicadores financeiros" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className="flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <div
              className="flex h-11 w-11 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--color-surface-subtle)' }}
            >
              <AppIcon name="minus" size={26} />
            </div>
            <Badge tone="debt">A pagar</Badge>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>
              Quanto eu devo
            </p>
            <div className="mt-1">
              <MoneyValue amountCents={totalOwed} variant="pay" size="xl" />
            </div>
            <p className="mt-1.5 text-xs" style={{ color: 'var(--color-text-muted)' }}>
              {data?.myDebts.length
                ? `${data.myDebts.length} pagamento(s) em aberto`
                : 'Tudo em dia por aqui'}
            </p>
          </div>
        </Card>

        <Card className="flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <div
              className="flex h-11 w-11 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--color-surface-subtle)' }}
            >
              <AppIcon name="plus" size={26} />
            </div>
            <Badge tone="positive">A receber</Badge>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>
              Quanto têm para me pagar
            </p>
            <div className="mt-1">
              <MoneyValue amountCents={totalReceive} variant="receive" size="xl" />
            </div>
            <p className="mt-1.5 text-xs" style={{ color: 'var(--color-text-muted)' }}>
              {data?.myReceivables.length
                ? `${data.myReceivables.length} recebível(is) pendente(s)`
                : 'Nenhum recebível pendente'}
            </p>
          </div>
        </Card>

        <Card className="flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <div
              className="flex h-11 w-11 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--color-surface-subtle)' }}
            >
              <AppIcon name="trend" size={26} />
            </div>
            <Badge tone={netBalance > 0 ? 'positive' : netBalance < 0 ? 'debt' : 'neutral'}>
              {netBalance > 0 ? 'Positivo' : netBalance < 0 ? 'A quitar' : 'Zerado'}
            </Badge>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>
              Saldo líquido geral
            </p>
            <div className="mt-1">
              <span className="tabular-nums-money text-3xl font-bold tracking-tight">
                {netBalance > 0 ? `+${formatCents(netBalance)}` : formatCents(netBalance)}
              </span>
            </div>
            <p className="mt-1.5 text-xs" style={{ color: 'var(--color-text-muted)' }}>
              Diferença entre receber e pagar
            </p>
          </div>
        </Card>

        <Card className="flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between">
            <div
              className="flex h-11 w-11 items-center justify-center rounded-xl"
              style={{ backgroundColor: 'var(--color-surface-subtle)' }}
            >
              <AppIcon name="users" size={26} />
            </div>
            <Badge tone="primary">{activeGroups.length} ativo(s)</Badge>
          </div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: 'var(--color-text-muted)' }}>
              Total de rolês
            </p>
            <div className="mt-1">
              <span className="tabular-nums-money text-3xl font-bold tracking-tight">
                {allGroups.length}
              </span>
            </div>
            <p className="mt-1.5 text-xs" style={{ color: 'var(--color-text-muted)' }}>
              {closedGroups.length} encerrado(s) com 100% quitado
            </p>
          </div>
        </Card>
      </section>

      {/* Main 12-Column Desktop Bento Grid */}
      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Main Column (8 cols) */}
        <div className="flex flex-col gap-6 lg:col-span-8">
          {/* Active Debts / Receivables Details when present */}
          {((data?.myDebts.length ?? 0) > 0 || (data?.myReceivables.length ?? 0) > 0) && (
            <div className="grid gap-4 md:grid-cols-2">
              {(data?.myDebts.length ?? 0) > 0 && (
                <Card>
                  <h2 className="mb-3 text-base font-bold">Pendências para pagar</h2>
                  <div className="flex flex-col gap-2.5">
                    {data!.myDebts.map((debt) => (
                      <div
                        key={debt.id}
                        className="flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between"
                        style={{
                          borderColor: 'var(--color-border)',
                          backgroundColor: 'var(--color-surface-subtle)',
                        }}
                      >
                        <div className="min-w-0">
                          <Link to={`/grupos/${debt.groupId}`} className="block truncate text-sm font-bold hover:underline">
                            {debt.groupName}
                          </Link>
                          <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                            Para <strong>{debt.toUserName}</strong>
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <MoneyValue amountCents={debt.amountCents} variant="pay" size="sm" />
                          {debt.pixKey && (
                            <Button
                              variant="secondary"
                              type="button"
                              onClick={() => copyText(debt.pixKey!.pixKey, 'Chave Pix')}
                              aria-label={`Copiar chave Pix de ${debt.toUserName}`}
                            >
                              <Copy className="h-4 w-4" aria-hidden="true" />
                              Pix
                            </Button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>
              )}

              {(data?.myReceivables.length ?? 0) > 0 && (
                <Card>
                  <h2 className="mb-3 text-base font-bold">Recebíveis pendentes</h2>
                  <div className="flex flex-col gap-2.5">
                    {data!.myReceivables.map((rec) => (
                      <Link
                        key={rec.id}
                        to={`/grupos/${rec.groupId}`}
                        className="flex items-center justify-between gap-2 rounded-xl border p-3 transition-opacity hover:opacity-90"
                        style={{
                          borderColor: 'var(--color-border)',
                          backgroundColor: 'var(--color-surface-subtle)',
                        }}
                      >
                        <div className="min-w-0">
                          <span className="block truncate text-sm font-bold">{rec.groupName}</span>
                          <span className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                            {rec.fromUserName} •{' '}
                            {rec.status === 'awaiting_collector_review'
                              ? 'Aguardando confirmação'
                              : 'Pendente'}
                          </span>
                        </div>
                        <MoneyValue amountCents={rec.amountCents} variant="receive" size="sm" />
                      </Link>
                    ))}
                  </div>
                </Card>
              )}
            </div>
          )}

          {/* Groups Section with Filter Tabs */}
          <Card className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">Seus Rolês</h2>
                <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                  Clique em um rolê para lançar despesas, gerenciar cobradores ou fazer acertos.
                </p>
              </div>
              <div
                className="flex gap-1 rounded-xl p-1"
                style={{ backgroundColor: 'var(--color-surface-subtle)' }}
              >
                {(
                  [
                    ['all', `Todos (${allGroups.length})`],
                    ['active', `Ativos (${activeGroups.length})`],
                    ['closed', `Encerrados (${closedGroups.length})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setGroupFilter(key)}
                    className="min-h-[36px] rounded-lg px-3 text-xs font-semibold transition-all"
                    style={
                      groupFilter === key
                        ? {
                            backgroundColor: 'var(--color-surface)',
                            color: 'var(--color-text)',
                            boxShadow: 'var(--shadow-xs)',
                          }
                        : { color: 'var(--color-text-muted)' }
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {isLoading ? (
              <p className="py-6 text-center text-sm" style={{ color: 'var(--color-text-muted)' }}>
                Carregando seus rolês...
              </p>
            ) : filteredGroups.length === 0 ? (
              <div
                className="flex flex-col items-center justify-center rounded-2xl border border-dashed px-6 py-10 text-center"
                style={{ borderColor: 'var(--color-border-strong)' }}
              >
                <AppIcon name="users" size={36} className="mb-3" />
                <p className="text-sm font-semibold">Nenhum rolê encontrado neste filtro</p>
                <p className="mt-1 max-w-sm text-xs" style={{ color: 'var(--color-text-muted)' }}>
                  Crie um novo rolê agora ou peça o código de acesso para o organizador.
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button onClick={() => setCreateOpen(true)}>
                    <AppIcon name="plus" size={18} />
                    Criar rolê
                  </Button>
                  <Button variant="secondary" onClick={() => setJoinOpen(true)}>
                    <AppIcon name="ticket" size={18} />
                    Entrar por código
                  </Button>
                </div>
              </div>
            ) : (
              <div className="grid gap-3.5 sm:grid-cols-2">
                {filteredGroups.map((g) => {
                  const badge = STATUS_BADGE[g.status];
                  return (
                    <div
                      key={g.id}
                      className="flex flex-col justify-between gap-4 rounded-2xl border p-4 transition-all hover:brightness-105"
                      style={{
                        backgroundColor: 'var(--color-surface-subtle)',
                        borderColor: 'var(--color-border-strong)',
                      }}
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <Link
                            to={`/grupos/${g.id}`}
                            className="text-base font-bold leading-snug hover:underline"
                          >
                            {g.name}
                          </Link>
                          <Badge tone={badge.tone}>{badge.label}</Badge>
                        </div>
                        {g.description && (
                          <p className="mt-1 line-clamp-2 text-xs" style={{ color: 'var(--color-text-muted)' }}>
                            {g.description}
                          </p>
                        )}
                        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs" style={{ color: 'var(--color-text-muted)' }}>
                          {g.myRole === 'admin' && <Badge tone="neutral">Admin</Badge>}
                          {g.myIsCollector && <Badge tone="positive">Cobrador</Badge>}
                          {g.eventDate && (
                            <span className="inline-flex items-center gap-1">
                              <AppIcon name="calendar" size={14} />
                              {g.eventDate}
                            </span>
                          )}
                        </div>
                      </div>

                      <div
                        className="flex items-center justify-between gap-2 border-t pt-3"
                        style={{ borderColor: 'var(--color-border)' }}
                      >
                        <button
                          type="button"
                          onClick={() => copyText(g.inviteCode, 'Código do rolê')}
                          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2 text-xs font-semibold hover:opacity-80"
                          style={{ color: 'var(--color-text-muted)' }}
                          title="Copiar código de convite"
                        >
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{g.inviteCode}</span>
                        </button>
                        <div className="flex items-center gap-1.5">
                          {g.myRole === 'admin' && (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  setEditGroup({
                                    id: g.id,
                                    name: g.name,
                                    description: g.description,
                                    eventDate: g.eventDate,
                                  })
                                }
                                aria-label={`Editar rolê ${g.name}`}
                                title="Editar rolê"
                                className="flex h-9 w-9 items-center justify-center rounded-xl border hover:opacity-80"
                                style={{ borderColor: 'var(--color-border)', color: 'var(--color-text-muted)' }}
                              >
                                <AppIcon name="pencil" size={16} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteGroup(g)}
                                aria-label={`Excluir rolê ${g.name}`}
                                title="Excluir rolê"
                                className="flex h-9 w-9 items-center justify-center rounded-xl border hover:opacity-80"
                                style={{ borderColor: 'var(--color-border)', color: 'var(--color-error)' }}
                              >
                                <AppIcon name="trash" size={16} />
                              </button>
                            </>
                          )}
                          <Link
                            to={`/grupos/${g.id}`}
                            className="inline-flex min-h-[36px] items-center gap-1 rounded-xl px-3 text-xs font-bold"
                            style={{
                              backgroundColor: 'var(--color-primary-soft)',
                              color: 'var(--color-primary)',
                            }}
                          >
                            Abrir
                            <ChevronRight className="h-4 w-4" aria-hidden="true" />
                          </Link>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Interactive Getting Started Checklist */}
          <Card>
            <h2 className="text-base font-bold">Primeiros passos no Descomplica Rolês</h2>
            <p className="mt-0.5 text-xs" style={{ color: 'var(--color-text-muted)' }}>
              Complete o fluxo abaixo para aproveitar o rateio justo e acertos Pix sem dor de cabeça.
            </p>
            <div className="mt-4 flex flex-col gap-2.5">
              {steps.map((step, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between gap-3 rounded-xl border p-3.5"
                  style={{
                    borderColor: 'var(--color-border)',
                    backgroundColor: 'var(--color-surface-subtle)',
                  }}
                >
                  <div className="flex items-start gap-3">
                    {step.done ? (
                      <AppIcon name="check" size={20} className="mt-0.5" />
                    ) : (
                      <Circle
                        className="mt-0.5 h-5 w-5 shrink-0 opacity-50"
                        aria-hidden="true"
                      />
                    )}
                    <div>
                      <p className={`text-sm font-semibold ${step.done ? 'line-through opacity-75' : ''}`}>
                        {step.label}
                      </p>
                      <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                        {step.hint}
                      </p>
                    </div>
                  </div>
                  {!step.done && step.to && (
                    <Link
                      to={step.to}
                      className="shrink-0 rounded-xl px-3 py-2 text-xs font-bold"
                      style={{
                        backgroundColor: 'var(--color-primary-soft)',
                        color: 'var(--color-primary)',
                      }}
                    >
                      Configurar
                    </Link>
                  )}
                  {!step.done && step.action && (
                    <button
                      type="button"
                      onClick={step.action}
                      className="shrink-0 rounded-xl px-3 py-2 text-xs font-bold"
                      style={{
                        backgroundColor: 'var(--color-primary-soft)',
                        color: 'var(--color-primary)',
                      }}
                    >
                      Criar agora
                    </button>
                  )}
                </div>
              ))}
            </div>
          </Card>
        </div>

        {/* Right Side Column (4 cols) */}
        <div className="flex flex-col gap-6 lg:col-span-4">
          {/* Quick Actions Card */}
          <Card className="flex flex-col gap-3">
            <h2 className="text-base font-bold">Ações rápidas</h2>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="flex items-center gap-3.5 rounded-xl border p-3.5 text-left transition-all hover:brightness-105"
              style={{
                backgroundColor: 'var(--color-surface-subtle)',
                borderColor: 'var(--color-border-strong)',
              }}
            >
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                style={{ backgroundColor: 'var(--color-surface)' }}
              >
                <AppIcon name="plus" size={24} />
              </div>
              <div>
                <p className="text-sm font-bold">Criar novo rolê</p>
                <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                  Churrasco, viagem ou barzinho
                </p>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setJoinOpen(true)}
              className="flex items-center gap-3.5 rounded-xl border p-3.5 text-left transition-all hover:brightness-105"
              style={{
                backgroundColor: 'var(--color-surface-subtle)',
                borderColor: 'var(--color-border-strong)',
              }}
            >
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                style={{ backgroundColor: 'var(--color-surface)' }}
              >
                <AppIcon name="ticket" size={24} />
              </div>
              <div>
                <p className="text-sm font-bold">Entrar com código</p>
                <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                  Use o código enviado por um amigo
                </p>
              </div>
            </button>

            <Link
              to="/pix"
              className="flex items-center gap-3.5 rounded-xl border p-3.5 text-left transition-all hover:brightness-105"
              style={{
                backgroundColor: 'var(--color-surface-subtle)',
                borderColor: 'var(--color-border-strong)',
              }}
            >
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                style={{ backgroundColor: 'var(--color-surface)' }}
              >
                <AppIcon name="wallet" size={24} />
              </div>
              <div>
                <p className="text-sm font-bold">Gerenciar Chaves Pix</p>
                <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                  Defina onde receber seus acertos
                </p>
              </div>
            </Link>
          </Card>
        </div>
      </div>

      <CreateGroupModal open={createOpen} onOpenChange={setCreateOpen} />
      <JoinGroupModal open={joinOpen} onOpenChange={setJoinOpen} />
      <EditGroupModal
        group={editGroup}
        open={Boolean(editGroup)}
        onOpenChange={(open) => !open && setEditGroup(null)}
      />
      <ConfirmDialog
        open={Boolean(deleteGroup)}
        onOpenChange={(open) => !open && setDeleteGroup(null)}
        title={`Excluir "${deleteGroup?.name ?? ''}"?`}
        description="Todas as despesas, rateios e acertos deste rolê serão removidos permanentemente."
        confirmLabel="Excluir rolê"
        loading={deleteMut.isPending}
        onConfirm={() => deleteGroup && deleteMut.mutate(deleteGroup.id)}
      />
    </div>
  );
}
