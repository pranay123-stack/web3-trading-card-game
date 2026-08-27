import { MATCH_RULES } from '@aetherforge/cards';
import { describe, expect, it } from 'vitest';

import { legalAttacks, playableCards, requiredTargetOf } from '../src/validation/action.js';
import { getCard } from '@aetherforge/cards';
import {
  expectRejected,
  monoDeck,
  newMatch,
  play,
  putOnBoard,
  setEnergy,
  setHand,
} from './helpers.js';

const SCOUT = 1;
const MERC = 3;
const SCORCH = 13;
const CHRONICLE = 9;
const GROVECALL = 21;
const IGNARROK = 18; // cost 8
const GRAVE_WHISPER = 47;
const GLOOM_STALKER = 43; // Stealth
const TIDEPOOL_SPRITE = 27; // Elusive

function arena(energy = 10) {
  const state = newMatch({ deckA: monoDeck(SCOUT), deckB: monoDeck(SCOUT) });
  setEnergy(state, 0, energy, energy);
  return state;
}

describe('playing cards — rejection paths', () => {
  it('rejects a card that is not in your hand', () => {
    const state = arena();
    setHand(state, 0, [SCOUT]);
    expect(expectRejected(state, { type: 'PLAY_CARD', side: 0, handInstanceId: 'ghost' })).toBe(
      'CARD_NOT_IN_HAND',
    );
  });

  it('rejects a card you cannot afford', () => {
    const state = arena(2);
    setHand(state, 0, [IGNARROK]);
    expect(expectRejected(state, { type: 'PLAY_CARD', side: 0, handInstanceId: 'hand-0-0' })).toBe(
      'NOT_ENOUGH_ENERGY',
    );
  });

  it('rejects a creature when the board is full', () => {
    const state = arena();
    for (let i = 0; i < MATCH_RULES.maxBoardSize; i += 1) putOnBoard(state, 0, SCOUT);
    setHand(state, 0, [SCOUT]);
    expect(expectRejected(state, { type: 'PLAY_CARD', side: 0, handInstanceId: 'hand-0-0' })).toBe(
      'BOARD_FULL',
    );
  });

  it('allows a spell even when the board is full', () => {
    const state = arena();
    for (let i = 0; i < MATCH_RULES.maxBoardSize; i += 1) putOnBoard(state, 0, SCOUT);
    setHand(state, 0, [CHRONICLE]);
    const after = play(state, { type: 'PLAY_CARD', side: 0, handInstanceId: 'hand-0-0' });
    expect(after.players[0].hand.length).toBeGreaterThan(0);
  });

  it('rejects an out-of-range board position', () => {
    const state = arena();
    setHand(state, 0, [SCOUT]);
    expect(
      expectRejected(state, {
        type: 'PLAY_CARD',
        side: 0,
        handInstanceId: 'hand-0-0',
        boardIndex: 99,
      }),
    ).toBe('INVALID_BOARD_INDEX');
  });

  it('honours a valid board position', () => {
    const state = arena();
    putOnBoard(state, 0, MERC);
    setHand(state, 0, [SCOUT]);
    const after = play(state, {
      type: 'PLAY_CARD',
      side: 0,
      handInstanceId: 'hand-0-0',
      boardIndex: 0,
    });
    expect(after.players[0].board[0]?.cardId).toBe(SCOUT);
  });

  it('rejects a target on a card that takes none', () => {
    const state = arena();
    setHand(state, 0, [GROVECALL]);
    expect(
      expectRejected(state, {
        type: 'PLAY_CARD',
        side: 0,
        handInstanceId: 'hand-0-0',
        target: 'hero:1',
      }),
    ).toBe('TARGET_NOT_ALLOWED');
  });

  it('rejects a missing target on a card that needs one', () => {
    const state = arena();
    putOnBoard(state, 1, MERC);
    setHand(state, 0, [SCORCH]);
    expect(expectRejected(state, { type: 'PLAY_CARD', side: 0, handInstanceId: 'hand-0-0' })).toBe(
      'TARGET_REQUIRED',
    );
  });

  it('rejects a spell aimed at a stealthed enemy', () => {
    const state = arena();
    const hidden = putOnBoard(state, 1, GLOOM_STALKER);
    setHand(state, 0, [SCORCH]);
    expect(
      expectRejected(state, {
        type: 'PLAY_CARD',
        side: 0,
        handInstanceId: 'hand-0-0',
        target: hidden.instanceId,
      }),
    ).toBe('INVALID_TARGET');
  });

  it('rejects a spell aimed at an elusive enemy', () => {
    const state = arena();
    const sprite = putOnBoard(state, 1, TIDEPOOL_SPRITE);
    setHand(state, 0, [SCORCH]);
    expect(
      expectRejected(state, {
        type: 'PLAY_CARD',
        side: 0,
        handInstanceId: 'hand-0-0',
        target: sprite.instanceId,
      }),
    ).toBe('INVALID_TARGET');
  });

  it('allows your own spell on your own elusive creature', () => {
    const state = arena();
    const sprite = putOnBoard(state, 0, TIDEPOOL_SPRITE);
    setHand(state, 0, [SCORCH]);
    const after = play(state, {
      type: 'PLAY_CARD',
      side: 0,
      handInstanceId: 'hand-0-0',
      target: sprite.instanceId,
    });
    expect(after.players[0].board).toHaveLength(0);
  });

  it('rejects an enemy-only target pointed at your own creature', () => {
    const state = arena();
    const ally = putOnBoard(state, 0, MERC);
    setHand(state, 0, [GRAVE_WHISPER]);
    expect(
      expectRejected(state, {
        type: 'PLAY_CARD',
        side: 0,
        handInstanceId: 'hand-0-0',
        target: ally.instanceId,
      }),
    ).toBe('INVALID_TARGET');
  });

  it('rejects a creature-only target pointed at a hero', () => {
    const state = arena();
    putOnBoard(state, 1, MERC);
    setHand(state, 0, [GRAVE_WHISPER]);
    expect(
      expectRejected(state, {
        type: 'PLAY_CARD',
        side: 0,
        handInstanceId: 'hand-0-0',
        target: 'hero:1',
      }),
    ).toBe('INVALID_TARGET');
  });

  it('rejects an action from the wrong player', () => {
    const state = arena();
    setHand(state, 1, [SCOUT]);
    expect(expectRejected(state, { type: 'PLAY_CARD', side: 1, handInstanceId: 'hand-1-0' })).toBe(
      'NOT_YOUR_TURN',
    );
  });
});

describe('legal move enumeration', () => {
  it('lists only affordable cards', () => {
    const state = arena(2);
    setHand(state, 0, [SCOUT, IGNARROK, SCORCH]);
    putOnBoard(state, 1, MERC);
    const playable = playableCards(state, 0);
    const ids = playable.map((p) => p.cardId);
    expect(ids).toContain(SCOUT);
    expect(ids).toContain(SCORCH);
    expect(ids).not.toContain(IGNARROK);
  });

  it('hides a targeted card when nothing legal exists to point it at', () => {
    const state = arena();
    setHand(state, 0, [GRAVE_WHISPER]);
    expect(playableCards(state, 0)).toHaveLength(0);
  });

  it('offers a targeted card once a legal target appears', () => {
    const state = arena();
    setHand(state, 0, [GRAVE_WHISPER]);
    putOnBoard(state, 1, MERC);
    const playable = playableCards(state, 0);
    expect(playable).toHaveLength(1);
    expect(playable[0]?.legalTargets).toHaveLength(1);
  });

  it('returns nothing at all for the player who is not to move', () => {
    const state = arena();
    setHand(state, 1, [SCOUT]);
    expect(playableCards(state, 1)).toEqual([]);
    expect(legalAttacks(state, 1)).toEqual([]);
  });

  it('lists attackers with their legal targets', () => {
    const state = arena();
    putOnBoard(state, 0, MERC);
    putOnBoard(state, 1, SCOUT);
    const attacks = legalAttacks(state, 0);
    expect(attacks).toHaveLength(1);
    expect(attacks[0]?.targets).toHaveLength(2); // the creature and the hero
  });

  it('narrows attack targets down to taunts', () => {
    const state = arena();
    putOnBoard(state, 0, MERC);
    putOnBoard(state, 1, SCOUT);
    putOnBoard(state, 1, 2); // Hearthwarden, Taunt
    const attacks = legalAttacks(state, 0);
    expect(attacks[0]?.targets).toHaveLength(1);
  });
});

describe('target requirements are derived from card data', () => {
  it('detects a spell that needs a target', () => {
    expect(requiredTargetOf(getCard(SCORCH))?.selector).toBe('CHOSEN_ANY');
  });

  it('detects a spell that does not', () => {
    expect(requiredTargetOf(getCard(CHRONICLE))).toBeNull();
  });

  it('always requires a friendly creature for equipment', () => {
    expect(requiredTargetOf(getCard(37))?.selector).toBe('CHOSEN_FRIENDLY_CREATURE');
  });

  it('carries the filter through so the validator can enforce it', () => {
    expect(requiredTargetOf(getCard(GRAVE_WHISPER))?.filter?.maxAttack).toBe(5);
  });
});
