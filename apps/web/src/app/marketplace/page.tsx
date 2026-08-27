'use client';

import { CARD_TYPES, FACTIONS, RARITIES, getCard } from '@aetherforge/cards';
import { useMemo, useState } from 'react';
import { useAccount, useWaitForTransactionReceipt, useWriteContract } from 'wagmi';

import { GameCard } from '@/components/card/GameCard';
import { useToast } from '@/components/toast';
import { Button } from '@/components/ui/button';
import {
  Badge,
  EmptyState,
  Panel,
  SectionHeading,
  Skeleton,
  Stat,
} from '@/components/ui/primitives';
import { WalletButton } from '@/components/wallet/WalletButton';
import { useCollection, useListings, useMarketStats } from '@/hooks/useGameData';
import { ABIS, contractAddresses, txUrl } from '@/lib/contracts';
import { useSessionStore } from '@/lib/session-store';
import { cn, formatEth, parseEth, shortAddress, timeAgo } from '@/lib/utils';

/**
 * The marketplace.
 *
 * Browsing is served from the indexed read model — filtering fifty cards by
 * rarity and price against event logs would be unusable. Every *state change*
 * is a transaction the player signs: there is no server endpoint that can move
 * a card or take a payment, by design.
 */
export default function MarketplacePage() {
  const { data: stats } = useMarketStats();
  const [rarity, setRarity] = useState('ALL');
  const [faction, setFaction] = useState('ALL');
  const [cardType, setCardType] = useState('ALL');
  const [search, setSearch] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sort, setSort] = useState('NEWEST');
  const [page, setPage] = useState(1);
  const [listOpen, setListOpen] = useState(false);

  const query = useMemo(() => {
    const params = new URLSearchParams({ sort, page: String(page), pageSize: '24' });
    if (rarity !== 'ALL') params.set('rarity', rarity);
    if (faction !== 'ALL') params.set('faction', faction);
    if (cardType !== 'ALL') params.set('cardType', cardType);
    if (search.trim()) params.set('search', search.trim());
    if (maxPrice.trim() && Number(maxPrice) > 0) params.set('maxPrice', maxPrice.trim());
    return params.toString();
  }, [sort, page, rarity, faction, cardType, search, maxPrice]);

  const { data, isLoading, isError, refetch } = useListings(query);

  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <SectionHeading
        as="h1"
        title="Marketplace"
        subtitle="Fixed-price listings settled on-chain. Cards are escrowed when listed, so every listing you see can actually be bought."
        action={
          <Button variant="gold" size="sm" onClick={() => setListOpen(true)}>
            List a card
          </Button>
        }
      />

      <div className="mb-6 grid gap-3 sm:grid-cols-4">
        <Stat label="Active listings" value={stats?.activeListings ?? '—'} />
        <Stat label="Total sales" value={stats?.totalSales ?? '—'} />
        <Stat label="Volume" value={stats ? `${formatEth(stats.volumeWei)} ETH` : '—'} />
        <Stat
          label="Fees to prize pool"
          value={stats ? `${formatEth(stats.feesWei)} ETH` : '—'}
          hint="2.5% of every sale funds season rewards"
        />
      </div>

      <Panel className="mb-6 p-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] uppercase tracking-widest text-faint">Search</span>
            <input
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="Card name"
              className="h-9 rounded-md border border-edge bg-void/60 px-3 text-sm text-parchment placeholder:text-faint focus:border-gold focus:outline-none"
            />
          </label>
          <MarketSelect
            label="Rarity"
            value={rarity}
            onChange={(v) => {
              setRarity(v);
              setPage(1);
            }}
            options={['ALL', ...RARITIES]}
          />
          <MarketSelect
            label="Faction"
            value={faction}
            onChange={(v) => {
              setFaction(v);
              setPage(1);
            }}
            options={['ALL', ...FACTIONS]}
          />
          <MarketSelect
            label="Type"
            value={cardType}
            onChange={(v) => {
              setCardType(v);
              setPage(1);
            }}
            options={['ALL', ...CARD_TYPES]}
          />
          <label className="flex flex-col gap-1">
            <span className="text-[11px] uppercase tracking-widest text-faint">
              Max price (ETH)
            </span>
            <input
              type="number"
              min="0"
              step="0.01"
              value={maxPrice}
              onChange={(event) => {
                setMaxPrice(event.target.value);
                setPage(1);
              }}
              placeholder="Any"
              className="h-9 rounded-md border border-edge bg-void/60 px-3 text-sm text-parchment placeholder:text-faint focus:border-gold focus:outline-none"
            />
          </label>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <MarketSelect
            label=""
            value={sort}
            onChange={(v) => {
              setSort(v);
              setPage(1);
            }}
            options={['NEWEST', 'PRICE_ASC', 'PRICE_DESC', 'RARITY']}
            inline
          />
          <span className="text-xs text-faint">{data?.total ?? 0} listings</span>
        </div>
      </Panel>

      {isError ? (
        <EmptyState
          title="Could not load listings"
          description="The indexer may be catching up."
          action={
            <Button variant="secondary" size="sm" onClick={() => void refetch()}>
              Try again
            </Button>
          }
        />
      ) : isLoading ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {Array.from({ length: 8 }, (_, index) => (
            <Skeleton key={index} className="h-72" />
          ))}
        </div>
      ) : (data?.items.length ?? 0) === 0 ? (
        <EmptyState
          title="No listings match"
          description="Nothing is for sale with those filters. Try widening them, or list something yourself."
          action={
            <Button variant="gold" size="sm" onClick={() => setListOpen(true)}>
              List a card
            </Button>
          }
        />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
            {data?.items.map((listing) => (
              <ListingCard key={listing.listingId} listing={listing} />
            ))}
          </div>

          {(data?.totalPages ?? 1) > 1 ? (
            <nav className="mt-8 flex items-center justify-center gap-3" aria-label="Pagination">
              <Button
                variant="ghost"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                ← Previous
              </Button>
              <span className="text-sm text-muted">
                Page {page} of {data?.totalPages}
              </span>
              <Button
                variant="ghost"
                size="sm"
                disabled={page >= (data?.totalPages ?? 1)}
                onClick={() => setPage((p) => p + 1)}
              >
                Next →
              </Button>
            </nav>
          ) : null}
        </>
      )}

      {listOpen ? <ListCardDialog onClose={() => setListOpen(false)} /> : null}
    </div>
  );
}

function ListingCard({
  listing,
}: {
  listing: {
    listingId: string;
    cardId: number;
    seller: string;
    amount: number;
    unitPriceWei: string;
    createdAt: string;
  };
}) {
  const { address } = useAccount();
  const { push, update } = useToast();
  const { writeContractAsync } = useWriteContract();
  const [hash, setHash] = useState<`0x${string}` | undefined>();
  const [quantity, setQuantity] = useState(1);
  const receipt = useWaitForTransactionReceipt({ hash });
  const addresses = contractAddresses();
  const card = getCard(listing.cardId);
  const isOwnListing = address?.toLowerCase() === listing.seller.toLowerCase();

  const totalWei = BigInt(listing.unitPriceWei) * BigInt(quantity);

  const buy = async (): Promise<void> => {
    if (!addresses) return;
    const toastId = push({
      variant: 'pending',
      title: 'Confirm in your wallet',
      description: `Buying ${quantity} × ${card.name} for ${formatEth(totalWei)} ETH`,
    });
    try {
      const txHash = await writeContractAsync({
        address: addresses.CardMarketplace,
        abi: ABIS.CardMarketplace,
        functionName: 'buy',
        args: [BigInt(listing.listingId), BigInt(quantity)],
        value: totalWei,
      });
      setHash(txHash);
      update(toastId, {
        variant: 'pending',
        title: 'Purchase submitted',
        description: 'Waiting for the transaction to confirm.',
        ...(txUrl(txHash) ? { actionHref: txUrl(txHash) as string } : {}),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Purchase failed';
      update(toastId, {
        variant: 'error',
        title: /rejected|denied/i.test(message) ? 'Purchase cancelled' : 'Purchase failed',
        description: /rejected|denied/i.test(message) ? undefined : message.slice(0, 180),
      });
    }
  };

  if (receipt.isSuccess && hash) {
    return (
      <Panel className="flex flex-col items-center justify-center gap-2 border-vitality/40 p-6 text-center">
        <p className="font-display text-lg text-vitality">Purchased</p>
        <p className="text-xs text-muted">
          {card.name} is on its way to your wallet. The indexer will show it in your collection
          shortly.
        </p>
      </Panel>
    );
  }

  return (
    <Panel className="flex flex-col overflow-hidden p-3">
      {/* A fixed art box keeps every tile the same height regardless of how much
          rules text the card carries. */}
      <div className="flex h-44 items-start justify-center overflow-hidden">
        <GameCard card={card} size="sm" className="w-full max-w-[9rem]" />
      </div>

      <div className="mt-3 flex-1">
        <p className="flex items-baseline justify-between gap-2">
          <span className="font-display text-lg text-gold">
            {formatEth(listing.unitPriceWei)} ETH
          </span>
          <span className="text-[11px] text-faint">{listing.amount} left</span>
        </p>
        <p className="mt-1 font-mono text-[10px] text-faint">
          {shortAddress(listing.seller)} · {timeAgo(listing.createdAt)}
        </p>
      </div>

      {isOwnListing ? (
        <Badge className="mt-3 justify-center">Your listing</Badge>
      ) : (
        <div className="mt-3 flex gap-2">
          {listing.amount > 1 ? (
            <input
              type="number"
              min={1}
              max={listing.amount}
              value={quantity}
              onChange={(event) =>
                setQuantity(Math.max(1, Math.min(listing.amount, Number(event.target.value) || 1)))
              }
              aria-label="Quantity to buy"
              className="h-8 w-14 rounded-md border border-edge bg-void/60 px-2 text-center text-xs text-parchment focus:border-gold focus:outline-none"
            />
          ) : null}
          <Button
            variant="primary"
            size="sm"
            className="flex-1"
            loading={receipt.isLoading}
            onClick={() => void buy()}
            disabled={!address}
          >
            {address ? 'Buy' : 'Connect'}
          </Button>
        </div>
      )}
    </Panel>
  );
}

/**
 * Listing flow: approve the marketplace once, then create the listing.
 *
 * Both steps are shown explicitly rather than hidden behind one button, because
 * a wallet popping up twice with no explanation is the fastest way to make
 * someone abandon a transaction.
 */
function ListCardDialog({ onClose }: { onClose: () => void }) {
  const { address } = useAccount();
  const status = useSessionStore((state) => state.status);
  const { data: collection } = useCollection();
  const { push, update } = useToast();
  const { writeContractAsync } = useWriteContract();

  const [cardId, setCardId] = useState<number | null>(null);
  const [amount, setAmount] = useState(1);
  const [price, setPrice] = useState('0.05');
  const [approving, setApproving] = useState(false);
  const [listing, setListing] = useState(false);
  const [hash, setHash] = useState<`0x${string}` | undefined>();
  const receipt = useWaitForTransactionReceipt({ hash });
  const addresses = contractAddresses();

  const owned = collection?.owned.filter((entry) => entry.quantity > 0) ?? [];
  const maxAmount = owned.find((entry) => entry.cardId === cardId)?.quantity ?? 0;
  const priceWei = parseEth(price);

  const approve = async (): Promise<void> => {
    if (!addresses) return;
    setApproving(true);
    const toastId = push({
      variant: 'pending',
      title: 'Approve the marketplace',
      description: 'One-time permission so it can escrow the cards you list.',
    });
    try {
      const txHash = await writeContractAsync({
        address: addresses.CardCollection,
        abi: ABIS.CardCollection,
        functionName: 'setApprovalForAll',
        args: [addresses.CardMarketplace, true],
      });
      update(toastId, {
        variant: 'success',
        title: 'Marketplace approved',
        ...(txUrl(txHash) ? { actionHref: txUrl(txHash) as string } : {}),
      });
    } catch (error) {
      update(toastId, {
        variant: 'error',
        title: 'Approval failed',
        description: error instanceof Error ? error.message.slice(0, 160) : undefined,
      });
    } finally {
      setApproving(false);
    }
  };

  const createListing = async (): Promise<void> => {
    if (!addresses || cardId === null || priceWei <= 0n) return;
    setListing(true);
    const toastId = push({ variant: 'pending', title: 'Creating your listing…' });
    try {
      const txHash = await writeContractAsync({
        address: addresses.CardMarketplace,
        abi: ABIS.CardMarketplace,
        functionName: 'list',
        args: [BigInt(cardId), BigInt(amount), priceWei, 0n],
      });
      setHash(txHash);
      update(toastId, {
        variant: 'pending',
        title: 'Listing submitted',
        description: 'Your cards move into escrow when this confirms.',
        ...(txUrl(txHash) ? { actionHref: txUrl(txHash) as string } : {}),
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Listing failed';
      update(toastId, {
        variant: 'error',
        title: /rejected|denied/i.test(message) ? 'Listing cancelled' : 'Listing failed',
        description: /rejected|denied/i.test(message) ? undefined : message.slice(0, 180),
      });
      setListing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-90 flex items-center justify-center bg-void/85 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="presentation"
    >
      <Panel
        className="w-full max-w-lg p-6"
        onClick={(event) => event.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="List a card for sale"
      >
        <h2 className="font-display text-xl text-parchment">List a card</h2>

        {status !== 'authenticated' ? (
          <div className="mt-4 text-center">
            <p className="text-sm text-muted">Sign in to see which cards you own.</p>
            <div className="mt-4 flex justify-center">
              <WalletButton />
            </div>
          </div>
        ) : !address ? (
          /* Signed in is not the same as connected: a session survives a reload,
             but sending a transaction needs a live wallet. Saying so beats a
             disabled button with no explanation. */
          <div className="mt-4 text-center">
            <p className="text-sm text-muted">
              Listing a card sends a transaction, so your wallet needs to be connected.
            </p>
            <div className="mt-4 flex justify-center">
              <WalletButton />
            </div>
          </div>
        ) : receipt.isSuccess ? (
          <div className="mt-6 text-center">
            <p className="font-display text-lg text-vitality">Listing is live</p>
            <p className="mt-2 text-sm text-muted">
              Your cards are escrowed by the marketplace and the listing will appear once indexed.
            </p>
            <Button variant="gold" className="mt-5" onClick={onClose}>
              Done
            </Button>
          </div>
        ) : owned.length === 0 ? (
          <EmptyState title="You own no cards yet" description="Claim a starter deck first." />
        ) : (
          <>
            <label className="mt-4 flex flex-col gap-1">
              <span className="text-[11px] uppercase tracking-widest text-faint">Card</span>
              <select
                value={cardId ?? ''}
                onChange={(event) => {
                  setCardId(Number(event.target.value));
                  setAmount(1);
                }}
                className="h-10 rounded-md border border-edge bg-void/60 px-3 text-sm text-parchment focus:border-gold focus:outline-none"
              >
                <option value="">Choose a card…</option>
                {owned.map((entry) => (
                  <option key={entry.cardId} value={entry.cardId}>
                    {getCard(entry.cardId).name} (you own {entry.quantity})
                  </option>
                ))}
              </select>
            </label>

            <div className="mt-3 grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-[11px] uppercase tracking-widest text-faint">Quantity</span>
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, maxAmount)}
                  value={amount}
                  onChange={(event) =>
                    setAmount(Math.max(1, Math.min(maxAmount, Number(event.target.value) || 1)))
                  }
                  className="h-10 rounded-md border border-edge bg-void/60 px-3 text-sm text-parchment focus:border-gold focus:outline-none"
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="text-[11px] uppercase tracking-widest text-faint">
                  Price each (ETH)
                </span>
                <input
                  type="text"
                  inputMode="decimal"
                  value={price}
                  onChange={(event) => setPrice(event.target.value)}
                  className="h-10 rounded-md border border-edge bg-void/60 px-3 text-sm text-parchment focus:border-gold focus:outline-none"
                />
              </label>
            </div>

            <div className="panel-inset mt-4 p-3 text-xs">
              <p className="flex justify-between text-muted">
                <span>Total if it all sells</span>
                <span className="text-parchment">{formatEth(priceWei * BigInt(amount))} ETH</span>
              </p>
              <p className="mt-1 flex justify-between text-muted">
                <span>Marketplace fee (2.5%)</span>
                <span className="text-parchment">
                  −{formatEth((priceWei * BigInt(amount) * 250n) / 10_000n)} ETH
                </span>
              </p>
              <p className="mt-1 flex justify-between font-medium text-gold">
                <span>You receive</span>
                <span>{formatEth((priceWei * BigInt(amount) * 9750n) / 10_000n)} ETH</span>
              </p>
            </div>

            <ol className="mt-4 space-y-2 text-xs text-muted">
              <li>1. Approve the marketplace to escrow your cards (once per wallet).</li>
              <li>2. Create the listing — your cards move into escrow immediately.</li>
            </ol>

            <div className="mt-5 flex gap-2">
              <Button
                variant="secondary"
                className="flex-1"
                loading={approving}
                onClick={() => void approve()}
                disabled={!address}
              >
                1. Approve
              </Button>
              <Button
                variant="gold"
                className="flex-1"
                loading={listing || receipt.isLoading}
                onClick={() => void createListing()}
                disabled={cardId === null || priceWei <= 0n || !address}
              >
                2. List
              </Button>
            </div>
            <Button variant="ghost" size="sm" className="mt-2 w-full" onClick={onClose}>
              Cancel
            </Button>
          </>
        )}
      </Panel>
    </div>
  );
}

function MarketSelect({
  label,
  value,
  onChange,
  options,
  inline,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: readonly string[];
  inline?: boolean;
}) {
  return (
    <label className={cn('flex gap-1', inline ? 'items-center' : 'flex-col')}>
      {label ? (
        <span className="text-[11px] uppercase tracking-widest text-faint">{label}</span>
      ) : null}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label || 'Sort listings'}
        className="h-9 rounded-md border border-edge bg-void/60 px-2 text-sm text-parchment focus:border-gold focus:outline-none"
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {option === 'ALL'
              ? 'All'
              : option
                  .split('_')
                  .map((part) => part.charAt(0) + part.slice(1).toLowerCase())
                  .join(' ')}
          </option>
        ))}
      </select>
    </label>
  );
}
