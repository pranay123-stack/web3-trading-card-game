'use client';

import { getCard } from '@aetherforge/cards';
import type { EntityView } from '@aetherforge/engine';

import { KEYWORD_HELP, RARITY_HEX } from '@/lib/theme';
import { cn } from '@/lib/utils';

/**
 * A creature or structure in play.
 *
 * Board entities are rendered smaller and denser than a hand card: what matters
 * mid-combat is attack, health, and whether the thing can act — not its flavour
 * text. Status is shown as icons rather than words so the board stays readable
 * at a glance.
 */
export function BattleEntity({
  entity,
  isFriendly,
  canAct,
  selected,
  targetable,
  recentlyDamaged,
  onClick,
}: {
  entity: EntityView;
  isFriendly: boolean;
  canAct?: boolean;
  selected?: boolean;
  targetable?: boolean;
  recentlyDamaged?: boolean;
  onClick?: () => void;
}) {
  const card = getCard(entity.cardId);
  const isStructure = entity.kind === 'STRUCTURE';
  const hurt = entity.health < entity.maxHealth;

  const statuses: { key: string; label: string; className: string }[] = [];
  if (entity.frozen) statuses.push({ key: 'frozen', label: '❄', className: 'text-aether' });
  if (entity.poison > 0)
    statuses.push({ key: 'poison', label: `☠${entity.poison}`, className: 'text-faction-umbral' });
  if (entity.burn > 0)
    statuses.push({ key: 'burn', label: `🔥${entity.burn}`, className: 'text-ember-bright' });
  if (entity.wardCharges > 0)
    statuses.push({ key: 'ward', label: '◈', className: 'text-gold-bright' });
  if (entity.silenced) statuses.push({ key: 'silenced', label: '🚫', className: 'text-faint' });

  const label =
    `${card.name}, ${entity.attack} attack, ${entity.health} of ${entity.maxHealth} health` +
    (entity.keywords.length ? `, ${entity.keywords.join(', ')}` : '') +
    (entity.frozen ? ', frozen' : '') +
    (canAct ? ', ready to attack' : '');

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      aria-label={label}
      aria-pressed={selected}
      className={cn(
        'group relative flex w-[4.5rem] shrink-0 flex-col overflow-hidden rounded-lg border-2 bg-gradient-to-b from-slate to-obsidian transition-all duration-150 sm:w-20 md:w-24',
        isStructure ? 'border-faction-ironclad/60' : 'border-edge',
        canAct && 'border-vitality/80 shadow-[0_0_14px_-4px_rgba(79,191,122,0.9)]',
        selected && 'ring-2 ring-gold-bright -translate-y-1.5',
        targetable && 'ring-2 ring-danger animate-pulse-ring cursor-crosshair',
        entity.frozen && 'saturate-50 brightness-90',
        recentlyDamaged && 'animate-damage',
        onClick ? 'cursor-pointer hover:-translate-y-1' : 'cursor-default',
      )}
    >
      <div className="relative aspect-square w-full overflow-hidden">
        {/* A generated SVG served from /public; no optimisation applies. */}
        <img
          src={`/cards/${card.slug}.svg`}
          alt=""
          className="size-full object-cover"
          loading="lazy"
        />
        {entity.frozen ? (
          <div className="absolute inset-0 bg-aether/25 backdrop-blur-[1px]" aria-hidden="true" />
        ) : null}
        {entity.keywords.includes('STEALTH') && isFriendly ? (
          <div className="absolute inset-0 bg-faction-umbral/25" aria-hidden="true" />
        ) : null}

        {/* Keyword pips down the left edge */}
        {entity.keywords.length > 0 ? (
          <div className="absolute left-0.5 top-0.5 flex flex-col gap-0.5" aria-hidden="true">
            {entity.keywords.slice(0, 3).map((keyword) => (
              <span
                key={keyword}
                title={KEYWORD_HELP[keyword]}
                className="rounded bg-void/85 px-1 text-[7px] font-bold uppercase leading-tight text-gold-bright"
              >
                {keyword.slice(0, 4)}
              </span>
            ))}
          </div>
        ) : null}

        {/* Status icons */}
        {statuses.length > 0 ? (
          <div className="absolute right-0.5 top-0.5 flex flex-col gap-0.5" aria-hidden="true">
            {statuses.map((status) => (
              <span
                key={status.key}
                className={cn('rounded bg-void/85 px-1 text-[9px] leading-tight', status.className)}
              >
                {status.label}
              </span>
            ))}
          </div>
        ) : null}
      </div>

      <div
        className="truncate border-t px-1 py-0.5 text-[8px] font-medium text-parchment"
        style={{ borderColor: `${RARITY_HEX[card.rarity]}55` }}
      >
        {card.name}
      </div>

      <div className="flex items-center justify-between px-1 pb-1">
        {!isStructure ? (
          <span className="flex size-5 items-center justify-center rounded-full border border-ember/70 bg-void/90 text-[10px] font-bold text-ember-bright">
            {entity.attack}
          </span>
        ) : (
          <span className="text-[8px] uppercase tracking-wider text-faction-ironclad">Struct</span>
        )}
        <span
          className={cn(
            'flex size-5 items-center justify-center rounded-full border bg-void/90 text-[10px] font-bold',
            hurt ? 'border-danger/80 text-danger' : 'border-vitality/70 text-vitality',
          )}
        >
          {entity.health}
        </span>
      </div>
    </button>
  );
}
