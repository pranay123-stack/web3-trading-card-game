'use client';

import type { PlayerView } from '@aetherforge/engine';

import { cn, shortAddress } from '@/lib/utils';

/**
 * A player's hero: health, energy, deck count, and whether they are to act.
 *
 * The hero is also an attack target, so it takes the same `targetable`
 * treatment as a creature — otherwise the "go face" line would be invisible.
 */
export function HeroPortrait({
  player,
  name,
  address,
  isBot,
  isActive,
  targetable,
  recentlyDamaged,
  onClick,
  align = 'left',
}: {
  player: PlayerView;
  name: string;
  address?: string | null;
  isBot?: boolean;
  isActive?: boolean;
  targetable?: boolean;
  recentlyDamaged?: boolean;
  onClick?: () => void;
  align?: 'left' | 'right';
}) {
  const healthPercent = Math.max(0, (player.health / player.maxHealth) * 100);
  const critical = player.health <= 10;

  return (
    <div className={cn('flex items-center gap-3', align === 'right' && 'flex-row-reverse')}>
      <button
        type="button"
        onClick={onClick}
        disabled={!onClick}
        aria-label={`${name}, ${player.health} of ${player.maxHealth} health${targetable ? ', attackable' : ''}`}
        className={cn(
          'relative flex size-16 shrink-0 items-center justify-center rounded-full border-2 transition-all sm:size-20',
          isActive
            ? 'border-gold shadow-[0_0_20px_-4px_rgba(217,164,65,0.9)]'
            : 'border-edge-bright',
          targetable && 'ring-2 ring-danger animate-pulse-ring cursor-crosshair',
          recentlyDamaged && 'animate-damage',
          onClick ? 'cursor-pointer' : 'cursor-default',
          'bg-gradient-to-br from-slate to-void',
        )}
      >
        <svg viewBox="0 0 40 40" className="size-8 opacity-70 sm:size-10" aria-hidden="true">
          <polygon
            points="20,3 35,12 35,28 20,37 5,28 5,12"
            fill="none"
            stroke={isActive ? 'var(--color-gold)' : 'var(--color-edge-bright)'}
            strokeWidth="2"
          />
          <circle
            cx="20"
            cy="20"
            r="6"
            fill={isActive ? 'var(--color-gold)' : 'var(--color-edge-bright)'}
            opacity="0.5"
          />
        </svg>
        <span
          className={cn(
            'absolute -bottom-1 flex h-6 min-w-9 items-center justify-center rounded-full border-2 bg-void px-1.5 font-display text-sm font-bold',
            critical ? 'border-danger text-danger' : 'border-vitality text-vitality',
          )}
        >
          {player.health}
        </span>
      </button>

      <div className={cn('min-w-0', align === 'right' && 'text-right')}>
        <p className="flex items-center gap-1.5 truncate text-sm font-medium text-parchment">
          {name}
          {isBot ? (
            <span className="rounded border border-edge px-1 text-[9px] uppercase tracking-wider text-faint">
              AI
            </span>
          ) : null}
        </p>
        {address ? (
          <p className="font-mono text-[10px] text-faint">{shortAddress(address)}</p>
        ) : null}

        {/* Energy crystals */}
        <div
          className={cn('mt-1 flex flex-wrap gap-0.5', align === 'right' && 'justify-end')}
          aria-label={`${player.energy} of ${player.maxEnergy} energy`}
        >
          {Array.from({ length: Math.max(player.maxEnergy, 1) }, (_, index) => (
            <span
              key={index}
              className={cn(
                'size-2 rotate-45 rounded-[1px] border',
                index < player.energy
                  ? 'border-aether bg-aether'
                  : 'border-edge-bright bg-transparent',
              )}
              aria-hidden="true"
            />
          ))}
          <span className="ml-1 text-[10px] text-muted">
            {player.energy}/{player.maxEnergy}
          </span>
        </div>

        <p className={cn('mt-0.5 text-[10px] text-faint', align === 'right' && 'text-right')}>
          {player.deckCount} in deck · {player.handCount} in hand
          {player.fatigue > 0 ? ` · fatigue ${player.fatigue}` : ''}
        </p>
      </div>

      {/* Health bar */}
      <div
        className="sr-only"
        role="progressbar"
        aria-valuenow={player.health}
        aria-valuemin={0}
        aria-valuemax={player.maxHealth}
      >
        {healthPercent}%
      </div>
    </div>
  );
}
