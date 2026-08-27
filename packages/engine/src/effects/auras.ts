import { getCard, type Keyword } from '@aetherforge/cards';

import { allEntities, boardOf } from '../state.js';
import type { BoardEntity, MatchState } from '../types.js';
import { opponentOf } from '../types.js';

/**
 * Recomputes every continuous modifier on the board from scratch.
 *
 * Incremental aura bookkeeping — "apply +1/+1 when the lord arrives, remove it
 * when it leaves" — is the single most common source of state corruption in
 * card game engines: a creature that changes controller, gets silenced, or dies
 * while two lords overlap ends up with permanently wrong stats. Recomputing is
 * O(board²) with a board capped at 7 per side, i.e. at most 196 comparisons,
 * which is free. It is called after every mutation.
 */
export function recomputeAuras(state: MatchState): void {
  for (const entity of allEntities(state)) {
    entity.auraAttack = 0;
    entity.auraHealth = 0;
    entity.auraKeywords = [];
  }

  for (const source of allEntities(state)) {
    if (source.silenced) continue;
    const card = getCard(source.cardId);
    for (const ability of card.abilities) {
      if (ability.trigger !== 'AURA') continue;
      const targets = auraTargets(state, source, ability.auraTarget);
      for (const effect of ability.effects) {
        for (const target of targets) {
          if (!matchesAuraFilter(target, ability.auraFilter)) continue;
          applyAuraEffect(target, effect.type, effect.value, effect.keyword);
        }
      }
    }
  }
}

function applyAuraEffect(
  target: BoardEntity,
  type: string,
  value: number,
  keyword: Keyword | undefined,
): void {
  switch (type) {
    case 'BUFF_ATTACK':
      target.auraAttack += value;
      break;
    case 'BUFF_HEALTH':
      target.auraHealth += value;
      break;
    case 'GRANT_KEYWORD':
      if (keyword && !target.auraKeywords.includes(keyword)) target.auraKeywords.push(keyword);
      break;
    default:
      // `validateCardSet` rejects one-shot effects inside auras at build time, so
      // reaching here means the card data and this engine disagree. Ignoring is
      // the safe choice: a mis-authored aura must never damage or destroy.
      break;
  }
}

function matchesAuraFilter(
  target: BoardEntity,
  filter: { readonly maxCost?: number; readonly minCost?: number } | undefined,
): boolean {
  if (!filter) return true;
  const cost = getCard(target.cardId).cost;
  if (filter.maxCost !== undefined && cost > filter.maxCost) return false;
  if (filter.minCost !== undefined && cost < filter.minCost) return false;
  return true;
}

function auraTargets(
  state: MatchState,
  source: BoardEntity,
  selector: string | undefined,
): BoardEntity[] {
  const friendly = boardOf(state, source.controller);
  const enemy = boardOf(state, opponentOf(source.controller));
  switch (selector) {
    case 'ALL_FRIENDLY_CREATURES':
      return friendly;
    case 'ALL_OTHER_FRIENDLY_CREATURES':
      return friendly.filter((e) => e.instanceId !== source.instanceId);
    case 'ALL_ENEMY_CREATURES':
      return enemy;
    case 'ALL_CREATURES':
      return [...friendly, ...enemy];
    case 'SELF':
      return [source];
    default:
      return [];
  }
}
