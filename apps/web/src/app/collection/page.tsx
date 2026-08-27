'use client';

import {
  CARD_TYPES,
  COLLECTIBLE_CARDS,
  FACTIONS,
  RARITIES,
  type CardDefinition,
} from '@aetherforge/cards';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { AuthGate } from '@/components/AuthGate';
import { GameCard } from '@/components/card/GameCard';
import { CardDetailModal } from '@/components/card/CardDetailModal';
import { Button } from '@/components/ui/button';
import {
  EmptyState,
  Panel,
  ProgressBar,
  SectionHeading,
  Skeleton,
} from '@/components/ui/primitives';
import { useCollection } from '@/hooks/useGameData';
import { cn } from '@/lib/utils';

type SortKey = 'COST' | 'NAME' | 'RARITY' | 'ATTACK';

const RARITY_ORDER: Record<string, number> = {
  COMMON: 0,
  UNCOMMON: 1,
  RARE: 2,
  EPIC: 3,
  LEGENDARY: 4,
};

export default function CollectionPage() {
  return (
    <AuthGate message="Your collection is read from the blockchain, so we need to know which wallet is yours.">
      <Collection />
    </AuthGate>
  );
}

function Collection() {
  const { data, isLoading, isError, refetch } = useCollection();
  const [search, setSearch] = useState('');
  const [faction, setFaction] = useState<string>('ALL');
  const [rarity, setRarity] = useState<string>('ALL');
  const [cardType, setCardType] = useState<string>('ALL');
  const [ownedOnly, setOwnedOnly] = useState(true);
  const [sort, setSort] = useState<SortKey>('COST');
  const [detail, setDetail] = useState<CardDefinition | null>(null);

  const ownedMap = useMemo(
    () => new Map((data?.owned ?? []).map((entry) => [entry.cardId, entry.quantity])),
    [data],
  );

  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    const filtered = COLLECTIBLE_CARDS.filter((card) => {
      if (ownedOnly && !(ownedMap.get(card.id) ?? 0)) return false;
      if (faction !== 'ALL' && card.faction !== faction) return false;
      if (rarity !== 'ALL' && card.rarity !== rarity) return false;
      if (cardType !== 'ALL' && card.type !== cardType) return false;
      if (query && !`${card.name} ${card.description}`.toLowerCase().includes(query)) return false;
      return true;
    });

    return [...filtered].sort((a, b) => {
      switch (sort) {
        case 'NAME':
          return a.name.localeCompare(b.name);
        case 'RARITY':
          return (RARITY_ORDER[b.rarity] ?? 0) - (RARITY_ORDER[a.rarity] ?? 0) || a.cost - b.cost;
        case 'ATTACK':
          return (b.attack ?? -1) - (a.attack ?? -1);
        default:
          return a.cost - b.cost || a.name.localeCompare(b.name);
      }
    });
  }, [search, faction, rarity, cardType, ownedOnly, sort, ownedMap]);

  const completion = data?.summary.setCompletion ?? 0;

  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <SectionHeading
        as="h1"
        title="Collection"
        subtitle="Every card here is an ERC-1155 balance in your wallet. The game reads it; it cannot take it."
        action={
          <Link href="/marketplace">
            <Button variant="secondary" size="sm">
              Find missing cards →
            </Button>
          </Link>
        }
      />

      {/* Completion */}
      <Panel className="mb-6 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-[11px] uppercase tracking-widest text-faint">Set completion</p>
            <p className="mt-1 font-display text-2xl text-parchment">
              {data?.summary.uniqueCards ?? 0}
              <span className="text-base text-faint"> / {COLLECTIBLE_CARDS.length}</span>
            </p>
          </div>
          <div className="flex gap-6 text-sm">
            <div>
              <p className="text-[11px] uppercase tracking-widest text-faint">Total cards</p>
              <p className="mt-1 font-display text-xl text-gold">{data?.summary.totalCards ?? 0}</p>
            </div>
          </div>
        </div>
        <ProgressBar
          className="mt-3"
          value={data?.summary.uniqueCards ?? 0}
          max={COLLECTIBLE_CARDS.length}
          label="Set completion"
        />
      </Panel>

      {/* Filters */}
      <Panel className="mb-6 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] uppercase tracking-widest text-faint">Search</span>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Card name or text"
              className="h-9 rounded-md border border-edge bg-void/60 px-3 text-sm text-parchment placeholder:text-faint focus:border-gold focus:outline-none"
            />
          </label>

          <FilterSelect
            label="Faction"
            value={faction}
            onChange={setFaction}
            options={['ALL', ...FACTIONS]}
          />
          <FilterSelect
            label="Rarity"
            value={rarity}
            onChange={setRarity}
            options={['ALL', ...RARITIES]}
          />
          <FilterSelect
            label="Type"
            value={cardType}
            onChange={setCardType}
            options={['ALL', ...CARD_TYPES]}
          />
          <FilterSelect
            label="Sort by"
            value={sort}
            onChange={(value) => setSort(value as SortKey)}
            options={['COST', 'NAME', 'RARITY', 'ATTACK']}
          />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-4">
          <label className="flex cursor-pointer items-center gap-2 text-sm text-muted">
            <input
              type="checkbox"
              checked={ownedOnly}
              onChange={(event) => setOwnedOnly(event.target.checked)}
              className="size-4 rounded border-edge bg-void accent-gold"
            />
            Owned only
          </label>
          <span className="text-xs text-faint">
            Showing {visible.length} of {COLLECTIBLE_CARDS.length}
          </span>
          {search || faction !== 'ALL' || rarity !== 'ALL' || cardType !== 'ALL' ? (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setFaction('ALL');
                setRarity('ALL');
                setCardType('ALL');
              }}
              className="text-xs text-aether underline underline-offset-4"
            >
              Clear filters
            </button>
          ) : null}
        </div>
      </Panel>

      {/* Grid */}
      {isError ? (
        <EmptyState
          title="Could not load your collection"
          description="The server did not answer. Your cards are safe on-chain regardless."
          action={
            <Button variant="secondary" size="sm" onClick={() => void refetch()}>
              Try again
            </Button>
          }
        />
      ) : isLoading ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {Array.from({ length: 12 }, (_, index) => (
            <Skeleton key={index} className="aspect-[3/4.4]" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState
          title={ownedOnly ? 'No cards match those filters' : 'Nothing found'}
          description={
            ownedOnly
              ? 'Turn off "Owned only" to browse the full set, or open the marketplace to buy what you are missing.'
              : 'Try a different search.'
          }
          action={
            <Button variant="secondary" size="sm" onClick={() => setOwnedOnly(false)}>
              Show the whole set
            </Button>
          }
        />
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {visible.map((card) => {
            const owned = ownedMap.get(card.id) ?? 0;
            return (
              <GameCard
                key={card.id}
                card={card}
                size="sm"
                owned={owned}
                className={cn('w-full', owned === 0 && 'opacity-45 grayscale')}
                onClick={() => setDetail(card)}
              />
            );
          })}
        </div>
      )}

      <p className="mt-6 text-center text-xs text-faint">
        {completion >= 1 ? 'Full set collected.' : 'Cards you do not own are shown greyed out.'}
      </p>

      <CardDetailModal
        card={detail}
        owned={detail ? (ownedMap.get(detail.id) ?? 0) : 0}
        onClose={() => setDetail(null)}
      />
    </div>
  );
}

function FilterSelect({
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
