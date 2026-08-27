import {
  leaderboardQuerySchema,
  rankFor,
  levelFromXp,
  type LeaderboardRow,
} from '@aetherforge/shared';
import type { FastifyInstance } from 'fastify';

import { prisma } from '../db/client.js';

function winRate(wins: number, losses: number, draws: number): number {
  const total = wins + losses + draws;
  return total === 0 ? 0 : wins / total;
}

/**
 * Leaderboards.
 *
 * Three scopes over the same rating data:
 *   - `SEASON`  — the current season's standings, reset each season
 *   - `GLOBAL`  — lifetime rating
 *   - `WEEKLY`  — lifetime rating, restricted to players active in the last 7 days
 *
 * Bots are excluded everywhere. A practice opponent on the ladder would be both
 * meaningless and, since it plays constantly, top of it.
 */
export async function leaderboardRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/leaderboard', async (request) => {
    const { scope, page, pageSize } = leaderboardQuerySchema.parse(request.query);
    const skip = (page - 1) * pageSize;

    if (scope === 'SEASON') {
      const season = await prisma().season.findFirst({ where: { isActive: true } });
      if (season) {
        const [rows, total] = await Promise.all([
          prisma().seasonStats.findMany({
            where: { seasonId: season.id, user: { isBot: false } },
            include: {
              user: {
                select: {
                  id: true,
                  displayName: true,
                  xp: true,
                  wallets: { where: { isPrimary: true }, take: 1, select: { address: true } },
                },
              },
            },
            orderBy: [{ rating: 'desc' }, { wins: 'desc' }],
            skip,
            take: pageSize,
          }),
          prisma().seasonStats.count({ where: { seasonId: season.id, user: { isBot: false } } }),
        ]);

        const items: LeaderboardRow[] = rows.map((row, index) => ({
          position: skip + index + 1,
          userId: row.user.id,
          address: row.user.wallets[0]?.address ?? '',
          displayName: row.user.displayName,
          rating: row.rating,
          rank: rankFor(row.rating).tier,
          wins: row.wins,
          losses: row.losses,
          draws: row.draws,
          winRate: winRate(row.wins, row.losses, row.draws),
          streak: row.streak,
          level: levelFromXp(row.user.xp).level,
        }));
        return {
          scope,
          season: { number: season.number, name: season.name, endsAt: season.endsAt.toISOString() },
          items,
          page,
          pageSize,
          total,
          totalPages: Math.max(1, Math.ceil(total / pageSize)),
        };
      }
    }

    const activeSince = new Date(Date.now() - 7 * 86_400_000);
    const where = {
      user: { isBot: false },
      ...(scope === 'WEEKLY' ? { lastMatchAt: { gte: activeSince } } : {}),
    };

    const [rows, total] = await Promise.all([
      prisma().playerStats.findMany({
        where,
        include: {
          user: {
            select: {
              id: true,
              displayName: true,
              xp: true,
              wallets: { where: { isPrimary: true }, take: 1, select: { address: true } },
            },
          },
        },
        orderBy: [{ rating: 'desc' }, { wins: 'desc' }],
        skip,
        take: pageSize,
      }),
      prisma().playerStats.count({ where }),
    ]);

    const items: LeaderboardRow[] = rows.map((row, index) => ({
      position: skip + index + 1,
      userId: row.user.id,
      address: row.user.wallets[0]?.address ?? '',
      displayName: row.user.displayName,
      rating: row.rating,
      rank: rankFor(row.rating).tier,
      wins: row.wins,
      losses: row.losses,
      draws: row.draws,
      winRate: winRate(row.wins, row.losses, row.draws),
      streak: row.streak,
      level: levelFromXp(row.user.xp).level,
    }));

    return {
      scope,
      season: null,
      items,
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  });

  app.get('/api/seasons', async () => {
    const seasons = await prisma().season.findMany({ orderBy: { number: 'desc' } });
    return {
      seasons: seasons.map((season) => ({
        number: season.number,
        name: season.name,
        startsAt: season.startsAt.toISOString(),
        endsAt: season.endsAt.toISOString(),
        isActive: season.isActive,
        merkleRoot: season.merkleRoot,
        rewardsFinalisedAt: season.rewardsFinalisedAt?.toISOString() ?? null,
      })),
    };
  });
}
