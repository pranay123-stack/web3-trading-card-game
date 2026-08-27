import { describe, expect, it } from 'vitest';

import { nextFloat, nextInt, pick, shuffle, withRng } from '../src/rng.js';

describe('deterministic rng', () => {
  it('produces the same sequence for the same seed', () => {
    const a = { value: 42 };
    const b = { value: 42 };
    const seqA = Array.from({ length: 20 }, () => nextFloat(a));
    const seqB = Array.from({ length: 20 }, () => nextFloat(b));
    expect(seqA).toEqual(seqB);
  });

  it('produces different sequences for different seeds', () => {
    const a = { value: 1 };
    const b = { value: 2 };
    expect(nextFloat(a)).not.toBe(nextFloat(b));
  });

  it('stays inside [0, 1)', () => {
    const rng = { value: 7 };
    for (let i = 0; i < 5000; i += 1) {
      const value = nextFloat(rng);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('bounds integers correctly and handles an empty range', () => {
    const rng = { value: 99 };
    for (let i = 0; i < 1000; i += 1) {
      const value = nextInt(rng, 7);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(7);
    }
    expect(nextInt(rng, 0)).toBe(0);
    expect(nextInt(rng, -3)).toBe(0);
  });

  it('shuffles into a permutation, not a new multiset', () => {
    const rng = { value: 2024 };
    const input = Array.from({ length: 30 }, (_, i) => i);
    const output = shuffle(rng, [...input]);
    expect([...output].sort((a, b) => a - b)).toEqual(input);
    expect(output).not.toEqual(input);
  });

  it('shuffles identically for identical seeds', () => {
    const a = shuffle(
      { value: 5 },
      Array.from({ length: 30 }, (_, i) => i),
    );
    const b = shuffle(
      { value: 5 },
      Array.from({ length: 30 }, (_, i) => i),
    );
    expect(a).toEqual(b);
  });

  it('returns undefined when picking from nothing, without consuming a draw', () => {
    const rng = { value: 11 };
    const before = rng.value;
    expect(pick(rng, [])).toBeUndefined();
    expect(rng.value).toBe(before);
  });

  it('writes the advanced cursor back through withRng', () => {
    const holder = { rngValue: 3 };
    const first = withRng(holder, (rng) => nextFloat(rng));
    expect(holder.rngValue).not.toBe(3);
    const second = withRng(holder, (rng) => nextFloat(rng));
    expect(second).not.toBe(first);
  });
});
