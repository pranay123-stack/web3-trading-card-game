import type { EffectContext } from '../context.js';
import { drainTriggers, enqueueTriggers } from '../effects/resolve.js';
import { applyLifesteal, dealDamage, destroyEntity, processDeaths } from '../mutations.js';
import { entityFromRef, getAttack, getCurrentHealth, hasKeyword, playerOf } from '../state.js';
import type { BoardEntity, EntityRef } from '../types.js';
import { heroRef, heroSideOf, opponentOf } from '../types.js';

/**
 * Resolves one attack.
 *
 * The sequence matters and is fixed:
 *
 * 1. `ON_ATTACK` triggers resolve *before* damage, so a Magma Hurler that dies
 *    in the exchange still got its chip damage in.
 * 2. Both attack values are read *before* any damage is applied, so combat is
 *    simultaneous — a creature that dies still deals its damage back.
 * 3. Damage lands, then Venom, then Pierce, then Lifesteal, then deaths.
 *
 * Legality is *not* checked here; `validation/action.ts` has already done it.
 */
export function resolveAttack(
  ctx: EffectContext,
  attacker: BoardEntity,
  targetRef: EntityRef,
): void {
  ctx.events.push({ type: 'ATTACK_DECLARED', attackerId: attacker.instanceId, target: targetRef });

  enqueueTriggers(ctx, [attacker], 'ON_ATTACK', targetRef);
  drainTriggers(ctx);

  // The pre-damage triggers may have killed either participant.
  const stillAlive = entityFromRef(ctx.state, attacker.instanceId);
  if (!stillAlive) return;
  const heroSide = heroSideOf(targetRef);
  const defender = heroSide === null ? entityFromRef(ctx.state, targetRef) : undefined;
  if (heroSide === null && !defender) return;

  attacker.attacksThisTurn += 1;
  playerOf(ctx.state, attacker.controller).stats.attacksMade += 1;
  breakStealth(attacker);

  const attackPower = getAttack(attacker);

  if (heroSide !== null) {
    const dealt = dealDamage(ctx, targetRef, attackPower, attacker.instanceId);
    applyLifesteal(ctx, attacker, dealt);
    drainTriggers(ctx);
    return;
  }

  if (!defender) return;

  // Read both sides before anything is applied: combat damage is simultaneous.
  const retaliation = getAttack(defender);
  const defenderHealthBefore = getCurrentHealth(defender);

  const dealt = dealDamage(ctx, defender.instanceId, attackPower, attacker.instanceId);

  if (dealt > 0 && hasKeyword(attacker, 'VENOM')) {
    destroyEntity(ctx, defender.instanceId);
  }
  if (dealt > 0 && hasKeyword(attacker, 'PIERCE')) {
    const excess = attackPower - defenderHealthBefore;
    if (excess > 0) {
      dealDamage(ctx, heroRef(opponentOf(attacker.controller)), excess, attacker.instanceId);
    }
  }
  applyLifesteal(ctx, attacker, dealt);

  const dealtBack = dealDamage(ctx, attacker.instanceId, retaliation, defender.instanceId);
  if (dealtBack > 0 && hasKeyword(defender, 'VENOM')) {
    destroyEntity(ctx, attacker.instanceId);
  }
  applyLifesteal(ctx, defender, dealtBack);

  processDeaths(ctx);
  drainTriggers(ctx);
}

/** Attacking reveals a stealthed creature permanently. */
function breakStealth(entity: BoardEntity): void {
  if (!entity.keywords.includes('STEALTH')) return;
  entity.keywords = entity.keywords.filter((k) => k !== 'STEALTH');
}
