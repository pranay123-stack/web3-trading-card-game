import { CardCollectionAbi, CardMarketplaceAbi } from '@aetherforge/shared';
import { createPublicClient, http, type Address, type PublicClient } from 'viem';

import { env } from '../env.js';

let cached: PublicClient | null = null;

export function chainClient(): PublicClient {
  cached ??= createPublicClient({
    transport: http(env().RPC_URL, { batch: true, retryCount: 3 }),
  }) as PublicClient;
  return cached;
}

export function setChainClientForTesting(client: PublicClient | null): void {
  cached = client;
}

export function cardCollectionAddress(): Address {
  return env().CARD_COLLECTION_ADDRESS as Address;
}

export function marketplaceAddress(): Address {
  return env().MARKETPLACE_ADDRESS as Address;
}

export const CARD_COLLECTION_ABI = CardCollectionAbi;
export const MARKETPLACE_ABI = CardMarketplaceAbi;

/**
 * Reads the true on-chain balances for a set of (holder, cardId) pairs.
 *
 * The indexer never adds and subtracts its way to a balance from event deltas.
 * A single missed log, a reorg, or an out-of-order batch would then leave the
 * projection permanently wrong with no way to notice. Re-reading the
 * authoritative value converges no matter what the event stream did.
 */
export async function readBalances(
  pairs: readonly { holder: Address; cardId: bigint }[],
): Promise<bigint[]> {
  if (pairs.length === 0) return [];
  return (await chainClient().readContract({
    address: cardCollectionAddress(),
    abi: CARD_COLLECTION_ABI,
    functionName: 'balanceOfBatch',
    args: [pairs.map((pair) => pair.holder), pairs.map((pair) => pair.cardId)],
  })) as bigint[];
}
