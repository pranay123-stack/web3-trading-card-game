import { describe, expect, it } from 'vitest';

import { getAttack, getMaxHealth, hasKeyword } from '../src/state.js';
import {
  boardEntity,
  expectRejected,
  monoDeck,
  newMatch,
  play,
  putOnBoard,
  setEnergy,
  setHand,
} from './helpers.js';

const SCOUT = 1;
const MERC = 3; // 3/2
const FORGE_PLATING = 37; // +1/+2 and Taunt
const SCORCH = 13;
const SUNDERING_WORD = 52;

function arena() {
  const state = newMatch({ deckA: monoDeck(SCOUT), deckB: monoDeck(SCOUT) });
  setEnergy(state, 0, 10, 10);
  return state;
}

describe('equipment', () => {
  it('adds its stats and keywords to the host', () => {
    const state = arena();
    const host = putOnBoard(state, 0, MERC); // 3/2
    setHand(state, 0, [FORGE_PLATING]);
    const after = play(state, {
      type: 'PLAY_CARD',
      side: 0,
      handInstanceId: 'hand-0-0',
      target: host.instanceId,
    });
    const equipped = boardEntity(after, 0, 0);
    expect(getAttack(equipped)).toBe(4);
    expect(getMaxHealth(equipped)).toBe(4);
    expect(hasKeyword(equipped, 'TAUNT')).toBe(true);
    expect(equipped.attachments).toHaveLength(1);
  });

  it('requires a friendly creature', () => {
    const state = arena();
    const enemy = putOnBoard(state, 1, MERC);
    setHand(state, 0, [FORGE_PLATING]);
    expect(
      expectRejected(state, {
        type: 'PLAY_CARD',
        side: 0,
        handInstanceId: 'hand-0-0',
        target: enemy.instanceId,
      }),
    ).toBe('INVALID_TARGET');
  });

  it('cannot be played with no creature to attach to', () => {
    const state = arena();
    setHand(state, 0, [FORGE_PLATING]);
    expect(expectRejected(state, { type: 'PLAY_CARD', side: 0, handInstanceId: 'hand-0-0' })).toBe(
      'TARGET_REQUIRED',
    );
  });

  it('goes to the graveyard with its host', () => {
    let state = arena();
    const host = putOnBoard(state, 0, MERC);
    setHand(state, 0, [FORGE_PLATING]);
    state = play(state, {
      type: 'PLAY_CARD',
      side: 0,
      handInstanceId: 'hand-0-0',
      target: host.instanceId,
    });
    // 4 total health: two Scorches finish it.
    setHand(state, 0, [SCORCH, SCORCH]);
    state = play(state, {
      type: 'PLAY_CARD',
      side: 0,
      handInstanceId: 'hand-0-0',
      target: host.instanceId,
    });
    state = play(state, {
      type: 'PLAY_CARD',
      side: 0,
      handInstanceId: 'hand-0-1',
      target: host.instanceId,
    });
    expect(state.players[0].board).toHaveLength(0);
    expect(state.players[0].graveyard).toContain(FORGE_PLATING);
    expect(state.players[0].graveyard).toContain(MERC);
  });

  it('stops contributing when the host is silenced', () => {
    let state = arena();
    const host = putOnBoard(state, 0, MERC);
    setHand(state, 0, [FORGE_PLATING]);
    state = play(state, {
      type: 'PLAY_CARD',
      side: 0,
      handInstanceId: 'hand-0-0',
      target: host.instanceId,
    });
    setHand(state, 0, [SUNDERING_WORD]);
    state = play(state, {
      type: 'PLAY_CARD',
      side: 0,
      handInstanceId: 'hand-0-0',
      target: host.instanceId,
    });
    const silenced = boardEntity(state, 0, 0);
    expect(getAttack(silenced)).toBe(3);
    expect(getMaxHealth(silenced)).toBe(2);
    expect(hasKeyword(silenced, 'TAUNT')).toBe(false);
  });
});
