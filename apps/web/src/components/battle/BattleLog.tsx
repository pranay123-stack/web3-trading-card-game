'use client';

import { findCard } from '@aetherforge/cards';
import type { MatchEvent } from '@aetherforge/engine';
import { useEffect, useRef } from 'react';

/**
 * A running description of what happened.
 *
 * Card games are full of simultaneous effects — a battlecry that sweeps the
 * board, a deathrattle chain — and animation alone cannot convey the order.
 * The log is also the accessible channel: it is a live region, so a screen
 * reader announces each event as it resolves.
 */
export function BattleLog({ events, viewerSide }: { events: MatchEvent[]; viewerSide: 0 | 1 }) {
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [events.length]);

  const lines = events
    .map(describe)
    .filter((line): line is { text: string; tone: string } => line !== null);

  return (
    <div className="panel-inset flex h-full flex-col overflow-hidden">
      <p className="border-b border-edge/60 px-3 py-2 text-[11px] uppercase tracking-widest text-faint">
        Battle log
      </p>
      <div
        className="scrollbar-thin flex-1 space-y-1 overflow-y-auto px-3 py-2"
        aria-live="polite"
        aria-atomic="false"
      >
        {lines.length === 0 ? (
          <p className="py-4 text-center text-xs text-faint">The match is about to begin.</p>
        ) : (
          lines.slice(-40).map((line, index) => (
            <p key={index} className={`text-xs leading-relaxed ${line.tone}`}>
              {line.text}
            </p>
          ))
        )}
        <div ref={endRef} />
      </div>
    </div>
  );

  function describe(event: MatchEvent): { text: string; tone: string } | null {
    const who = (side: 0 | 1): string => (side === viewerSide ? 'You' : 'Opponent');
    const cardName = (cardId: number): string => findCard(cardId)?.name ?? 'a card';

    switch (event.type) {
      case 'MATCH_STARTED':
        return { text: `${who(event.firstPlayer)} go first.`, tone: 'text-gold-bright' };
      case 'TURN_STARTED':
        return {
          text: `— Turn ${event.turn}: ${who(event.side).toLowerCase()} to act —`,
          tone: 'text-faint',
        };
      case 'CARD_PLAYED':
        return {
          text: `${who(event.side)} played ${cardName(event.cardId)}.`,
          tone: 'text-parchment',
        };
      case 'ENTITY_SUMMONED':
        return { text: `${cardName(event.cardId)} enters the battlefield.`, tone: 'text-muted' };
      case 'ATTACK_DECLARED':
        return { text: 'An attack is declared.', tone: 'text-muted' };
      case 'DAMAGE_DEALT':
        return {
          text: `${event.amount} damage dealt${event.target.startsWith('hero:') ? ' to a hero' : ''}.`,
          tone: 'text-danger',
        };
      case 'DAMAGE_PREVENTED':
        return { text: 'Ward absorbed the damage.', tone: 'text-gold-bright' };
      case 'HEALED':
        return { text: `${event.amount} health restored.`, tone: 'text-vitality' };
      case 'ENTITY_DIED':
        return { text: `${cardName(event.cardId)} was destroyed.`, tone: 'text-faction-umbral' };
      case 'STATUS_APPLIED':
        return { text: `${event.status.toLowerCase()} applied.`, tone: 'text-aether' };
      case 'BUFF_APPLIED':
        return {
          text: `Buff: +${event.attack}/+${event.health}${event.permanent ? '' : ' this turn'}.`,
          tone: 'text-vitality',
        };
      case 'ABILITY_TRIGGERED':
        return { text: `${event.name} triggers.`, tone: 'text-gold-bright' };
      case 'FATIGUE':
        return {
          text: `${who(event.side)} take ${event.amount} fatigue damage.`,
          tone: 'text-danger',
        };
      case 'CARD_DISCARDED':
        return { text: `${cardName(event.cardId)} was discarded.`, tone: 'text-muted' };
      case 'HAND_OVERFLOW':
        return { text: 'A drawn card was lost — hand was full.', tone: 'text-muted' };
      case 'CONTROL_CHANGED':
        return { text: 'A creature changed sides.', tone: 'text-faction-umbral' };
      case 'MATCH_ENDED':
        return {
          text:
            event.outcome.winner === null
              ? 'The match is a draw.'
              : `${who(event.outcome.winner)} win by ${event.outcome.reason.toLowerCase().replace(/_/g, ' ')}.`,
          tone: 'text-gold-bright',
        };
      default:
        return null;
    }
  }
}
