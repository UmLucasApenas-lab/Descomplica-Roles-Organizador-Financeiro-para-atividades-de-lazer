import React from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './lib/auth-context';
import { AppShell } from './components/layout/AppShell';
import { AccessibilityFab } from './components/a11y/AccessibilityFab';
import { LoginPage } from './features/auth/LoginPage';
import { RegisterPage } from './features/auth/RegisterPage';
import { ForgotPasswordPage } from './features/auth/ForgotPasswordPage';
import { ResetPasswordPage } from './features/auth/ResetPasswordPage';
import { DashboardPage } from './features/dashboard/DashboardPage';
import { GroupWorkspacePage } from './features/groups/GroupWorkspacePage';
import { JoinByLinkPage } from './features/groups/JoinByLinkPage';
import { PixKeysPage } from './features/pix/PixKeysPage';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6 text-sm">
        Carregando...
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  }
  return <AppShell>{children}</AppShell>;
}

export function App() {
  return (
    <>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/cadastro" element={<RegisterPage />} />
        <Route path="/esqueci-senha" element={<ForgotPasswordPage />} />
        <Route path="/redefinir-senha" element={<ResetPasswordPage />} />
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <DashboardPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/grupos/:id"
          element={
            <ProtectedRoute>
              <GroupWorkspacePage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/entrar/:inviteCode"
          element={
            <ProtectedRoute>
              <JoinByLinkPage />
            </ProtectedRoute>
          }
        />
        <Route
          path="/pix"
          element={
            <ProtectedRoute>
              <PixKeysPage />
            </ProtectedRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <AccessibilityFab />
    </>
  );
}
