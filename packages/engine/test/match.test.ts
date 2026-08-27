import { MATCH_RULES } from '@aetherforge/cards';
import { describe, expect, it } from 'vitest';

import { applyAction, createMatch } from '../src/match.js';
import { expandDeck } from '../src/rules/deck.js';
import { STARTER_DECKS } from '@aetherforge/cards';
import { expectRejected, handIdOf, monoDeck, newMatch, play, setEnergy } from './helpers.js';

const emberDeck = expandDeck([...(STARTER_DECKS[0]?.cards ?? [])]);

describe('match creation', () => {
  it('deals asymmetric opening hands and starts in the mulligan phase', () => {
    const { state } = createMatch({
      matchId: 'm1',
      seed: 7,
      firstPlayer: 0,
      players: [
        { userId: 'a', displayName: 'A', deck: emberDeck },
        { userId: 'b', displayName: 'B', deck: emberDeck },
      ],
    });
    expect(state.status).toBe('MULLIGAN');
    expect(state.players[0].hand).toHaveLength(MATCH_RULES.startingHandFirstPlayer);
    expect(state.players[1].hand).toHaveLength(MATCH_RULES.startingHandSecondPlayer);
    expect(state.players[0].health).toBe(MATCH_RULES.startingHeroHealth);
    expect(state.turn).toBe(0);
  });

  it('leaves the deck one card lighter for every card dealt', () => {
    const { state } = createMatch({
      matchId: 'm1',
      seed: 7,
      firstPlayer: 0,
      players: [
        { userId: 'a', displayName: 'A', deck: emberDeck },
        { userId: 'b', displayName: 'B', deck: emberDeck },
      ],
    });
    expect(state.players[0].deck).toHaveLength(30 - MATCH_RULES.startingHandFirstPlayer);
    expect(state.players[1].deck).toHaveLength(30 - MATCH_RULES.startingHandSecondPlayer);
  });

  it('decides the first player from the seed when not told', () => {
    const sides = new Set<number>();
    for (let seed = 0; seed < 40; seed += 1) {
      const { state } = createMatch({
        matchId: 'm',
        seed,
        players: [
          { userId: 'a', displayName: 'A', deck: emberDeck },
          { userId: 'b', displayName: 'B', deck: emberDeck },
        ],
      });
      sides.add(state.activePlayer);
    }
    expect(sides).toEqual(new Set([0, 1]));
  });

  it('records the card set version so mismatched data can be detected', () => {
    const state = newMatch();
    expect(state.cardSetVersion).toMatch(/^GENESIS-/);
  });
});

describe('mulligan', () => {
  it('replaces the chosen cards and refills the hand to the same size', () => {
    const state = newMatch({ deckA: emberDeck, deckB: emberDeck, start: false });
    const before = state.players[0].hand.length;
    const target = handIdOf(state, 0, 0);
    const after = play(state, { type: 'MULLIGAN', side: 0, replace: [target] });
    expect(after.players[0].hand).toHaveLength(before);
    expect(after.players[0].hand.some((c) => c.instanceId === target)).toBe(false);
    expect(after.players[0].mulliganDone).toBe(true);
    expect(after.status).toBe('MULLIGAN');
  });

  it('starts the match once both players have mulliganed', () => {
    let state = newMatch({ deckA: emberDeck, deckB: emberDeck, start: false });
    state = play(state, { type: 'MULLIGAN', side: 0, replace: [] });
    state = play(state, { type: 'MULLIGAN', side: 1, replace: [] });
    expect(state.status).toBe('ACTIVE');
    expect(state.turn).toBe(1);
    expect(state.players[state.activePlayer].energy).toBe(1);
  });

  it('rejects mulliganing twice', () => {
    let state = newMatch({ start: false });
    state = play(state, { type: 'MULLIGAN', side: 0, replace: [] });
    expect(expectRejected(state, { type: 'MULLIGAN', side: 0, replace: [] })).toBe(
      'MULLIGAN_ALREADY_DONE',
    );
  });

  it('rejects replacing a card that is not in hand', () => {
    const state = newMatch({ start: false });
    expect(expectRejected(state, { type: 'MULLIGAN', side: 0, replace: ['not-a-card'] })).toBe(
      'MULLIGAN_CARD_NOT_IN_HAND',
    );
  });

  it('rejects replacing more cards than the limit allows', () => {
    const state = newMatch({ deckB: emberDeck, start: false });
    const ids = state.players[1].hand.map((c) => c.instanceId);
    expect(ids.length).toBeGreaterThan(MATCH_RULES.mulliganLimit);
    expect(expectRejected(state, { type: 'MULLIGAN', side: 1, replace: ids })).toBe(
      'MULLIGAN_TOO_MANY',
    );
  });

  it('rejects duplicate ids in one mulligan', () => {
    const state = newMatch({ start: false });
    const id = handIdOf(state, 0, 0);
    expect(expectRejected(state, { type: 'MULLIGAN', side: 0, replace: [id, id] })).toBe(
      'MULLIGAN_CARD_NOT_IN_HAND',
    );
  });
});

describe('turn cycle', () => {
  it('grows maximum energy by one each turn and refills it', () => {
    let state = newMatch({ deckA: monoDeck(1), deckB: monoDeck(1) });
    expect(state.players[0].maxEnergy).toBe(1);
    state = play(state, { type: 'END_TURN', side: 0 });
    expect(state.activePlayer).toBe(1);
    expect(state.players[1].maxEnergy).toBe(1);
    state = play(state, { type: 'END_TURN', side: 1 });
    expect(state.players[0].maxEnergy).toBe(2);
    expect(state.players[0].energy).toBe(2);
  });

  it('caps maximum energy', () => {
    let state = newMatch({ deckA: monoDeck(1, 60), deckB: monoDeck(1, 60) });
    for (let i = 0; i < 30; i += 1) {
      state = play(state, { type: 'END_TURN', side: state.activePlayer });
      if (state.status === 'ENDED') break;
    }
    expect(state.players[0].maxEnergy).toBeLessThanOrEqual(MATCH_RULES.maxEnergy);
    expect(state.players[1].maxEnergy).toBeLessThanOrEqual(MATCH_RULES.maxEnergy);
  });

  it('draws exactly one card at the start of a turn', () => {
    let state = newMatch({ deckA: monoDeck(1), deckB: monoDeck(1) });
    const handBefore = state.players[1].hand.length;
    state = play(state, { type: 'END_TURN', side: 0 });
    expect(state.players[1].hand).toHaveLength(handBefore + 1);
  });

  it('rejects acting out of turn', () => {
    const state = newMatch();
    expect(expectRejected(state, { type: 'END_TURN', side: 1 })).toBe('NOT_YOUR_TURN');
  });

  it('deals escalating fatigue once the deck runs out', () => {
    let state = newMatch({ deckA: monoDeck(1, 4), deckB: monoDeck(1, 30) });
    const healthBefore = state.players[0].health;
    // Burn through the remaining deck, then start taking fatigue.
    for (let i = 0; i < 8; i += 1) {
      state = play(state, { type: 'END_TURN', side: state.activePlayer });
      if (state.status === 'ENDED') break;
    }
    expect(state.players[0].fatigue).toBeGreaterThan(0);
    expect(state.players[0].health).toBeLessThan(healthBefore);
  });

  it('destroys drawn cards when the hand is already full', () => {
    let state = newMatch({ deckA: monoDeck(1), deckB: monoDeck(1) });
    state.players[0].hand = Array.from({ length: MATCH_RULES.maxHandSize }, (_, i) => ({
      instanceId: `full-${i}`,
      cardId: 1,
      costReduction: 0,
    }));
    state = play(state, { type: 'END_TURN', side: 0 });
    state = play(state, { type: 'END_TURN', side: 1 });
    expect(state.players[0].hand).toHaveLength(MATCH_RULES.maxHandSize);
    expect(state.players[0].graveyard.length).toBeGreaterThan(0);
  });
});

describe('ending a match', () => {
  it('awards the win to the opponent on concede', () => {
    const state = newMatch();
    const result = applyAction(state, { type: 'CONCEDE', side: 0 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.status).toBe('ENDED');
    expect(result.state.outcome?.winner).toBe(1);
    expect(result.state.outcome?.reason).toBe('CONCEDE');
  });

  it('rejects any further action once the match has ended', () => {
    let state = newMatch();
    state = play(state, { type: 'CONCEDE', side: 0 });
    expect(expectRejected(state, { type: 'END_TURN', side: 1 })).toBe('MATCH_ENDED');
  });

  it('forfeits after three consecutive timeouts', () => {
    let state = newMatch();
    setEnergy(state, 0, 10, 10);
    state = play(state, { type: 'TIMEOUT', side: 0 });
    expect(state.status).toBe('ACTIVE');
    state = play(state, { type: 'TIMEOUT', side: 1 });
    state = play(state, { type: 'TIMEOUT', side: 0 });
    expect(state.players[0].consecutiveTimeouts).toBe(2);
    state = play(state, { type: 'TIMEOUT', side: 1 });
    state = play(state, { type: 'TIMEOUT', side: 0 });
    expect(state.status).toBe('ENDED');
    expect(state.outcome?.winner).toBe(1);
    expect(state.outcome?.reason).toBe('TIMEOUT_FORFEIT');
  });

  it('resets the timeout counter when a player acts normally', () => {
    let state = newMatch();
    state = play(state, { type: 'TIMEOUT', side: 0 });
    state = play(state, { type: 'END_TURN', side: 1 });
    state = play(state, { type: 'END_TURN', side: 0 });
    expect(state.players[0].consecutiveTimeouts).toBe(0);
  });
});
