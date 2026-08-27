import { MATCH_RULES, getCard, type Keyword } from '@aetherforge/cards';

import type { EffectContext } from './context.js';
import { recomputeAuras } from './effects/auras.js';
import { nextInt, shuffle, withRng } from './rng.js';
import { entityFromRef, getCurrentHealth, getMaxHealth, hasKeyword, playerOf } from './state.js';
import type { BoardEntity, EntityRef, MatchState, PlayerSide, StatusName } from './types.js';
import { heroRef, heroSideOf, opponentOf } from './types.js';

/**
 * The primitive mutations.
 *
 * Every state change in the engine funnels through this module. Handlers,
 * combat and the turn cycle all call these rather than touching fields
 * directly, which is what guarantees that (a) an event is emitted for anything
 * a player could see, and (b) triggers are queued consistently.
 *
 * Nothing here resolves a trigger. Triggers are pushed onto `ctx.pending` and
 * drained by the orchestrator; see `context.ts` for why.
 */

function enqueueTrigger(
  ctx: EffectContext,
  entity: BoardEntity,
  trigger: 'ON_DAMAGED' | 'ON_DEATH' | 'ON_ATTACK' | 'ON_ALLY_DEATH',
  triggerSource: EntityRef | null,
): void {
  if (entity.silenced) return;
  for (const ability of getCard(entity.cardId).abilities) {
    if (ability.trigger !== trigger) continue;
    ctx.pending.push({
      entityId: entity.instanceId,
      cardId: entity.cardId,
      controller: entity.controller,
      abilityId: ability.id,
      triggerSource,
    });
  }
}

// ---------------------------------------------------------------------------
// Damage and healing
// ---------------------------------------------------------------------------

/**
 * Applies one instance of damage and returns how much actually landed.
 *
 * The return value matters: Lifesteal heals for damage *dealt*, and a Ward
 * absorbing the hit means nothing was dealt, so nothing is healed.
 */
export function dealDamage(
  ctx: EffectContext,
  target: EntityRef,
  amount: number,
  source: EntityRef | null,
): number {
  if (amount <= 0) return 0;

  const heroSide = heroSideOf(target);
  if (heroSide !== null) {
    const player = playerOf(ctx.state, heroSide);
    player.health -= amount;
    ctx.events.push({ type: 'DAMAGE_DEALT', target, amount, sourceId: source });
    const attacker = source === null ? null : sideOfSource(ctx.state, source);
    if (attacker !== null && attacker !== heroSide) {
      playerOf(ctx.state, attacker).stats.damageDealtToHero += amount;
    }
    return amount;
  }

  const entity = entityFromRef(ctx.state, target);
  if (!entity) return 0;

  if (entity.wardCharges > 0) {
    entity.wardCharges -= 1;
    ctx.events.push({ type: 'DAMAGE_PREVENTED', target, reason: 'WARD' });
    return 0;
  }

  entity.damage += amount;
  ctx.events.push({ type: 'DAMAGE_DEALT', target, amount, sourceId: source });
  enqueueTrigger(ctx, entity, 'ON_DAMAGED', source);
  return amount;
}

/** Heals a hero (capped at max) or removes damage from an entity. */
export function heal(ctx: EffectContext, target: EntityRef, amount: number): number {
  if (amount <= 0) return 0;

  const heroSide = heroSideOf(target);
  if (heroSide !== null) {
    const player = playerOf(ctx.state, heroSide);
    const healed = Math.min(amount, player.maxHealth - player.health);
    if (healed <= 0) return 0;
    player.health += healed;
    player.stats.healingDone += healed;
    ctx.events.push({ type: 'HEALED', target, amount: healed });
    return healed;
  }

  const entity = entityFromRef(ctx.state, target);
  if (!entity) return 0;
  const healed = Math.min(amount, entity.damage);
  if (healed <= 0) return 0;
  entity.damage -= healed;
  playerOf(ctx.state, entity.controller).stats.healingDone += healed;
  ctx.events.push({ type: 'HEALED', target, amount: healed });
  return healed;
}

function sideOfSource(state: MatchState, source: EntityRef): PlayerSide | null {
  const heroSide = heroSideOf(source);
  if (heroSide !== null) return heroSide;
  return entityFromRef(state, source)?.controller ?? null;
}

// ---------------------------------------------------------------------------
// Buffs and statuses
// ---------------------------------------------------------------------------

export function applyBuff(
  ctx: EffectContext,
  target: EntityRef,
  attack: number,
  health: number,
  permanent: boolean,
): void {
  const entity = entityFromRef(ctx.state, target);
  if (!entity) return;
  if (permanent) {
    entity.buffAttack += attack;
    entity.buffHealth += health;
  } else {
    entity.tempAttack += attack;
    entity.tempHealth += health;
  }
  ctx.events.push({ type: 'BUFF_APPLIED', target, attack, health, permanent });
}

export function grantKeyword(ctx: EffectContext, target: EntityRef, keyword: Keyword): void {
  const entity = entityFromRef(ctx.state, target);
  if (!entity || entity.keywords.includes(keyword)) return;
  entity.keywords.push(keyword);
  ctx.events.push({ type: 'KEYWORD_GRANTED', target, keyword });
}

export function applyStatus(
  ctx: EffectContext,
  target: EntityRef,
  status: StatusName,
  value: number,
): void {
  const entity = entityFromRef(ctx.state, target);
  if (!entity) return;
  switch (status) {
    case 'FROZEN':
      // Freeze does not stack additively; the longer of the two wins, so
      // chain-freezing cannot lock a creature out for the rest of the match.
      entity.frozenTurns = Math.max(entity.frozenTurns, value);
      break;
    case 'POISON':
      entity.poison += value;
      break;
    case 'BURN':
      entity.burn = Math.max(entity.burn, value);
      break;
    case 'WARD':
      entity.wardCharges += value;
      break;
    case 'SILENCED':
      silence(entity);
      break;
  }
  ctx.events.push({ type: 'STATUS_APPLIED', target, status, value });
}

/**
 * Silence strips everything the card *gained or printed as text*: keywords,
 * buffs, ward, and — via `entity.silenced` — its abilities and equipment
 * bonuses. Damage already taken and ongoing poison/burn are physical
 * consequences rather than enchantments, and deliberately survive.
 */
function silence(entity: BoardEntity): void {
  entity.silenced = true;
  entity.keywords = [];
  entity.auraKeywords = [];
  entity.buffAttack = 0;
  entity.buffHealth = 0;
  entity.tempAttack = 0;
  entity.tempHealth = 0;
  entity.wardCharges = 0;
}

// ---------------------------------------------------------------------------
// Board
// ---------------------------------------------------------------------------

export function createEntity(
  state: MatchState,
  cardId: number,
  controller: PlayerSide,
): BoardEntity {
  const card = getCard(cardId);
  const instanceId = `e${state.nextInstanceId}`;
  state.nextInstanceId += 1;
  return {
    instanceId,
    cardId,
    kind: card.type === 'STRUCTURE' ? 'STRUCTURE' : 'CREATURE',
    owner: controller,
    controller,
    baseAttack: card.attack ?? 0,
    baseHealth: card.health ?? 1,
    damage: 0,
    buffAttack: 0,
    buffHealth: 0,
    tempAttack: 0,
    tempHealth: 0,
    auraAttack: 0,
    auraHealth: 0,
    keywords: [...card.keywords],
    auraKeywords: [],
    wardCharges: card.keywords.includes('WARD') ? 1 : 0,
    frozenTurns: 0,
    poison: 0,
    burn: 0,
    silenced: false,
    summonedOnTurn: state.turn,
    attacksThisTurn: 0,
    maxAttacksPerTurn: 1,
    attachments: [],
  };
}

/**
 * Puts an entity onto a board. Returns `null` when the board is full — a
 * summon that cannot fit is simply lost, which is the standard rule and avoids
 * an unbounded board.
 */
export function summonEntity(
  ctx: EffectContext,
  cardId: number,
  controller: PlayerSide,
  boardIndex?: number,
): BoardEntity | null {
  const player = playerOf(ctx.state, controller);
  if (player.board.length >= MATCH_RULES.maxBoardSize) return null;

  const entity = createEntity(ctx.state, cardId, controller);
  const index =
    boardIndex === undefined
      ? player.board.length
      : Math.max(0, Math.min(boardIndex, player.board.length));
  player.board.splice(index, 0, entity);
  ctx.events.push({
    type: 'ENTITY_SUMMONED',
    side: controller,
    instanceId: entity.instanceId,
    cardId,
    index,
  });
  recomputeAuras(ctx.state);
  return entity;
}

/** Moves an entity to the other side's board, preserving damage and buffs. */
export function changeControl(ctx: EffectContext, target: EntityRef, to: PlayerSide): void {
  const entity = entityFromRef(ctx.state, target);
  if (!entity || entity.controller === to) return;
  const from = entity.controller;
  const fromBoard = playerOf(ctx.state, from).board;
  const toBoard = playerOf(ctx.state, to).board;
  if (toBoard.length >= MATCH_RULES.maxBoardSize) return;

  const index = fromBoard.findIndex((e) => e.instanceId === entity.instanceId);
  if (index < 0) return;
  fromBoard.splice(index, 1);
  entity.controller = to;
  // A stolen creature arrives sick: it may not attack the turn it changes hands.
  entity.summonedOnTurn = ctx.state.turn;
  entity.attacksThisTurn = entity.maxAttacksPerTurn;
  toBoard.push(entity);
  ctx.events.push({ type: 'CONTROL_CHANGED', instanceId: entity.instanceId, from, to });
  recomputeAuras(ctx.state);
}

/** Marks an entity for removal by setting lethal damage. Death is processed centrally. */
export function destroyEntity(ctx: EffectContext, target: EntityRef): void {
  const entity = entityFromRef(ctx.state, target);
  if (!entity) return;
  entity.damage = getMaxHealth(entity);
}

/**
 * Removes every entity at or below zero health, firing deathrattles as it goes.
 *
 * Loops because a deathrattle can kill something else. The iteration cap is a
 * safety net against a card-data mistake producing an endless chain; hitting it
 * means the board simply stops resolving deaths this action rather than the
 * server spinning.
 */
export function processDeaths(ctx: EffectContext): void {
  for (let iteration = 0; iteration < 16; iteration += 1) {
    recomputeAuras(ctx.state);
    const dying: BoardEntity[] = [];
    for (const side of [0, 1] as const) {
      for (const entity of playerOf(ctx.state, side).board) {
        if (getCurrentHealth(entity) <= 0) dying.push(entity);
      }
    }
    if (dying.length === 0) return;

    for (const entity of dying) {
      const player = playerOf(ctx.state, entity.controller);
      const index = player.board.findIndex((e) => e.instanceId === entity.instanceId);
      if (index < 0) continue;
      player.board.splice(index, 1);
      // A stolen creature returns to its owner's graveyard, not its controller's.
      playerOf(ctx.state, entity.owner).graveyard.push(entity.cardId);
      for (const attachment of entity.attachments) {
        playerOf(ctx.state, entity.owner).graveyard.push(attachment.cardId);
      }
      if (entity.kind === 'CREATURE') {
        player.stats.creaturesLost += 1;
        playerOf(ctx.state, opponentOf(entity.controller)).stats.creaturesKilled += 1;
      }
      ctx.events.push({
        type: 'ENTITY_DIED',
        instanceId: entity.instanceId,
        cardId: entity.cardId,
        side: entity.controller,
      });
      enqueueTrigger(ctx, entity, 'ON_DEATH', null);
      for (const ally of player.board) {
        enqueueTrigger(ctx, ally, 'ON_ALLY_DEATH', entity.instanceId);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Hand and deck
// ---------------------------------------------------------------------------

/**
 * Draws one card.
 *
 * Three outcomes, all of them visible: a card enters the hand, the hand is full
 * and the card is destroyed on draw, or the deck is empty and the hero takes
 * escalating fatigue damage. Fatigue is what makes the match finite even when
 * neither player can kill the other.
 */
export function drawCard(ctx: EffectContext, side: PlayerSide): void {
  const player = playerOf(ctx.state, side);
  const cardId = player.deck.shift();

  if (cardId === undefined) {
    player.fatigue += 1;
    const damage = MATCH_RULES.fatigueBase * player.fatigue;
    ctx.events.push({ type: 'FATIGUE', side, amount: damage });
    dealDamage(ctx, heroRef(side), damage, null);
    return;
  }

  if (player.hand.length >= MATCH_RULES.maxHandSize) {
    player.graveyard.push(cardId);
    ctx.events.push({ type: 'HAND_OVERFLOW', side, cardId });
    return;
  }

  const instanceId = `h${ctx.state.nextInstanceId}`;
  ctx.state.nextInstanceId += 1;
  player.hand.push({ instanceId, cardId, costReduction: 0 });
  ctx.events.push({ type: 'CARD_DRAWN', side, instanceId, cardId });
}

/** Discards a random card from a hand. Used by `DISCARD` effects. */
export function discardRandom(ctx: EffectContext, side: PlayerSide, count: number): void {
  const player = playerOf(ctx.state, side);
  for (let i = 0; i < count; i += 1) {
    if (player.hand.length === 0) return;
    const index = withRng(ctx.state, (rng) => nextInt(rng, player.hand.length));
    const [removed] = player.hand.splice(index, 1);
    if (!removed) return;
    player.graveyard.push(removed.cardId);
    ctx.events.push({ type: 'CARD_DISCARDED', side, cardId: removed.cardId });
  }
}

/** Puts hand cards back into the deck and reshuffles. Used by the mulligan. */
export function returnToDeckAndShuffle(
  state: MatchState,
  side: PlayerSide,
  instanceIds: readonly string[],
): number {
  const player = playerOf(state, side);
  const returning = player.hand.filter((c) => instanceIds.includes(c.instanceId));
  if (returning.length === 0) return 0;
  player.hand = player.hand.filter((c) => !instanceIds.includes(c.instanceId));
  for (const card of returning) player.deck.push(card.cardId);
  withRng(state, (rng) => shuffle(rng, player.deck));
  return returning.length;
}

export function reduceHandCosts(ctx: EffectContext, side: PlayerSide, amount: number): void {
  const player = playerOf(ctx.state, side);
  for (const card of player.hand) card.costReduction += amount;
  ctx.events.push({ type: 'COST_REDUCED', side, amount });
}

export function gainEnergy(ctx: EffectContext, side: PlayerSide, amount: number): void {
  const player = playerOf(ctx.state, side);
  player.energy = Math.min(MATCH_RULES.maxEnergy, player.energy + amount);
  ctx.events.push({
    type: 'ENERGY_CHANGED',
    side,
    energy: player.energy,
    maxEnergy: player.maxEnergy,
  });
}

/** Applies Lifesteal: the controller's hero heals for damage its creature dealt. */
export function applyLifesteal(
  ctx: EffectContext,
  attacker: BoardEntity,
  damageDealt: number,
): void {
  if (damageDealt <= 0) return;
  if (!hasKeyword(attacker, 'LIFESTEAL')) return;
  heal(ctx, heroRef(attacker.controller), damageDealt);
}
