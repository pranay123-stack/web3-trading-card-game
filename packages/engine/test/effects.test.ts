import { getCard } from '@aetherforge/cards';
import { describe, expect, it } from 'vitest';

import { getAttack, getCurrentHealth, getMaxHealth, hasKeyword } from '../src/state.js';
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
const RELIC_HUNTER = 5; // draw 1
const AETHER_ADEPT = 6; // 1 damage to a chosen enemy creature
const VAULT_SENTINEL = 7; // structure, aura +0/+1 to other friendlies
const CHRONICLE = 9; // draw 3
const AURONIS = 10; // heal 4 to your hero
const SCORCH = 13; // 3 damage, any target
const FLAME_HERALD = 14; // 1 damage to all enemy creatures
const PYRE_RITE = 16; // Burn 3
const GROVECALL = 21; // summon 2 Saplings
const BLOOMWARDEN = 22; // aura: other friendlies gain Regenerate
const WILDGROWTH = 23; // +2/+2 to a friendly creature
const VERDANT_SURGE = 25; // +2/+1 to all friendlies
const FROSTBIND = 28; // 1 damage + Freeze 1
const RIPTIDE = 32; // Freeze 2, all enemy creatures
const SHIELDBEARER = 38; // grant Ward
const AEGIS_FOUNDRY = 40; // structure, aura +0/+2
const GRAVE_WHISPER = 47; // destroy an enemy creature with <= 4 attack
const SHADOW_BROKER = 48; // discard 1 from the enemy, draw 1
const PLAGUEBEARER = 49; // Poison 2 to all enemy creatures
const MALACHAR = 50; // steal an enemy creature costing <= 5
const AETHER_WELL = 51; // structure, +1 energy at the start of your turn
const SUNDERING_WORD = 52; // silence
const LEDGER = 53; // reduce hand costs by 1
const SAPLING = 901;

function arena(energy = 10) {
  const state = newMatch({ deckA: monoDeck(SCOUT), deckB: monoDeck(SCOUT) });
  setEnergy(state, 0, energy, energy);
  setEnergy(state, 1, energy, energy);
  return state;
}

function playFromHand(state: ReturnType<typeof arena>, cardId: number, target?: string) {
  setHand(state, 0, [cardId]);
  return play(state, {
    type: 'PLAY_CARD',
    side: 0,
    handInstanceId: 'hand-0-0',
    ...(target !== undefined ? { target } : {}),
  });
}

describe('DAMAGE', () => {
  it('hits a chosen enemy creature', () => {
    const state = arena();
    const victim = putOnBoard(state, 1, MERC); // 3/2
    const after = playFromHand(state, SCORCH, victim.instanceId);
    expect(after.players[1].board).toHaveLength(0);
  });

  it('can be aimed at a hero', () => {
    const state = arena();
    const after = playFromHand(state, SCORCH, 'hero:1');
    expect(after.players[1].health).toBe(27);
  });

  it('sweeps every enemy creature at once', () => {
    const state = arena();
    putOnBoard(state, 1, SCOUT); // 2/1 dies
    putOnBoard(state, 1, MERC); // 3/2 survives
    const after = playFromHand(state, FLAME_HERALD);
    expect(after.players[1].board).toHaveLength(1);
    expect(boardEntity(after, 1, 0).damage).toBe(1);
  });

  it('leaves friendly creatures alone', () => {
    const state = arena();
    putOnBoard(state, 0, SCOUT);
    const after = playFromHand(state, FLAME_HERALD);
    expect(after.players[0].board.filter((e) => e.cardId === SCOUT)).toHaveLength(1);
  });
});

describe('HEAL', () => {
  it('restores hero health but never above the maximum', () => {
    const state = arena();
    state.players[0].health = 20;
    const after = playFromHand(state, AURONIS);
    expect(after.players[0].health).toBe(24);

    const full = arena();
    const afterFull = playFromHand(full, AURONIS);
    expect(afterFull.players[0].health).toBe(30);
  });
});

describe('DRAW and DISCARD', () => {
  it('draws the stated number of cards', () => {
    const state = arena();
    const before = 0;
    setHand(state, 0, [CHRONICLE]);
    const after = play(state, { type: 'PLAY_CARD', side: 0, handInstanceId: 'hand-0-0' });
    expect(after.players[0].hand).toHaveLength(before + 3);
  });

  it('draws one card with a creature battlecry', () => {
    const state = arena();
    const after = playFromHand(state, RELIC_HUNTER);
    expect(after.players[0].hand).toHaveLength(1);
    expect(after.players[0].board).toHaveLength(1);
  });

  it('discards from the opponent and draws for you', () => {
    const state = arena();
    setHand(state, 1, [SCOUT, MERC, SCOUT]);
    const after = playFromHand(state, SHADOW_BROKER);
    expect(after.players[1].hand).toHaveLength(2);
    expect(after.players[1].graveyard).toHaveLength(1);
    expect(after.players[0].hand).toHaveLength(1);
  });

  it('discarding an empty hand is a no-op rather than an error', () => {
    const state = arena();
    setHand(state, 1, []);
    const after = playFromHand(state, SHADOW_BROKER);
    expect(after.players[1].hand).toHaveLength(0);
  });
});

describe('BUFF_ATTACK and BUFF_HEALTH', () => {
  it('permanently grows a chosen creature', () => {
    const state = arena();
    const target = putOnBoard(state, 0, MERC); // 3/2
    const after = playFromHand(state, WILDGROWTH, target.instanceId);
    const buffed = boardEntity(after, 0, 0);
    expect(getAttack(buffed)).toBe(5);
    expect(getMaxHealth(buffed)).toBe(4);
  });

  it('buffs the whole board at once', () => {
    const state = arena();
    putOnBoard(state, 0, SCOUT); // 2/1
    putOnBoard(state, 0, MERC); // 3/2
    const after = playFromHand(state, VERDANT_SURGE);
    expect(getAttack(boardEntity(after, 0, 0))).toBe(4);
    expect(getAttack(boardEntity(after, 0, 1))).toBe(5);
  });

  it('survives a turn boundary because it is permanent', () => {
    let state = arena();
    const target = putOnBoard(state, 0, MERC);
    state = playFromHand(state, WILDGROWTH, target.instanceId);
    state = play(state, { type: 'END_TURN', side: 0 });
    state = play(state, { type: 'END_TURN', side: 1 });
    expect(getAttack(boardEntity(state, 0, 0))).toBe(5);
  });
});

describe('SUMMON', () => {
  it('creates the stated number of tokens', () => {
    const state = arena();
    const after = playFromHand(state, GROVECALL);
    expect(after.players[0].board).toHaveLength(2);
    expect(after.players[0].board.every((e) => e.cardId === SAPLING)).toBe(true);
  });

  it('silently drops summons that do not fit on a full board', () => {
    const state = arena();
    for (let i = 0; i < 6; i += 1) putOnBoard(state, 0, SCOUT);
    const after = playFromHand(state, GROVECALL);
    expect(after.players[0].board).toHaveLength(7);
  });

  it('fires a deathrattle summon when the host dies', () => {
    const state = arena();
    const tender = putOnBoard(state, 0, 19); // Sapling Tender 1/1
    const after = playFromHand(state, SCORCH, tender.instanceId);
    // The host died; a Sapling replaced it.
    expect(after.players[0].board).toHaveLength(1);
    expect(boardEntity(after, 0, 0).cardId).toBe(SAPLING);
  });
});

describe('DESTROY', () => {
  it('removes a legal target outright', () => {
    const state = arena();
    const target = putOnBoard(state, 1, MERC); // 3 attack, within the filter
    const after = playFromHand(state, GRAVE_WHISPER, target.instanceId);
    expect(after.players[1].board).toHaveLength(0);
  });

  it('refuses targets outside the filter', () => {
    const state = arena();
    const tooBig = putOnBoard(state, 1, 18); // Ignarrok, 8 attack
    setHand(state, 0, [GRAVE_WHISPER]);
    expect(
      expectRejected(state, {
        type: 'PLAY_CARD',
        side: 0,
        handInstanceId: 'hand-0-0',
        target: tooBig.instanceId,
      }),
    ).toBe('INVALID_TARGET');
  });

  it('kills through a Ward, because destruction is not damage', () => {
    const state = arena();
    const warded = putOnBoard(state, 1, MERC, { wardCharges: 1 });
    const after = playFromHand(state, GRAVE_WHISPER, warded.instanceId);
    expect(after.players[1].board).toHaveLength(0);
  });
});

describe('STEAL', () => {
  it('moves an enemy creature to your side of the board', () => {
    const state = arena();
    const prize = putOnBoard(state, 1, MERC);
    const after = playFromHand(state, MALACHAR, prize.instanceId);
    expect(after.players[1].board).toHaveLength(0);
    expect(after.players[0].board.some((e) => e.instanceId === prize.instanceId)).toBe(true);
  });

  it('leaves the stolen creature unable to attack the turn it changes hands', () => {
    const state = arena();
    const prize = putOnBoard(state, 1, MERC);
    const after = playFromHand(state, MALACHAR, prize.instanceId);
    expect(
      expectRejected(after, {
        type: 'ATTACK',
        side: 0,
        attackerInstanceId: prize.instanceId,
        target: 'hero:1',
      }),
    ).toBe('ATTACKER_EXHAUSTED');
  });

  it('returns a stolen creature to its original owner graveyard when it dies', () => {
    let state = arena();
    const prize = putOnBoard(state, 1, MERC);
    state = playFromHand(state, MALACHAR, prize.instanceId);
    const graveBefore = state.players[1].graveyard.length;
    state = playFromHand(state, SCORCH, prize.instanceId);
    expect(state.players[1].graveyard.length).toBe(graveBefore + 1);
  });

  it('refuses to steal something above the cost filter', () => {
    const state = arena();
    const expensive = putOnBoard(state, 1, 18); // Ignarrok, cost 8
    setHand(state, 0, [MALACHAR]);
    expect(
      expectRejected(state, {
        type: 'PLAY_CARD',
        side: 0,
        handInstanceId: 'hand-0-0',
        target: expensive.instanceId,
      }),
    ).toBe('INVALID_TARGET');
  });
});

describe('SHIELD, FREEZE, POISON, BURN', () => {
  it('SHIELD grants a Ward charge to a friendly creature', () => {
    const state = arena();
    const ally = putOnBoard(state, 0, MERC);
    const after = playFromHand(state, SHIELDBEARER, ally.instanceId);
    const target = after.players[0].board.find((e) => e.instanceId === ally.instanceId);
    expect(target?.wardCharges).toBe(1);
  });

  it('FREEZE stops a creature attacking, and wears off', () => {
    let state = arena();
    const victim = putOnBoard(state, 1, MERC);
    state = playFromHand(state, FROSTBIND, victim.instanceId);
    state = play(state, { type: 'END_TURN', side: 0 });
    expect(
      expectRejected(state, {
        type: 'ATTACK',
        side: 1,
        attackerInstanceId: victim.instanceId,
        target: 'hero:0',
      }),
    ).toBe('ATTACKER_FROZEN');
    state = play(state, { type: 'END_TURN', side: 1 });
    state = play(state, { type: 'END_TURN', side: 0 });
    const thawed = state.players[1].board.find((e) => e.instanceId === victim.instanceId);
    expect(thawed?.frozenTurns).toBe(0);
  });

  it('FREEZE does not stack beyond the longest applied duration', () => {
    let state = arena();
    const victim = putOnBoard(state, 1, MERC);
    state = playFromHand(state, RIPTIDE); // Freeze 2
    state = playFromHand(state, FROSTBIND, victim.instanceId); // Freeze 1
    const frozen = state.players[1].board.find((e) => e.instanceId === victim.instanceId);
    expect(frozen?.frozenTurns).toBe(2);
  });

  it('POISON ticks at the start of the victim turn and does not weaken', () => {
    let state = arena();
    const victim = putOnBoard(state, 1, 8); // Bulwark Colossus 5/8
    state = playFromHand(state, PLAGUEBEARER); // Poison 2
    expect(state.players[1].board[0]?.damage).toBe(0);
    state = play(state, { type: 'END_TURN', side: 0 });
    expect(state.players[1].board.find((e) => e.instanceId === victim.instanceId)?.damage).toBe(2);
    state = play(state, { type: 'END_TURN', side: 1 });
    state = play(state, { type: 'END_TURN', side: 0 });
    expect(state.players[1].board.find((e) => e.instanceId === victim.instanceId)?.damage).toBe(4);
  });

  it('BURN ticks at the end of the victim turn and weakens each time', () => {
    let state = arena();
    const victim = putOnBoard(state, 1, 8); // 5/8
    state = playFromHand(state, PYRE_RITE, victim.instanceId); // Burn 3
    state = play(state, { type: 'END_TURN', side: 0 });
    state = play(state, { type: 'END_TURN', side: 1 });
    const burned = state.players[1].board.find((e) => e.instanceId === victim.instanceId);
    expect(burned?.damage).toBe(3);
    expect(burned?.burn).toBe(2);
  });
});

describe('SILENCE', () => {
  it('strips keywords, buffs and abilities', () => {
    let state = arena();
    const target = putOnBoard(state, 1, 41); // Colossus Frame: Taunt + Ward
    state = playFromHand(state, SUNDERING_WORD, target.instanceId);
    const silenced = state.players[1].board.find((e) => e.instanceId === target.instanceId);
    expect(silenced?.silenced).toBe(true);
    expect(silenced ? hasKeyword(silenced, 'TAUNT') : true).toBe(false);
    expect(silenced?.wardCharges).toBe(0);
  });

  it('removes a permanent buff that had already been applied', () => {
    let state = arena();
    const target = putOnBoard(state, 0, MERC);
    state = playFromHand(state, WILDGROWTH, target.instanceId); // 5/4
    state = playFromHand(state, SUNDERING_WORD, target.instanceId);
    expect(getAttack(boardEntity(state, 0, 0))).toBe(3);
  });

  it('shuts off an aura the silenced creature was providing', () => {
    let state = arena();
    putOnBoard(state, 0, MERC);
    const lord = putOnBoard(state, 0, VAULT_SENTINEL); // aura +0/+1
    expect(getMaxHealth(boardEntity(state, 0, 0))).toBe(3);
    state = playFromHand(state, SUNDERING_WORD, lord.instanceId);
    expect(getMaxHealth(boardEntity(state, 0, 0))).toBe(2);
  });
});

describe('GAIN_ENERGY and REDUCE_COST', () => {
  it('ramps energy at the start of the turn', () => {
    let state = arena(3);
    putOnBoard(state, 0, AETHER_WELL);
    state = play(state, { type: 'END_TURN', side: 0 });
    state = play(state, { type: 'END_TURN', side: 1 });
    // Max energy grew to 4 on the new turn, plus 1 from the well.
    expect(state.players[0].energy).toBe(state.players[0].maxEnergy + 1);
  });

  it('reduces the cost of every card in hand, floored at zero', () => {
    const state = arena();
    setHand(state, 0, [LEDGER, SCOUT, SCORCH]);
    const after = play(state, { type: 'PLAY_CARD', side: 0, handInstanceId: 'hand-0-0' });
    for (const card of after.players[0].hand) {
      expect(card.costReduction).toBe(1);
    }
    const scoutCost = getCard(SCOUT).cost;
    const reduced = after.players[0].hand.find((c) => c.cardId === SCOUT);
    expect(Math.max(0, scoutCost - (reduced?.costReduction ?? 0))).toBe(0);
  });
});

describe('GRANT_KEYWORD via aura', () => {
  it('gives Regenerate to other friendly creatures while the source lives', () => {
    let state = arena();
    const ally = putOnBoard(state, 0, 8); // 5/8
    ally.damage = 3;
    const lord = putOnBoard(state, 0, BLOOMWARDEN);
    expect(hasKeyword(boardEntity(state, 0, 0), 'REGENERATE')).toBe(true);
    state = play(state, { type: 'END_TURN', side: 0 });
    const healed = state.players[0].board.find((e) => e.instanceId === ally.instanceId);
    expect(healed?.damage).toBe(2);
    // Hand the turn back, then remove the source: the keyword goes with it.
    state = play(state, { type: 'END_TURN', side: 1 });
    state = playFromHand(state, SCORCH, lord.instanceId);
    state = playFromHand(state, SCORCH, lord.instanceId);
    const remaining = state.players[0].board.find((e) => e.instanceId === ally.instanceId);
    expect(remaining ? hasKeyword(remaining, 'REGENERATE') : true).toBe(false);
  });
});

describe('auras', () => {
  it('applies while the source is on the board and disappears with it', () => {
    let state = arena();
    const ally = putOnBoard(state, 0, MERC); // 3/2
    const foundry = putOnBoard(state, 0, AEGIS_FOUNDRY); // +0/+2 to others
    expect(getMaxHealth(boardEntity(state, 0, 0))).toBe(4);
    state = playFromHand(state, SUNDERING_WORD, foundry.instanceId);
    expect(getMaxHealth(boardEntity(state, 0, 0))).toBe(2);
    expect(ally.instanceId).toBeDefined();
  });

  it('stacks two auras additively', () => {
    const state = arena();
    putOnBoard(state, 0, MERC); // 3/2
    putOnBoard(state, 0, VAULT_SENTINEL); // +0/+1
    putOnBoard(state, 0, AEGIS_FOUNDRY); // +0/+2
    expect(getMaxHealth(boardEntity(state, 0, 0))).toBe(5);
  });

  it('kills a creature whose health only existed because of a lost aura', () => {
    let state = arena();
    const ally = putOnBoard(state, 0, MERC); // 3/2
    const foundry = putOnBoard(state, 0, AEGIS_FOUNDRY); // now 3/4
    ally.damage = 3; // one health left, thanks to the aura
    state = playFromHand(state, SUNDERING_WORD, foundry.instanceId);
    expect(state.players[0].board.some((e) => e.instanceId === ally.instanceId)).toBe(false);
  });

  it('does not buff the source itself when the aura says "other"', () => {
    const state = arena();
    const lord = putOnBoard(state, 0, 26); // Sylvaeth, +1/+1 to others
    expect(getAttack(lord)).toBe(6);
    putOnBoard(state, 0, MERC);
    expect(getAttack(boardEntity(state, 0, 1))).toBe(4);
    expect(getAttack(boardEntity(state, 0, 0))).toBe(6);
  });
});

describe('battlecry targeting', () => {
  it('applies a creature battlecry to the chosen target', () => {
    const state = arena();
    const victim = putOnBoard(state, 1, SCOUT); // 2/1
    const after = playFromHand(state, AETHER_ADEPT, victim.instanceId);
    expect(after.players[1].board).toHaveLength(0);
    expect(after.players[0].board).toHaveLength(1);
    expect(getCurrentHealth(boardEntity(after, 0, 0))).toBe(2);
  });
});
