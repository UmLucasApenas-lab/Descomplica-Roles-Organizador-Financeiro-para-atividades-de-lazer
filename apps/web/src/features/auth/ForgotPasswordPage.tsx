import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch, ApiError } from '../../lib/api';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Card } from '../../components/ui/Card';
import { AppLogo } from '../../components/ui/AppIcon';
import { ThemeToggleButton } from '../../components/a11y/ThemeToggleButton';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    setSubmitting(true);
    try {
      const res = await apiFetch<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
        skipAuthRefresh: true,
      });
      setMessage(res.message);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível enviar o link.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="relative flex min-h-screen items-center justify-center p-4">
      <div className="fixed right-4 top-4 z-30">
        <ThemeToggleButton />
      </div>

      <Card className="w-full max-w-md p-6 sm:p-7">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-3">
            <AppLogo size={72} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Recuperar senha</h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--color-text-muted)' }}>
            Informe seu e-mail para receber um link seguro de redefinição.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <Input
            label="E-mail cadastrado"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="voce@exemplo.com"
          />

          {error && (
            <div
              role="alert"
              className="rounded-xl p-3 text-sm font-medium"
              style={{ backgroundColor: 'var(--color-error-bg)', color: 'var(--color-error)' }}
            >
              {error}
            </div>
          )}

          {message && (
            <div
              role="status"
              className="rounded-xl p-3 text-sm font-medium"
              style={{ backgroundColor: 'var(--color-positive-bg)', color: 'var(--color-positive)' }}
            >
              {message}
            </div>
          )}

          <Button type="submit" fullWidth disabled={submitting}>
            {submitting ? 'Enviando...' : 'Enviar link de recuperação'}
          </Button>
        </form>

        <p className="mt-5 text-center text-sm" style={{ color: 'var(--color-text-muted)' }}>
          Lembrou a senha?{' '}
          <Link to="/login" className="font-semibold underline" style={{ color: 'var(--color-primary)' }}>
            Voltar ao login
          </Link>
        </p>
      </Card>
    </main>
  );
}
