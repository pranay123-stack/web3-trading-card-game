'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';

import { AuthGate } from '@/components/AuthGate';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, Panel, Spinner } from '@/components/ui/primitives';
import { useToast } from '@/components/toast';
import { useDecks } from '@/hooks/useGameData';
import { api } from '@/lib/api';
import { useMatchStore } from '@/lib/match-store';
import { cn, formatDuration } from '@/lib/utils';

export default function MatchmakingPage() {
  return (
    <AuthGate message="Matchmaking needs to know who you are and which deck you are bringing.">
      <Suspense
        fallback={
          <div className="py-24 text-center">
            <Spinner label="Loading…" />
          </div>
        }
      >
        <Matchmaking />
      </Suspense>
    </AuthGate>
  );
}

type Mode = 'RANKED' | 'CASUAL' | 'PRACTICE';

function Matchmaking() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { push } = useToast();
  const { data: decks } = useDecks();

  const {
    connect,
    joinQueue,
    leaveQueue,
    queue,
    queued,
    matchId,
    connection,
    error,
    clearError,
    reset,
  } = useMatchStore();

  const requestedMode = (searchParams.get('mode') ?? 'CASUAL') as Mode;
  const [mode, setMode] = useState<Mode>(requestedMode);
  const [deckId, setDeckId] = useState<string | null>(null);
  const [startingPractice, setStartingPractice] = useState(false);
  const [elapsed, setElapsed] = useState(0);

  const legalDecks = useMemo(() => (decks ?? []).filter((deck) => deck.isValid), [decks]);

  useEffect(() => {
    connect();
  }, [connect]);

  useEffect(() => {
    if (deckId || legalDecks.length === 0) return;
    setDeckId(legalDecks.find((deck) => deck.isActive)?.id ?? legalDecks[0]?.id ?? null);
  }, [legalDecks, deckId]);

  // Once the server pairs us, the socket pushes MATCH_FOUND and the store fills
  // in the id — at which point this page's only job is to get out of the way.
  useEffect(() => {
    if (matchId) router.push(`/battle/${matchId}`);
  }, [matchId, router]);

  useEffect(() => {
    if (!queued) {
      setElapsed(0);
      return;
    }
    const timer = setInterval(() => setElapsed((value) => value + 1000), 1000);
    return () => clearInterval(timer);
  }, [queued]);

  useEffect(
    () => () => {
      if (queued) leaveQueue();
    },
    [queued, leaveQueue],
  );

  const startPractice = useCallback(async () => {
    if (!deckId) return;
    setStartingPractice(true);
    try {
      const result = await api.post<{ matchId: string }>('/matchmaking/practice', { deckId });
      router.push(`/battle/${result.matchId}`);
    } catch (caught) {
      push({
        variant: 'error',
        title: 'Could not start a practice match',
        description: caught instanceof Error ? caught.message : undefined,
      });
      setStartingPractice(false);
    }
  }, [deckId, router, push]);

  if (decks !== undefined && legalDecks.length === 0) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20">
        <EmptyState
          title="No legal deck to bring"
          description="You need a 30-card deck made entirely of cards you own before you can queue."
          action={
            <Link href="/deck-builder">
              <Button variant="gold" size="sm">
                Open the deck builder
              </Button>
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-12">
      <h1 className="font-display text-3xl text-parchment">Find a match</h1>
      <div className="rule-gold mt-3 w-20" aria-hidden="true" />

      {error ? (
        <div
          role="alert"
          className="mt-6 flex items-center justify-between gap-3 rounded-lg border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger"
        >
          {error}
          <button type="button" onClick={clearError} className="text-xs underline">
            Dismiss
          </button>
        </div>
      ) : null}

      {queued ? (
        <Panel className="mt-8 p-8 text-center">
          <div className="flex justify-center">
            <span className="relative flex size-16 items-center justify-center" aria-hidden="true">
              <span className="absolute size-16 animate-ping rounded-full bg-gold/20" />
              <span className="size-12 animate-spin rounded-full border-2 border-edge-bright border-t-gold" />
            </span>
          </div>
          <p className="mt-6 font-display text-xl text-parchment">Searching for an opponent</p>
          <p className="mt-2 font-mono text-2xl text-gold">{formatDuration(elapsed)}</p>

          <dl className="mx-auto mt-6 grid max-w-sm grid-cols-2 gap-3 text-sm">
            <div className="panel-inset p-3">
              <dt className="text-[11px] uppercase tracking-widest text-faint">In queue</dt>
              <dd className="mt-1 font-display text-lg text-parchment">
                {queue?.playersInQueue ?? 1}
              </dd>
            </div>
            <div className="panel-inset p-3">
              <dt className="text-[11px] uppercase tracking-widest text-faint">Rating window</dt>
              <dd className="mt-1 font-display text-lg text-parchment">
                ±{queue?.searchWindow ?? 50}
              </dd>
            </div>
          </dl>

          <p className="mt-4 text-xs leading-relaxed text-muted">
            {mode === 'RANKED'
              ? 'Ranked only ever pairs you with a human. The rating window widens the longer you wait.'
              : 'If nobody joins within twenty seconds, the practice opponent will step in.'}
          </p>

          <Button variant="ghost" className="mt-6" onClick={leaveQueue}>
            Cancel search
          </Button>
        </Panel>
      ) : (
        <>
          {/* Mode */}
          <section className="mt-8">
            <p className="text-[11px] uppercase tracking-widest text-faint">Mode</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              {(
                [
                  {
                    key: 'RANKED',
                    title: 'Ranked',
                    body: 'Rated. Humans only. Counts for the season.',
                  },
                  {
                    key: 'CASUAL',
                    title: 'Casual',
                    body: 'Unrated. Falls back to the AI after 20s.',
                  },
                  { key: 'PRACTICE', title: 'Practice', body: 'Play the AI now. Reduced rewards.' },
                ] as const
              ).map((option) => (
                <button
                  key={option.key}
                  type="button"
                  onClick={() => setMode(option.key)}
                  aria-pressed={mode === option.key}
                  // Without this the accessible name would swallow the whole
                  // description, which makes the control hard to announce and
                  // hard to address by name.
                  aria-label={`${option.title} mode`}
                  className={cn(
                    'rounded-lg border p-4 text-left transition-all',
                    mode === option.key
                      ? 'border-gold bg-gold/10'
                      : 'border-edge hover:border-edge-bright hover:bg-slate/50',
                  )}
                >
                  <p className="font-display text-base text-parchment">{option.title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted">{option.body}</p>
                </button>
              ))}
            </div>
          </section>

          {/* Deck */}
          <section className="mt-8">
            <div className="flex items-center justify-between">
              <p className="text-[11px] uppercase tracking-widest text-faint">Deck</p>
              <Link
                href="/deck-builder"
                className="text-xs text-aether underline underline-offset-4"
              >
                Edit decks
              </Link>
            </div>
            <div className="mt-3 space-y-2">
              {legalDecks.map((deck) => (
                <button
                  key={deck.id}
                  type="button"
                  onClick={() => setDeckId(deck.id)}
                  aria-pressed={deckId === deck.id}
                  aria-label={`Use deck ${deck.name}`}
                  className={cn(
                    'flex w-full items-center justify-between rounded-lg border px-4 py-3 text-left transition-all',
                    deckId === deck.id
                      ? 'border-gold bg-gold/10'
                      : 'border-edge hover:border-edge-bright hover:bg-slate/50',
                  )}
                >
                  <span>
                    <span className="block font-display text-sm text-parchment">{deck.name}</span>
                    <span className="text-xs text-faint">
                      {deck.cardCount} cards · {deck.faction ?? 'Neutral'}
                    </span>
                  </span>
                  {deck.isActive ? <Badge tone="gold">Active</Badge> : null}
                </button>
              ))}
            </div>
          </section>

          <div className="mt-8 flex flex-wrap gap-3">
            <Button
              variant="gold"
              size="lg"
              disabled={!deckId || connection !== 'ready'}
              loading={startingPractice}
              onClick={() => {
                if (!deckId) return;
                reset();
                if (mode === 'PRACTICE') void startPractice();
                else joinQueue(mode, deckId);
              }}
            >
              {mode === 'PRACTICE' ? 'Start practice match' : `Queue for ${mode.toLowerCase()}`}
            </Button>
            <Link href="/game">
              <Button variant="ghost" size="lg">
                Back to hub
              </Button>
            </Link>
          </div>

          {connection !== 'ready' ? (
            <p className="mt-3 text-xs text-muted">
              <Spinner className="mr-2" /> Connecting to the match server…
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}
