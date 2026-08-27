import { MATCH_RULES } from '@aetherforge/cards';

import type { EffectContext } from '../context.js';
import { drainTriggers, enqueueTurnTriggers } from '../effects/resolve.js';
import { dealDamage, drawCard, heal, processDeaths } from '../mutations.js';
import { allEntities, boardOf, hasKeyword, playerOf } from '../state.js';
import type { PlayerSide } from '../types.js';

/**
 * Begins a player's turn.
 *
 * Order: energy, then poison, then triggers, then the draw. Poison resolving
 * before the draw is what makes a lethal poison tick and a fatigue tick land in
 * a predictable order when both would kill the same hero.
 */
export function startTurn(ctx: EffectContext, side: PlayerSide): void {
  const state = ctx.state;
  state.turn += 1;
  state.activePlayer = side;

  const player = playerOf(state, side);
  player.maxEnergy = Math.min(
    MATCH_RULES.maxEnergy,
    player.maxEnergy + MATCH_RULES.energyGainPerTurn,
  );
  player.energy = player.maxEnergy;

  for (const entity of boardOf(state, side)) {
    entity.attacksThisTurn = 0;
  }

  ctx.events.push({
    type: 'TURN_STARTED',
    side,
    turn: state.turn,
    energy: player.energy,
    maxEnergy: player.maxEnergy,
  });

  // Poison is a start-of-turn tax that never weakens.
  for (const entity of [...boardOf(state, side)]) {
    if (entity.poison > 0) dealDamage(ctx, entity.instanceId, entity.poison, null);
  }
  processDeaths(ctx);

  enqueueTurnTriggers(ctx, side, 'ON_TURN_START');
  drainTriggers(ctx);

  drawCard(ctx, side);
  drainTriggers(ctx);
}

/**
 * Ends a player's turn.
 *
 * Order: triggers, burn (and the deaths it causes), regeneration, then the
 * bookkeeping. Deaths are processed between burn and regeneration so that a
 * creature burned to zero actually dies instead of being healed back out of it
 * in the same step.
 */
export function endTurn(ctx: EffectContext, side: PlayerSide): void {
  const state = ctx.state;

  enqueueTurnTriggers(ctx, side, 'ON_TURN_END');
  drainTriggers(ctx);

  for (const entity of [...boardOf(state, side)]) {
    if (entity.burn > 0) {
      dealDamage(ctx, entity.instanceId, entity.burn, null);
      entity.burn -= 1;
    }
  }
  processDeaths(ctx);
  drainTriggers(ctx);

  for (const entity of boardOf(state, side)) {
    if (hasKeyword(entity, 'REGENERATE') && entity.damage > 0) {
      heal(ctx, entity.instanceId, 1);
    }
  }

  // "Until end of turn" means the end of *any* turn, so both boards clear.
  for (const entity of allEntities(state)) {
    entity.tempAttack = 0;
    entity.tempHealth = 0;
  }

  for (const entity of boardOf(state, side)) {
    if (entity.frozenTurns > 0) entity.frozenTurns -= 1;
  }

  processDeaths(ctx);
  drainTriggers(ctx);

  ctx.events.push({ type: 'TURN_ENDED', side, turn: state.turn });
}
