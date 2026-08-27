'use client';

import { MAX_SUPPLY_BY_RARITY, type CardDefinition } from '@aetherforge/cards';
import { useEffect, useRef } from 'react';

import { GameCard } from '@/components/card/GameCard';
import { Badge } from '@/components/ui/primitives';
import { useCardActivity } from '@/hooks/useGameData';
import { FACTION_HEX, KEYWORD_HELP, RARITY_TEXT } from '@/lib/theme';
import { formatEth, formatNumber, shortAddress, timeAgo } from '@/lib/utils';

/**
 * The card inspector.
 *
 * A real modal: it traps focus, closes on Escape and on backdrop click, and
 * restores focus to whatever opened it. Card games are keyboard-heavy and a
 * dialog that swallows the keyboard is worse than no dialog.
 */
export function CardDetailModal({
  card,
  owned,
  onClose,
}: {
  card: CardDefinition | null;
  owned: number;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const previouslyFocused = useRef<HTMLElement | null>(null);
  const { data: activity } = useCardActivity(card?.id ?? null);

  useEffect(() => {
    if (!card) return;
    previouslyFocused.current = document.activeElement as HTMLElement;
    dialogRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        onClose();
        return;
      }
      if (event.key !== 'Tab' || !dialogRef.current) return;
      const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
        'button, a[href], input, select, [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      previouslyFocused.current?.focus();
    };
  }, [card, onClose]);

  if (!card) return null;

  const factionColor = FACTION_HEX[card.faction];

  return (
    <div
      className="fixed inset-0 z-90 flex items-center justify-center bg-void/85 p-4 backdrop-blur-sm animate-fade-in"
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={`${card.name} details`}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        className="panel relative max-h-[90dvh] w-full max-w-3xl overflow-y-auto scrollbar-thin p-6 focus:outline-none"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-3 top-3 rounded-md p-2 text-faint transition-colors hover:bg-slate-light hover:text-parchment"
        >
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
            <path
              d="M1 1l12 12M13 1L1 13"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </button>

        <div className="grid gap-6 sm:grid-cols-[auto_1fr]">
          <div className="mx-auto sm:mx-0">
            <GameCard card={card} size="lg" owned={owned} />
          </div>

          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-widest" style={{ color: factionColor }}>
              {card.faction} · {card.element}
            </p>
            <h2 className="mt-1 font-display text-2xl text-parchment">{card.name}</h2>
            <p className={`mt-1 text-sm ${RARITY_TEXT[card.rarity]}`}>
              {card.rarity} {card.type}
            </p>

            <p className="mt-4 text-sm leading-relaxed text-muted">{card.description}</p>
            <p className="mt-2 text-sm italic leading-relaxed text-faint">{card.flavor}</p>

            {card.abilities.length > 0 ? (
              <div className="mt-5">
                <p className="text-[11px] uppercase tracking-widest text-faint">Abilities</p>
                <ul className="mt-2 space-y-2">
                  {card.abilities.map((ability) => (
                    <li key={ability.id} className="panel-inset p-3">
                      <p className="text-sm font-medium text-gold-bright">{ability.name}</p>
                      <p className="mt-1 text-xs leading-relaxed text-muted">
                        {ability.description}
                      </p>
                      <p className="mt-1 text-[10px] uppercase tracking-widest text-faint">
                        {ability.trigger.replace(/_/g, ' ')}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {card.keywords.length > 0 ? (
              <div className="mt-5">
                <p className="text-[11px] uppercase tracking-widest text-faint">Keywords</p>
                <ul className="mt-2 space-y-1.5">
                  {card.keywords.map((keyword) => (
                    <li key={keyword} className="text-xs text-muted">
                      <span className="font-semibold text-gold-bright">{keyword}</span> —{' '}
                      {KEYWORD_HELP[keyword]}
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <dl className="mt-5 grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt className="text-[11px] uppercase tracking-widest text-faint">Token id</dt>
                <dd className="mt-0.5 font-mono text-parchment">{card.id}</dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-widest text-faint">Max supply</dt>
                <dd className="mt-0.5 text-parchment">
                  {formatNumber(MAX_SUPPLY_BY_RARITY[card.rarity])}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-widest text-faint">You own</dt>
                <dd className="mt-0.5 text-parchment">{owned}</dd>
              </div>
            </dl>

            {activity ? (
              <div className="mt-5">
                <p className="text-[11px] uppercase tracking-widest text-faint">Market</p>
                {activity.floorWei ? (
                  <p className="mt-1 text-sm text-parchment">
                    Floor: <span className="text-gold">{formatEth(activity.floorWei)} ETH</span>
                  </p>
                ) : (
                  <p className="mt-1 text-sm text-muted">No active listings.</p>
                )}
                {activity.sales.length > 0 ? (
                  <ul className="mt-2 space-y-1">
                    {activity.sales.slice(0, 4).map((sale) => (
                      <li key={sale.txHash} className="flex justify-between text-xs text-muted">
                        <span>
                          {shortAddress(sale.seller, 4, 3)} → {shortAddress(sale.buyer, 4, 3)}
                        </span>
                        <span className="text-parchment">
                          {formatEth(sale.totalPriceWei)} ETH · {timeAgo(sale.soldAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}

            {card.token ? <Badge className="mt-4">Match-only token · not collectible</Badge> : null}
          </div>
        </div>
      </div>
    </div>
  );
}
