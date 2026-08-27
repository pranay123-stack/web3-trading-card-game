import { STARTING_RATING, levelFromXp, rankFor } from '@aetherforge/shared';
import type { SessionUser } from '@aetherforge/shared';

import { prisma } from '../db/client.js';
import { env } from '../env.js';
import { shortAddress } from '@aetherforge/shared';
import type { PrismaClient } from '../generated/prisma/client.js';

type Db = PrismaClient | Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

/**
 * Finds the user behind a wallet, creating them on first sign-in.
 *
 * Everything a new player needs exists after this call: a user row, a wallet,
 * a stats row at the starting rating, and — if a season is running — a season
 * stats row. Created inside a transaction so a crash halfway through cannot
 * leave a user without stats, which would then 500 on every profile load.
 */
export async function findOrCreateUserByAddress(address: string): Promise<{
  userId: string;
  isNew: boolean;
}> {
  const normalised = address.toLowerCase();
  const existing = await prisma().wallet.findUnique({
    where: { address: normalised },
    select: { userId: true },
  });
  if (existing) {
    await prisma().user.update({
      where: { id: existing.userId },
      data: { lastSeenAt: new Date() },
    });
    return { userId: existing.userId, isNew: false };
  }

  const userId = await prisma().$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        displayName: shortAddress(normalised),
        wallets: { create: { address: normalised, chainId: env().CHAIN_ID, isPrimary: true } },
        stats: { create: { rating: STARTING_RATING, peakRating: STARTING_RATING } },
      },
      select: { id: true },
    });

    const season = await tx.season.findFirst({ where: { isActive: true }, select: { id: true } });
    if (season) {
      await tx.seasonStats.create({
        data: {
          seasonId: season.id,
          userId: user.id,
          rating: STARTING_RATING,
          peakRating: STARTING_RATING,
        },
      });
    }
    return user.id;
  });

  return { userId, isNew: true };
}

export async function getSessionUser(userId: string): Promise<SessionUser | null> {
  const user = await prisma().user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      displayName: true,
      xp: true,
      shards: true,
      hasClaimedStarter: true,
      wallets: { where: { isPrimary: true }, select: { address: true }, take: 1 },
      stats: { select: { rating: true } },
    },
  });
  if (!user) return null;

  const rating = user.stats?.rating ?? STARTING_RATING;
  return {
    id: user.id,
    address: user.wallets[0]?.address ?? '',
    displayName: user.displayName,
    level: levelFromXp(user.xp).level,
    xp: user.xp,
    shards: user.shards,
    rating,
    rank: rankFor(rating).tier,
    hasClaimedStarter: user.hasClaimedStarter,
  };
}

export async function primaryAddressOf(userId: string, db: Db = prisma()): Promise<string | null> {
  const wallet = await db.wallet.findFirst({
    where: { userId, isPrimary: true },
    select: { address: true },
  });
  return wallet?.address ?? null;
}

export async function setDisplayName(userId: string, displayName: string): Promise<void> {
  await prisma().user.update({ where: { id: userId }, data: { displayName } });
}

/**
 * The practice opponent's user row.
 *
 * The bot is a real user in the database — it plays real matches that are
 * recorded and replayable — but it is flagged `isBot`, which excludes it from
 * every leaderboard query and from ranked play.
 */
export async function ensureBotUser(): Promise<string> {
  const existing = await prisma().user.findFirst({ where: { isBot: true }, select: { id: true } });
  if (existing) return existing.id;
  const created = await prisma().user.create({
    data: {
      displayName: 'Forge Sentinel',
      isBot: true,
      hasClaimedStarter: true,
      stats: { create: { rating: STARTING_RATING, peakRating: STARTING_RATING } },
    },
    select: { id: true },
  });
  return created.id;
}
