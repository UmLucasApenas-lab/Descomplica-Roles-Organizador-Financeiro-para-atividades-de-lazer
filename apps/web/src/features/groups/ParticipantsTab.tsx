import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Copy, RefreshCw, LogOut } from 'lucide-react';
import { apiFetch, ApiError } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { useToast } from '../../lib/toast-context';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { AppIcon } from '../../components/ui/AppIcon';

export interface GroupMemberItem {
  id: string;
  userId: string;
  name: string;
  email: string;
  role: 'admin' | 'member';
  isCollector: boolean;
}

export function ParticipantsTab({
  groupId,
  inviteCode,
  isAdmin,
  members,
}: {
  groupId: string;
  inviteCode: string;
  isAdmin: boolean;
  members: GroupMemberItem[];
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { notify } = useToast();
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<GroupMemberItem | null>(null);

  const removeMemberMut = useMutation({
    mutationFn: (memberId: string) =>
      apiFetch(`/api/groups/${groupId}/members/${memberId}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['group', groupId] });
      setRemoveTarget(null);
      notify('Integrante removido do rolê.', 'info');
    },
    onError: (err) => {
      setRemoveTarget(null);
      notify(err instanceof ApiError ? err.message : 'Não foi possível remover o integrante.', 'error');
    },
  });

  const updateMemberMut = useMutation({
    mutationFn: ({ memberId, payload }: { memberId: string; payload: { role?: 'admin' | 'member'; isCollector?: boolean } }) =>
      apiFetch(`/api/groups/${groupId}/members/${memberId}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['group', groupId] });
      notify('Permissões atualizadas.', 'success');
    },
    onError: (err) => {
      notify(err instanceof ApiError ? err.message : 'Erro ao atualizar participante.', 'error');
    },
  });

  const regenMut = useMutation({
    mutationFn: () => apiFetch(`/api/groups/${groupId}/invite-code/regenerate`, { method: 'POST' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['group', groupId] });
      notify('Novo código de convite gerado!', 'success');
    },
  });

  const leaveMut = useMutation({
    mutationFn: () => apiFetch(`/api/groups/${groupId}/members/me`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['dashboard'] });
      notify('Você saiu do rolê.', 'info');
      navigate('/');
    },
    onError: (err) => {
      setLeaveOpen(false);
      notify(err instanceof ApiError ? err.message : 'Não foi possível sair do rolê.', 'error');
    },
  });

  const inviteLink = `${window.location.origin}/entrar/${inviteCode}`;

  const copyText = async (text: string, label: string) => {
    await navigator.clipboard.writeText(text);
    notify(`${label} copiado!`, 'success');
  };

  return (
    <div className="flex flex-col gap-5">
      <Card>
        <h2 className="text-base font-bold">Convite para o rolê</h2>
        <p className="mt-1 text-sm" style={{ color: 'var(--color-text-muted)' }}>
          Compartilhe o código ou o link direto para que amigos entrem no grupo.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <code
            className="rounded-xl border px-3.5 py-2 text-base font-bold tracking-wider"
            style={{ borderColor: 'var(--color-border)', backgroundColor: 'var(--color-bg)' }}
          >
            {inviteCode}
          </code>
          <Button variant="secondary" onClick={() => copyText(inviteCode, 'Código')}>
            <Copy className="h-4 w-4" aria-hidden="true" />
            Copiar código
          </Button>
          <Button variant="secondary" onClick={() => copyText(inviteLink, 'Link de convite')}>
            <AppIcon name="link" size={16} />
            Copiar link
          </Button>
          {isAdmin && (
            <Button variant="ghost" onClick={() => regenMut.mutate()} disabled={regenMut.isPending}>
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              Gerar novo
            </Button>
          )}
        </div>
      </Card>

      <div className="flex flex-col gap-3">
        <div>
          <h2 className="text-base font-bold">Integrantes ({members.length})</h2>
          <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
            Um rolê pode ter múltiplos administradores e múltiplos cobradores simultaneamente.
          </p>
        </div>
        {members.map((m) => (
          <Card key={m.id} className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold">
                  {m.name} {m.userId === user?.id ? '(você)' : ''}
                </span>
                {m.role === 'admin' && <Badge tone="primary">Admin</Badge>}
                {m.isCollector && <Badge tone="positive">Cobrador</Badge>}
              </div>
              <p className="text-xs" style={{ color: 'var(--color-text-muted)' }}>
                {m.email}
              </p>
            </div>
            {isAdmin && (
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="secondary"
                  type="button"
                  onClick={() =>
                    updateMemberMut.mutate({
                      memberId: m.id,
                      payload: { isCollector: !m.isCollector },
                    })
                  }
                >
                  <AppIcon name="wallet" size={16} />
                  {m.isCollector ? 'Remover cobrador' : 'Tornar cobrador'}
                </Button>
                {m.userId !== user?.id && (
                  <>
                    <Button
                      variant="secondary"
                      type="button"
                      onClick={() =>
                        updateMemberMut.mutate({
                          memberId: m.id,
                          payload: { role: m.role === 'admin' ? 'member' : 'admin' },
                        })
                      }
                    >
                      <AppIcon name="shield" size={16} />
                      {m.role === 'admin' ? 'Rebaixar' : 'Tornar admin'}
                    </Button>
                    <Button
                      variant="danger"
                      type="button"
                      aria-label={`Remover ${m.name} do rolê`}
                      onClick={() => setRemoveTarget(m)}
                    >
                      <AppIcon name="trash" size={16} />
                      Remover
                    </Button>
                  </>
                )}
              </div>
            )}
          </Card>
        ))}
      </div>

      <div className="pt-2">
        <Button variant="danger" onClick={() => setLeaveOpen(true)}>
          <LogOut className="h-4 w-4" aria-hidden="true" />
          Sair do rolê
        </Button>
      </div>

      <ConfirmDialog
        open={leaveOpen}
        onOpenChange={setLeaveOpen}
        title="Sair deste rolê?"
        description="Você só poderá sair se o seu saldo financeiro neste rolê estiver zerado."
        confirmLabel="Sair"
        loading={leaveMut.isPending}
        onConfirm={() => leaveMut.mutate()}
      />

      <ConfirmDialog
        open={Boolean(removeTarget)}
        onOpenChange={(open) => !open && setRemoveTarget(null)}
        title={`Remover ${removeTarget?.name ?? ''} do rolê?`}
        description="Esta pessoa perderá imediatamente o acesso a este rolê. Só é possível remover integrantes sem saldo ou acertos pendentes."
        confirmLabel="Remover integrante"
        loading={removeMemberMut.isPending}
        onConfirm={() => removeTarget && removeMemberMut.mutate(removeTarget.id)}
      />
    </div>
  );
}
