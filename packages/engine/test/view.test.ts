import { describe, expect, it } from 'vitest';

import { stateHash, toMatchView, toReplayView } from '../src/view.js';
import { monoDeck, newMatch, putOnBoard, setEnergy, setHand } from './helpers.js';

const SCOUT = 1;
const MERC = 3;
const SCORCH = 13;

describe('per-player redaction', () => {
  it('reveals the viewer hand and hides the opponent one', () => {
    const state = newMatch({ deckA: monoDeck(SCOUT), deckB: monoDeck(MERC) });
    setHand(state, 0, [SCOUT, SCORCH]);
    setHand(state, 1, [MERC, MERC, MERC]);

    const view = toMatchView(state, 0);
    expect(view.you.hand.every((c) => c.cardId !== undefined)).toBe(true);
    expect(view.opponent.hand.every((c) => c.cardId === undefined)).toBe(true);
    expect(view.opponent.handCount).toBe(3);
  });

  it('never serialises the opponent deck order', () => {
    const state = newMatch();
    const view = toMatchView(state, 0);
    const serialised = JSON.stringify(view);
    expect(serialised).not.toContain('"deck"');
    expect(view.opponent.deckCount).toBeGreaterThan(0);
  });

  it('shows both boards in full, because boards are public', () => {
    const state = newMatch();
    putOnBoard(state, 0, MERC);
    putOnBoard(state, 1, SCOUT);
    const view = toMatchView(state, 0);
    expect(view.you.board).toHaveLength(1);
    expect(view.opponent.board).toHaveLength(1);
    expect(view.opponent.board[0]?.cardId).toBe(SCOUT);
  });

  it('mirrors correctly for the other seat', () => {
    const state = newMatch();
    setHand(state, 0, [SCOUT]);
    setHand(state, 1, [MERC]);
    const viewB = toMatchView(state, 1);
    expect(viewB.you.side).toBe(1);
    expect(viewB.you.hand[0]?.cardId).toBe(MERC);
    expect(viewB.opponent.hand[0]?.cardId).toBeUndefined();
  });

  it('precomputes legal moves for the viewer only', () => {
    const state = newMatch();
    setEnergy(state, 0, 5, 5);
    setHand(state, 0, [SCOUT]);
    setHand(state, 1, [SCOUT]);
    expect(toMatchView(state, 0).playable).toHaveLength(1);
    expect(toMatchView(state, 1).playable).toHaveLength(0);
  });

  it('reveals everything in a replay view', () => {
    const state = newMatch();
    setHand(state, 0, [SCOUT]);
    setHand(state, 1, [MERC]);
    const replay = toReplayView(state);
    expect(replay.revealed).toBe(true);
    expect(replay.opponent.hand[0]?.cardId).toBe(MERC);
  });

  it('reports derived stats rather than raw fields', () => {
    const state = newMatch();
    const entity = putOnBoard(state, 0, MERC);
    entity.buffAttack = 2;
    entity.damage = 1;
    const view = toMatchView(state, 0);
    expect(view.you.board[0]?.attack).toBe(5);
    expect(view.you.board[0]?.health).toBe(1);
    expect(view.you.board[0]?.maxHealth).toBe(2);
  });
});

describe('state hashing', () => {
  it('is stable for identical states and differs for different ones', () => {
    const a = newMatch({ seed: 1 });
    const b = newMatch({ seed: 1 });
    expect(stateHash(a)).toBe(stateHash(b));
    a.players[0].health -= 1;
    expect(stateHash(a)).not.toBe(stateHash(b));
  });
});
