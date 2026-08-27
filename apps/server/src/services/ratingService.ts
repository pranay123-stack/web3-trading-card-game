import { STARTING_RATING, nextRating, rankFor, type MatchResult } from '@aetherforge/shared';

import { prisma } from '../db/client.js';
import type { PrismaClient } from '../generated/prisma/client.js';

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

export interface RatingUpdate {
  readonly before: number;
  readonly after: number;
  readonly delta: number;
  readonly rank: string;
}

/**
 * Applies a ranked result to lifetime and seasonal stats.
 *
 * Practice and casual matches never reach this function — they update the
 * win/loss counters but not rating, which is what keeps the ladder a measure of
 * ranked play rather than of time spent against a bot.
 *
 * Runs inside the caller's transaction so a rating change and the match record
 * that caused it are committed together or not at all.
 */
export async function applyRankedResult(
  tx: Tx,
  userId: string,
  opponentRating: number,
  result: MatchResult,
  seasonId: string | null,
): Promise<RatingUpdate> {
  const stats = await tx.playerStats.findUnique({ where: { userId } });
  const before = stats?.rating ?? STARTING_RATING;
  const after = nextRating(before, opponentRating, result);
  const delta = after - before;

  const streak = nextStreak(stats?.streak ?? 0, result);
  const won = result === 'WIN' ? 1 : 0;
  const lost = result === 'LOSS' ? 1 : 0;
  const drew = result === 'DRAW' ? 1 : 0;
  const now = new Date();

  await tx.playerStats.upsert({
    where: { userId },
    create: {
      userId,
      rating: after,
      peakRating: Math.max(after, STARTING_RATING),
      wins: won,
      losses: lost,
      draws: drew,
      streak,
      bestStreak: Math.max(streak, 0),
      matchesPlayed: 1,
      lastMatchAt: now,
      ...(result === 'WIN' ? { lastWinAt: now } : {}),
    },
    update: {
      rating: after,
      peakRating: Math.max(after, stats?.peakRating ?? after),
      wins: { increment: won },
      losses: { increment: lost },
      draws: { increment: drew },
      streak,
      bestStreak: Math.max(streak, stats?.bestStreak ?? 0),
      matchesPlayed: { increment: 1 },
      lastMatchAt: now,
      ...(result === 'WIN' ? { lastWinAt: now } : {}),
    },
  });

  if (seasonId) {
    const seasonStats = await tx.seasonStats.findUnique({
      where: { seasonId_userId: { seasonId, userId } },
    });
    const seasonBefore = seasonStats?.rating ?? STARTING_RATING;
    const seasonAfter = nextRating(seasonBefore, opponentRating, result);
    await tx.seasonStats.upsert({
      where: { seasonId_userId: { seasonId, userId } },
      create: {
        seasonId,
        userId,
        rating: seasonAfter,
        peakRating: seasonAfter,
        wins: won,
        losses: lost,
        draws: drew,
        streak: nextStreak(0, result),
      },
      update: {
        rating: seasonAfter,
        peakRating: Math.max(seasonAfter, seasonStats?.peakRating ?? seasonAfter),
        wins: { increment: won },
        losses: { increment: lost },
        draws: { increment: drew },
        streak: nextStreak(seasonStats?.streak ?? 0, result),
      },
    });
  }

  return { before, after, delta, rank: rankFor(after).tier };
}

/** Records an unranked result: counters move, rating does not. */
export async function applyUnrankedResult(
  tx: Tx,
  userId: string,
  result: MatchResult,
): Promise<void> {
  const stats = await tx.playerStats.findUnique({ where: { userId } });
  const now = new Date();
  const won = result === 'WIN' ? 1 : 0;
  await tx.playerStats.upsert({
    where: { userId },
    create: {
      userId,
      wins: won,
      losses: result === 'LOSS' ? 1 : 0,
      draws: result === 'DRAW' ? 1 : 0,
      matchesPlayed: 1,
      lastMatchAt: now,
      ...(result === 'WIN' ? { lastWinAt: now } : {}),
    },
    update: {
      wins: { increment: won },
      losses: { increment: result === 'LOSS' ? 1 : 0 },
      draws: { increment: result === 'DRAW' ? 1 : 0 },
      matchesPlayed: { increment: 1 },
      lastMatchAt: now,
      ...(result === 'WIN' ? { lastWinAt: now } : {}),
    },
  });
  void stats;
}

/**
 * Streaks are signed: positive for wins, negative for losses, reset by a draw.
 * One field expresses "on a 5-game win streak" and "lost 3 in a row" without a
 * second column that can disagree with the first.
 */
export function nextStreak(current: number, result: MatchResult): number {
  if (result === 'DRAW') return 0;
  if (result === 'WIN') return current >= 0 ? current + 1 : 1;
  return current <= 0 ? current - 1 : -1;
}

export async function ratingOf(userId: string): Promise<number> {
  const stats = await prisma().playerStats.findUnique({
    where: { userId },
    select: { rating: true },
  });
  return stats?.rating ?? STARTING_RATING;
}

export async function activeSeasonId(): Promise<string | null> {
  const season = await prisma().season.findFirst({
    where: { isActive: true },
    select: { id: true },
  });
  return season?.id ?? null;
}
