import { COLLECTIBLE_CARDS } from '@aetherforge/cards';
import {
  levelFromXp,
  matchHistoryQuerySchema,
  rankFor,
  type MatchHistoryRow,
  type ProfileDto,
} from '@aetherforge/shared';
import type { FastifyInstance } from 'fastify';

import { prisma } from '../db/client.js';
import { AppError } from '../lib/errors.js';
import { optionalAuth, requireAuth, userIdOf } from './context.js';

function winRate(wins: number, losses: number, draws: number): number {
  const total = wins + losses + draws;
  return total === 0 ? 0 : wins / total;
}

async function buildProfile(userId: string): Promise<ProfileDto> {
  // One query with includes rather than five sequential lookups: this endpoint
  // is hit on every profile view and every opponent hover.
  const user = await prisma().user.findUnique({
    where: { id: userId },
    include: {
      wallets: { where: { isPrimary: true }, take: 1 },
      stats: true,
      decks: { where: { isActive: true }, take: 1, select: { name: true } },
    },
  });
  if (!user) throw AppError.notFound('Player');

  const [collection, achievementsUnlocked, achievementsTotal] = await Promise.all([
    prisma().cardOwnership.findMany({
      where: { userId, quantity: { gt: 0 } },
      select: { quantity: true },
    }),
    prisma().playerAchievement.count({ where: { userId, unlockedAt: { not: null } } }),
    prisma().achievement.count(),
  ]);

  const stats = user.stats;
  const rating = stats?.rating ?? 1000;
  const level = levelFromXp(user.xp);

  return {
    userId: user.id,
    address: user.wallets[0]?.address ?? '',
    displayName: user.displayName,
    level: level.level,
    xp: user.xp,
    xpIntoLevel: level.xpIntoLevel,
    xpForLevel: level.xpForLevel,
    shards: user.shards,
    rating,
    rank: rankFor(rating).tier,
    wins: stats?.wins ?? 0,
    losses: stats?.losses ?? 0,
    draws: stats?.draws ?? 0,
    winRate: winRate(stats?.wins ?? 0, stats?.losses ?? 0, stats?.draws ?? 0),
    streak: stats?.streak ?? 0,
    bestStreak: stats?.bestStreak ?? 0,
    matchesPlayed: stats?.matchesPlayed ?? 0,
    collectionSize: collection.reduce((sum, row) => sum + row.quantity, 0),
    uniqueCards: collection.length,
    favouriteDeck: user.decks[0]?.name ?? null,
    achievementsUnlocked,
    achievementsTotal,
    joinedAt: user.createdAt.toISOString(),
  };
}

export async function profileRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/profile', { preHandler: requireAuth }, async (request) => ({
    profile: await buildProfile(userIdOf(request)),
  }));

  /** Public profile by wallet address, so a player can be linked to. */
  app.get('/api/profile/address/:address', { preHandler: optionalAuth }, async (request) => {
    const { address } = request.params as { address: string };
    const wallet = await prisma().wallet.findUnique({
      where: { address: address.toLowerCase() },
      select: { userId: true },
    });
    if (!wallet) throw AppError.notFound('Player');
    return { profile: await buildProfile(wallet.userId) };
  });

  app.get('/api/profile/collection/:address', async (request) => {
    const { address } = request.params as { address: string };
    const wallet = await prisma().wallet.findUnique({
      where: { address: address.toLowerCase() },
      select: { userId: true },
    });
    if (!wallet) return { owned: [], uniqueCards: 0, setSize: COLLECTIBLE_CARDS.length };
    const owned = await prisma().cardOwnership.findMany({
      where: { userId: wallet.userId, quantity: { gt: 0 } },
      select: { cardId: true, quantity: true },
      orderBy: { cardId: 'asc' },
    });
    return { owned, uniqueCards: owned.length, setSize: COLLECTIBLE_CARDS.length };
  });

  app.get('/api/matches/history', { preHandler: requireAuth }, async (request) => {
    const { page, pageSize } = matchHistoryQuerySchema.parse(request.query);
    const userId = userIdOf(request);

    const [rows, total] = await Promise.all([
      prisma().matchPlayer.findMany({
        where: { userId, match: { status: 'COMPLETED' } },
        // Everything the row needs comes back in one query. Loading the match
        // and then each opponent separately is the N+1 this page would
        // otherwise have.
        include: {
          match: {
            select: {
              id: true,
              mode: true,
              turns: true,
              endedAt: true,
              players: {
                select: {
                  side: true,
                  user: {
                    select: {
                      displayName: true,
                      isBot: true,
                      wallets: { where: { isPrimary: true }, take: 1, select: { address: true } },
                    },
                  },
                },
              },
            },
          },
          deck: { select: { name: true } },
        },
        orderBy: { match: { endedAt: 'desc' } },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      prisma().matchPlayer.count({ where: { userId, match: { status: 'COMPLETED' } } }),
    ]);

    const items: MatchHistoryRow[] = rows.map((row) => {
      const opponent = row.match.players.find((player) => player.side !== row.side);
      return {
        id: row.match.id,
        mode: row.match.mode,
        result: (row.result as 'WIN' | 'LOSS' | 'DRAW' | null) ?? 'DRAW',
        opponentName: opponent?.user.displayName ?? 'Unknown',
        opponentAddress: opponent?.user.wallets[0]?.address ?? null,
        opponentIsBot: opponent?.user.isBot ?? false,
        ratingDelta: row.ratingDelta,
        xpGained: row.xpGained,
        turns: row.match.turns,
        endedAt: row.match.endedAt?.toISOString() ?? '',
        deckName: row.deck?.name ?? null,
      };
    });

    return { items, page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) };
  });

  /** Full replay: the seed plus the action log reproduce the match exactly. */
  app.get('/api/matches/:id/replay', { preHandler: requireAuth }, async (request) => {
    const { id } = request.params as { id: string };
    const userId = userIdOf(request);

    const match = await prisma().match.findUnique({
      where: { id },
      include: {
        players: { select: { userId: true, side: true, result: true } },
        actions: { orderBy: { sequence: 'asc' } },
      },
    });
    if (!match) throw AppError.notFound('Match');
    if (!match.players.some((player) => player.userId === userId)) {
      throw AppError.forbidden('You did not play in that match');
    }
    if (match.status !== 'COMPLETED') {
      throw AppError.badRequest(
        'MATCH_IN_PROGRESS',
        'A match can only be replayed once it has ended',
      );
    }

    return {
      matchId: match.id,
      seed: match.seed.toString(),
      cardSetVersion: match.cardSetVersion,
      mode: match.mode,
      turns: match.turns,
      winnerSide: match.winnerSide,
      endReason: match.endReason,
      players: match.players,
      actions: match.actions.map((action) => ({
        sequence: action.sequence,
        side: action.side,
        type: action.type,
        payload: action.payload,
      })),
    };
  });
}
