import { getCard, type Keyword } from '@aetherforge/cards';

import type { BoardEntity, EntityRef, MatchState, PlayerSide, PlayerState } from './types.js';
import { heroSideOf, isHeroRef, opponentOf } from './types.js';

// ---------------------------------------------------------------------------
// Lookups
// ---------------------------------------------------------------------------

export function playerOf(state: MatchState, side: PlayerSide): PlayerState {
  return state.players[side];
}

export function findEntity(state: MatchState, instanceId: string): BoardEntity | undefined {
  for (const player of state.players) {
    const found = player.board.find((e) => e.instanceId === instanceId);
    if (found) return found;
  }
  return undefined;
}

export function allEntities(state: MatchState): BoardEntity[] {
  return [...state.players[0].board, ...state.players[1].board];
}

export function creaturesOf(state: MatchState, side: PlayerSide): BoardEntity[] {
  return state.players[side].board.filter((e) => e.kind === 'CREATURE');
}

/**
 * Everything on a side's board — creatures *and* structures.
 *
 * Structures share board slots with creatures and can be attacked, so most
 * board-wide effects address this list rather than `creaturesOf`. The
 * distinction matters for attacking (structures never attack) and for effects
 * whose card text says "creatures".
 */
export function boardOf(state: MatchState, side: PlayerSide): BoardEntity[] {
  return state.players[side].board;
}

/** Resolves a ref to the entity it names, or `undefined` for heroes and unknowns. */
export function entityFromRef(state: MatchState, ref: EntityRef): BoardEntity | undefined {
  if (isHeroRef(ref)) return undefined;
  return findEntity(state, ref);
}

/** True when the ref names something that currently exists. */
export function refExists(state: MatchState, ref: EntityRef): boolean {
  return isHeroRef(ref) ? true : findEntity(state, ref) !== undefined;
}

/** Which side a ref belongs to, or `null` if it names nothing. */
export function sideOfRef(state: MatchState, ref: EntityRef): PlayerSide | null {
  const heroSide = heroSideOf(ref);
  if (heroSide !== null) return heroSide;
  return findEntity(state, ref)?.controller ?? null;
}

// ---------------------------------------------------------------------------
// Derived stats
// ---------------------------------------------------------------------------

function attachmentStats(entity: BoardEntity): { attack: number; health: number } {
  let attack = 0;
  let health = 0;
  for (const attachment of entity.attachments) {
    const card = getCard(attachment.cardId);
    attack += card.attack ?? 0;
    health += card.health ?? 0;
  }
  return { attack, health };
}

/** Attack after buffs, auras and equipment. Never negative. */
export function getAttack(entity: BoardEntity): number {
  if (entity.kind === 'STRUCTURE') return 0;
  const equip = entity.silenced ? 0 : attachmentStats(entity).attack;
  const total =
    entity.baseAttack + entity.buffAttack + entity.tempAttack + entity.auraAttack + equip;
  return Math.max(0, total);
}

/** Total health pool after buffs, auras and equipment. At least 1. */
export function getMaxHealth(entity: BoardEntity): number {
  const equip = entity.silenced ? 0 : attachmentStats(entity).health;
  const total =
    entity.baseHealth + entity.buffHealth + entity.tempHealth + entity.auraHealth + equip;
  return Math.max(1, total);
}

/** Remaining health. Zero or below means the entity is pending death. */
export function getCurrentHealth(entity: BoardEntity): number {
  return getMaxHealth(entity) - entity.damage;
}

export function isDead(entity: BoardEntity): boolean {
  return getCurrentHealth(entity) <= 0;
}

/**
 * Every keyword the entity currently has: printed, granted by an aura, and
 * granted by attached equipment. Silence blanks all three.
 */
export function getKeywords(entity: BoardEntity): Keyword[] {
  if (entity.silenced) return [];
  const set = new Set<Keyword>(entity.keywords);
  for (const keyword of entity.auraKeywords) set.add(keyword);
  for (const attachment of entity.attachments) {
    for (const keyword of getCard(attachment.cardId).keywords) set.add(keyword);
  }
  return [...set];
}

export function hasKeyword(entity: BoardEntity, keyword: Keyword): boolean {
  if (entity.silenced) return false;
  if (entity.keywords.includes(keyword)) return true;
  if (entity.auraKeywords.includes(keyword)) return true;
  return entity.attachments.some((a) => getCard(a.cardId).keywords.includes(keyword));
}

/** Effective cost of a card in hand, after `REDUCE_COST`. */
export function handCardCost(cardId: number, costReduction: number): number {
  return Math.max(0, getCard(cardId).cost - costReduction);
}

// ---------------------------------------------------------------------------
// Combat eligibility
// ---------------------------------------------------------------------------

/**
 * A creature is summoning-sick on the turn it arrives unless it has `SWIFT`.
 * Structures never attack, so they are always "sick" for this purpose.
 */
export function isSummoningSick(entity: BoardEntity, state: MatchState): boolean {
  if (entity.kind === 'STRUCTURE') return true;
  if (hasKeyword(entity, 'SWIFT')) return false;
  return entity.summonedOnTurn >= state.turn;
}

export function canAttack(entity: BoardEntity, state: MatchState): boolean {
  if (entity.kind !== 'CREATURE') return false;
  if (entity.controller !== state.activePlayer) return false;
  if (entity.frozenTurns > 0) return false;
  if (entity.attacksThisTurn >= entity.maxAttacksPerTurn) return false;
  if (getAttack(entity) <= 0) return false;
  if (isSummoningSick(entity, state)) return false;
  return true;
}

/**
 * The set of enemy refs an attacker may legally choose.
 *
 * Taunt is the only ordering constraint: while an untargetable-free taunt
 * blocker exists, nothing else on that side — including the hero — may be
 * attacked. Stealth removes an entity from the enemy's set of legal targets
 * entirely, which also means a stealthed taunt does not compel anything.
 */
export function legalAttackTargets(state: MatchState, attackerSide: PlayerSide): EntityRef[] {
  const defenderSide = opponentOf(attackerSide);
  const board = boardOf(state, defenderSide);
  const visible = board.filter((e) => !hasKeyword(e, 'STEALTH'));
  const taunts = visible.filter((e) => hasKeyword(e, 'TAUNT'));
  if (taunts.length > 0) return taunts.map((e) => e.instanceId);
  return [...visible.map((e) => e.instanceId), defenderSide === 0 ? 'hero:0' : 'hero:1'];
}

/**
 * Whether an *effect* (as opposed to an attack) may point at a ref.
 *
 * Two protections apply, and only against the opposing side: `STEALTH` hides an
 * entity from enemy effects until it attacks, and `ELUSIVE` blocks enemy spells
 * and equipment specifically. Neither protects against your own effects, which
 * is what makes a friendly buff on a stealthed creature legal.
 */
export function canBeTargetedByEffect(
  entity: BoardEntity,
  sourceSide: PlayerSide,
  fromSpell: boolean,
): boolean {
  if (entity.controller === sourceSide) return true;
  if (hasKeyword(entity, 'STEALTH')) return false;
  if (fromSpell && hasKeyword(entity, 'ELUSIVE')) return false;
  return true;
}
