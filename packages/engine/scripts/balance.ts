import { STARTER_DECKS } from '@aetherforge/cards';

import { createMatch } from '../src/match.js';
import { expandDeck } from '../src/rules/deck.js';
import { simulateMatch } from '../src/simulation/runner.js';

const decks = STARTER_DECKS.map((d) => ({ key: d.key, cards: expandDeck([...d.cards]) }));
const wins = new Map<string, number>();
const games = new Map<string, number>();
let draws = 0;
let totalTurns = 0;
let matches = 0;

const GAMES_PER_PAIR = Number(process.argv[2] ?? 20);

for (let i = 0; i < decks.length; i += 1) {
  for (let j = 0; j < decks.length; j += 1) {
    if (i === j) continue;
    for (let g = 0; g < GAMES_PER_PAIR; g += 1) {
      const a = decks[i]!;
      const b = decks[j]!;
      const seed = i * 100000 + j * 1000 + g + 1;
      const { state } = createMatch({
        matchId: `bal-${seed}`,
        seed,
        players: [
          { userId: 'a', displayName: a.key, deck: a.cards },
          { userId: 'b', displayName: b.key, deck: b.cards },
        ],
      });
      const result = simulateMatch(state);
      matches += 1;
      totalTurns += result.state.turn;
      games.set(a.key, (games.get(a.key) ?? 0) + 1);
      games.set(b.key, (games.get(b.key) ?? 0) + 1);
      const winner = result.state.outcome?.winner;
      if (winner === null || winner === undefined) draws += 1;
      else
        wins.set(winner === 0 ? a.key : b.key, (wins.get(winner === 0 ? a.key : b.key) ?? 0) + 1);
    }
  }
}

const rows = decks.map((d) => ({
  deck: d.key,
  games: games.get(d.key) ?? 0,
  wins: wins.get(d.key) ?? 0,
  winRate: (((wins.get(d.key) ?? 0) / (games.get(d.key) ?? 1)) * 100).toFixed(1) + '%',
}));
console.table(rows);
console.log(`matches=${matches} draws=${draws} avgTurns=${(totalTurns / matches).toFixed(1)}`);
