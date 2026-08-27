'use client';

import { getCard, type CardDefinition } from '@aetherforge/cards';
import { memo } from 'react';

import {
  FACTION_HEX,
  KEYWORD_HELP,
  RARITY_BORDER,
  RARITY_GLOW,
  RARITY_HEX,
  RARITY_TEXT,
} from '@/lib/theme';
import { cn } from '@/lib/utils';

/**
 * The card face.
 *
 * This is the single most-rendered component in the product — a collection page
 * shows a hundred at once and the battle board re-renders on every action — so
 * it is memoised, holds no state, and loads its artwork as a static SVG from
 * `/cards` rather than an inline data URI that would bloat every payload.
 */
export type CardSize = 'xs' | 'sm' | 'md' | 'lg';

const SIZES: Record<
  CardSize,
  { frame: string; name: string; body: string; pip: string; stat: string }
> = {
  xs: {
    frame: 'w-24',
    name: 'text-[9px]',
    body: 'text-[8px]',
    pip: 'size-5 text-[10px]',
    stat: 'text-[10px] size-5',
  },
  sm: {
    frame: 'w-32',
    name: 'text-[11px]',
    body: 'text-[9px]',
    pip: 'size-6 text-xs',
    stat: 'text-xs size-6',
  },
  md: {
    frame: 'w-44',
    name: 'text-sm',
    body: 'text-[11px]',
    pip: 'size-8 text-sm',
    stat: 'text-sm size-8',
  },
  lg: {
    frame: 'w-60',
    name: 'text-base',
    body: 'text-xs',
    pip: 'size-10 text-base',
    stat: 'text-base size-10',
  },
};

export interface GameCardProps {
  card: CardDefinition | number;
  size?: CardSize;
  /** Overridden stats, used on the board where buffs and damage apply. */
  attack?: number;
  health?: number;
  maxHealth?: number;
  cost?: number;
  selected?: boolean;
  playable?: boolean;
  targetable?: boolean;
  exhausted?: boolean;
  damaged?: boolean;
  owned?: number;
  className?: string;
  onClick?: () => void;
  interactive?: boolean;
  ariaLabel?: string;
}

function resolveCard(card: CardDefinition | number): CardDefinition {
  return typeof card === 'number' ? getCard(card) : card;
}

export const GameCard = memo(function GameCard({
  card,
  size = 'md',
  attack,
  health,
  maxHealth,
  cost,
  selected,
  playable,
  targetable,
  exhausted,
  damaged,
  owned,
  className,
  onClick,
  interactive = Boolean(onClick),
  ariaLabel,
}: GameCardProps) {
  const definition = resolveCard(card);
  const sizing = SIZES[size];
  const factionColor = FACTION_HEX[definition.faction];
  const rarityColor = RARITY_HEX[definition.rarity];

  const shownCost = cost ?? definition.cost;
  const shownAttack = attack ?? definition.attack;
  const shownHealth = health ?? definition.health;
  const isHurt = shownHealth !== undefined && maxHealth !== undefined && shownHealth < maxHealth;

  const label =
    ariaLabel ??
    `${definition.name}, ${definition.rarity.toLowerCase()} ${definition.type.toLowerCase()}, ` +
      `cost ${shownCost}` +
      (shownAttack !== undefined ? `, ${shownAttack} attack` : '') +
      (shownHealth !== undefined ? `, ${shownHealth} health` : '');

  const frameClasses = cn(
    'group relative isolate flex shrink-0 flex-col overflow-hidden rounded-xl border-2 text-left transition-all duration-200',
    'bg-gradient-to-b from-slate to-obsidian',
    RARITY_BORDER[definition.rarity],
    sizing.frame,
    interactive && 'cursor-pointer hover:-translate-y-1.5 hover:z-10',
    interactive && RARITY_GLOW[definition.rarity],
    selected && 'ring-2 ring-gold-bright ring-offset-2 ring-offset-void -translate-y-1.5 z-10',
    playable && 'ring-1 ring-vitality/70',
    targetable && 'ring-2 ring-danger animate-pulse-ring cursor-crosshair',
    exhausted && 'opacity-55 saturate-50',
    damaged && 'animate-damage',
    className,
  );

  const body = (
    <>
      {/* Artwork */}
      <div className="relative aspect-square w-full overflow-hidden bg-void">
        {/* A generated SVG served from /public: Next's image optimiser has nothing to do for it. */}
        <img
          src={`/cards/${definition.slug}.svg`}
          alt=""
          loading="lazy"
          decoding="async"
          className="size-full object-cover transition-transform duration-300 group-hover:scale-105"
        />
        <div
          className="pointer-events-none absolute inset-x-0 bottom-0 h-1/3 bg-gradient-to-t from-obsidian to-transparent"
          aria-hidden="true"
        />
        <div
          className={cn(
            'absolute left-1.5 top-1.5 flex items-center justify-center rounded-full border-2 border-aether/70 bg-void/90 font-display font-bold text-aether',
            sizing.pip,
          )}
          aria-hidden="true"
        >
          {shownCost}
        </div>
        {owned !== undefined && owned > 0 ? (
          <div className="absolute right-1.5 top-1.5 rounded-md border border-edge-bright bg-void/90 px-1.5 py-0.5 text-[10px] font-semibold text-parchment">
            ×{owned}
          </div>
        ) : null}
      </div>

      {/* Name plate */}
      <div
        className="border-y px-2 py-1"
        style={{ borderColor: `${factionColor}55`, background: `${factionColor}18` }}
      >
        <p className={cn('truncate font-display font-semibold text-parchment', sizing.name)}>
          {definition.name}
        </p>
      </div>

      {/* Text box */}
      <div className={cn('flex-1 px-2 py-1.5', sizing.body)}>
        {size !== 'xs' ? (
          <>
            {/* `min-w-0` on the flex children is what lets them shrink instead of
                overflowing the card frame at the smaller sizes. */}
            <p className="flex min-w-0 items-center gap-1 text-[9px] uppercase tracking-wider text-faint">
              <span style={{ color: rarityColor }} aria-hidden="true">
                ●
              </span>
              <span className={cn('truncate', RARITY_TEXT[definition.rarity])}>
                {definition.rarity}
              </span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{definition.type}</span>
            </p>
            {definition.keywords.length > 0 ? (
              <p className="mt-1 flex flex-wrap gap-1">
                {definition.keywords.map((keyword) => (
                  <span
                    key={keyword}
                    title={KEYWORD_HELP[keyword]}
                    className="rounded bg-slate-light/80 px-1 text-[8px] font-semibold uppercase tracking-wide text-gold-bright"
                  >
                    {keyword}
                  </span>
                ))}
              </p>
            ) : null}
            {definition.abilities.length > 0 && size !== 'sm' ? (
              <p className="mt-1 line-clamp-3 leading-snug text-muted">
                {definition.abilities.map((ability) => ability.description).join(' ')}
              </p>
            ) : null}
          </>
        ) : null}
      </div>

      {/* Stats */}
      {shownAttack !== undefined || shownHealth !== undefined ? (
        <div className="flex items-center justify-between px-1.5 pb-1.5">
          {shownAttack !== undefined ? (
            <span
              className={cn(
                'flex items-center justify-center rounded-full border-2 border-ember/70 bg-void/90 font-display font-bold text-ember-bright',
                sizing.stat,
              )}
              aria-hidden="true"
            >
              {shownAttack}
            </span>
          ) : (
            <span aria-hidden="true" />
          )}
          {shownHealth !== undefined ? (
            <span
              className={cn(
                'flex items-center justify-center rounded-full border-2 bg-void/90 font-display font-bold',
                isHurt ? 'border-danger/80 text-danger' : 'border-vitality/70 text-vitality',
                sizing.stat,
              )}
              aria-hidden="true"
            >
              {shownHealth}
            </span>
          ) : null}
        </div>
      ) : null}
    </>
  );

  if (interactive) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-pressed={selected}
        aria-label={label}
        className={frameClasses}
      >
        {body}
      </button>
    );
  }

  return (
    <div aria-label={label} role="img" className={frameClasses}>
      {body}
    </div>
  );
});

/** The back of a card, for an opponent's hand. */
export function CardBack({ size = 'sm', className }: { size?: CardSize; className?: string }) {
  return (
    <div
      className={cn(
        'aspect-[3/4.4] shrink-0 overflow-hidden rounded-xl border-2 border-edge bg-gradient-to-br from-slate-deep to-void',
        SIZES[size].frame,
        className,
      )}
      aria-hidden="true"
    >
      <div className="flex size-full items-center justify-center">
        <svg viewBox="0 0 60 60" className="size-2/3 opacity-25" aria-hidden="true">
          <polygon
            points="30,6 52,20 52,44 30,58 8,44 8,20"
            fill="none"
            stroke="var(--color-gold)"
            strokeWidth="2"
          />
          <polygon
            points="30,16 43,24 43,40 30,48 17,40 17,24"
            fill="none"
            stroke="var(--color-gold)"
            strokeWidth="1.2"
          />
          <circle cx="30" cy="32" r="5" fill="var(--color-gold)" opacity="0.5" />
        </svg>
      </div>
    </div>
  );
}
