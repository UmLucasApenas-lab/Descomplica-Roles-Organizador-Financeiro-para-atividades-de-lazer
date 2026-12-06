import React, { createContext, useCallback, useContext, useState } from 'react';
import { CheckCircle2, AlertTriangle, XCircle, Info } from 'lucide-react';

type ToastTone = 'success' | 'warning' | 'error' | 'info';

interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

interface ToastContextValue {
  notify: (message: string, tone?: ToastTone) => void;
}

const ToastContext = createContext<ToastContextValue>({ notify: () => {} });

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const notify = useCallback((message: string, tone: ToastTone = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const iconFor = (tone: ToastTone) => {
    switch (tone) {
      case 'success':
        return <CheckCircle2 className="h-5 w-5 shrink-0" style={{ color: 'var(--color-positive)' }} aria-hidden="true" />;
      case 'warning':
        return <AlertTriangle className="h-5 w-5 shrink-0" style={{ color: 'var(--color-warning)' }} aria-hidden="true" />;
      case 'error':
        return <XCircle className="h-5 w-5 shrink-0" style={{ color: 'var(--color-error)' }} aria-hidden="true" />;
      default:
        return <Info className="h-5 w-5 shrink-0" style={{ color: 'var(--color-primary)' }} aria-hidden="true" />;
    }
  };

  return (
    <ToastContext.Provider value={{ notify }}>
      {children}
      <div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        className="fixed bottom-20 right-4 z-50 flex flex-col gap-2 sm:bottom-6 max-w-sm"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className="flex items-center gap-3 rounded-xl border px-4 py-3 shadow-lg"
            style={{
              backgroundColor: 'var(--color-surface)',
              borderColor: 'var(--color-border)',
              color: 'var(--color-text)',
            }}
          >
            {iconFor(t.tone)}
            <span className="text-sm font-medium">{t.message}</span>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}
