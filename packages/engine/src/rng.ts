/**
 * Deterministic pseudo-randomness.
 *
 * The engine must never reach for `Math.random()`. Every random decision —
 * shuffles, "a random enemy creature", coin flips for who goes first — draws
 * from a generator whose entire state is a single 32-bit integer stored inside
 * `MatchState`. That is what makes `(seed, actions[]) -> final state` a pure
 * function, which in turn is what makes replays, regression tests and
 * server-side dispute resolution possible.
 *
 * The algorithm is mulberry32: small, fast, and statistically sound enough for
 * a card game. It is *not* cryptographically secure and must never be used to
 * generate anything an attacker benefits from predicting — match seeds are
 * generated with `crypto.randomInt` on the server and only then handed here.
 */
export interface RngState {
  value: number;
}

/** Advances the generator and returns a float in [0, 1). */
export function nextFloat(rng: RngState): number {
  rng.value = (rng.value + 0x6d2b79f5) | 0;
  let t = rng.value;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

/** Uniform integer in `[0, maxExclusive)`. Returns 0 when the range is empty. */
export function nextInt(rng: RngState, maxExclusive: number): number {
  if (maxExclusive <= 0) return 0;
  return Math.floor(nextFloat(rng) * maxExclusive);
}

/** Fisher-Yates, in place, consuming exactly `items.length - 1` draws. */
export function shuffle<T>(rng: RngState, items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = nextInt(rng, i + 1);
    const a = items[i] as T;
    const b = items[j] as T;
    items[i] = b;
    items[j] = a;
  }
  return items;
}

/** Picks one element, or `undefined` for an empty list. Consumes one draw. */
export function pick<T>(rng: RngState, items: readonly T[]): T | undefined {
  if (items.length === 0) return undefined;
  return items[nextInt(rng, items.length)];
}

/** Normalises any 32-bit-ish number into a usable seed. */
export function toSeed(value: number): number {
  return value >>> 0;
}

/**
 * Runs `fn` with a live view of the match's PRNG cursor and writes the advanced
 * cursor back. Every random decision in the engine goes through this, so there
 * is exactly one place where the generator's state can be desynchronised — and
 * it is three lines long.
 */
export function withRng<T>(holder: { rngValue: number }, fn: (rng: RngState) => T): T {
  const rng: RngState = { value: holder.rngValue };
  const result = fn(rng);
  holder.rngValue = rng.value;
  return result;
}
