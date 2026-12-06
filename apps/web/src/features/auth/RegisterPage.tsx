import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../lib/auth-context';
import { ApiError } from '../../lib/api';
import { Button } from '../../components/ui/Button';
import { Input } from '../../components/ui/Input';
import { Card } from '../../components/ui/Card';
import { AppLogo } from '../../components/ui/AppIcon';
import { ThemeToggleButton } from '../../components/a11y/ThemeToggleButton';

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await register(name, email, password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Não foi possível criar a conta.');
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
            <AppLogo size={76} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Criar conta</h1>
          <p className="mt-1 text-sm" style={{ color: 'var(--color-text-muted)' }}>
            Cadastre-se para organizar seus rolês e receber por Pix.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <Input
            label="Nome completo"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Ex.: Ana Souza"
          />
          <Input
            label="E-mail"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="voce@exemplo.com"
          />
          <Input
            label="Senha"
            type="password"
            autoComplete="new-password"
            minLength={6}
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            helperText="Mínimo de 6 caracteres."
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

          <Button type="submit" fullWidth disabled={submitting}>
            {submitting ? 'Criando conta...' : 'Cadastrar'}
          </Button>
        </form>

        <p className="mt-5 text-center text-sm" style={{ color: 'var(--color-text-muted)' }}>
          Já tem conta?{' '}
          <Link to="/login" className="font-semibold underline" style={{ color: 'var(--color-primary)' }}>
            Entrar
          </Link>
        </p>
      </Card>
    </main>
  );
}
