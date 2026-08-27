import type { AchievementDto, QuestDto } from '@aetherforge/shared';
import type { FastifyInstance } from 'fastify';

import { prisma } from '../db/client.js';
import { AppError } from '../lib/errors.js';
import {
  claimQuest,
  ensureQuestAssignments,
  syncStandingAchievements,
} from '../services/progressionService.js';
import { requireAuth, userIdOf } from './context.js';

export async function progressionRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireAuth);

  app.get('/api/quests', async (request) => {
    const userId = userIdOf(request);
    // Assign any quest the player is missing for the current period before
    // reading, so a first visit after a rollover shows a full list.
    await ensureQuestAssignments(userId);

    const assignments = await prisma().playerQuest.findMany({
      where: { userId, expiresAt: { gt: new Date() } },
      include: { quest: true },
      orderBy: [{ quest: { cadence: 'asc' } }, { quest: { target: 'asc' } }],
    });

    const quests: QuestDto[] = assignments.map((assignment) => ({
      id: assignment.id,
      key: assignment.quest.key,
      name: assignment.quest.name,
      description: assignment.quest.description,
      cadence: assignment.quest.cadence,
      target: assignment.quest.target,
      progress: assignment.progress,
      completed: assignment.completedAt !== null,
      claimed: assignment.claimedAt !== null,
      xpReward: assignment.quest.xpReward,
      shardReward: assignment.quest.shardReward,
      expiresAt: assignment.expiresAt.toISOString(),
    }));

    return { quests };
  });

  app.post('/api/quests/:id/claim', async (request) => {
    const { id } = request.params as { id: string };
    try {
      const reward = await claimQuest(userIdOf(request), id);
      return { claimed: true, ...reward };
    } catch (error) {
      const code = error instanceof Error ? error.message : 'QUEST_CLAIM_FAILED';
      if (code === 'QUEST_NOT_FOUND') throw AppError.notFound('Quest');
      if (code === 'QUEST_NOT_COMPLETE') {
        throw AppError.badRequest('QUEST_NOT_COMPLETE', 'That quest is not finished yet');
      }
      if (code === 'QUEST_ALREADY_CLAIMED') {
        throw AppError.conflict('QUEST_ALREADY_CLAIMED', 'You have already claimed that quest');
      }
      throw error;
    }
  });

  app.get('/api/achievements', async (request) => {
    const userId = userIdOf(request);
    // Collection- and rank-based achievements do not come from a match, so they
    // are reconciled on read.
    await syncStandingAchievements(userId);

    const [all, mine] = await Promise.all([
      prisma().achievement.findMany({ orderBy: [{ category: 'asc' }, { target: 'asc' }] }),
      prisma().playerAchievement.findMany({ where: { userId } }),
    ]);
    const byId = new Map(mine.map((row) => [row.achievementId, row]));

    const achievements: AchievementDto[] = all
      .filter((achievement) => !achievement.isSecret || byId.get(achievement.id)?.unlockedAt)
      .map((achievement) => {
        const row = byId.get(achievement.id);
        return {
          key: achievement.key,
          name: achievement.name,
          description: achievement.description,
          category: achievement.category,
          target: achievement.target,
          progress: row?.progress ?? 0,
          unlocked: row?.unlockedAt !== null && row?.unlockedAt !== undefined,
          unlockedAt: row?.unlockedAt?.toISOString() ?? null,
          xpReward: achievement.xpReward,
          shardReward: achievement.shardReward,
        };
      });

    return {
      achievements,
      unlocked: achievements.filter((achievement) => achievement.unlocked).length,
      total: achievements.length,
    };
  });
}
