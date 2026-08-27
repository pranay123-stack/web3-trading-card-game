import { STARTER_DECKS } from '@aetherforge/cards';
import { describe, expect, it } from 'vitest';

import { createMatch } from '../src/match.js';
import { expandDeck } from '../src/rules/deck.js';
import { replayActions, simulateMatch } from '../src/simulation/runner.js';
import { stateHash } from '../src/view.js';

const decks = STARTER_DECKS.map((deck) => expandDeck([...deck.cards]));

function build(seed: number, a: number, b: number) {
  return createMatch({
    matchId: `sim-${seed}`,
    seed,
    players: [
      { userId: 'a', displayName: 'A', deck: decks[a % decks.length] ?? [] },
      { userId: 'b', displayName: 'B', deck: decks[b % decks.length] ?? [] },
    ],
  }).state;
}

describe('determinism', () => {
  it('produces byte-identical results from the same seed', () => {
    for (let seed = 1; seed <= 25; seed += 1) {
      const first = simulateMatch(build(seed, seed, seed + 1));
      const second = simulateMatch(build(seed, seed, seed + 1));
      expect(stateHash(first.state)).toBe(stateHash(second.state));
      expect(first.actions).toEqual(second.actions);
      expect(first.events.length).toBe(second.events.length);
    }
  });

  it('replays a recorded action log to the same final state', () => {
    for (let seed = 100; seed < 115; seed += 1) {
      const initial = build(seed, seed, seed + 2);
      const played = simulateMatch(initial);
      const replayed = replayActions(initial, played.actions);
      expect(stateHash(replayed.state)).toBe(stateHash(played.state));
      expect(replayed.state.outcome).toEqual(played.state.outcome);
    }
  });

  it('produces different games from different seeds', () => {
    const hashes = new Set<string>();
    for (let seed = 200; seed < 215; seed += 1) {
      hashes.add(stateHash(simulateMatch(build(seed, 0, 1)).state));
    }
    expect(hashes.size).toBeGreaterThan(5);
  });
});

describe('simulation soundness', () => {
  const seeds = Array.from({ length: 120 }, (_, i) => i + 1);

  it('always terminates with a decided outcome', () => {
    for (const seed of seeds) {
      const result = simulateMatch(build(seed, seed, seed + 1));
      expect(result.completed, `seed ${seed} did not finish`).toBe(true);
      expect(result.state.status).toBe('ENDED');
      expect(result.state.outcome).not.toBeNull();
    }
  });

  it('never leaves a board over the size cap or a hero above maximum health', () => {
    for (const seed of seeds.slice(0, 60)) {
      const { state } = simulateMatch(build(seed, seed, seed + 3));
      for (const player of state.players) {
        expect(player.board.length).toBeLessThanOrEqual(7);
        expect(player.hand.length).toBeLessThanOrEqual(10);
        expect(player.health).toBeLessThanOrEqual(player.maxHealth);
      }
    }
  });

  it('never produces an illegal action from the bot', () => {
    // simulateMatch throws if the enumerator and the validator ever disagree.
    expect(() => {
      for (const seed of seeds.slice(0, 40)) simulateMatch(build(seed, seed + 1, seed + 4));
    }).not.toThrow();
  });

  it('gives every faction pairing a playable game', () => {
    for (let a = 0; a < decks.length; a += 1) {
      for (let b = 0; b < decks.length; b += 1) {
        const result = simulateMatch(build(a * 10 + b + 1, a, b));
        expect(result.state.status).toBe('ENDED');
      }
    }
  });

  it('does not end every match in a draw — the decks can actually kill', () => {
    let decisive = 0;
    for (const seed of seeds.slice(0, 40)) {
      const { state } = simulateMatch(build(seed, seed, seed + 1));
      if (state.outcome?.winner !== null) decisive += 1;
    }
    expect(decisive).toBeGreaterThan(30);
  });
});
