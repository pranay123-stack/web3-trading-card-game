'use client';

import {
  CARD_TYPES,
  COLLECTIBLE_CARDS,
  DECK_RULES,
  FACTIONS,
  RARITIES,
  getCard,
  type CardDefinition,
} from '@aetherforge/cards';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { AuthGate } from '@/components/AuthGate';
import { GameCard } from '@/components/card/GameCard';
import { useToast } from '@/components/toast';
import { Button } from '@/components/ui/button';
import { Badge, EmptyState, Panel, SectionHeading, Skeleton } from '@/components/ui/primitives';
import {
  useActivateDeck,
  useCollection,
  useDecks,
  useDeleteDeck,
  useSaveDeck,
} from '@/hooks/useGameData';
import { FACTION_HEX, RARITY_TEXT } from '@/lib/theme';
import { cn } from '@/lib/utils';

interface DeckEntry {
  cardId: number;
  count: number;
}

export default function DeckBuilderPage() {
  return (
    <AuthGate message="Deck building needs to check what you own on-chain.">
      <DeckBuilder />
    </AuthGate>
  );
}

function DeckBuilder() {
  const { data: collection, isLoading: loadingCollection } = useCollection();
  const { data: decks } = useDecks();
  const saveDeck = useSaveDeck();
  const deleteDeck = useDeleteDeck();
  const activateDeck = useActivateDeck();
  const { push } = useToast();

  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('New Deck');
  const [entries, setEntries] = useState<DeckEntry[]>([]);
  const [search, setSearch] = useState('');
  const [faction, setFaction] = useState('ALL');
  const [rarity, setRarity] = useState('ALL');
  const [cardType, setCardType] = useState('ALL');

  const ownedMap = useMemo(
    () => new Map((collection?.owned ?? []).map((entry) => [entry.cardId, entry.quantity])),
    [collection],
  );

  const total = entries.reduce((sum, entry) => sum + entry.count, 0);

  /**
   * Validation runs entirely client-side against the *same* rules module the
   * server uses, so the builder can respond to every keystroke without a round
   * trip. The server re-validates on save and again at matchmaking — this is a
   * convenience, never the authority.
   */
  const validation = useMemo(() => {
    const errors: string[] = [];
    const factions = new Set<string>();
    let creatures = 0;

    for (const entry of entries) {
      const card = getCard(entry.cardId);
      const limit =
        card.rarity === 'LEGENDARY' ? DECK_RULES.maxCopiesLegendary : DECK_RULES.maxCopiesDefault;
      if (entry.count > limit) {
        errors.push(`${card.name} is limited to ${limit} ${limit === 1 ? 'copy' : 'copies'}`);
      }
      const owned = ownedMap.get(entry.cardId) ?? 0;
      if (owned < entry.count) {
        errors.push(`You own ${owned} × ${card.name} but the deck uses ${entry.count}`);
      }
      if (card.faction !== 'NEUTRAL') factions.add(card.faction);
      if (card.type === 'CREATURE') creatures += entry.count;
    }

    if (total !== DECK_RULES.size)
      errors.push(`A deck must be exactly ${DECK_RULES.size} cards (currently ${total})`);
    if (factions.size > 1)
      errors.push(
        `A deck may use one faction plus neutrals; this mixes ${[...factions].join(', ')}`,
      );
    if (creatures < DECK_RULES.minCreatures) {
      errors.push(
        `A deck needs at least ${DECK_RULES.minCreatures} creatures (currently ${creatures})`,
      );
    }

    return {
      valid: errors.length === 0,
      errors,
      faction: factions.size === 1 ? [...factions][0] : null,
      creatures,
    };
  }, [entries, ownedMap, total]);

  /** The mana curve, which is the single most useful thing to see while building. */
  const curve = useMemo(() => {
    const buckets = new Array<number>(9).fill(0);
    for (const entry of entries) {
      const cost = Math.min(8, getCard(entry.cardId).cost);
      buckets[cost] = (buckets[cost] ?? 0) + entry.count;
    }
    return buckets;
  }, [entries]);

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    return COLLECTIBLE_CARDS.filter((card) => {
      if ((ownedMap.get(card.id) ?? 0) === 0) return false;
      if (faction !== 'ALL' && card.faction !== faction) return false;
      if (rarity !== 'ALL' && card.rarity !== rarity) return false;
      if (cardType !== 'ALL' && card.type !== cardType) return false;
      if (query && !card.name.toLowerCase().includes(query)) return false;
      // Once a faction is committed, hide cards that would make the deck illegal.
      if (validation.faction && card.faction !== 'NEUTRAL' && card.faction !== validation.faction) {
        return false;
      }
      return true;
    }).sort((a, b) => a.cost - b.cost || a.name.localeCompare(b.name));
  }, [search, faction, rarity, cardType, ownedMap, validation.faction]);

  const addCard = useCallback(
    (card: CardDefinition) => {
      setEntries((current) => {
        const existing = current.find((entry) => entry.cardId === card.id);
        const limit =
          card.rarity === 'LEGENDARY' ? DECK_RULES.maxCopiesLegendary : DECK_RULES.maxCopiesDefault;
        const owned = ownedMap.get(card.id) ?? 0;
        const max = Math.min(limit, owned);
        const currentTotal = current.reduce((sum, entry) => sum + entry.count, 0);
        if (currentTotal >= DECK_RULES.size) return current;
        if (existing) {
          if (existing.count >= max) return current;
          return current.map((entry) =>
            entry.cardId === card.id ? { ...entry, count: entry.count + 1 } : entry,
          );
        }
        if (max < 1) return current;
        return [...current, { cardId: card.id, count: 1 }];
      });
    },
    [ownedMap],
  );

  const removeCard = useCallback((cardId: number) => {
    setEntries((current) =>
      current
        .map((entry) => (entry.cardId === cardId ? { ...entry, count: entry.count - 1 } : entry))
        .filter((entry) => entry.count > 0),
    );
  }, []);

  const loadDeck = useCallback(
    (deckId: string) => {
      const deck = decks?.find((entry) => entry.id === deckId);
      if (!deck) return;
      setEditingId(deck.id);
      setName(deck.name);
      setEntries(deck.cards.map((card) => ({ cardId: card.cardId, count: card.count })));
    },
    [decks],
  );

  const newDeck = useCallback(() => {
    setInitialised(true);
    setEditingId(null);
    setName('New Deck');
    setEntries([]);
  }, []);

  /**
   * What the builder opens with.
   *
   * A returning player gets their active deck loaded, because opening an empty
   * editor when you already have decks is the wrong default — you almost always
   * came here to adjust one. A brand-new player gets an autofill from the cards
   * they own, so the first visit is not a blank thirty-card wall.
   */
  const [initialised, setInitialised] = useState(false);

  useEffect(() => {
    if (initialised || decks === undefined) return;
    const existing = decks.find((deck) => deck.isActive) ?? decks[0];
    if (!existing) return;
    setInitialised(true);
    setEditingId(existing.id);
    setName(existing.name);
    setEntries(existing.cards.map((card) => ({ cardId: card.cardId, count: card.count })));
  }, [decks, initialised]);

  useEffect(() => {
    if (entries.length > 0 || !collection || collection.owned.length === 0 || decks === undefined)
      return;
    if (decks.length > 0) return;
    setInitialised(true);
    const owned = collection.owned.filter((entry) => entry.quantity > 0);
    const filled: DeckEntry[] = [];
    let count = 0;
    for (const entry of owned) {
      const card = getCard(entry.cardId);
      const limit =
        card.rarity === 'LEGENDARY' ? DECK_RULES.maxCopiesLegendary : DECK_RULES.maxCopiesDefault;
      const take = Math.min(entry.quantity, limit, DECK_RULES.size - count);
      if (take <= 0) continue;
      filled.push({ cardId: entry.cardId, count: take });
      count += take;
      if (count >= DECK_RULES.size) break;
    }
    if (filled.length > 0) setEntries(filled);
  }, [collection, decks, entries.length]);

  const onSave = async (): Promise<void> => {
    try {
      const result = await saveDeck.mutateAsync({
        ...(editingId ? { id: editingId } : {}),
        name: name.trim() || 'Unnamed Deck',
        cards: entries,
      });
      setEditingId(result.deck.id);
      push({
        variant: result.deck.isValid ? 'success' : 'info',
        title: result.deck.isValid ? 'Deck saved' : 'Deck saved, but not legal yet',
        description: result.deck.isValid ? undefined : result.deck.errors[0]?.message,
      });
    } catch (error) {
      push({
        variant: 'error',
        title: 'Could not save the deck',
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  return (
    <div className="mx-auto max-w-[100rem] px-4 py-10">
      <SectionHeading
        as="h1"
        title="Deck builder"
        subtitle={`${DECK_RULES.size} cards · one faction plus neutrals · two copies of anything, one of a legendary`}
        action={
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={newDeck}>
              New deck
            </Button>
            <Link href="/collection">
              <Button variant="ghost" size="sm">
                Collection →
              </Button>
            </Link>
          </div>
        }
      />

      {collection && collection.owned.length === 0 ? (
        <EmptyState
          title="You have no cards yet"
          description="Claim your starter deck first — it arrives as a complete 30-card playset."
          action={
            <Link href="/game">
              <Button variant="gold" size="sm">
                Claim starter deck
              </Button>
            </Link>
          }
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
          {/* Card pool */}
          <div>
            <Panel className="mb-4 p-3">
              <div className="grid gap-3 sm:grid-cols-4">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] uppercase tracking-widest text-faint">Search</span>
                  <input
                    type="search"
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Card name"
                    className="h-9 rounded-md border border-edge bg-void/60 px-3 text-sm text-parchment placeholder:text-faint focus:border-gold focus:outline-none"
                  />
                </label>
                <PoolSelect
                  label="Faction"
                  value={faction}
                  onChange={setFaction}
                  options={['ALL', ...FACTIONS]}
                />
                <PoolSelect
                  label="Rarity"
                  value={rarity}
                  onChange={setRarity}
                  options={['ALL', ...RARITIES]}
                />
                <PoolSelect
                  label="Type"
                  value={cardType}
                  onChange={setCardType}
                  options={['ALL', ...CARD_TYPES]}
                />
              </div>
              {validation.faction ? (
                <p className="mt-2 text-xs text-muted">
                  Locked to{' '}
                  <span
                    style={{ color: FACTION_HEX[validation.faction as keyof typeof FACTION_HEX] }}
                  >
                    {validation.faction}
                  </span>{' '}
                  — other faction cards are hidden while this deck has one.
                </p>
              ) : null}
            </Panel>

            {loadingCollection ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
                {Array.from({ length: 10 }, (_, index) => (
                  <Skeleton key={index} className="aspect-[3/4.4]" />
                ))}
              </div>
            ) : visible.length === 0 ? (
              <EmptyState title="No cards match" description="Try clearing a filter." />
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
                {visible.map((card) => {
                  const inDeck = entries.find((entry) => entry.cardId === card.id)?.count ?? 0;
                  const owned = ownedMap.get(card.id) ?? 0;
                  const limit =
                    card.rarity === 'LEGENDARY'
                      ? DECK_RULES.maxCopiesLegendary
                      : DECK_RULES.maxCopiesDefault;
                  const maxed = inDeck >= Math.min(limit, owned) || total >= DECK_RULES.size;
                  return (
                    <div key={card.id} className="relative">
                      <GameCard
                        card={card}
                        size="sm"
                        owned={owned}
                        className={cn('w-full', maxed && 'opacity-55')}
                        onClick={() => addCard(card)}
                        ariaLabel={`Add ${card.name} to deck. ${inDeck} of ${Math.min(limit, owned)} in deck.`}
                      />
                      {inDeck > 0 ? (
                        <span className="pointer-events-none absolute -right-1 -top-1 flex size-6 items-center justify-center rounded-full border border-gold bg-void text-xs font-bold text-gold">
                          {inDeck}
                        </span>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Deck panel */}
          <aside className="lg:sticky lg:top-20 lg:h-fit">
            <Panel className="p-4">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] uppercase tracking-widest text-faint">Deck name</span>
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={40}
                  className="h-9 rounded-md border border-edge bg-void/60 px-3 text-sm text-parchment focus:border-gold focus:outline-none"
                />
              </label>

              <div className="mt-3 flex items-center justify-between">
                <span
                  className={cn(
                    'font-display text-2xl',
                    total === DECK_RULES.size ? 'text-vitality' : 'text-gold',
                  )}
                >
                  {total}
                  <span className="text-sm text-faint">/{DECK_RULES.size}</span>
                </span>
                {validation.valid ? (
                  <Badge tone="success">Legal</Badge>
                ) : (
                  <Badge tone="danger">
                    {validation.errors.length} issue{validation.errors.length === 1 ? '' : 's'}
                  </Badge>
                )}
              </div>

              {/* Mana curve */}
              <div className="mt-4">
                <p className="text-[11px] uppercase tracking-widest text-faint">Curve</p>
                <div className="mt-2 flex h-16 items-end gap-1">
                  {curve.map((count, cost) => {
                    const peak = Math.max(1, ...curve);
                    return (
                      <div key={cost} className="flex flex-1 flex-col items-center gap-1">
                        <div
                          className="w-full rounded-t bg-aether/70 transition-[height]"
                          style={{
                            height: `${(count / peak) * 100}%`,
                            minHeight: count > 0 ? '4px' : '0',
                          }}
                          title={`${count} card${count === 1 ? '' : 's'} at cost ${cost}${cost === 8 ? '+' : ''}`}
                        />
                        <span className="text-[9px] text-faint">{cost === 8 ? '8+' : cost}</span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Errors */}
              {validation.errors.length > 0 ? (
                <ul className="mt-4 space-y-1" aria-live="polite">
                  {validation.errors.slice(0, 4).map((error) => (
                    <li key={error} className="text-xs text-danger">
                      • {error}
                    </li>
                  ))}
                </ul>
              ) : null}

              {/* Card list */}
              <div className="scrollbar-thin mt-4 max-h-72 space-y-1 overflow-y-auto pr-1">
                {entries.length === 0 ? (
                  <p className="py-6 text-center text-xs text-faint">
                    Click cards on the left to add them.
                  </p>
                ) : (
                  [...entries]
                    .sort((a, b) => getCard(a.cardId).cost - getCard(b.cardId).cost)
                    .map((entry) => {
                      const card = getCard(entry.cardId);
                      return (
                        <div
                          key={entry.cardId}
                          className="flex items-center gap-2 rounded-md border border-edge/60 bg-void/40 px-2 py-1.5"
                        >
                          <span className="flex size-5 shrink-0 items-center justify-center rounded-full border border-aether/60 text-[10px] font-bold text-aether">
                            {card.cost}
                          </span>
                          <span
                            className={cn(
                              'min-w-0 flex-1 truncate text-xs',
                              RARITY_TEXT[card.rarity],
                            )}
                          >
                            {card.name}
                          </span>
                          <span className="text-xs text-faint">×{entry.count}</span>
                          <button
                            type="button"
                            onClick={() => removeCard(entry.cardId)}
                            aria-label={`Remove one ${card.name}`}
                            className="rounded p-0.5 text-faint transition-colors hover:text-danger"
                          >
                            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                              <path
                                d="M1 5h8"
                                stroke="currentColor"
                                strokeWidth="1.8"
                                strokeLinecap="round"
                              />
                            </svg>
                          </button>
                        </div>
                      );
                    })
                )}
              </div>

              <div className="mt-4 flex gap-2">
                <Button
                  variant="gold"
                  className="flex-1"
                  loading={saveDeck.isPending}
                  onClick={() => void onSave()}
                  disabled={entries.length === 0}
                >
                  {editingId ? 'Save changes' : 'Save deck'}
                </Button>
                {editingId ? (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      void deleteDeck.mutateAsync(editingId).then(() => {
                        newDeck();
                        push({ variant: 'info', title: 'Deck deleted' });
                      });
                    }}
                    loading={deleteDeck.isPending}
                    aria-label="Delete this deck"
                  >
                    Delete
                  </Button>
                ) : null}
              </div>
            </Panel>

            {/* Saved decks */}
            {decks && decks.length > 0 ? (
              <Panel className="mt-4 p-4">
                <p className="text-[11px] uppercase tracking-widest text-faint">Saved decks</p>
                <ul className="mt-2 space-y-1.5">
                  {decks.map((deck) => (
                    <li key={deck.id} className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => loadDeck(deck.id)}
                        className={cn(
                          'min-w-0 flex-1 truncate rounded-md px-2 py-1.5 text-left text-sm transition-colors',
                          editingId === deck.id
                            ? 'bg-slate-light text-gold-bright'
                            : 'text-muted hover:bg-slate/60 hover:text-parchment',
                        )}
                      >
                        {deck.name}
                        <span className="ml-2 text-[10px] text-faint">{deck.cardCount}/30</span>
                      </button>
                      {deck.isActive ? (
                        <Badge tone="gold">Active</Badge>
                      ) : deck.isValid ? (
                        <button
                          type="button"
                          onClick={() => {
                            void activateDeck.mutateAsync(deck.id).then(() =>
                              push({
                                variant: 'success',
                                title: `${deck.name} is now your active deck`,
                              }),
                            );
                          }}
                          className="shrink-0 rounded border border-edge px-2 py-1 text-[10px] uppercase tracking-wider text-muted transition-colors hover:border-gold hover:text-gold"
                        >
                          Set active
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </Panel>
            ) : null}
          </aside>
        </div>
      )}
    </div>
  );
}

function PoolSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly string[];
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] uppercase tracking-widest text-faint">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-9 rounded-md border border-edge bg-void/60 px-2 text-sm text-parchment focus:border-gold focus:outline-none"
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {option === 'ALL' ? 'All' : option.charAt(0) + option.slice(1).toLowerCase()}
          </option>
        ))}
      </select>
    </label>
  );
}
