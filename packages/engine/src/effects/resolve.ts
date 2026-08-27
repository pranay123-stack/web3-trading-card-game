import { getCard, type Ability, type Trigger } from '@aetherforge/cards';

import type { EffectContext, PendingTrigger } from '../context.js';
import { processDeaths } from '../mutations.js';
import { boardOf } from '../state.js';
import type { BoardEntity, EntityRef, MatchState, PlayerSide } from '../types.js';
import { recomputeAuras } from './auras.js';
import { applyEffect } from './handlers.js';

function findAbility(cardId: number, abilityId: string): Ability | undefined {
  return getCard(cardId).abilities.find((a) => a.id === abilityId);
}

/**
 * Queues every ability on `entities` that listens for `trigger`.
 *
 * Enqueue order is board order, left to right, which is what makes multi-trigger
 * turns deterministic: two Aether Wells always ramp in the same sequence.
 */
export function enqueueTriggers(
  ctx: EffectContext,
  entities: readonly BoardEntity[],
  trigger: Trigger,
  triggerSource: EntityRef | null = null,
): void {
  for (const entity of entities) {
    if (entity.silenced) continue;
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
}

export function enqueueTurnTriggers(
  ctx: EffectContext,
  side: PlayerSide,
  trigger: 'ON_TURN_START' | 'ON_TURN_END',
): void {
  enqueueTriggers(ctx, [...boardOf(ctx.state, side)], trigger);
}

/**
 * Resolves one queued trigger.
 *
 * The context is rebuilt per trigger so that "friendly" and "enemy" are
 * evaluated relative to the *triggering entity's controller*, not relative to
 * whoever took the action. A deathrattle on a stolen creature summons for the
 * player who controlled it when it died.
 */
function resolveTrigger(ctx: EffectContext, pending: PendingTrigger): void {
  const ability = findAbility(pending.cardId, pending.abilityId);
  if (!ability || ability.trigger === 'AURA') return;

  const scoped: EffectContext = {
    ...ctx,
    side: pending.controller,
    sourceRef: pending.entityId,
    chosenTarget: null,
    triggerSource: pending.triggerSource,
    fromSpell: false,
    // Share the live queues and event list with the parent context.
    events: ctx.events,
    pending: ctx.pending,
  };

  ctx.events.push({
    type: 'ABILITY_TRIGGERED',
    sourceId: pending.entityId,
    abilityId: ability.id,
    name: ability.name,
  });

  for (const effect of ability.effects) applyEffect(scoped, effect);
}

/**
 * Drains the trigger queue until it is empty, processing deaths between
 * resolutions so that a deathrattle chain plays out in the right order.
 *
 * The budget is not a performance guard, it is a liveness guard: it guarantees
 * this function terminates no matter what the card data says.
 */
export function drainTriggers(ctx: EffectContext): void {
  processDeaths(ctx);
  while (ctx.pending.length > 0) {
    ctx.budget -= 1;
    if (ctx.budget <= 0) {
      ctx.pending.length = 0;
      break;
    }
    const next = ctx.pending.shift();
    if (!next) break;
    resolveTrigger(ctx, next);
    processDeaths(ctx);
  }
  recomputeAuras(ctx.state);
}

/** Resolves an ability immediately (used for `ON_PLAY`), then drains what it caused. */
export function resolveAbilityNow(
  ctx: EffectContext,
  ability: Ability,
  sourceRef: EntityRef | null,
  chosenTarget: EntityRef | null,
  fromSpell: boolean,
): void {
  const scoped: EffectContext = {
    ...ctx,
    sourceRef,
    chosenTarget,
    fromSpell,
    events: ctx.events,
    pending: ctx.pending,
  };
  if (sourceRef !== null) {
    ctx.events.push({
      type: 'ABILITY_TRIGGERED',
      sourceId: sourceRef,
      abilityId: ability.id,
      name: ability.name,
    });
  }
  for (const effect of ability.effects) applyEffect(scoped, effect);
}

/** Convenience for callers that only need the auras refreshed. */
export function refresh(state: MatchState): void {
  recomputeAuras(state);
}
