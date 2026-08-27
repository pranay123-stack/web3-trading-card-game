import { STARTER_DECKS } from '@aetherforge/cards';
import { chooseAction } from '@aetherforge/engine';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { App } from '../src/app.js';
import { prisma } from '../src/db/client.js';
import {
  applyPlayerAction,
  createMatch,
  loadState,
  participantFor,
  runBotTurn,
  sideOf,
} from '../src/services/matchService.js';
import { botParticipant, startPracticeMatch } from '../src/services/matchmakingService.js';
import {
  authHeaders,
  closeTestApp,
  grantCards,
  resetPlayerData,
  signIn,
  TEST_KEYS,
  testApp,
  type TestPlayer,
} from './helpers.js';

let app: App;
let player: TestPlayer;
let deckId: string;

const starter = STARTER_DECKS[0];
if (!starter) throw new Error('no starter deck fixture');
const legalCards = starter.cards.map((entry) => ({ cardId: entry.cardId, count: entry.count }));

beforeAll(async () => {
  app = await testApp();
});
afterAll(async () => {
  await closeTestApp();
  await prisma().$disconnect();
});
beforeEach(async () => {
  await resetPlayerData();
  player = await signIn(app, TEST_KEYS.alice);
  await grantCards(player.userId, legalCards);
  const created = await app.inject({
    method: 'POST',
    url: '/api/decks',
    headers: authHeaders(player),
    payload: { name: 'Ember', cards: legalCards },
  });
  deckId = created.json().deck.id;
});

describe('practice matches', () => {
  it('starts against the bot and records both players', async () => {
    const pairing = await startPracticeMatch(player.userId, deckId);
    expect(pairing.againstBot).toBe(true);

    const match = await prisma().match.findUnique({
      where: { id: pairing.match.matchId },
      include: { players: { include: { user: true } } },
    });
    expect(match?.mode).toBe('PRACTICE');
    expect(match?.players).toHaveLength(2);
    expect(match?.players.some((entry) => entry.user.isBot)).toBe(true);
  });

  it('refuses a second match while one is running', async () => {
    await startPracticeMatch(player.userId, deckId);
    await expect(startPracticeMatch(player.userId, deckId)).rejects.toThrow(
      /ALREADY_IN_MATCH|current match/i,
    );
  });

  it('refuses to queue with an illegal deck', async () => {
    await prisma().cardOwnership.deleteMany({ where: { userId: player.userId } });
    await expect(startPracticeMatch(player.userId, deckId)).rejects.toThrow(
      /no longer legal|DECK_INVALID/i,
    );
  });
});

describe('server-authoritative actions', () => {
  async function newMatch() {
    const pairing = await startPracticeMatch(player.userId, deckId);
    return pairing.match.matchId;
  }

  it('rejects an action from someone not in the match', async () => {
    const matchId = await newMatch();
    const intruder = await signIn(app, TEST_KEYS.bob);
    await expect(
      applyPlayerAction(matchId, intruder.userId, 0, { type: 'MULLIGAN', replace: [] }),
    ).rejects.toThrow(/not in this match/i);

    const events = await prisma().antiCheatEvent.findMany({ where: { code: 'FORGED_SIDE' } });
    expect(events.length).toBeGreaterThan(0);
    expect(events[0]?.severity).toBe('HIGH');
  });

  /** The replay/duplicate guard: only the exact next sequence is accepted. */
  it('rejects a stale or replayed sequence number', async () => {
    const matchId = await newMatch();
    const state = await loadState(matchId);
    expect(state).not.toBeNull();

    await applyPlayerAction(matchId, player.userId, state!.sequence, {
      type: 'MULLIGAN',
      replace: [],
    });

    // The same sequence again is a replay.
    await expect(
      applyPlayerAction(matchId, player.userId, state!.sequence, { type: 'MULLIGAN', replace: [] }),
    ).rejects.toThrow(/Out of step/i);

    const events = await prisma().antiCheatEvent.findMany({ where: { code: 'SEQUENCE_MISMATCH' } });
    expect(events.length).toBeGreaterThan(0);
  });

  it('rejects a far-future sequence number', async () => {
    const matchId = await newMatch();
    await expect(
      applyPlayerAction(matchId, player.userId, 9999, { type: 'MULLIGAN', replace: [] }),
    ).rejects.toThrow(/Out of step/i);
  });

  it('rejects an illegal play and changes no state', async () => {
    const matchId = await newMatch();
    let state = (await loadState(matchId))!;
    const side = sideOf(state, player.userId)!;
    const botSide = side === 0 ? 1 : 0;

    await applyPlayerAction(matchId, player.userId, state.sequence, {
      type: 'MULLIGAN',
      replace: [],
    });
    await runBotTurn(matchId, state.players[botSide].userId);
    state = (await loadState(matchId))!;

    const before = JSON.stringify(state);
    await expect(
      applyPlayerAction(matchId, player.userId, state.sequence, {
        type: 'PLAY_CARD',
        handInstanceId: 'card-that-does-not-exist',
      }),
    ).rejects.toThrow();
    expect(JSON.stringify(await loadState(matchId))).toBe(before);
  });

  it('appends every applied action to the replay log', async () => {
    const matchId = await newMatch();
    const state = (await loadState(matchId))!;
    await applyPlayerAction(matchId, player.userId, state.sequence, {
      type: 'MULLIGAN',
      replace: [],
    });

    const actions = await prisma().matchAction.findMany({
      where: { matchId },
      orderBy: { sequence: 'asc' },
    });
    expect(actions.length).toBeGreaterThan(0);
    expect(actions[0]?.type).toBe('MULLIGAN');
    // Sequences are dense and start at zero, which is what makes replay exact.
    expect(actions.map((action) => action.sequence)).toEqual(actions.map((_, index) => index));
  });
});

describe('a complete match', () => {
  /**
   * Plays a full match to its natural end using the same code path a client
   * drives, then checks that the result, ratings, XP and history all landed.
   */
  it('runs to completion and pays out', async () => {
    const human = await participantFor(player.userId, deckId);
    const bot = await botParticipant(0);
    const created = await createMatch(human, bot, 'CASUAL');
    const matchId = created.matchId;

    const humanSide = sideOf(created.state, player.userId)!;
    const botSide = humanSide === 0 ? 1 : 0;
    const botUserId = created.state.players[botSide].userId;

    for (let step = 0; step < 600; step += 1) {
      const state = await loadState(matchId);
      if (!state || state.status === 'ENDED') break;

      const humanToAct =
        state.status === 'MULLIGAN'
          ? !state.players[humanSide].mulliganDone
          : state.activePlayer === humanSide;

      if (humanToAct) {
        // Drive the human seat with the same evaluator the bot uses, so the
        // match is a real game rather than 50 turns of passing.
        const action = chooseAction(state, humanSide, {});
        const { side: _side, ...payload } = action;
        await applyPlayerAction(matchId, player.userId, state.sequence, payload);
      } else {
        const results = await runBotTurn(matchId, botUserId);
        if (results.length === 0) break;
      }
    }

    const finalState = await loadState(matchId);
    expect(finalState?.status).toBe('ENDED');
    expect(finalState?.outcome).toBeTruthy();

    const match = await prisma().match.findUnique({
      where: { id: matchId },
      include: { players: true },
    });
    expect(match?.status).toBe('COMPLETED');
    expect(match?.turns).toBeGreaterThan(0);
    expect(match?.endReason).toBeTruthy();

    const humanRow = match?.players.find((entry) => entry.userId === player.userId);
    expect(humanRow?.result).toBeTruthy();
    expect(humanRow?.xpGained).toBeGreaterThan(0);

    const stats = await prisma().playerStats.findUnique({ where: { userId: player.userId } });
    expect(stats?.matchesPlayed).toBe(1);

    const user = await prisma().user.findUnique({ where: { id: player.userId } });
    expect(user?.xp).toBeGreaterThan(0);

    // And it shows up in history.
    const history = await app.inject({
      method: 'GET',
      url: '/api/matches/history',
      headers: authHeaders(player),
    });
    expect(history.json().items).toHaveLength(1);
    expect(history.json().items[0].opponentIsBot).toBe(true);
  });

  it('does not move ranked rating for a practice match', async () => {
    const pairing = await startPracticeMatch(player.userId, deckId);
    const matchId = pairing.match.matchId;
    const humanSide = sideOf(pairing.match.state, player.userId)!;

    await applyPlayerAction(matchId, player.userId, pairing.match.state.sequence, {
      type: 'CONCEDE',
    });

    const stats = await prisma().playerStats.findUnique({ where: { userId: player.userId } });
    expect(stats?.rating).toBe(1000);
    expect(stats?.losses).toBe(1);
    expect(humanSide).toBeGreaterThanOrEqual(0);
  });

  it('exposes a replay only to the players who were in it', async () => {
    const pairing = await startPracticeMatch(player.userId, deckId);
    const matchId = pairing.match.matchId;
    await applyPlayerAction(matchId, player.userId, pairing.match.state.sequence, {
      type: 'CONCEDE',
    });

    const mine = await app.inject({
      method: 'GET',
      url: `/api/matches/${matchId}/replay`,
      headers: authHeaders(player),
    });
    expect(mine.statusCode).toBe(200);
    expect(mine.json().seed).toBeTruthy();
    expect(mine.json().actions.length).toBeGreaterThan(0);

    const stranger = await signIn(app, TEST_KEYS.carol);
    const theirs = await app.inject({
      method: 'GET',
      url: `/api/matches/${matchId}/replay`,
      headers: authHeaders(stranger),
    });
    expect(theirs.statusCode).toBe(403);
  });
});
