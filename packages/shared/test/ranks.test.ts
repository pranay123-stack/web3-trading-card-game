import { describe, expect, it } from 'vitest';

import {
  MAX_LEVEL,
  RANK_BANDS,
  STARTING_RATING,
  kFactorFor,
  levelFromXp,
  nextRating,
  pointsToNextRank,
  rankFor,
  ratingDelta,
  totalXpForLevel,
  xpForNextLevel,
} from '../src/ranks.js';

describe('ranks', () => {
  it('places a new player in the lowest tier', () => {
    expect(rankFor(STARTING_RATING).tier).toBe('BRONZE');
  });

  it('assigns every rating to exactly one band', () => {
    for (let rating = 0; rating <= 3000; rating += 25) {
      const band = rankFor(rating);
      expect(band).toBeDefined();
      expect(rating).toBeGreaterThanOrEqual(band.minRating);
    }
  });

  it('has bands in ascending order with no gaps', () => {
    for (let i = 1; i < RANK_BANDS.length; i += 1) {
      expect(RANK_BANDS[i]!.minRating).toBeGreaterThan(RANK_BANDS[i - 1]!.minRating);
    }
    expect(RANK_BANDS[0]!.minRating).toBe(0);
  });

  it('reports the distance to the next tier, and null at the top', () => {
    expect(pointsToNextRank(1000)).toBe(100);
    expect(pointsToNextRank(2500)).toBeNull();
  });
});

describe('elo', () => {
  it('moves an even matchup by half the K-factor', () => {
    expect(nextRating(1000, 1000, 'WIN')).toBe(1016);
    expect(nextRating(1000, 1000, 'LOSS')).toBe(984);
    expect(nextRating(1000, 1000, 'DRAW')).toBe(1000);
  });

  it('rewards an upset more than an expected win', () => {
    expect(ratingDelta(1000, 1600, 'WIN')).toBeGreaterThan(ratingDelta(1600, 1000, 'WIN'));
  });

  it('is zero-sum in aggregate for equal K-factors', () => {
    const winnerGain = ratingDelta(1200, 1200, 'WIN');
    const loserLoss = ratingDelta(1200, 1200, 'LOSS');
    expect(winnerGain + loserLoss).toBe(0);
  });

  it('shrinks the K-factor as rating rises', () => {
    expect(kFactorFor(1000)).toBeGreaterThan(kFactorFor(1600));
    expect(kFactorFor(1600)).toBeGreaterThan(kFactorFor(2000));
  });

  /** A losing streak must not make the ladder unusable. */
  it('never falls below the floor', () => {
    let rating = 300;
    for (let i = 0; i < 100; i += 1) rating = nextRating(rating, 2500, 'LOSS');
    expect(rating).toBeGreaterThanOrEqual(100);
  });
});

describe('levels', () => {
  it('starts at level 1 with no xp', () => {
    const progress = levelFromXp(0);
    expect(progress.level).toBe(1);
    expect(progress.xpIntoLevel).toBe(0);
  });

  it('is the exact inverse of the cumulative curve', () => {
    for (let level = 1; level <= 20; level += 1) {
      expect(levelFromXp(totalXpForLevel(level)).level).toBe(level);
      // One point short of the threshold is still the previous level.
      if (level > 1) expect(levelFromXp(totalXpForLevel(level) - 1).level).toBe(level - 1);
    }
  });

  it('caps out and reports it', () => {
    const capped = levelFromXp(10_000_000);
    expect(capped.level).toBe(MAX_LEVEL);
    expect(capped.isMaxLevel).toBe(true);
    expect(xpForNextLevel(MAX_LEVEL)).toBe(0);
  });

  it('treats negative or fractional xp safely', () => {
    expect(levelFromXp(-500).level).toBe(1);
    expect(levelFromXp(250.7).totalXp).toBe(250);
  });
});
