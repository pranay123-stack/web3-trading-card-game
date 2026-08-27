'use client';

import { STARTER_DECKS } from '@aetherforge/cards';
import { levelFromXp, rankFor } from '@aetherforge/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useAccount, useWaitForTransactionReceipt, useWriteContract } from 'wagmi';

import { AuthGate } from '@/components/AuthGate';
import { GameCard } from '@/components/card/GameCard';
import { Button } from '@/components/ui/button';
import {
  Badge,
  EmptyState,
  Panel,
  ProgressBar,
  SectionHeading,
  Skeleton,
  Stat,
} from '@/components/ui/primitives';
import { useToast } from '@/components/toast';
import {
  useClaimStarter,
  useCollection,
  useDecks,
  useProfile,
  useStarterStatus,
} from '@/hooks/useGameData';
import { ABIS, contractAddresses, txUrl } from '@/lib/contracts';
import { useSessionStore } from '@/lib/session-store';
import { cn } from '@/lib/utils';

export default function GameHubPage() {
  return (
    <AuthGate message="The game hub needs to know who you are before it can show your collection and decks.">
      <GameHub />
    </AuthGate>
  );
}

function GameHub() {
  const user = useSessionStore((state) => state.user);
  const { data: profile, isLoading: profileLoading } = useProfile();
  const { data: collection } = useCollection();
  const { data: decks } = useDecks();
  const { data: starter } = useStarterStatus();

  const level = levelFromXp(user?.xp ?? 0);
  const rank = rankFor(profile?.rating ?? 1000);
  const activeDeck = decks?.find((deck) => deck.isActive);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      {/* Player banner */}
      <Panel className="overflow-hidden p-0">
        <div
          className="h-1 bg-gradient-to-r from-gold via-ember to-transparent"
          aria-hidden="true"
        />
        <div className="grid gap-6 p-6 sm:grid-cols-[1fr_auto] sm:items-center">
          <div>
            <p className="text-[11px] uppercase tracking-widest text-faint">Welcome back</p>
            <h1 className="mt-1 font-display text-2xl text-parchment sm:text-3xl">
              {user?.displayName ?? 'Challenger'}
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <Badge tone="gold">Level {level.level}</Badge>
              <span
                className="rounded-full border px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-wider"
                style={{
                  color: rank.color,
                  borderColor: `${rank.color}66`,
                  background: `${rank.color}18`,
                }}
              >
                {rank.label}
              </span>
              <span className="text-xs text-muted">{profile?.rating ?? 1000} MMR</span>
            </div>
            {!level.isMaxLevel ? (
              <div className="mt-4 max-w-sm">
                <div className="mb-1 flex justify-between text-[11px] text-faint">
                  <span>Level {level.level}</span>
                  <span>
                    {level.xpIntoLevel} / {level.xpForLevel} XP
                  </span>
                </div>
                <ProgressBar
                  value={level.xpIntoLevel}
                  max={level.xpForLevel}
                  label={`Experience towards level ${level.level + 1}`}
                />
              </div>
            ) : null}
          </div>

          <div className="grid grid-cols-2 gap-3 sm:w-72">
            <Stat label="Shards" value={user?.shards ?? 0} />
            <Stat label="Cards" value={collection?.summary.totalCards ?? 0} />
            <Stat label="Wins" value={profile?.wins ?? 0} />
            <Stat
              label="Win rate"
              value={profile ? `${Math.round(profile.winRate * 100)}%` : '—'}
            />
          </div>
        </div>
      </Panel>

      {/* Onboarding: claim the starter pack.
          Keyed off whether the pack has been *claimed*, not whether the
          collection is empty — a player who bought a few cards on the
          marketplace first would otherwise never find the claim button. */}
      {starter && !starter.claimed ? (
        <div className="mt-8">
          <StarterClaim claimed={starter.claimed} />
        </div>
      ) : null}

      {/* Play */}
      <section className="mt-10">
        <SectionHeading
          title="Enter the arena"
          subtitle="Ranked moves your rating. Casual does not, and falls back to a practice opponent if no human is waiting."
        />
        <div className="grid gap-4 md:grid-cols-3">
          <PlayCard
            title="Ranked"
            body="Elo-rated matches against players near your skill. Wins climb the ladder and count towards seasonal rewards."
            href="/matchmaking?mode=RANKED"
            accent="gold"
            disabled={!activeDeck}
          />
          <PlayCard
            title="Casual"
            body="Unrated matches. If nobody is queued within twenty seconds, the practice opponent steps in."
            href="/matchmaking?mode=CASUAL"
            accent="aether"
            disabled={!activeDeck}
          />
          <PlayCard
            title="Practice"
            body="Play the engine-driven opponent immediately. Rewards are reduced; it is here to teach, not to farm."
            href="/matchmaking?mode=PRACTICE"
            accent="muted"
            disabled={!activeDeck}
          />
        </div>
        {!activeDeck ? (
          <p className="mt-4 text-sm text-gold-bright">
            You need a legal active deck before you can queue.{' '}
            <Link href="/deck-builder" className="underline underline-offset-4">
              Build one →
            </Link>
          </p>
        ) : (
          <p className="mt-4 text-sm text-muted">
            Queueing with <span className="text-parchment">{activeDeck.name}</span> ·{' '}
            <Link href="/deck-builder" className="text-aether underline underline-offset-4">
              change deck
            </Link>
          </p>
        )}
      </section>

      {/* Decks */}
      <section className="mt-12">
        <SectionHeading
          title="Your decks"
          action={
            <Link href="/deck-builder">
              <Button variant="secondary" size="sm">
                Open deck builder
              </Button>
            </Link>
          }
        />
        {decks === undefined ? (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {[0, 1, 2].map((index) => (
              <Skeleton key={index} className="h-28" />
            ))}
          </div>
        ) : decks.length === 0 ? (
          <EmptyState
            title="No decks yet"
            description="Build a 30-card deck from the cards you own to start playing."
            action={
              <Link href="/deck-builder">
                <Button variant="gold" size="sm">
                  Build a deck
                </Button>
              </Link>
            }
          />
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {decks.slice(0, 6).map((deck) => (
              <Panel key={deck.id} className="p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-display text-base text-parchment">{deck.name}</p>
                    <p className="mt-0.5 text-xs text-faint">
                      {deck.cardCount}/30 cards · {deck.faction ?? 'No faction'}
                    </p>
                  </div>
                  {deck.isActive ? <Badge tone="gold">Active</Badge> : null}
                </div>
                <div className="mt-3">
                  {deck.isValid ? (
                    <Badge tone="success">Legal</Badge>
                  ) : (
                    <Badge tone="danger">{deck.errors[0]?.message ?? 'Illegal'}</Badge>
                  )}
                </div>
              </Panel>
            ))}
          </div>
        )}
      </section>

      {/* Collection preview */}
      <section className="mt-12">
        <SectionHeading
          title="Recent cards"
          action={
            <Link href="/collection">
              <Button variant="ghost" size="sm">
                View collection →
              </Button>
            </Link>
          }
        />
        {collection === undefined ? (
          <div className="flex gap-3">
            {[0, 1, 2, 3, 4].map((index) => (
              <Skeleton key={index} className="h-48 w-32" />
            ))}
          </div>
        ) : collection.owned.length === 0 ? (
          <EmptyState
            title="Your collection is empty"
            description="Claim your starter pack above."
          />
        ) : (
          <div className="scrollbar-thin flex gap-3 overflow-x-auto pb-3">
            {collection.owned.slice(0, 12).map((entry) => (
              <GameCard key={entry.cardId} card={entry.cardId} size="sm" owned={entry.quantity} />
            ))}
          </div>
        )}
      </section>

      {profileLoading ? <span className="sr-only">Loading profile</span> : null}
    </div>
  );
}

function PlayCard({
  title,
  body,
  href,
  accent,
  disabled,
}: {
  title: string;
  body: string;
  href: string;
  accent: 'gold' | 'aether' | 'muted';
  disabled?: boolean;
}) {
  const accents = {
    gold: 'hover:border-gold/60 hover:shadow-[0_0_30px_-14px_rgba(217,164,65,0.9)]',
    aether: 'hover:border-aether/60 hover:shadow-[0_0_30px_-14px_rgba(106,169,255,0.9)]',
    muted: 'hover:border-edge-bright',
  } as const;

  const content = (
    <Panel
      className={cn(
        'h-full p-5 transition-all duration-200',
        disabled ? 'cursor-not-allowed opacity-50' : accents[accent],
      )}
    >
      <h3 className="font-display text-lg text-parchment">{title}</h3>
      <p className="mt-2 text-sm leading-relaxed text-muted">{body}</p>
      {!disabled ? (
        <p className="mt-4 text-sm font-medium text-gold-bright">Queue up →</p>
      ) : (
        <p className="mt-4 text-sm text-faint">Needs an active deck</p>
      )}
    </Panel>
  );

  if (disabled) return <div aria-disabled="true">{content}</div>;
  return <Link href={href}>{content}</Link>;
}

/**
 * The starter pack claim.
 *
 * Two steps, both visible: the server signs a voucher, then the *player* sends
 * the transaction that mints it. The player pays their own gas and the backend
 * never needs a funded wallet.
 */
function StarterClaim({ claimed }: { claimed: boolean }) {
  const router = useRouter();
  const { isConnected } = useAccount();
  const { push, update } = useToast();
  const claim = useClaimStarter();
  const { writeContractAsync } = useWriteContract();
  const [hash, setHash] = useState<`0x${string}` | undefined>();
  const [selected, setSelected] = useState(STARTER_DECKS[0]?.key ?? '');
  const receipt = useWaitForTransactionReceipt({ hash });
  const addresses = contractAddresses();

  const onClaim = async (): Promise<void> => {
    if (!addresses) {
      push({
        variant: 'error',
        title: 'Contracts not configured',
        description: 'No deployment found for this network.',
      });
      return;
    }
    const toastId = push({ variant: 'pending', title: 'Preparing your starter pack…' });
    try {
      const { voucher } = await claim.mutateAsync(selected);
      update(toastId, {
        variant: 'pending',
        title: 'Confirm in your wallet',
        description: 'The server signed your pack. Send the transaction to mint it.',
      });

      const txHash = await writeContractAsync({
        address: addresses.CardCollection,
        abi: ABIS.CardCollection,
        functionName: 'redeemVoucher',
        args: [
          voucher.recipient as `0x${string}`,
          voucher.cardIds.map((id) => BigInt(id)),
          voucher.amounts.map((amount) => BigInt(amount)),
          BigInt(voucher.nonce),
          BigInt(voucher.deadline),
          voucher.signature as `0x${string}`,
        ],
      });
      setHash(txHash);
      update(toastId, {
        variant: 'pending',
        title: 'Minting your cards…',
        description: 'Waiting for the transaction to confirm.',
        ...(txUrl(txHash) ? { actionHref: txUrl(txHash) as string } : {}),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Claim failed';
      update(toastId, {
        variant: 'error',
        title: /rejected|denied/i.test(message) ? 'Transaction cancelled' : 'Could not claim',
        description: /rejected|denied/i.test(message) ? undefined : message.slice(0, 180),
      });
    }
  };

  if (receipt.isSuccess && hash) {
    return (
      <Panel className="border-vitality/40 p-6">
        <h2 className="font-display text-xl text-vitality">Your cards are on-chain</h2>
        <p className="mt-2 text-sm text-muted">
          The indexer will pick them up within a few seconds. Head to the deck builder to put them
          to work.
        </p>
        <div className="mt-4 flex gap-3">
          <Button variant="gold" onClick={() => router.push('/deck-builder')}>
            Build your deck
          </Button>
          <Button variant="ghost" onClick={() => router.refresh()}>
            Refresh
          </Button>
        </div>
      </Panel>
    );
  }

  return (
    <Panel className="p-6">
      <div className="flex flex-wrap items-center gap-3">
        <Badge tone="gold">Step 1</Badge>
        <h2 className="font-display text-xl text-parchment">Claim your starter deck</h2>
      </div>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">
        Pick a faction. The server signs a voucher for a complete 30-card playset, and you send one
        transaction to mint it to your wallet. You pay the gas; nobody can mint on your behalf.
      </p>

      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {STARTER_DECKS.map((deck) => (
          <button
            key={deck.key}
            type="button"
            onClick={() => setSelected(deck.key)}
            aria-pressed={selected === deck.key}
            aria-label={`Choose the ${deck.name} starter deck`}
            className={cn(
              'rounded-lg border p-3 text-left transition-all',
              selected === deck.key
                ? 'border-gold bg-gold/10'
                : 'border-edge hover:border-edge-bright hover:bg-slate/50',
            )}
          >
            <p className="font-display text-sm text-parchment">{deck.name}</p>
            <p className="mt-1 text-xs leading-snug text-muted">{deck.description}</p>
          </button>
        ))}
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        <Button
          variant="gold"
          onClick={() => void onClaim()}
          loading={claim.isPending || receipt.isLoading}
          disabled={!isConnected}
        >
          {claimed ? 'Redeem your voucher' : 'Claim starter deck'}
        </Button>
        {!isConnected ? (
          <span className="text-xs text-gold-bright">Connect a wallet first.</span>
        ) : null}
        {receipt.isLoading ? (
          <span className="text-xs text-muted">Confirming on-chain…</span>
        ) : null}
      </div>
    </Panel>
  );
}
