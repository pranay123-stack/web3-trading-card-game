'use client';

import { MATCH_RULES, getCard } from '@aetherforge/cards';
import type { EntityView } from '@aetherforge/engine';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { AuthGate } from '@/components/AuthGate';
import { BattleEntity } from '@/components/battle/BattleEntity';
import { BattleLog } from '@/components/battle/BattleLog';
import { HeroPortrait } from '@/components/battle/HeroPortrait';
import { MatchResult } from '@/components/battle/MatchResult';
import { CardBack, GameCard } from '@/components/card/GameCard';
import { Button } from '@/components/ui/button';
import { Panel, Spinner } from '@/components/ui/primitives';
import { useMatchStore } from '@/lib/match-store';
import { useSessionStore } from '@/lib/session-store';
import { cn, formatDuration } from '@/lib/utils';

export default function BattlePage() {
  return (
    <AuthGate message="You need to be signed in to enter a match.">
      <Battle />
    </AuthGate>
  );
}

/**
 * The battle screen.
 *
 * All of the interaction state here is *selection* state — which card in hand is
 * picked up, which attacker is chosen. No game rules live in this component: the
 * legal plays and legal attacks arrive precomputed in the server's view, and the
 * only thing this file decides is what to highlight.
 */
function Battle() {
  const params = useParams<{ matchId: string }>();
  const router = useRouter();
  const matchId = params.matchId;

  const {
    connect,
    joinMatch,
    sendAction,
    view,
    side,
    opponent,
    events,
    outcome,
    rewards,
    turnDeadline,
    connection,
    error,
    clearError,
    reset,
  } = useMatchStore();
  const refreshSession = useSessionStore((state) => state.refresh);

  const [selectedHandCard, setSelectedHandCard] = useState<string | null>(null);
  const [selectedAttacker, setSelectedAttacker] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [mulliganPicks, setMulliganPicks] = useState<string[]>([]);
  const [confirmConcede, setConfirmConcede] = useState(false);

  useEffect(() => {
    connect();
  }, [connect]);

  useEffect(() => {
    if (connection === 'ready' && matchId) joinMatch(matchId);
  }, [connection, matchId, joinMatch]);

  // A one-second tick drives the turn clock. The clock itself is authoritative
  // on the server; this only renders the countdown.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (outcome) void refreshSession();
  }, [outcome, refreshSession]);

  useEffect(() => () => reset(), [reset]);

  const isMyTurn = view?.activePlayer === view?.viewer && view?.status === 'ACTIVE';
  const inMulligan = view?.status === 'MULLIGAN';
  const timeLeft = turnDeadline ? Math.max(0, turnDeadline - now) : null;

  /** The set of refs the currently selected card or attacker may legally hit. */
  const legalTargets = useMemo(() => {
    if (!view) return new Set<string>();
    if (selectedHandCard) {
      const play = view.playable.find((entry) => entry.handInstanceId === selectedHandCard);
      return new Set(play?.legalTargets ?? []);
    }
    if (selectedAttacker) {
      const attack = view.attacks.find((entry) => entry.attackerInstanceId === selectedAttacker);
      return new Set(attack?.targets ?? []);
    }
    return new Set<string>();
  }, [view, selectedHandCard, selectedAttacker]);

  const playableIds = useMemo(
    () => new Set((view?.playable ?? []).map((entry) => entry.handInstanceId)),
    [view],
  );
  const attackerIds = useMemo(
    () => new Set((view?.attacks ?? []).map((entry) => entry.attackerInstanceId)),
    [view],
  );

  /** Entities that took damage in the last batch, for the shake animation. */
  const recentlyDamaged = useMemo(() => {
    const damaged = new Set<string>();
    for (const event of events.slice(-12)) {
      if (event.type === 'DAMAGE_DEALT') damaged.add(event.target);
    }
    return damaged;
  }, [events]);

  const clearSelection = useCallback(() => {
    setSelectedHandCard(null);
    setSelectedAttacker(null);
  }, []);

  const onHandCardClick = useCallback(
    (handInstanceId: string) => {
      if (!isMyTurn) return;
      const play = view?.playable.find((entry) => entry.handInstanceId === handInstanceId);
      if (!play) return;

      setSelectedAttacker(null);
      if (selectedHandCard === handInstanceId) {
        setSelectedHandCard(null);
        return;
      }
      // A card with no target resolves immediately; one that needs a target
      // enters a targeting state instead of guessing.
      if (!play.requiresTarget) {
        sendAction({ type: 'PLAY_CARD', handInstanceId });
        setSelectedHandCard(null);
        return;
      }
      setSelectedHandCard(handInstanceId);
    },
    [isMyTurn, view, selectedHandCard, sendAction],
  );

  const onTargetClick = useCallback(
    (ref: string) => {
      if (selectedHandCard && legalTargets.has(ref)) {
        sendAction({ type: 'PLAY_CARD', handInstanceId: selectedHandCard, target: ref });
        clearSelection();
        return;
      }
      if (selectedAttacker && legalTargets.has(ref)) {
        sendAction({ type: 'ATTACK', attackerInstanceId: selectedAttacker, target: ref });
        clearSelection();
      }
    },
    [selectedHandCard, selectedAttacker, legalTargets, sendAction, clearSelection],
  );

  const onEntityClick = useCallback(
    (entity: EntityView, isFriendly: boolean) => {
      if (legalTargets.has(entity.instanceId)) {
        onTargetClick(entity.instanceId);
        return;
      }
      if (!isMyTurn || !isFriendly) return;
      if (!attackerIds.has(entity.instanceId)) return;
      setSelectedHandCard(null);
      setSelectedAttacker((current) => (current === entity.instanceId ? null : entity.instanceId));
    },
    [legalTargets, onTargetClick, isMyTurn, attackerIds],
  );

  // Escape clears a selection — the standard way out of a targeting mode.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') clearSelection();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clearSelection]);

  if (!view || side === null) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4">
        <Spinner label={connection === 'ready' ? 'Loading the match…' : 'Connecting…'} />
        {connection === 'failed' ? (
          <div className="text-center">
            <p className="text-sm text-danger">Could not reach the match server.</p>
            <Link
              href="/game"
              className="mt-2 inline-block text-sm text-aether underline underline-offset-4"
            >
              Back to the hub
            </Link>
          </div>
        ) : null}
      </div>
    );
  }

  const you = view.you;
  const them = view.opponent;
  const opponentSide = (side === 0 ? 1 : 0) as 0 | 1;

  return (
    <div className="flex min-h-dvh flex-col bg-void">
      {/* The battle screen has no visible title — the board is the interface —
          but it still needs one for assistive technology and document outline. */}
      <h1 className="sr-only">
        Battle against {opponent?.displayName ?? 'your opponent'}, turn {view.turn}
      </h1>

      {/* Top bar */}
      <div className="flex items-center justify-between gap-3 border-b border-edge/60 px-3 py-2">
        <Link
          href="/game"
          className="font-display text-sm text-muted transition-colors hover:text-parchment"
        >
          ← Leave
        </Link>

        <div className="flex items-center gap-3">
          {connection !== 'ready' ? (
            <span className="rounded-full border border-gold/40 bg-gold/10 px-2 py-0.5 text-[10px] uppercase tracking-wider text-gold-bright">
              {connection === 'reconnecting' ? 'Reconnecting…' : connection}
            </span>
          ) : null}
          <span className="text-xs text-faint">
            Turn {view.turn}/{MATCH_RULES.maxTurns}
          </span>
          {timeLeft !== null && view.status === 'ACTIVE' ? (
            <span
              className={cn(
                'rounded-md border px-2 py-0.5 font-mono text-xs',
                timeLeft < 15_000 ? 'border-danger/60 text-danger' : 'border-edge text-muted',
              )}
              aria-label={`${Math.ceil(timeLeft / 1000)} seconds remaining`}
            >
              {formatDuration(timeLeft)}
            </span>
          ) : null}
        </div>

        <Button variant="ghost" size="sm" onClick={() => setConfirmConcede(true)}>
          Concede
        </Button>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 border-b border-danger/40 bg-danger/10 px-4 py-2 text-sm text-danger"
        >
          {error}
          <button type="button" onClick={clearError} className="text-xs underline">
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Board */}
      <div className="flex flex-1 flex-col gap-2 p-2 sm:p-3 lg:flex-row lg:gap-4">
        <div className="flex flex-1 flex-col justify-between gap-3">
          {/* Opponent */}
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-3">
              <HeroPortrait
                player={them}
                name={opponent?.displayName ?? 'Opponent'}
                address={opponent?.address ?? null}
                isBot={opponent?.isBot ?? false}
                isActive={view.activePlayer === opponentSide}
                targetable={legalTargets.has(`hero:${opponentSide}`)}
                recentlyDamaged={recentlyDamaged.has(`hero:${opponentSide}`)}
                {...(legalTargets.has(`hero:${opponentSide}`)
                  ? { onClick: () => onTargetClick(`hero:${opponentSide}`) }
                  : {})}
              />
              <div
                className="flex gap-1 overflow-hidden"
                aria-label={`Opponent has ${them.handCount} cards in hand`}
              >
                {Array.from({ length: Math.min(them.handCount, 8) }, (_, index) => (
                  <CardBack key={index} size="xs" className="w-8 sm:w-10" />
                ))}
              </div>
            </div>

            <BoardRow
              entities={them.board}
              isFriendly={false}
              legalTargets={legalTargets}
              recentlyDamaged={recentlyDamaged}
              onEntityClick={(entity) => onEntityClick(entity, false)}
              emptyLabel="Their board is empty"
            />
          </div>

          {/* Divider */}
          <div className="relative py-1" aria-hidden="true">
            <div className="h-px bg-gradient-to-r from-transparent via-gold/40 to-transparent" />
            <p className="absolute inset-0 -top-2 text-center font-display text-[10px] uppercase tracking-[0.3em] text-faint">
              {inMulligan ? 'Mulligan' : isMyTurn ? 'Your turn' : 'Their turn'}
            </p>
          </div>

          {/* You */}
          <div className="space-y-2">
            <BoardRow
              entities={you.board}
              isFriendly
              legalTargets={legalTargets}
              selectedId={selectedAttacker}
              attackerIds={attackerIds}
              recentlyDamaged={recentlyDamaged}
              onEntityClick={(entity) => onEntityClick(entity, true)}
              emptyLabel="Play a creature to defend yourself"
            />

            <div className="flex items-end justify-between gap-3">
              <HeroPortrait
                player={you}
                name="You"
                isActive={isMyTurn}
                targetable={legalTargets.has(`hero:${side}`)}
                recentlyDamaged={recentlyDamaged.has(`hero:${side}`)}
                {...(legalTargets.has(`hero:${side}`)
                  ? { onClick: () => onTargetClick(`hero:${side}`) }
                  : {})}
              />

              {view.status === 'ACTIVE' ? (
                <Button
                  variant={isMyTurn ? 'gold' : 'ghost'}
                  disabled={!isMyTurn}
                  onClick={() => {
                    clearSelection();
                    sendAction({ type: 'END_TURN' });
                  }}
                >
                  {isMyTurn ? 'End turn' : 'Waiting…'}
                </Button>
              ) : null}
            </div>

            {/* Hand */}
            {inMulligan ? (
              <MulliganTray
                hand={you.hand}
                picks={mulliganPicks}
                onToggle={(instanceId) =>
                  setMulliganPicks((current) =>
                    current.includes(instanceId)
                      ? current.filter((id) => id !== instanceId)
                      : current.length < MATCH_RULES.mulliganLimit
                        ? [...current, instanceId]
                        : current,
                  )
                }
                done={you.mulliganDone}
                onConfirm={() => {
                  sendAction({ type: 'MULLIGAN', replace: mulliganPicks });
                  setMulliganPicks([]);
                }}
              />
            ) : (
              <div className="scrollbar-thin flex min-h-[9rem] items-end gap-2 overflow-x-auto pb-1 pt-2">
                {you.hand.length === 0 ? (
                  <p className="w-full py-8 text-center text-xs text-faint">Your hand is empty.</p>
                ) : (
                  you.hand.map((card) =>
                    card.cardId === undefined ? null : (
                      <GameCard
                        key={card.instanceId}
                        card={card.cardId}
                        cost={card.cost ?? getCard(card.cardId).cost}
                        size="sm"
                        playable={isMyTurn && playableIds.has(card.instanceId)}
                        selected={selectedHandCard === card.instanceId}
                        exhausted={isMyTurn && !playableIds.has(card.instanceId)}
                        className="animate-card-draw"
                        onClick={() => onHandCardClick(card.instanceId)}
                      />
                    ),
                  )
                )}
              </div>
            )}
          </div>
        </div>

        {/* Log */}
        <aside className="h-40 shrink-0 lg:h-auto lg:w-72">
          <BattleLog events={events} viewerSide={side} />
        </aside>
      </div>

      {/* Targeting hint */}
      {selectedHandCard || selectedAttacker ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-24 z-40 flex justify-center">
          <p className="rounded-full border border-gold/50 bg-void/95 px-4 py-2 text-xs text-gold-bright shadow-lg">
            Choose a target · press Escape to cancel
          </p>
        </div>
      ) : null}

      {outcome ? (
        <MatchResult
          outcome={outcome}
          viewerSide={side}
          rewards={rewards}
          onPlayAgain={() => {
            reset();
            router.push('/matchmaking');
          }}
        />
      ) : null}

      {confirmConcede ? (
        <div className="fixed inset-0 z-90 flex items-center justify-center bg-void/85 p-4">
          <Panel
            className="w-full max-w-sm p-6 text-center"
            role="dialog"
            aria-modal="true"
            aria-label="Confirm concede"
          >
            <p className="font-display text-lg text-parchment">Concede this match?</p>
            <p className="mt-2 text-sm text-muted">
              It counts as a loss, and in a ranked match your rating will drop.
            </p>
            <div className="mt-5 flex gap-2">
              <Button variant="ghost" className="flex-1" onClick={() => setConfirmConcede(false)}>
                Keep playing
              </Button>
              <Button
                variant="danger"
                className="flex-1"
                onClick={() => {
                  setConfirmConcede(false);
                  sendAction({ type: 'CONCEDE' });
                }}
              >
                Concede
              </Button>
            </div>
          </Panel>
        </div>
      ) : null}
    </div>
  );
}

function BoardRow({
  entities,
  isFriendly,
  legalTargets,
  selectedId,
  attackerIds,
  recentlyDamaged,
  onEntityClick,
  emptyLabel,
}: {
  entities: readonly EntityView[];
  isFriendly: boolean;
  legalTargets: Set<string>;
  selectedId?: string | null;
  attackerIds?: Set<string>;
  recentlyDamaged: Set<string>;
  onEntityClick: (entity: EntityView) => void;
  emptyLabel: string;
}) {
  return (
    <div
      className={cn(
        'flex min-h-[7.5rem] items-center gap-2 rounded-lg border border-dashed px-2 py-2',
        isFriendly ? 'border-vitality/20 bg-vitality/[0.03]' : 'border-danger/20 bg-danger/[0.03]',
        'overflow-x-auto scrollbar-thin',
      )}
      aria-label={isFriendly ? 'Your board' : 'Opponent board'}
    >
      {entities.length === 0 ? (
        <p className="w-full text-center text-xs text-faint">{emptyLabel}</p>
      ) : (
        entities.map((entity) => (
          <BattleEntity
            key={entity.instanceId}
            entity={entity}
            isFriendly={isFriendly}
            canAct={isFriendly && (attackerIds?.has(entity.instanceId) ?? false)}
            selected={selectedId === entity.instanceId}
            targetable={legalTargets.has(entity.instanceId)}
            recentlyDamaged={recentlyDamaged.has(entity.instanceId)}
            onClick={() => onEntityClick(entity)}
          />
        ))
      )}
    </div>
  );
}

function MulliganTray({
  hand,
  picks,
  onToggle,
  onConfirm,
  done,
}: {
  hand: readonly { instanceId: string; cardId?: number; cost?: number }[];
  picks: string[];
  onToggle: (instanceId: string) => void;
  onConfirm: () => void;
  done: boolean;
}) {
  if (done) {
    return (
      <div className="flex min-h-[9rem] flex-col items-center justify-center gap-2">
        <Spinner label="Waiting for your opponent to mulligan…" />
      </div>
    );
  }

  return (
    <div className="flex min-h-[9rem] flex-col gap-2">
      <p className="text-center text-xs text-muted">
        Choose up to {MATCH_RULES.mulliganLimit} cards to shuffle back, then confirm.
      </p>
      <div className="flex flex-wrap items-end justify-center gap-2">
        {hand.map((card) =>
          card.cardId === undefined ? null : (
            <GameCard
              key={card.instanceId}
              card={card.cardId}
              size="sm"
              selected={picks.includes(card.instanceId)}
              className={cn(picks.includes(card.instanceId) && 'opacity-60')}
              onClick={() => onToggle(card.instanceId)}
              ariaLabel={`${picks.includes(card.instanceId) ? 'Keep' : 'Replace'} this card`}
            />
          ),
        )}
      </div>
      <div className="flex justify-center">
        <Button variant="gold" size="sm" onClick={onConfirm}>
          {picks.length === 0 ? 'Keep this hand' : `Replace ${picks.length}`}
        </Button>
      </div>
    </div>
  );
}
