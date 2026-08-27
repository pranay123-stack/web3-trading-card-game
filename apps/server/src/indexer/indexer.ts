import type { Address, Log } from 'viem';
import { getAddress, parseAbiItem } from 'viem';

import { prisma } from '../db/client.js';
import { env } from '../env.js';
import { childLogger } from '../logger.js';
import { applyIndexedBalance } from '../services/ownershipService.js';
import { markVoucherRedeemed } from '../services/voucherService.js';
import { cardCollectionAddress, chainClient, marketplaceAddress, readBalances } from './chain.js';

const log = childLogger({ component: 'indexer' });

const TRANSFER_SINGLE = parseAbiItem(
  'event TransferSingle(address indexed operator, address indexed from, address indexed to, uint256 id, uint256 value)',
);
const TRANSFER_BATCH = parseAbiItem(
  'event TransferBatch(address indexed operator, address indexed from, address indexed to, uint256[] ids, uint256[] values)',
);
const VOUCHER_REDEEMED = parseAbiItem(
  'event VoucherRedeemed(address indexed recipient, uint256 indexed nonce, uint256 cardCount)',
);
const LISTED = parseAbiItem(
  'event Listed(uint256 indexed listingId, address indexed seller, uint256 indexed cardId, uint256 amount, uint256 unitPrice, uint64 expiresAt)',
);
const PURCHASED = parseAbiItem(
  'event Purchased(uint256 indexed listingId, address indexed buyer, address indexed seller, uint256 cardId, uint256 amount, uint256 totalPrice, uint256 fee)',
);
const LISTING_CANCELLED = parseAbiItem(
  'event ListingCancelled(uint256 indexed listingId, address indexed seller, uint256 amountReturned)',
);

const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

/**
 * The chain indexer.
 *
 * It is deliberately a *pull* loop with a persisted watermark, not a
 * subscription. A subscription that drops silently leaves the projection
 * permanently stale with nothing to notice it; a cursor in Postgres means the
 * worst a crash costs is re-reading a few blocks, and wiping the database and
 * replaying from `INDEXER_START_BLOCK` reconstructs everything exactly.
 *
 * It stays `INDEXER_CONFIRMATIONS` blocks behind the head so a short reorg is
 * never indexed in the first place.
 */
export class ChainIndexer {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private stopped = false;

  async start(): Promise<void> {
    const config = env();
    if (!config.INDEXER_ENABLED) {
      log.warn('indexer disabled by configuration');
      return;
    }
    await this.ensureCursors();
    this.timer = setInterval(() => void this.tick(), config.INDEXER_POLL_MS);
    this.timer.unref();
    await this.tick();
    log.info({ chainId: config.CHAIN_ID }, 'indexer started');
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private async ensureCursors(): Promise<void> {
    const config = env();
    for (const [id, address] of [
      ['cards', cardCollectionAddress()],
      ['marketplace', marketplaceAddress()],
    ] as const) {
      await prisma().indexerCursor.upsert({
        where: {
          chainId_contractAddress: {
            chainId: config.CHAIN_ID,
            contractAddress: address.toLowerCase(),
          },
        },
        create: {
          id: `${config.CHAIN_ID}:${id}`,
          chainId: config.CHAIN_ID,
          contractAddress: address.toLowerCase(),
          startBlock: BigInt(config.INDEXER_START_BLOCK),
          lastBlock: BigInt(Math.max(0, config.INDEXER_START_BLOCK - 1)),
        },
        update: {},
      });
    }
  }

  /** One polling pass. Safe to call concurrently; overlapping ticks are skipped. */
  async tick(): Promise<void> {
    if (this.running || this.stopped) return;
    this.running = true;
    try {
      const config = env();
      const head = await chainClient().getBlockNumber();
      const safeHead = head - BigInt(config.INDEXER_CONFIRMATIONS);
      if (safeHead < 0n) return;

      await this.indexContract('cards', cardCollectionAddress(), safeHead, (from, to) =>
        this.indexCards(from, to),
      );
      await this.indexContract('marketplace', marketplaceAddress(), safeHead, (from, to) =>
        this.indexMarketplace(from, to),
      );
    } catch (error) {
      log.error({ err: error }, 'indexer tick failed');
    } finally {
      this.running = false;
    }
  }

  private async indexContract(
    name: string,
    address: Address,
    safeHead: bigint,
    handler: (fromBlock: bigint, toBlock: bigint) => Promise<void>,
  ): Promise<void> {
    const config = env();
    const cursor = await prisma().indexerCursor.findUnique({
      where: {
        chainId_contractAddress: {
          chainId: config.CHAIN_ID,
          contractAddress: address.toLowerCase(),
        },
      },
    });
    if (!cursor) return;

    let from = cursor.lastBlock + 1n;
    while (from <= safeHead && !this.stopped) {
      const to =
        from + BigInt(config.INDEXER_BLOCK_RANGE) - 1n > safeHead
          ? safeHead
          : from + BigInt(config.INDEXER_BLOCK_RANGE) - 1n;

      await handler(from, to);
      await prisma().indexerCursor.update({
        where: { id: cursor.id },
        data: { lastBlock: to },
      });
      log.debug({ name, from: from.toString(), to: to.toString() }, 'indexed range');
      from = to + 1n;
    }
  }

  // -----------------------------------------------------------------------
  // Card collection
  // -----------------------------------------------------------------------

  private async indexCards(fromBlock: bigint, toBlock: bigint): Promise<void> {
    const address = cardCollectionAddress();
    const [singles, batches, vouchers] = await Promise.all([
      chainClient().getLogs({ address, event: TRANSFER_SINGLE, fromBlock, toBlock }),
      chainClient().getLogs({ address, event: TRANSFER_BATCH, fromBlock, toBlock }),
      chainClient().getLogs({ address, event: VOUCHER_REDEEMED, fromBlock, toBlock }),
    ]);

    // Collect every (holder, cardId) the range touched, then re-read the real
    // balances once. Deduplicating first keeps a busy range to one RPC call.
    const touched = new Map<string, { holder: Address; cardId: bigint }>();
    const remember = (holder: string | undefined, cardId: bigint): void => {
      if (!holder || holder.toLowerCase() === ZERO_ADDRESS) return;
      const checksummed = getAddress(holder);
      touched.set(`${checksummed}:${cardId}`, { holder: checksummed, cardId });
    };

    for (const entry of singles as Log<bigint, number, false, typeof TRANSFER_SINGLE>[]) {
      const args = entry.args;
      if (args.id === undefined) continue;
      remember(args.from, args.id);
      remember(args.to, args.id);
    }
    for (const entry of batches as Log<bigint, number, false, typeof TRANSFER_BATCH>[]) {
      const args = entry.args;
      if (!args.ids) continue;
      for (const cardId of args.ids) {
        remember(args.from, cardId);
        remember(args.to, cardId);
      }
    }

    if (touched.size > 0) {
      const pairs = [...touched.values()];
      const balances = await readBalances(pairs);
      await prisma().$transaction(async (tx) => {
        for (const [index, pair] of pairs.entries()) {
          const quantity = Number(balances[index] ?? 0n);
          await applyIndexedBalance(tx, pair.holder, Number(pair.cardId), quantity);
        }
      });
      log.info({ pairs: pairs.length }, 'reconciled card balances');
    }

    for (const entry of vouchers as Log<bigint, number, false, typeof VOUCHER_REDEEMED>[]) {
      const args = entry.args;
      if (!args.recipient || args.nonce === undefined) continue;
      await markVoucherRedeemed(args.recipient, args.nonce.toString());
    }
  }

  // -----------------------------------------------------------------------
  // Marketplace
  // -----------------------------------------------------------------------

  private async indexMarketplace(fromBlock: bigint, toBlock: bigint): Promise<void> {
    const address = marketplaceAddress();
    const [listed, purchased, cancelled] = await Promise.all([
      chainClient().getLogs({ address, event: LISTED, fromBlock, toBlock }),
      chainClient().getLogs({ address, event: PURCHASED, fromBlock, toBlock }),
      chainClient().getLogs({ address, event: LISTING_CANCELLED, fromBlock, toBlock }),
    ]);

    for (const entry of listed as Log<bigint, number, false, typeof LISTED>[]) {
      const args = entry.args;
      if (args.listingId === undefined || args.cardId === undefined || !args.seller) continue;
      const listingId = args.listingId.toString();
      await prisma().marketplaceListing.upsert({
        where: { listingId },
        create: {
          listingId,
          cardId: Number(args.cardId),
          seller: args.seller.toLowerCase(),
          amount: Number(args.amount ?? 0n),
          unitPriceWei: (args.unitPrice ?? 0n).toString(),
          status: 'ACTIVE',
          expiresAt:
            args.expiresAt && args.expiresAt > 0n ? new Date(Number(args.expiresAt) * 1000) : null,
          blockNumber: entry.blockNumber ?? 0n,
          txHash: entry.transactionHash ?? '',
        },
        update: {},
      });
    }

    for (const entry of purchased as Log<bigint, number, false, typeof PURCHASED>[]) {
      const args = entry.args;
      if (args.listingId === undefined || !args.buyer || !args.seller) continue;
      const listingId = args.listingId.toString();
      const amount = Number(args.amount ?? 0n);

      // The unique (txHash, logIndex) makes replaying a block idempotent.
      await prisma().marketplaceSale.upsert({
        where: {
          txHash_logIndex: { txHash: entry.transactionHash ?? '', logIndex: entry.logIndex ?? 0 },
        },
        create: {
          listingId,
          cardId: Number(args.cardId ?? 0n),
          buyer: args.buyer.toLowerCase(),
          seller: args.seller.toLowerCase(),
          amount,
          totalPriceWei: (args.totalPrice ?? 0n).toString(),
          feeWei: (args.fee ?? 0n).toString(),
          blockNumber: entry.blockNumber ?? 0n,
          txHash: entry.transactionHash ?? '',
          logIndex: entry.logIndex ?? 0,
        },
        update: {},
      });

      const listing = await prisma().marketplaceListing.findUnique({ where: { listingId } });
      if (listing) {
        const amountSold = Math.min(listing.amount, listing.amountSold + amount);
        await prisma().marketplaceListing.update({
          where: { listingId },
          data: { amountSold, status: amountSold >= listing.amount ? 'SOLD' : 'ACTIVE' },
        });
      }
    }

    for (const entry of cancelled as Log<bigint, number, false, typeof LISTING_CANCELLED>[]) {
      const args = entry.args;
      if (args.listingId === undefined) continue;
      await prisma().marketplaceListing.updateMany({
        where: { listingId: args.listingId.toString(), status: 'ACTIVE' },
        data: { status: 'CANCELLED' },
      });
    }

    // Expiry is a clock fact, not an event: nothing on-chain fires when a
    // listing runs out, so the projection has to notice on its own.
    await prisma().marketplaceListing.updateMany({
      where: { status: 'ACTIVE', expiresAt: { not: null, lt: new Date() } },
      data: { status: 'EXPIRED' },
    });
  }

  /** Indexing progress, for the health endpoint. */
  async status(): Promise<{
    chainId: number;
    head: string;
    cursors: { id: string; lastBlock: string }[];
  }> {
    const head = await chainClient().getBlockNumber();
    const cursors = await prisma().indexerCursor.findMany({ where: { chainId: env().CHAIN_ID } });
    return {
      chainId: env().CHAIN_ID,
      head: head.toString(),
      cursors: cursors.map((cursor) => ({ id: cursor.id, lastBlock: cursor.lastBlock.toString() })),
    };
  }
}
