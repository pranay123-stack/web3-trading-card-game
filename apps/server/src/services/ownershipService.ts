import { COLLECTIBLE_CARDS } from '@aetherforge/cards';

import { prisma } from '../db/client.js';
import type { PrismaClient } from '../generated/prisma/client.js';

type Db = PrismaClient | Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

/**
 * Card ownership.
 *
 * This is a *projection of the chain*, written only by the indexer. Nothing in
 * the API layer may increment a balance — the only way to own a card is for a
 * transfer to have happened on-chain and been indexed.
 *
 * Balances are indexed per address (`WalletBalance`) before a wallet has ever
 * signed in, then reconciled onto the user when it does. Otherwise a player who
 * bought cards before their first login would appear to own nothing.
 */
export async function ownedQuantities(
  userId: string,
  db: Db = prisma(),
): Promise<Map<number, number>> {
  const rows = await db.cardOwnership.findMany({
    where: { userId, quantity: { gt: 0 } },
    select: { cardId: true, quantity: true },
  });
  return new Map(rows.map((row) => [row.cardId, row.quantity]));
}

export async function collectionOf(
  userId: string,
): Promise<{ cardId: number; quantity: number }[]> {
  const rows = await prisma().cardOwnership.findMany({
    where: { userId, quantity: { gt: 0 } },
    select: { cardId: true, quantity: true },
    orderBy: { cardId: 'asc' },
  });
  return rows;
}

export interface CollectionSummary {
  readonly totalCards: number;
  readonly uniqueCards: number;
  readonly setCompletion: number;
}

export async function collectionSummary(userId: string): Promise<CollectionSummary> {
  const rows = await prisma().cardOwnership.findMany({
    where: { userId, quantity: { gt: 0 } },
    select: { quantity: true },
  });
  const totalCards = rows.reduce((sum, row) => sum + row.quantity, 0);
  return {
    totalCards,
    uniqueCards: rows.length,
    setCompletion: COLLECTIBLE_CARDS.length === 0 ? 0 : rows.length / COLLECTIBLE_CARDS.length,
  };
}

/**
 * Writes an indexed balance for an address and, if that address belongs to a
 * known user, mirrors it onto their collection.
 *
 * Called only by the indexer, inside its own transaction.
 */
export async function applyIndexedBalance(
  db: Db,
  address: string,
  cardId: number,
  quantity: number,
): Promise<void> {
  const normalised = address.toLowerCase();
  const value = Math.max(0, quantity);

  await db.walletBalance.upsert({
    where: { address_cardId: { address: normalised, cardId } },
    create: { address: normalised, cardId, quantity: value },
    update: { quantity: value },
  });

  const wallet = await db.wallet.findUnique({
    where: { address: normalised },
    select: { userId: true },
  });
  if (!wallet) return;

  await db.cardOwnership.upsert({
    where: { userId_cardId: { userId: wallet.userId, cardId } },
    create: { userId: wallet.userId, cardId, quantity: value },
    update: { quantity: value },
  });
}

/**
 * Copies balances already indexed for an address onto a user who has just
 * linked it. Idempotent, so signing in twice changes nothing.
 */
export async function reconcileWalletToUser(userId: string, address: string): Promise<number> {
  const normalised = address.toLowerCase();
  const balances = await prisma().walletBalance.findMany({
    where: { address: normalised },
    select: { cardId: true, quantity: true },
  });
  if (balances.length === 0) return 0;

  await prisma().$transaction(
    balances.map((balance) =>
      prisma().cardOwnership.upsert({
        where: { userId_cardId: { userId, cardId: balance.cardId } },
        create: { userId, cardId: balance.cardId, quantity: balance.quantity },
        update: { quantity: balance.quantity },
      }),
    ),
  );
  return balances.length;
}
