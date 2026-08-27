import type { HTMLAttributes, ReactNode } from 'react';

import { cn } from '@/lib/utils';

export function Panel({ className, children, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn('panel', className)} {...props}>
      {children}
    </div>
  );
}

/**
 * A section heading.
 *
 * `as` exists because every page needs exactly one `h1`, and on most pages the
 * top section heading *is* the page title. Defaulting to `h2` keeps subsequent
 * sections correctly nested beneath it.
 */
export function SectionHeading({
  title,
  subtitle,
  action,
  className,
  as: Heading = 'h2',
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  className?: string;
  as?: 'h1' | 'h2' | 'h3';
}) {
  return (
    <div className={cn('mb-5 flex flex-wrap items-end justify-between gap-3', className)}>
      <div>
        <Heading className="text-xl font-semibold tracking-wide text-parchment sm:text-2xl">
          {title}
        </Heading>
        {subtitle ? <p className="mt-1 max-w-2xl text-sm text-muted">{subtitle}</p> : null}
        <div className="rule-gold mt-2 w-16" aria-hidden="true" />
      </div>
      {action}
    </div>
  );
}

export function Badge({
  children,
  className,
  tone = 'neutral',
}: {
  children: ReactNode;
  className?: string;
  tone?: 'neutral' | 'gold' | 'success' | 'danger' | 'info';
}) {
  const tones = {
    neutral: 'bg-slate-light/70 text-muted border-edge',
    gold: 'bg-gold/12 text-gold-bright border-gold/35',
    success: 'bg-vitality/12 text-vitality border-vitality/35',
    danger: 'bg-danger/12 text-danger border-danger/35',
    info: 'bg-aether/12 text-aether border-aether/35',
  } as const;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium uppercase tracking-wider',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Stat({
  label,
  value,
  hint,
  className,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  className?: string;
}) {
  return (
    <div className={cn('panel-inset p-3', className)}>
      <p className="text-[11px] uppercase tracking-widest text-faint">{label}</p>
      <p className="mt-1 font-display text-xl text-parchment">{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-faint">{hint}</p> : null}
    </div>
  );
}

/**
 * Empty states carry a call to action rather than just an apology — an empty
 * collection should point at the starter pack, not say "nothing here".
 */
export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="panel-inset flex flex-col items-center justify-center gap-3 px-6 py-14 text-center">
      {icon ? <div className="text-faint">{icon}</div> : null}
      <p className="font-display text-lg text-parchment">{title}</p>
      {description ? (
        <p className="max-w-md text-sm text-muted text-balance">{description}</p>
      ) : null}
      {action}
    </div>
  );
}

export function ErrorState({
  title = 'Something went wrong',
  message,
  onRetry,
}: {
  title?: string;
  message?: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="panel-inset flex flex-col items-center gap-3 border-danger/30 px-6 py-10 text-center"
    >
      <p className="font-display text-lg text-danger">{title}</p>
      {message ? <p className="max-w-md text-sm text-muted">{message}</p> : null}
      {onRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-lg border border-edge-bright px-4 py-2 text-sm text-parchment transition-colors hover:bg-slate-light"
        >
          Try again
        </button>
      ) : null}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton rounded-md', className)} aria-hidden="true" />;
}

export function Spinner({ className, label }: { className?: string; label?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 text-muted', className)} role="status">
      <span
        className="size-4 animate-spin rounded-full border-2 border-edge-bright border-t-gold"
        aria-hidden="true"
      />
      {label ? <span className="text-sm">{label}</span> : <span className="sr-only">Loading</span>}
    </span>
  );
}

export function ProgressBar({
  value,
  max,
  className,
  tone = 'gold',
  label,
}: {
  value: number;
  max: number;
  className?: string;
  tone?: 'gold' | 'aether' | 'vitality';
  label?: string;
}) {
  const percent = max <= 0 ? 0 : Math.min(100, Math.max(0, (value / max) * 100));
  const tones = { gold: 'bg-gold', aether: 'bg-aether', vitality: 'bg-vitality' } as const;
  return (
    <div
      className={cn('h-1.5 w-full overflow-hidden rounded-full bg-slate-deep', className)}
      role="progressbar"
      aria-valuenow={value}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-label={label}
    >
      <div
        className={cn('h-full rounded-full transition-[width] duration-500', tones[tone])}
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}
