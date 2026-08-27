import { STARTER_DECKS } from '@aetherforge/cards';

import { createMatch } from '../src/match.js';
import { expandDeck } from '../src/rules/deck.js';
import { simulateMatch } from '../src/simulation/runner.js';

/**
 * Measures the starter-deck matchup matrix.
 *
 * Each unordered pair is played `N` times in every combination of seat and
 * initiative, so first-player advantage and seat order both cancel out and one
 * number describes the matchup rather than two that disagree.
 */
const decks = STARTER_DECKS.map((d) => ({
  key: d.key.split('-')[0] ?? d.key,
  cards: expandDeck([...d.cards]),
}));
const N = Number(process.argv[2] ?? 50);

const wins: number[][] = decks.map(() => decks.map(() => 0));
const played: number[][] = decks.map(() => decks.map(() => 0));
let draws = 0;
let turnTotal = 0;
let matches = 0;

for (let i = 0; i < decks.length; i += 1) {
  for (let j = i + 1; j < decks.length; j += 1) {
    for (let g = 0; g < N; g += 1) {
      for (const seatSwap of [false, true]) {
        for (const first of [0, 1] as const) {
          const seed =
            ((i + 1) * 7919 + (j + 1) * 104729 + g * 31 + (seatSwap ? 3 : 0) + first) | 0;
          const left = seatSwap ? decks[j]! : decks[i]!;
          const right = seatSwap ? decks[i]! : decks[j]!;
          const { state } = createMatch({
            matchId: `mx-${seed}`,
            seed,
            firstPlayer: first,
            players: [
              { userId: 'a', displayName: left.key, deck: left.cards },
              { userId: 'b', displayName: right.key, deck: right.cards },
            ],
          });
          const result = simulateMatch(state);
          matches += 1;
          turnTotal += result.state.turn;
          played[i]![j]! += 1;
          played[j]![i]! += 1;
          const winner = result.state.outcome?.winner;
          if (winner === null || winner === undefined) {
            draws += 1;
            continue;
          }
          const winnerKey = winner === 0 ? left.key : right.key;
          if (winnerKey === decks[i]!.key) wins[i]![j]! += 1;
          else wins[j]![i]! += 1;
        }
      }
    }
  }
}

const table: Record<string, Record<string, string>> = {};
for (let i = 0; i < decks.length; i += 1) {
  const row: Record<string, string> = {};
  for (let j = 0; j < decks.length; j += 1) {
    row[decks[j]!.key] = i === j ? '—' : `${((wins[i]![j]! / played[i]![j]!) * 100).toFixed(0)}%`;
  }
  let w = 0;
  let n = 0;
  for (let j = 0; j < decks.length; j += 1) {
    if (i === j) continue;
    w += wins[i]![j]!;
    n += played[i]![j]!;
  }
  row['OVERALL'] = `${((w / n) * 100).toFixed(1)}%`;
  table[decks[i]!.key] = row;
}
console.log(
  `Win rate of row deck vs column deck (${matches} matches, ${played[0]?.[1] ?? 0} per pairing):`,
);
console.table(table);
console.log(`draws=${draws} avgTurns=${(turnTotal / matches).toFixed(1)}`);
