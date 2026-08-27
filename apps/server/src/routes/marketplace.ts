import { getCard } from '@aetherforge/cards';
import { marketplaceQuerySchema, type MarketplaceListingDto } from '@aetherforge/shared';
import type { FastifyInstance } from 'fastify';

import { prisma } from '../db/client.js';
import { env } from '../env.js';
import type { Prisma } from '../generated/prisma/client.js';

/**
 * Marketplace *reads* only.
 *
 * There is no "buy" endpoint and there never will be: a purchase is a
 * transaction the player sends to the contract. This layer exists so browsing
 * is fast — filtering 50 cards by rarity and price against event logs would be
 * unusable — and the read model is rebuilt from those logs by the indexer.
 */
export async function marketplaceRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/marketplace/listings', async (request) => {
    const query = marketplaceQuerySchema.parse(request.query);

    // Card attributes live in the card set, not the database, so attribute
    // filters resolve to a card-id list first. With 53 cards that is a trivial
    // in-memory pass, and it keeps the set as the single source of truth.
    const cardIds = filterCardIds(query);

    // Prices are NUMERIC(78,0), so the range filter and the price sort both run
    // in SQL against the whole result set — filtering after pagination would
    // return short pages and a wrong total.
    const priceFilter: { gte?: string; lte?: string } = {};
    if (query.minPrice !== undefined) priceFilter.gte = ethToWei(query.minPrice);
    if (query.maxPrice !== undefined) priceFilter.lte = ethToWei(query.maxPrice);

    const where: Prisma.MarketplaceListingWhereInput = {
      status: 'ACTIVE',
      ...(cardIds ? { cardId: { in: cardIds } } : {}),
      ...(Object.keys(priceFilter).length > 0 ? { unitPriceWei: priceFilter } : {}),
    };

    const [rows, total] = await Promise.all([
      prisma().marketplaceListing.findMany({
        where,
        orderBy: orderFor(query.sort),
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      prisma().marketplaceListing.count({ where }),
    ]);

    const items: MarketplaceListingDto[] = rows.map((row) => ({
      listingId: row.listingId,
      cardId: row.cardId,
      seller: row.seller,
      amount: row.amount - row.amountSold,
      unitPriceWei: weiString(row.unitPriceWei),
      expiresAt: row.expiresAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      txHash: row.txHash,
    }));

    return {
      items,
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
      contract: env().MARKETPLACE_ADDRESS,
      chainId: env().CHAIN_ID,
    };
  });

  app.get('/api/marketplace/listings/:id', async (request) => {
    const { id } = request.params as { id: string };
    const listing = await prisma().marketplaceListing.findUnique({
      where: { listingId: id },
      include: { sales: { orderBy: { soldAt: 'desc' }, take: 20 } },
    });
    if (!listing) return { listing: null };
    return {
      listing: {
        listingId: listing.listingId,
        cardId: listing.cardId,
        seller: listing.seller,
        amount: listing.amount - listing.amountSold,
        unitPriceWei: weiString(listing.unitPriceWei),
        status: listing.status,
        expiresAt: listing.expiresAt?.toISOString() ?? null,
        txHash: listing.txHash,
        sales: listing.sales.map((sale) => ({
          buyer: sale.buyer,
          amount: sale.amount,
          totalPriceWei: weiString(sale.totalPriceWei),
          txHash: sale.txHash,
          soldAt: sale.soldAt.toISOString(),
        })),
      },
    };
  });

  /** Recent sales, used for the "last sold for" hint on a card page. */
  app.get('/api/marketplace/cards/:cardId/activity', async (request) => {
    const { cardId } = request.params as { cardId: string };
    const id = Number(cardId);
    if (!Number.isInteger(id)) return { sales: [], floorWei: null };

    const [sales, floor] = await Promise.all([
      prisma().marketplaceSale.findMany({
        where: { cardId: id },
        orderBy: { soldAt: 'desc' },
        take: 25,
      }),
      prisma().marketplaceListing.findMany({
        where: { cardId: id, status: 'ACTIVE' },
        select: { unitPriceWei: true },
      }),
    ]);

    const floorWei = floor.reduce<bigint | null>((lowest, row) => {
      const price = BigInt(weiString(row.unitPriceWei));
      return lowest === null || price < lowest ? price : lowest;
    }, null);

    return {
      sales: sales.map((sale) => ({
        buyer: sale.buyer,
        seller: sale.seller,
        amount: sale.amount,
        totalPriceWei: weiString(sale.totalPriceWei),
        txHash: sale.txHash,
        soldAt: sale.soldAt.toISOString(),
      })),
      floorWei: floorWei?.toString() ?? null,
    };
  });

  app.get('/api/marketplace/stats', async () => {
    const [activeListings, sales] = await Promise.all([
      prisma().marketplaceListing.count({ where: { status: 'ACTIVE' } }),
      prisma().marketplaceSale.findMany({ select: { totalPriceWei: true, feeWei: true } }),
    ]);
    const volume = sales.reduce((sum, sale) => sum + BigInt(weiString(sale.totalPriceWei)), 0n);
    const fees = sales.reduce((sum, sale) => sum + BigInt(weiString(sale.feeWei)), 0n);
    return {
      activeListings,
      totalSales: sales.length,
      volumeWei: volume.toString(),
      feesWei: fees.toString(),
    };
  });
}

/**
 * Normalises a `NUMERIC(78,0)` column to a whole-wei decimal string.
 *
 * Prisma represents this column as a `Decimal` object, but has surfaced it as a
 * plain string in other generator configurations. Accepting both keeps the DTO
 * stable — and the DTO must be a string, because a uint256 does not survive a
 * round trip through a JavaScript number.
 */
function weiString(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'bigint') return value.toString();
  return String(value);
}

/** ETH as a whole-wei decimal string, without going through a lossy float. */
function ethToWei(eth: number): string {
  const [whole = '0', fraction = ''] = eth.toString().split('.');
  return `${whole}${fraction.padEnd(18, '0').slice(0, 18)}`.replace(/^0+(?=\d)/, '');
}

function filterCardIds(query: {
  search?: string;
  rarity?: string;
  faction?: string;
  cardType?: string;
}): number[] | null {
  if (!query.search && !query.rarity && !query.faction && !query.cardType) return null;
  const search = query.search?.toLowerCase();
  const ids: number[] = [];
  for (let cardId = 1; cardId <= 200; cardId += 1) {
    let card;
    try {
      card = getCard(cardId);
    } catch {
      continue;
    }
    if (card.token) continue;
    if (query.rarity && card.rarity !== query.rarity) continue;
    if (query.faction && card.faction !== query.faction) continue;
    if (query.cardType && card.type !== query.cardType) continue;
    if (search && !card.name.toLowerCase().includes(search)) continue;
    ids.push(card.id);
  }
  return ids;
}

function orderFor(sort: string): Prisma.MarketplaceListingOrderByWithRelationInput {
  switch (sort) {
    case 'PRICE_ASC':
      return { unitPriceWei: 'asc' };
    case 'PRICE_DESC':
      return { unitPriceWei: 'desc' };
    case 'RARITY':
      return { cardId: 'asc' };
    default:
      return { createdAt: 'desc' };
  }
}
