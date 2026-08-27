'use client';

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

import { cn } from '@/lib/utils';

/**
 * Toasts.
 *
 * Used almost entirely for blockchain transaction feedback, where the rule is:
 * a player must never be left wondering whether something happened. Every
 * transaction produces a pending toast that is *updated in place* to success or
 * failure, rather than a new toast appearing and the old one lingering.
 */
export type ToastVariant = 'info' | 'success' | 'error' | 'pending';

export interface Toast {
  id: string;
  variant: ToastVariant;
  title: string;
  description?: string;
  /** Rendered as a link when present, e.g. a block explorer URL. */
  actionHref?: string;
  actionLabel?: string;
  /** Pending toasts stay until replaced; everything else expires. */
  durationMs?: number;
}

interface ToastContextValue {
  toasts: Toast[];
  push: (toast: Omit<Toast, 'id'> & { id?: string }) => string;
  update: (id: string, patch: Partial<Omit<Toast, 'id'>>) => void;
  dismiss: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const push = useCallback(
    (toast: Omit<Toast, 'id'> & { id?: string }) => {
      const id = toast.id ?? `toast-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      setToasts((current) => [...current.filter((entry) => entry.id !== id), { ...toast, id }]);

      const duration = toast.durationMs ?? (toast.variant === 'pending' ? 0 : 6000);
      if (duration > 0) setTimeout(() => dismiss(id), duration);
      return id;
    },
    [dismiss],
  );

  const update = useCallback(
    (id: string, patch: Partial<Omit<Toast, 'id'>>) => {
      setToasts((current) =>
        current.map((toast) => (toast.id === id ? { ...toast, ...patch } : toast)),
      );
      const duration =
        patch.durationMs ?? (patch.variant && patch.variant !== 'pending' ? 7000 : 0);
      if (duration > 0) setTimeout(() => dismiss(id), duration);
    },
    [dismiss],
  );

  const value = useMemo(() => ({ toasts, push, update, dismiss }), [toasts, push, update, dismiss]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <ToastViewport toasts={toasts} onDismiss={dismiss} />
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast must be used inside <ToastProvider>');
  return context;
}

const VARIANT_STYLES: Record<ToastVariant, string> = {
  info: 'border-edge-bright/70',
  success: 'border-vitality/60',
  error: 'border-danger/60',
  pending: 'border-gold/60',
};

function ToastViewport({
  toasts,
  onDismiss,
}: {
  toasts: Toast[];
  onDismiss: (id: string) => void;
}) {
  return (
    <div
      className="pointer-events-none fixed bottom-4 right-4 z-100 flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2"
      /* Assertive would interrupt a screen reader mid-sentence during a match;
         transaction updates are important but not urgent. */
      aria-live="polite"
      aria-atomic="false"
    >
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={cn(
            'panel pointer-events-auto animate-rise-in border p-3 pr-9 relative',
            VARIANT_STYLES[toast.variant],
          )}
          role={toast.variant === 'error' ? 'alert' : 'status'}
        >
          <div className="flex items-start gap-2.5">
            <ToastIcon variant={toast.variant} />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-parchment">{toast.title}</p>
              {toast.description ? (
                <p className="mt-0.5 text-xs leading-relaxed text-muted break-words">
                  {toast.description}
                </p>
              ) : null}
              {toast.actionHref ? (
                <a
                  href={toast.actionHref}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="mt-1.5 inline-block text-xs font-medium text-aether underline underline-offset-2 hover:text-gold-bright"
                >
                  {toast.actionLabel ?? 'View transaction'} ↗
                </a>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onDismiss(toast.id)}
            className="absolute right-2 top-2 rounded p-1 text-faint transition-colors hover:text-parchment"
            aria-label="Dismiss notification"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <path
                d="M1 1l10 10M11 1L1 11"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      ))}
    </div>
  );
}

function ToastIcon({ variant }: { variant: ToastVariant }) {
  if (variant === 'pending') {
    return (
      <span
        className="mt-0.5 size-4 shrink-0 animate-spin rounded-full border-2 border-gold/30 border-t-gold"
        aria-hidden="true"
      />
    );
  }
  const color =
    variant === 'success' ? 'text-vitality' : variant === 'error' ? 'text-danger' : 'text-aether';
  const path =
    variant === 'success'
      ? 'M3 8.5l3.2 3.2L13 5'
      : variant === 'error'
        ? 'M8 4v5m0 3h.01'
        : 'M8 7v5m0-8h.01';
  return (
    <svg
      className={cn('mt-0.5 size-4 shrink-0', color)}
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      {variant !== 'success' ? (
        <circle cx="8" cy="8" r="6.5" stroke="currentColor" strokeWidth="1.4" />
      ) : null}
      <path
        d={path}
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
