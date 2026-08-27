'use client';

import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';

import { cn } from '@/lib/utils';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'gold';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-gradient-to-b from-ember to-[#b8400f] text-white border border-ember-bright/40 hover:from-ember-bright hover:to-ember shadow-[0_6px_20px_-8px_rgba(224,101,28,0.8)]',
  gold: 'bg-gradient-to-b from-gold to-[#a87a24] text-void border border-gold-bright/50 hover:from-gold-bright hover:to-gold font-semibold shadow-[0_6px_20px_-8px_rgba(217,164,65,0.8)]',
  secondary:
    'bg-slate-light/70 text-parchment border border-edge-bright hover:bg-slate-light hover:border-edge-bright',
  ghost:
    'bg-transparent text-muted border border-transparent hover:bg-slate/60 hover:text-parchment',
  danger: 'bg-danger/15 text-danger border border-danger/45 hover:bg-danger/25',
};

const SIZES: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-xs gap-1.5',
  md: 'h-10 px-4 text-sm gap-2',
  lg: 'h-12 px-6 text-base gap-2.5',
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { className, variant = 'secondary', size = 'md', loading, icon, children, disabled, ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      // A loading button stays focusable but is announced as busy, so a
      // keyboard user is not silently ejected from their place in the page.
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      className={cn(
        'inline-flex items-center justify-center rounded-lg font-medium transition-all duration-150',
        'disabled:cursor-not-allowed disabled:opacity-50 disabled:saturate-50',
        'active:translate-y-px',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    >
      {loading ? (
        <span
          className="size-3.5 animate-spin rounded-full border-2 border-current/30 border-t-current"
          aria-hidden="true"
        />
      ) : (
        icon
      )}
      {children}
    </button>
  );
});
