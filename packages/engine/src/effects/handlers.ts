import type { Effect, EffectType } from '@aetherforge/cards';

import type { EffectContext } from '../context.js';
import {
  applyBuff,
  applyStatus,
  changeControl,
  dealDamage,
  destroyEntity,
  discardRandom,
  drawCard,
  gainEnergy,
  grantKeyword,
  heal,
  reduceHandCosts,
  summonEntity,
} from '../mutations.js';
import { entityFromRef } from '../state.js';
import type { EntityRef } from '../types.js';
import { heroSideOf, opponentOf } from '../types.js';
import { PLAYER_SELECTORS, resolveTargets } from './targeting.js';

/**
 * One function per effect verb.
 *
 * This registry is the extension point of the whole card system: a new card is
 * a new row of data, and the engine only grows when a genuinely new verb is
 * introduced — at which point it grows by exactly one entry here.
 *
 * Handlers receive already-resolved refs. They never do their own targeting,
 * never decide legality, and never resolve triggers.
 */
export type EffectHandler = (ctx: EffectContext, effect: Effect, targets: EntityRef[]) => void;

/** Resolves the player side a player-selector target refers to. */
function sideOf(ctx: EffectContext, ref: EntityRef): 0 | 1 {
  return heroSideOf(ref) ?? ctx.side;
}

export const EFFECT_HANDLERS: Readonly<Record<EffectType, EffectHandler>> = {
  DAMAGE: (ctx, effect, targets) => {
    for (const target of targets) {
      dealDamage(ctx, target, effect.value, ctx.sourceRef);
    }
  },

  HEAL: (ctx, effect, targets) => {
    for (const target of targets) heal(ctx, target, effect.value);
  },

  DRAW: (ctx, effect, targets) => {
    for (const target of targets) {
      for (let i = 0; i < effect.value; i += 1) drawCard(ctx, sideOf(ctx, target));
    }
  },

  DISCARD: (ctx, effect, targets) => {
    for (const target of targets) discardRandom(ctx, sideOf(ctx, target), effect.value);
  },

  BUFF_ATTACK: (ctx, effect, targets) => {
    for (const target of targets) {
      applyBuff(ctx, target, effect.value, 0, effect.permanent !== false);
    }
  },

  BUFF_HEALTH: (ctx, effect, targets) => {
    for (const target of targets) {
      applyBuff(ctx, target, 0, effect.value, effect.permanent !== false);
    }
  },

  GRANT_KEYWORD: (ctx, effect, targets) => {
    if (!effect.keyword) return;
    for (const target of targets) grantKeyword(ctx, target, effect.keyword);
  },

  SHIELD: (ctx, effect, targets) => {
    for (const target of targets) applyStatus(ctx, target, 'WARD', effect.value);
  },

  FREEZE: (ctx, effect, targets) => {
    for (const target of targets) applyStatus(ctx, target, 'FROZEN', effect.value);
  },

  POISON: (ctx, effect, targets) => {
    for (const target of targets) applyStatus(ctx, target, 'POISON', effect.value);
  },

  BURN: (ctx, effect, targets) => {
    for (const target of targets) applyStatus(ctx, target, 'BURN', effect.value);
  },

  SILENCE: (ctx, _effect, targets) => {
    for (const target of targets) applyStatus(ctx, target, 'SILENCED', 1);
  },

  DESTROY: (ctx, _effect, targets) => {
    for (const target of targets) destroyEntity(ctx, target);
  },

  STEAL: (ctx, _effect, targets) => {
    for (const target of targets) {
      const entity = entityFromRef(ctx.state, target);
      if (!entity) continue;
      changeControl(ctx, target, opponentOf(entity.controller));
    }
  },

  SUMMON: (ctx, effect, targets) => {
    if (effect.summonCardId === undefined) return;
    for (const target of targets) {
      const side = sideOf(ctx, target);
      for (let i = 0; i < effect.value; i += 1) {
        summonEntity(ctx, effect.summonCardId, side);
      }
    }
  },

  GAIN_ENERGY: (ctx, effect, targets) => {
    for (const target of targets) gainEnergy(ctx, sideOf(ctx, target), effect.value);
  },

  REDUCE_COST: (ctx, effect, targets) => {
    for (const target of targets) reduceHandCosts(ctx, sideOf(ctx, target), effect.value);
  },
};

/**
 * Resolves a single effect: work out the targets, then hand them to the verb.
 *
 * Player-selector effects deliberately skip the board-entity path — `DRAW`
 * targeting `FRIENDLY_PLAYER` must not be filtered by a `damaged` clause meant
 * for creatures.
 */
export function applyEffect(ctx: EffectContext, effect: Effect): void {
  const handler = EFFECT_HANDLERS[effect.type];
  if (!handler) return;
  const isPlayerEffect = PLAYER_SELECTORS.has(effect.target);
  const targets = isPlayerEffect
    ? resolveTargets(ctx, effect.target)
    : resolveTargets(ctx, effect.target, effect.filter);
  if (targets.length === 0) return;
  handler(ctx, effect, targets);
}
