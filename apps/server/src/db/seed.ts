import { ALL_CARDS, MAX_SUPPLY_BY_RARITY } from '@aetherforge/cards';

import { prisma } from './client.js';
import { logger } from '../logger.js';

/**
 * Idempotent seed.
 *
 * Safe to run repeatedly against a live database: everything upserts by a
 * natural key, so re-running after adding a card or a quest adds exactly that
 * and touches nothing else.
 */

const QUESTS = [
  {
    key: 'daily-win-three',
    name: 'Three Victories',
    description: 'Win 3 matches.',
    cadence: 'DAILY' as const,
    metric: 'matches_won',
    target: 3,
    xpReward: 150,
    shardReward: 60,
  },
  {
    key: 'daily-play-twenty-cards',
    name: 'Full Hand',
    description: 'Play 20 cards across any number of matches.',
    cadence: 'DAILY' as const,
    metric: 'cards_played',
    target: 20,
    xpReward: 100,
    shardReward: 40,
  },
  {
    key: 'daily-destroy-ten',
    name: 'Clear the Board',
    description: 'Destroy 10 enemy creatures.',
    cadence: 'DAILY' as const,
    metric: 'creatures_killed',
    target: 10,
    xpReward: 120,
    shardReward: 45,
  },
  {
    key: 'daily-play-two',
    name: 'Warm Up',
    description: 'Play 2 matches.',
    cadence: 'DAILY' as const,
    metric: 'matches_played',
    target: 2,
    xpReward: 60,
    shardReward: 25,
  },
  {
    key: 'weekly-win-fifteen',
    name: 'Weekly Campaign',
    description: 'Win 15 matches this week.',
    cadence: 'WEEKLY' as const,
    metric: 'matches_won',
    target: 15,
    xpReward: 600,
    shardReward: 250,
  },
  {
    key: 'weekly-ranked-ten',
    name: 'Ladder Climber',
    description: 'Win 10 ranked matches this week.',
    cadence: 'WEEKLY' as const,
    metric: 'ranked_matches_won',
    target: 10,
    xpReward: 700,
    shardReward: 300,
  },
  {
    key: 'weekly-flawless',
    name: 'Untouched',
    description: 'Win 3 matches without losing a single creature.',
    cadence: 'WEEKLY' as const,
    metric: 'flawless_wins',
    target: 3,
    xpReward: 500,
    shardReward: 220,
  },
];

const ACHIEVEMENTS = [
  // Combat
  {
    key: 'first-blood',
    name: 'First Blood',
    description: 'Win your first match.',
    category: 'COMBAT',
    metric: 'matches_won',
    target: 1,
    xpReward: 100,
    shardReward: 50,
  },
  {
    key: 'veteran',
    name: 'Veteran',
    description: 'Win 25 matches.',
    category: 'COMBAT',
    metric: 'matches_won',
    target: 25,
    xpReward: 400,
    shardReward: 200,
  },
  {
    key: 'champion',
    name: 'Champion',
    description: 'Win 100 matches.',
    category: 'COMBAT',
    metric: 'matches_won',
    target: 100,
    xpReward: 1200,
    shardReward: 600,
  },
  {
    key: 'executioner',
    name: 'Executioner',
    description: 'Destroy 250 enemy creatures.',
    category: 'COMBAT',
    metric: 'creatures_killed',
    target: 250,
    xpReward: 500,
    shardReward: 250,
  },
  {
    key: 'relentless',
    name: 'Relentless',
    description: 'Deal 1,000 damage to enemy heroes.',
    category: 'COMBAT',
    metric: 'damage_to_hero',
    target: 1000,
    xpReward: 450,
    shardReward: 220,
  },
  // Mastery
  {
    key: 'flawless',
    name: 'Flawless',
    description: 'Win a match without losing a creature.',
    category: 'MASTERY',
    metric: 'flawless_wins',
    target: 1,
    xpReward: 250,
    shardReward: 120,
  },
  {
    key: 'blitz',
    name: 'Blitz',
    description: 'Win a match in 14 turns or fewer.',
    category: 'MASTERY',
    metric: 'fast_wins',
    target: 1,
    xpReward: 250,
    shardReward: 120,
  },
  {
    key: 'unstoppable',
    name: 'Unstoppable',
    description: 'Reach a 5-match win streak.',
    category: 'MASTERY',
    metric: 'best_streak',
    target: 5,
    xpReward: 400,
    shardReward: 200,
  },
  {
    key: 'tactician',
    name: 'Tactician',
    description: 'Play 500 cards.',
    category: 'MASTERY',
    metric: 'cards_played',
    target: 500,
    xpReward: 350,
    shardReward: 175,
  },
  // Collection
  {
    key: 'collector-20',
    name: 'Collector',
    description: 'Own 20 different cards.',
    category: 'COLLECTION',
    metric: 'cards_collected',
    target: 20,
    xpReward: 200,
    shardReward: 100,
  },
  {
    key: 'archivist',
    name: 'Archivist',
    description: 'Own 40 different cards.',
    category: 'COLLECTION',
    metric: 'cards_collected',
    target: 40,
    xpReward: 500,
    shardReward: 250,
  },
  {
    key: 'completionist',
    name: 'Completionist',
    description: 'Own every card in the Genesis set.',
    category: 'COLLECTION',
    metric: 'cards_collected',
    target: 53,
    xpReward: 2000,
    shardReward: 1000,
  },
  // Ladder
  {
    key: 'rank-gold',
    name: 'Gold Standard',
    description: 'Reach Gold rank.',
    category: 'LADDER',
    metric: 'rating_reached',
    target: 1300,
    xpReward: 400,
    shardReward: 200,
  },
  {
    key: 'rank-diamond',
    name: 'Diamond Cut',
    description: 'Reach Diamond rank.',
    category: 'LADDER',
    metric: 'rating_reached',
    target: 1700,
    xpReward: 900,
    shardReward: 450,
  },
  {
    key: 'rank-grandmaster',
    name: 'Grandmaster',
    description: 'Reach Grandmaster rank.',
    category: 'LADDER',
    metric: 'rating_reached',
    target: 2100,
    xpReward: 2500,
    shardReward: 1200,
    isSecret: true,
  },
];

async function seedCards(): Promise<number> {
  for (const card of ALL_CARDS) {
    const data = {
      slug: card.slug,
      name: card.name,
      description: card.description,
      flavor: card.flavor,
      type: card.type,
      rarity: card.rarity,
      faction: card.faction,
      element: card.element,
      setCode: card.set,
      cost: card.cost,
      attack: card.attack ?? null,
      health: card.health ?? null,
      keywords: [...card.keywords],
      maxSupply: card.token ? 0 : MAX_SUPPLY_BY_RARITY[card.rarity],
      isToken: card.token ?? false,
    };
    await prisma().card.upsert({
      where: { id: card.id },
      create: { id: card.id, ...data },
      update: data,
    });
  }
  return ALL_CARDS.length;
}

async function seedQuests(): Promise<number> {
  for (const quest of QUESTS) {
    await prisma().quest.upsert({ where: { key: quest.key }, create: quest, update: quest });
  }
  return QUESTS.length;
}

async function seedAchievements(): Promise<number> {
  for (const achievement of ACHIEVEMENTS) {
    const data = { ...achievement, isSecret: achievement.isSecret ?? false };
    await prisma().achievement.upsert({
      where: { key: achievement.key },
      create: data,
      update: data,
    });
  }
  return ACHIEVEMENTS.length;
}

/**
 * Seasons are eight weeks long. Only one is active at a time; the seed creates
 * Season 1 running from today if no season exists, and leaves any existing
 * schedule alone.
 */
async function seedSeason(): Promise<string> {
  const existing = await prisma().season.findFirst({ where: { isActive: true } });
  if (existing) return existing.name;

  const startsAt = new Date();
  const endsAt = new Date(startsAt.getTime() + 56 * 86_400_000);
  const season = await prisma().season.upsert({
    where: { number: 1 },
    create: { number: 1, name: 'Season 1 — Genesis', startsAt, endsAt, isActive: true },
    update: { isActive: true },
  });
  return season.name;
}

export async function seed(): Promise<void> {
  const log = logger();
  const [cards, quests, achievements, season] = [
    await seedCards(),
    await seedQuests(),
    await seedAchievements(),
    await seedSeason(),
  ];
  log.info({ cards, quests, achievements, season }, 'seed complete');
}

// Run directly (`pnpm db:seed`) rather than when imported by a test.
const invokedDirectly = process.argv[1]?.includes('seed');
if (invokedDirectly) {
  seed()
    .then(() => prisma().$disconnect())
    .then(() => process.exit(0))
    .catch((error: unknown) => {
      process.stderr.write(`Seed failed: ${String(error)}\n`);
      process.exit(1);
    });
}
