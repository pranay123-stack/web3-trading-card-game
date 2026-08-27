/**
 * Ladder rating, ranks and player levels.
 *
 * Shared between the server (which is authoritative) and the client (which
 * renders the same numbers). One table, two consumers — a rank badge in the UI
 * can never disagree with the rank the server awarded.
 */

export const RANK_TIERS = [
  'BRONZE',
  'SILVER',
  'GOLD',
  'PLATINUM',
  'DIAMOND',
  'MASTER',
  'GRANDMASTER',
] as const;
export type RankTier = (typeof RANK_TIERS)[number];

interface RankBand {
  readonly tier: RankTier;
  readonly minRating: number;
  readonly label: string;
  readonly color: string;
}

/**
 * New players start at 1000, inside Bronze, so the first climb is visible.
 * Bands are 200 points wide above Bronze: roughly six or seven wins against
 * even opponents to move up a tier, which is frequent enough to feel like
 * progress and slow enough to mean something.
 */
export const RANK_BANDS: readonly RankBand[] = [
  { tier: 'BRONZE', minRating: 0, label: 'Bronze', color: '#b07a48' },
  { tier: 'SILVER', minRating: 1100, label: 'Silver', color: '#a9b4c2' },
  { tier: 'GOLD', minRating: 1300, label: 'Gold', color: '#e3b23c' },
  { tier: 'PLATINUM', minRating: 1500, label: 'Platinum', color: '#5fd0c3' },
  { tier: 'DIAMOND', minRating: 1700, label: 'Diamond', color: '#6aa9ff' },
  { tier: 'MASTER', minRating: 1900, label: 'Master', color: '#b06ae8' },
  { tier: 'GRANDMASTER', minRating: 2100, label: 'Grandmaster', color: '#ff6b4a' },
];

export const STARTING_RATING = 1000;
/** A rating floor stops a losing streak from making the ladder unusable. */
export const MINIMUM_RATING = 100;

export function rankFor(rating: number): RankBand {
  let current = RANK_BANDS[0] as RankBand;
  for (const band of RANK_BANDS) {
    if (rating >= band.minRating) current = band;
  }
  return current;
}

/** Points still needed to reach the next tier, or `null` at the top. */
export function pointsToNextRank(rating: number): number | null {
  const next = RANK_BANDS.find((band) => band.minRating > rating);
  return next ? next.minRating - rating : null;
}

/**
 * K-factor: how far a single result can move a rating.
 *
 * High at the bottom so new players find their level in a handful of games,
 * low at the top so a Grandmaster's rating reflects a season rather than an
 * afternoon.
 */
export function kFactorFor(rating: number): number {
  if (rating < 1500) return 32;
  if (rating < 1900) return 24;
  return 16;
}

export type MatchResult = 'WIN' | 'LOSS' | 'DRAW';

const SCORE: Readonly<Record<MatchResult, number>> = { WIN: 1, LOSS: 0, DRAW: 0.5 };

/**
 * Standard Elo. Returns the new rating for `rating` after `result` against
 * `opponentRating`, floored at `MINIMUM_RATING`.
 */
export function nextRating(rating: number, opponentRating: number, result: MatchResult): number {
  const expected = 1 / (1 + 10 ** ((opponentRating - rating) / 400));
  const delta = kFactorFor(rating) * ((SCORE[result] ?? 0) - expected);
  return Math.max(MINIMUM_RATING, Math.round(rating + delta));
}

export function ratingDelta(rating: number, opponentRating: number, result: MatchResult): number {
  return nextRating(rating, opponentRating, result) - rating;
}

// ---------------------------------------------------------------------------
// Player levels
// ---------------------------------------------------------------------------

export const MAX_LEVEL = 60;

/**
 * XP required to go from `level` to `level + 1`.
 *
 * Linear growth rather than exponential: the point of levels here is a steady
 * drip of cosmetic and crafting rewards, not a wall that separates old players
 * from new ones. Level 60 is roughly 300 matches.
 */
export function xpForNextLevel(level: number): number {
  if (level >= MAX_LEVEL) return 0;
  return 200 + (level - 1) * 100;
}

export function totalXpForLevel(level: number): number {
  let total = 0;
  for (let i = 1; i < level; i += 1) total += xpForNextLevel(i);
  return total;
}

export interface LevelProgress {
  readonly level: number;
  readonly xpIntoLevel: number;
  readonly xpForLevel: number;
  readonly totalXp: number;
  readonly isMaxLevel: boolean;
}

export function levelFromXp(totalXp: number): LevelProgress {
  let level = 1;
  let remaining = Math.max(0, Math.floor(totalXp));
  while (level < MAX_LEVEL) {
    const needed = xpForNextLevel(level);
    if (remaining < needed) break;
    remaining -= needed;
    level += 1;
  }
  const isMaxLevel = level >= MAX_LEVEL;
  return {
    level,
    xpIntoLevel: isMaxLevel ? 0 : remaining,
    xpForLevel: isMaxLevel ? 0 : xpForNextLevel(level),
    totalXp: Math.max(0, Math.floor(totalXp)),
    isMaxLevel,
  };
}

// ---------------------------------------------------------------------------
// Match payouts
// ---------------------------------------------------------------------------

export const XP_REWARDS = {
  win: 150,
  loss: 60,
  draw: 90,
  /** Once per day, on top of the base award. */
  firstWinOfDay: 100,
  perCreatureKilled: 4,
  perDamageToHero: 1,
  /** Capped so a 100-turn stall cannot out-earn a real game. */
  maxPerformanceBonus: 80,
} as const;

export const SHARD_REWARDS = {
  win: 25,
  loss: 10,
  draw: 15,
  firstWinOfDay: 50,
  /** Practice matches pay a fraction: they exist to teach, not to farm. */
  botMultiplier: 0.2,
} as const;
