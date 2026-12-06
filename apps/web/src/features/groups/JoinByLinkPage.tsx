import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { apiFetch, ApiError } from '../../lib/api';
import { useToast } from '../../lib/toast-context';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';

export function JoinByLinkPage() {
  const { inviteCode } = useParams<{ inviteCode: string }>();
  const navigate = useNavigate();
  const { notify } = useToast();
  const [error, setError] = useState('');

  useEffect(() => {
    if (!inviteCode) return;
    let active = true;
    (async () => {
      try {
        const res = await apiFetch<{ group: { id: string; name: string } }>('/api/groups/join', {
          method: 'POST',
          body: JSON.stringify({ inviteCode }),
        });
        if (!active) return;
        notify(`Você entrou em ${res.group.name}!`, 'success');
        navigate(`/grupos/${res.group.id}`, { replace: true });
      } catch (err) {
        if (!active) return;
        setError(err instanceof ApiError ? err.message : 'Código de convite inválido.');
      }
    })();
    return () => {
      active = false;
    };
  }, [inviteCode, navigate, notify]);

  return (
    <Card className="mx-auto max-w-md text-center">
      {error ? (
        <>
          <h1 className="text-lg font-bold">Não foi possível entrar</h1>
          <p className="mt-2 text-sm" style={{ color: 'var(--color-error)' }}>
            {error}
          </p>
          <div className="mt-4">
            <Button onClick={() => navigate('/')}>Voltar ao Início</Button>
          </div>
        </>
      ) : (
        <p className="text-sm">Entrando no rolê ({inviteCode})...</p>
      )}
    </Card>
  );
}
