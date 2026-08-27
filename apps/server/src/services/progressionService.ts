import { SHARD_REWARDS, XP_REWARDS, levelFromXp, type MatchResult } from '@aetherforge/shared';

import { prisma } from '../db/client.js';
import type { PrismaClient, QuestCadence } from '../generated/prisma/client.js';

type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

/**
 * Progression: XP, levels, soft currency, quests and achievements.
 *
 * Every number here is computed server-side from a completed match record. The
 * client is told what it earned; it never proposes it.
 */

export interface MatchPerformance {
  readonly result: MatchResult;
  readonly isRanked: boolean;
  readonly againstBot: boolean;
  readonly damageDealtToHero: number;
  readonly creaturesKilled: number;
  readonly cardsPlayed: number;
  readonly creaturesLost: number;
  readonly turns: number;
}

export interface ProgressionOutcome {
  readonly xpGained: number;
  readonly shardsGained: number;
  readonly levelBefore: number;
  readonly levelAfter: number;
  readonly questsCompleted: string[];
  readonly achievementsUnlocked: string[];
}

/**
 * The counters a match contributes to. Quests and achievements both key off
 * these names, so a new quest is a database row rather than new code.
 */
function metricsFrom(performance: MatchPerformance): Record<string, number> {
  return {
    matches_played: 1,
    matches_won: performance.result === 'WIN' ? 1 : 0,
    ranked_matches_won: performance.isRanked && performance.result === 'WIN' ? 1 : 0,
    cards_played: performance.cardsPlayed,
    creatures_killed: performance.creaturesKilled,
    damage_to_hero: performance.damageDealtToHero,
    flawless_wins: performance.result === 'WIN' && performance.creaturesLost === 0 ? 1 : 0,
    fast_wins: performance.result === 'WIN' && performance.turns <= 14 ? 1 : 0,
  };
}

function isSameUtcDay(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  );
}

/**
 * Awards XP and shards for a finished match, advances quest and achievement
 * progress, and reports what changed.
 *
 * The performance bonus is capped: without a cap, a stalled 100-turn game would
 * out-earn a decisive one, which rewards exactly the wrong behaviour.
 */
export async function awardMatchProgression(
  tx: Tx,
  userId: string,
  performance: MatchPerformance,
): Promise<ProgressionOutcome> {
  const user = await tx.user.findUnique({
    where: { id: userId },
    select: { xp: true, shards: true, stats: { select: { lastWinAt: true } } },
  });
  const currentXp = user?.xp ?? 0;
  const levelBefore = levelFromXp(currentXp).level;

  const lastWinAt = user?.stats?.lastWinAt ?? null;
  const isFirstWinToday =
    performance.result === 'WIN' && (lastWinAt === null || !isSameUtcDay(lastWinAt, new Date()));

  let xp: number =
    performance.result === 'WIN'
      ? XP_REWARDS.win
      : performance.result === 'DRAW'
        ? XP_REWARDS.draw
        : XP_REWARDS.loss;

  const performanceBonus = Math.min(
    XP_REWARDS.maxPerformanceBonus,
    performance.creaturesKilled * XP_REWARDS.perCreatureKilled +
      performance.damageDealtToHero * XP_REWARDS.perDamageToHero,
  );
  xp += performanceBonus;
  if (isFirstWinToday) xp += XP_REWARDS.firstWinOfDay;

  let shards: number =
    performance.result === 'WIN'
      ? SHARD_REWARDS.win
      : performance.result === 'DRAW'
        ? SHARD_REWARDS.draw
        : SHARD_REWARDS.loss;
  if (isFirstWinToday) shards += SHARD_REWARDS.firstWinOfDay;

  // Practice matches pay a fraction. They exist to teach the game, and a bot
  // that can be farmed is a bot that will be farmed.
  if (performance.againstBot) {
    xp = Math.round(xp * SHARD_REWARDS.botMultiplier);
    shards = Math.round(shards * SHARD_REWARDS.botMultiplier);
  }

  const metrics = metricsFrom(performance);
  const questsCompleted = await advanceQuests(tx, userId, metrics);
  const achievements = await advanceAchievements(tx, userId, metrics);

  // Achievements pay out the moment they unlock; quests are *claimed*, so their
  // reward is added by `claimQuest` and deliberately not here. Adding it in both
  // places would pay every quest twice.
  for (const reward of achievements) {
    xp += reward.xpReward;
    shards += reward.shardReward;
  }

  const totalXp = currentXp + xp;
  await tx.user.update({
    where: { id: userId },
    data: { xp: totalXp, shards: { increment: shards } },
  });

  return {
    xpGained: xp,
    shardsGained: shards,
    levelBefore,
    levelAfter: levelFromXp(totalXp).level,
    questsCompleted: questsCompleted.map((quest) => quest.name),
    achievementsUnlocked: achievements.map((achievement) => achievement.name),
  };
}

interface RewardRow {
  readonly name: string;
  readonly xpReward: number;
  readonly shardReward: number;
}

/** Start of the UTC day a daily quest belongs to. */
export function dailyPeriodStart(now = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

/** Start of the UTC week (Monday) a weekly quest belongs to. */
export function weeklyPeriodStart(now = new Date()): Date {
  const day = dailyPeriodStart(now);
  const weekday = (day.getUTCDay() + 6) % 7; // Monday = 0
  day.setUTCDate(day.getUTCDate() - weekday);
  return day;
}

export function periodStartFor(cadence: QuestCadence, now = new Date()): Date {
  return cadence === 'DAILY' ? dailyPeriodStart(now) : weeklyPeriodStart(now);
}

export function periodEndFor(cadence: QuestCadence, now = new Date()): Date {
  const start = periodStartFor(cadence, now);
  const end = new Date(start);
  if (cadence === 'DAILY') end.setUTCDate(end.getUTCDate() + 1);
  else end.setUTCDate(end.getUTCDate() + 7);
  return end;
}

/**
 * Ensures a player has a row for every active quest in the current period.
 *
 * A new row per period rather than a reset counter means yesterday's progress
 * is still visible and a rollover cannot race with an in-flight match.
 */
export async function ensureQuestAssignments(userId: string, now = new Date()): Promise<void> {
  const quests = await prisma().quest.findMany({ where: { isActive: true } });
  if (quests.length === 0) return;

  await prisma().$transaction(
    quests.map((quest) => {
      const periodStart = periodStartFor(quest.cadence, now);
      const expiresAt = periodEndFor(quest.cadence, now);
      return prisma().playerQuest.upsert({
        where: { userId_questId_periodStart: { userId, questId: quest.id, periodStart } },
        create: { userId, questId: quest.id, periodStart, expiresAt },
        update: {},
      });
    }),
  );
}

async function advanceQuests(
  tx: Tx,
  userId: string,
  metrics: Record<string, number>,
): Promise<RewardRow[]> {
  const now = new Date();
  const assignments = await tx.playerQuest.findMany({
    where: { userId, expiresAt: { gt: now }, completedAt: null },
    include: { quest: true },
  });

  const completed: RewardRow[] = [];
  for (const assignment of assignments) {
    const gain = metrics[assignment.quest.metric] ?? 0;
    if (gain <= 0) continue;
    const progress = Math.min(assignment.quest.target, assignment.progress + gain);
    const isComplete = progress >= assignment.quest.target;
    await tx.playerQuest.update({
      where: { id: assignment.id },
      data: { progress, ...(isComplete ? { completedAt: now } : {}) },
    });
    if (isComplete) {
      completed.push({
        name: assignment.quest.name,
        xpReward: assignment.quest.xpReward,
        shardReward: assignment.quest.shardReward,
      });
    }
  }
  return completed;
}

async function advanceAchievements(
  tx: Tx,
  userId: string,
  metrics: Record<string, number>,
): Promise<RewardRow[]> {
  const achievements = await tx.achievement.findMany();
  if (achievements.length === 0) return [];

  const existing = await tx.playerAchievement.findMany({ where: { userId } });
  const byAchievementId = new Map(existing.map((row) => [row.achievementId, row]));

  const unlocked: RewardRow[] = [];
  const now = new Date();

  for (const achievement of achievements) {
    const gain = metrics[achievement.metric] ?? 0;
    const row = byAchievementId.get(achievement.id);
    if (row?.unlockedAt) continue;
    if (gain <= 0 && row) continue;

    const progress = Math.min(achievement.target, (row?.progress ?? 0) + gain);
    const isUnlocked = progress >= achievement.target;

    if (row) {
      await tx.playerAchievement.update({
        where: { id: row.id },
        data: { progress, ...(isUnlocked ? { unlockedAt: now } : {}) },
      });
    } else {
      await tx.playerAchievement.create({
        data: {
          userId,
          achievementId: achievement.id,
          progress,
          ...(isUnlocked ? { unlockedAt: now } : {}),
        },
      });
    }

    if (isUnlocked) {
      unlocked.push({
        name: achievement.name,
        xpReward: achievement.xpReward,
        shardReward: achievement.shardReward,
      });
    }
  }
  return unlocked;
}

/**
 * Applies achievement progress that does not come from a match — collection
 * size and rank milestones, which change when the indexer or the ladder moves.
 */
export async function syncStandingAchievements(userId: string): Promise<string[]> {
  const [collection, stats] = await Promise.all([
    prisma().cardOwnership.count({ where: { userId, quantity: { gt: 0 } } }),
    prisma().playerStats.findUnique({
      where: { userId },
      select: { rating: true, bestStreak: true },
    }),
  ]);

  const standing: Record<string, number> = {
    cards_collected: collection,
    rating_reached: stats?.rating ?? 0,
    best_streak: stats?.bestStreak ?? 0,
  };

  const achievements = await prisma().achievement.findMany({
    where: { metric: { in: Object.keys(standing) } },
  });
  if (achievements.length === 0) return [];

  const unlocked: string[] = [];
  const now = new Date();

  for (const achievement of achievements) {
    const value = standing[achievement.metric] ?? 0;
    const progress = Math.min(achievement.target, value);
    const isUnlocked = progress >= achievement.target;
    const existing = await prisma().playerAchievement.findUnique({
      where: { userId_achievementId: { userId, achievementId: achievement.id } },
    });
    if (existing?.unlockedAt) continue;

    await prisma().playerAchievement.upsert({
      where: { userId_achievementId: { userId, achievementId: achievement.id } },
      create: {
        userId,
        achievementId: achievement.id,
        progress,
        ...(isUnlocked ? { unlockedAt: now } : {}),
      },
      update: { progress, ...(isUnlocked ? { unlockedAt: now } : {}) },
    });

    if (isUnlocked) {
      unlocked.push(achievement.name);
      await prisma().user.update({
        where: { id: userId },
        data: {
          xp: { increment: achievement.xpReward },
          shards: { increment: achievement.shardReward },
        },
      });
    }
  }
  return unlocked;
}

/** Claims a completed quest's reward. Idempotent — a second claim is refused. */
export async function claimQuest(
  userId: string,
  playerQuestId: string,
): Promise<{ xp: number; shards: number }> {
  return prisma().$transaction(async (tx) => {
    const assignment = await tx.playerQuest.findFirst({
      where: { id: playerQuestId, userId },
      include: { quest: true },
    });
    if (!assignment) throw new Error('QUEST_NOT_FOUND');
    if (!assignment.completedAt) throw new Error('QUEST_NOT_COMPLETE');
    if (assignment.claimedAt) throw new Error('QUEST_ALREADY_CLAIMED');

    await tx.playerQuest.update({ where: { id: assignment.id }, data: { claimedAt: new Date() } });
    await tx.user.update({
      where: { id: userId },
      data: {
        xp: { increment: assignment.quest.xpReward },
        shards: { increment: assignment.quest.shardReward },
      },
    });
    return { xp: assignment.quest.xpReward, shards: assignment.quest.shardReward };
  });
}
