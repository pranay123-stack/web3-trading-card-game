import { describe, expect, it } from 'vitest';

import { getCurrentHealth } from '../src/state.js';
import { boardEntity, expectRejected, monoDeck, newMatch, play, putOnBoard } from './helpers.js';

const SCOUT = 1; //  1c 2/1
const HEARTHWARDEN = 2; // 2c 1/4 Taunt
const MERC = 3; //  2c 3/2
const CAPTAIN = 4; // 4c 4/4
const BULWARK = 8; // 6c 5/8 Taunt
const COLOSSUS_FRAME = 41; // 6c 5/7 Taunt + Ward
const ASHFALL_DRAKE = 17; // 5c 5/4 Swift + Pierce
const CINDER_IMP = 11; // 2c 2/2 Swift
const VENOMFANG = 46; // 3c 2/3 Venom + Stealth
const GLOOM_STALKER = 43; // 2c 3/1 Stealth
const MAGMA_HURLER = 15; // 4c 4/3, on attack: 1 to enemy hero
const SIEGE_ENGINE = 39; // 5c 4/5, on attack: 1 to all enemy creatures
const GLACIAL_WARDEN = 30; // 4c 3/5 Taunt, on damaged: freeze the attacker
const TIDEPOOL_SPRITE = 27; // 1c 1/3 Elusive

function arena() {
  return newMatch({ deckA: monoDeck(SCOUT), deckB: monoDeck(SCOUT) });
}

describe('basic attacks', () => {
  it('trades damage simultaneously', () => {
    const state = arena();
    const attacker = putOnBoard(state, 0, MERC); // 3/2
    const defender = putOnBoard(state, 1, MERC); // 3/2
    const after = play(state, {
      type: 'ATTACK',
      side: 0,
      attackerInstanceId: attacker.instanceId,
      target: defender.instanceId,
    });
    expect(after.players[0].board).toHaveLength(0);
    expect(after.players[1].board).toHaveLength(0);
  });

  it('kills the defender and leaves a damaged attacker', () => {
    const state = arena();
    const attacker = putOnBoard(state, 0, CAPTAIN); // 4/4
    const defender = putOnBoard(state, 1, SCOUT); // 2/1
    const after = play(state, {
      type: 'ATTACK',
      side: 0,
      attackerInstanceId: attacker.instanceId,
      target: defender.instanceId,
    });
    expect(after.players[1].board).toHaveLength(0);
    expect(getCurrentHealth(boardEntity(after, 0, 0))).toBe(2);
  });

  it('hits the hero for its attack value', () => {
    const state = arena();
    const attacker = putOnBoard(state, 0, MERC);
    const after = play(state, {
      type: 'ATTACK',
      side: 0,
      attackerInstanceId: attacker.instanceId,
      target: 'hero:1',
    });
    expect(after.players[1].health).toBe(27);
    expect(getCurrentHealth(boardEntity(after, 0, 0))).toBe(2);
  });

  it('lets a creature attack only once per turn', () => {
    const state = arena();
    const attacker = putOnBoard(state, 0, MERC);
    const after = play(state, {
      type: 'ATTACK',
      side: 0,
      attackerInstanceId: attacker.instanceId,
      target: 'hero:1',
    });
    expect(
      expectRejected(after, {
        type: 'ATTACK',
        side: 0,
        attackerInstanceId: attacker.instanceId,
        target: 'hero:1',
      }),
    ).toBe('ATTACKER_EXHAUSTED');
  });

  it('refuses to let a creature summoned this turn attack', () => {
    const state = arena();
    const attacker = putOnBoard(state, 0, MERC, { summonedOnTurn: state.turn });
    expect(
      expectRejected(state, {
        type: 'ATTACK',
        side: 0,
        attackerInstanceId: attacker.instanceId,
        target: 'hero:1',
      }),
    ).toBe('ATTACKER_SUMMONING_SICK');
  });

  it('lets Swift attack the turn it arrives', () => {
    const state = arena();
    const attacker = putOnBoard(state, 0, CINDER_IMP, { summonedOnTurn: state.turn }); // 3/2 Swift
    const after = play(state, {
      type: 'ATTACK',
      side: 0,
      attackerInstanceId: attacker.instanceId,
      target: 'hero:1',
    });
    expect(after.players[1].health).toBe(27);
  });

  it('refuses to let a structure attack', () => {
    const state = arena();
    const structure = putOnBoard(state, 0, 36); // Bastion Wall
    expect(
      expectRejected(state, {
        type: 'ATTACK',
        side: 0,
        attackerInstanceId: structure.instanceId,
        target: 'hero:1',
      }),
    ).toBe('ATTACKER_CANNOT_ATTACK');
  });

  it('refuses to attack with an enemy creature', () => {
    const state = arena();
    const theirs = putOnBoard(state, 1, MERC);
    expect(
      expectRejected(state, {
        type: 'ATTACK',
        side: 0,
        attackerInstanceId: theirs.instanceId,
        target: 'hero:1',
      }),
    ).toBe('NOT_YOUR_ENTITY');
  });

  it('refuses to attack an entity that does not exist', () => {
    const state = arena();
    const attacker = putOnBoard(state, 0, MERC);
    expect(
      expectRejected(state, {
        type: 'ATTACK',
        side: 0,
        attackerInstanceId: attacker.instanceId,
        target: 'e-nonexistent',
      }),
    ).toBe('UNKNOWN_ENTITY');
  });

  it('refuses to attack your own creature', () => {
    const state = arena();
    const attacker = putOnBoard(state, 0, MERC);
    const ally = putOnBoard(state, 0, SCOUT);
    expect(
      expectRejected(state, {
        type: 'ATTACK',
        side: 0,
        attackerInstanceId: attacker.instanceId,
        target: ally.instanceId,
      }),
    ).toBe('INVALID_TARGET');
  });
});

describe('taunt', () => {
  it('forces attackers through the taunt', () => {
    const state = arena();
    const attacker = putOnBoard(state, 0, MERC);
    putOnBoard(state, 1, HEARTHWARDEN); // Taunt
    putOnBoard(state, 1, SCOUT);
    expect(
      expectRejected(state, {
        type: 'ATTACK',
        side: 0,
        attackerInstanceId: attacker.instanceId,
        target: 'hero:1',
      }),
    ).toBe('MUST_ATTACK_TAUNT');
  });

  it('stops compelling once the taunt is gone', () => {
    const state = arena();
    const attacker = putOnBoard(state, 0, COLOSSUS_FRAME); // 5/7
    const taunt = putOnBoard(state, 1, HEARTHWARDEN); // 1/4
    const after = play(state, {
      type: 'ATTACK',
      side: 0,
      attackerInstanceId: attacker.instanceId,
      target: taunt.instanceId,
    });
    expect(after.players[1].board).toHaveLength(0);
  });

  it('does not compel when the only taunt is stealthed', () => {
    const state = arena();
    const attacker = putOnBoard(state, 0, MERC);
    putOnBoard(state, 1, HEARTHWARDEN, { keywords: ['TAUNT', 'STEALTH'] });
    const after = play(state, {
      type: 'ATTACK',
      side: 0,
      attackerInstanceId: attacker.instanceId,
      target: 'hero:1',
    });
    expect(after.players[1].health).toBe(27);
  });
});

describe('keywords in combat', () => {
  it('Ward absorbs one instance of damage and is consumed', () => {
    const state = arena();
    const attacker = putOnBoard(state, 0, MERC); // 3/2
    const warded = putOnBoard(state, 1, COLOSSUS_FRAME); // 5/7 Ward
    const after = play(state, {
      type: 'ATTACK',
      side: 0,
      attackerInstanceId: attacker.instanceId,
      target: warded.instanceId,
    });
    const survivor = boardEntity(after, 1, 0);
    expect(survivor.damage).toBe(0);
    expect(survivor.wardCharges).toBe(0);
    // Retaliation still killed the attacker.
    expect(after.players[0].board).toHaveLength(0);
  });

  it('Venom destroys anything it damages', () => {
    const state = arena();
    const venom = putOnBoard(state, 0, VENOMFANG); // 2/3 Venom
    const big = putOnBoard(state, 1, COLOSSUS_FRAME, { keywords: ['TAUNT'], wardCharges: 0 });
    const after = play(state, {
      type: 'ATTACK',
      side: 0,
      attackerInstanceId: venom.instanceId,
      target: big.instanceId,
    });
    expect(after.players[1].board).toHaveLength(0);
  });

  it('Venom does not kill through a Ward, because no damage was dealt', () => {
    const state = arena();
    const venom = putOnBoard(state, 0, VENOMFANG);
    const warded = putOnBoard(state, 1, COLOSSUS_FRAME); // Ward intact
    const after = play(state, {
      type: 'ATTACK',
      side: 0,
      attackerInstanceId: venom.instanceId,
      target: warded.instanceId,
    });
    expect(after.players[1].board).toHaveLength(1);
  });

  it('Pierce carries excess damage to the enemy hero', () => {
    const state = arena();
    const drake = putOnBoard(state, 0, ASHFALL_DRAKE); // 5/4 Pierce
    const chump = putOnBoard(state, 1, SCOUT); // 2/1
    const after = play(state, {
      type: 'ATTACK',
      side: 0,
      attackerInstanceId: drake.instanceId,
      target: chump.instanceId,
    });
    expect(after.players[1].health).toBe(30 - (5 - 1));
  });

  it('Pierce does nothing when the blocker soaks the whole hit', () => {
    const state = arena();
    const drake = putOnBoard(state, 0, ASHFALL_DRAKE); // 5 attack
    const wall = putOnBoard(state, 1, 36); // Bastion Wall, 7 health
    const after = play(state, {
      type: 'ATTACK',
      side: 0,
      attackerInstanceId: drake.instanceId,
      target: wall.instanceId,
    });
    expect(after.players[1].health).toBe(30);
  });

  it('Lifesteal heals the attacker for damage dealt', () => {
    const state = arena();
    state.players[0].health = 20;
    const thief = putOnBoard(state, 0, MERC, { keywords: ['LIFESTEAL'] });
    const after = play(state, {
      type: 'ATTACK',
      side: 0,
      attackerInstanceId: thief.instanceId,
      target: 'hero:1',
    });
    expect(after.players[0].health).toBe(23);
  });

  it('Lifesteal cannot overheal past the hero maximum', () => {
    const state = arena();
    const thief = putOnBoard(state, 0, MERC, { keywords: ['LIFESTEAL'] });
    const after = play(state, {
      type: 'ATTACK',
      side: 0,
      attackerInstanceId: thief.instanceId,
      target: 'hero:1',
    });
    expect(after.players[0].health).toBe(30);
  });

  it('Stealth hides a creature from enemy attacks', () => {
    const state = arena();
    const attacker = putOnBoard(state, 0, MERC);
    const hidden = putOnBoard(state, 1, GLOOM_STALKER); // Stealth
    expect(
      expectRejected(state, {
        type: 'ATTACK',
        side: 0,
        attackerInstanceId: attacker.instanceId,
        target: hidden.instanceId,
      }),
    ).toBe('INVALID_TARGET');
  });

  it('Stealth breaks permanently once the creature attacks', () => {
    const state = arena();
    const hidden = putOnBoard(state, 0, GLOOM_STALKER);
    const after = play(state, {
      type: 'ATTACK',
      side: 0,
      attackerInstanceId: hidden.instanceId,
      target: 'hero:1',
    });
    expect(boardEntity(after, 0, 0).keywords).not.toContain('STEALTH');
  });

  it('Elusive blocks spells but not attacks', () => {
    const state = arena();
    const attacker = putOnBoard(state, 0, SCOUT); // 2/1
    const sprite = putOnBoard(state, 1, TIDEPOOL_SPRITE); // 1/3 Elusive
    const after = play(state, {
      type: 'ATTACK',
      side: 0,
      attackerInstanceId: attacker.instanceId,
      target: sprite.instanceId,
    });
    expect(boardEntity(after, 1, 0).damage).toBe(2);
  });
});

describe('combat triggers', () => {
  it('fires ON_ATTACK before damage is exchanged', () => {
    const state = arena();
    const hurler = putOnBoard(state, 0, MAGMA_HURLER); // 4/3, on attack: 1 to enemy hero
    const after = play(state, {
      type: 'ATTACK',
      side: 0,
      attackerInstanceId: hurler.instanceId,
      target: 'hero:1',
    });
    // 1 from the trigger plus 4 from the attack itself.
    expect(after.players[1].health).toBe(25);
  });

  it('resolves an ON_ATTACK board sweep before the attack lands', () => {
    const state = arena();
    const siege = putOnBoard(state, 0, SIEGE_ENGINE); // 3/5, on attack: 1 to all enemy creatures
    putOnBoard(state, 1, SCOUT); // 2/1 dies to the sweep before it can block
    const wall = putOnBoard(state, 1, BULWARK); // 5/8 taunt survives both hits
    const after = play(state, {
      type: 'ATTACK',
      side: 0,
      attackerInstanceId: siege.instanceId,
      target: wall.instanceId,
    });
    expect(after.players[1].board).toHaveLength(1);
    // The taunt took 1 from the sweep and 3 from the attack itself.
    expect(boardEntity(after, 1, 0).damage).toBe(4);
  });

  it('fires ON_DAMAGED with the attacker as the trigger source', () => {
    const state = arena();
    const attacker = putOnBoard(state, 0, BULWARK); // 5/8, survives the exchange
    const warden = putOnBoard(state, 1, GLACIAL_WARDEN); // freezes whatever damages it
    const after = play(state, {
      type: 'ATTACK',
      side: 0,
      attackerInstanceId: attacker.instanceId,
      target: warden.instanceId,
    });
    expect(boardEntity(after, 0, 0).frozenTurns).toBeGreaterThan(0);
  });
});
