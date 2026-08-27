import { STARTER_DECKS } from '@aetherforge/cards';
import { describe, expect, it } from 'vitest';

import { createMatch } from '../src/match.js';
import { expandDeck } from '../src/rules/deck.js';
import { simulateMatch } from '../src/simulation/runner.js';

/**
 * A balance regression guard.
 *
 * The bot plays both sides, so this measures the *decks*, not the players. It
 * is a proxy — a one-ply greedy opponent systematically undervalues slow
 * payoffs like Poison, so real win rates will differ — but it reliably catches
 * the failure that matters: a card change that quietly turns one starter deck
 * into the only correct choice. When this was first run, one faction sat at
 * 82%; the shipped set sits inside ±4 points of even.
 *
 * The sample here is deliberately small enough to run in CI. `scripts/matrix.ts`
 * runs the same measurement at 10× the sample when a change needs real numbers.
 */
const decks = STARTER_DECKS.map((d) => ({ key: d.key, cards: expandDeck([...d.cards]) }));
const GAMES_PER_PAIRING = 15;

function playPairing(i: number, j: number): { winsI: number; total: number } {
  let winsI = 0;
  let total = 0;
  for (let g = 0; g < GAMES_PER_PAIRING; g += 1) {
    for (const seatSwap of [false, true]) {
      for (const first of [0, 1] as const) {
        const seed = ((i + 1) * 7919 + (j + 1) * 104729 + g * 31 + (seatSwap ? 3 : 0) + first) | 0;
        const left = seatSwap ? decks[j] : decks[i];
        const right = seatSwap ? decks[i] : decks[j];
        if (!left || !right) continue;
        const { state } = createMatch({
          matchId: `bal-${seed}`,
          seed,
          firstPlayer: first,
          players: [
            { userId: 'a', displayName: left.key, deck: left.cards },
            { userId: 'b', displayName: right.key, deck: right.cards },
          ],
        });
        const result = simulateMatch(state);
        total += 1;
        const winner = result.state.outcome?.winner;
        if (winner === null || winner === undefined) continue;
        const winnerKey = winner === 0 ? left.key : right.key;
        if (winnerKey === decks[i]?.key) winsI += 1;
      }
    }
  }
  return { winsI, total };
}

describe('starter deck balance', () => {
  const wins = decks.map(() => 0);
  const games = decks.map(() => 0);
  const matchups: { a: string; b: string; rate: number }[] = [];

  for (let i = 0; i < decks.length; i += 1) {
    for (let j = i + 1; j < decks.length; j += 1) {
      const { winsI, total } = playPairing(i, j);
      wins[i] = (wins[i] ?? 0) + winsI;
      wins[j] = (wins[j] ?? 0) + (total - winsI);
      games[i] = (games[i] ?? 0) + total;
      games[j] = (games[j] ?? 0) + total;
      matchups.push({ a: decks[i]?.key ?? '', b: decks[j]?.key ?? '', rate: winsI / total });
    }
  }

  it.each(decks.map((d, i) => [d.key, i] as const))(
    '%s wins between 35%% and 65%% of its games',
    (_key, index) => {
      const rate = (wins[index] ?? 0) / (games[index] ?? 1);
      expect(rate).toBeGreaterThan(0.35);
      expect(rate).toBeLessThan(0.65);
    },
  );

  it('has no unwinnable matchup', () => {
    for (const matchup of matchups) {
      expect(matchup.rate, `${matchup.a} vs ${matchup.b}`).toBeGreaterThan(0.15);
      expect(matchup.rate, `${matchup.a} vs ${matchup.b}`).toBeLessThan(0.85);
    }
  });

  it('produces games that end in a reasonable number of turns', () => {
    const lengths: number[] = [];
    for (let seed = 1; seed <= 20; seed += 1) {
      const a = decks[seed % decks.length];
      const b = decks[(seed + 1) % decks.length];
      if (!a || !b) continue;
      const { state } = createMatch({
        matchId: `len-${seed}`,
        seed,
        players: [
          { userId: 'a', displayName: 'a', deck: a.cards },
          { userId: 'b', displayName: 'b', deck: b.cards },
        ],
      });
      lengths.push(simulateMatch(state).state.turn);
    }
    const average = lengths.reduce((s, n) => s + n, 0) / lengths.length;
    // Long enough to make decisions, short enough to keep a ladder session moving.
    expect(average).toBeGreaterThan(8);
    expect(average).toBeLessThan(30);
  });
});
