import { getCard, type TargetFilter, type TargetSelector } from '@aetherforge/cards';

import type { EffectContext } from '../context.js';
import { pick, withRng } from '../rng.js';
import { boardOf, canBeTargetedByEffect, entityFromRef, getAttack } from '../state.js';
import type { BoardEntity, EntityRef, MatchState, PlayerSide } from '../types.js';
import { heroRef, opponentOf } from '../types.js';

/** Selectors that need the player to nominate a target when the card is played. */
export const CHOSEN_SELECTORS: ReadonlySet<TargetSelector> = new Set([
  'CHOSEN_CREATURE',
  'CHOSEN_FRIENDLY_CREATURE',
  'CHOSEN_ENEMY_CREATURE',
  'CHOSEN_ANY',
]);

/** Selectors that address a player rather than a board entity. */
export const PLAYER_SELECTORS: ReadonlySet<TargetSelector> = new Set([
  'FRIENDLY_PLAYER',
  'ENEMY_PLAYER',
]);

/**
 * Board selectors address **every board entity**, creatures and structures
 * alike. "Creature" in a selector name is historical shorthand: making
 * structures immune to every area effect would have made Ironclad's board
 * unanswerable by four of the five factions.
 */
export function resolveTargets(
  ctx: EffectContext,
  selector: TargetSelector,
  filter?: TargetFilter,
): EntityRef[] {
  const { state, side } = ctx;
  const enemy = opponentOf(side);

  const refs = ((): EntityRef[] => {
    switch (selector) {
      case 'SELF':
        return ctx.sourceRef ? [ctx.sourceRef] : [];
      case 'TRIGGER_SOURCE':
        return ctx.triggerSource ? [ctx.triggerSource] : [];

      case 'CHOSEN_CREATURE':
      case 'CHOSEN_FRIENDLY_CREATURE':
      case 'CHOSEN_ENEMY_CREATURE':
      case 'CHOSEN_ANY':
        return ctx.chosenTarget ? [ctx.chosenTarget] : [];

      case 'FRIENDLY_HERO':
        return [heroRef(side)];
      case 'ENEMY_HERO':
        return [heroRef(enemy)];

      case 'ALL_FRIENDLY_CREATURES':
        return boardOf(state, side).map((e) => e.instanceId);
      case 'ALL_OTHER_FRIENDLY_CREATURES':
        return boardOf(state, side)
          .filter((e) => e.instanceId !== ctx.sourceRef)
          .map((e) => e.instanceId);
      case 'ALL_ENEMY_CREATURES':
        return boardOf(state, enemy).map((e) => e.instanceId);
      case 'ALL_CREATURES':
        return [...boardOf(state, side), ...boardOf(state, enemy)].map((e) => e.instanceId);

      case 'RANDOM_ENEMY_CREATURE':
        return randomFrom(state, boardOf(state, enemy), filter);
      case 'RANDOM_FRIENDLY_CREATURE':
        return randomFrom(state, boardOf(state, side), filter);

      case 'ADJACENT_FRIENDLY_CREATURES':
        return adjacentRefs(state, side, ctx.sourceRef);

      case 'FRIENDLY_PLAYER':
        return [heroRef(side)];
      case 'ENEMY_PLAYER':
        return [heroRef(enemy)];

      default:
        return [];
    }
  })();

  return refs.filter((ref) => passesFilter(state, ref, filter));
}

/**
 * Random selection consumes exactly one PRNG draw, and only when there is
 * something to choose from — an empty board must not advance the generator, or
 * two otherwise-identical replays would diverge.
 */
function randomFrom(
  state: MatchState,
  candidates: BoardEntity[],
  filter: TargetFilter | undefined,
): EntityRef[] {
  const eligible = candidates.filter((e) => passesFilter(state, e.instanceId, filter));
  if (eligible.length === 0) return [];
  const chosen = withRng(state, (rng) => pick(rng, eligible));
  return chosen ? [chosen.instanceId] : [];
}

function adjacentRefs(
  state: MatchState,
  side: PlayerSide,
  sourceRef: EntityRef | null,
): EntityRef[] {
  if (!sourceRef) return [];
  const board = boardOf(state, side);
  const index = board.findIndex((e) => e.instanceId === sourceRef);
  if (index < 0) return [];
  const refs: EntityRef[] = [];
  const left = board[index - 1];
  const right = board[index + 1];
  if (left) refs.push(left.instanceId);
  if (right) refs.push(right.instanceId);
  return refs;
}

function passesFilter(
  state: MatchState,
  ref: EntityRef,
  filter: TargetFilter | undefined,
): boolean {
  if (!filter) return true;
  const entity = entityFromRef(state, ref);
  if (!entity) return false; // filters never apply to heroes
  const card = getCard(entity.cardId);

  if (filter.maxCost !== undefined && card.cost > filter.maxCost) return false;
  if (filter.minCost !== undefined && card.cost < filter.minCost) return false;
  if (filter.maxAttack !== undefined && getAttack(entity) > filter.maxAttack) return false;
  if (filter.minAttack !== undefined && getAttack(entity) < filter.minAttack) return false;
  if (filter.element !== undefined && card.element !== filter.element) return false;
  if (filter.faction !== undefined && card.faction !== filter.faction) return false;
  if (filter.cardType !== undefined && card.type !== filter.cardType) return false;
  if (filter.hasKeyword !== undefined && !entity.keywords.includes(filter.hasKeyword)) return false;
  if (filter.damaged !== undefined && entity.damage > 0 !== filter.damaged) return false;
  return true;
}

/**
 * Whether a player-nominated target is legal for a given selector.
 *
 * This is the anti-cheat surface for targeting: a client that asks to Grave
 * Whisper its opponent's 8-attack legendary, or to Scorch a stealthed creature,
 * is rejected here before any state changes.
 */
export function isLegalChosenTarget(
  state: MatchState,
  side: PlayerSide,
  selector: TargetSelector,
  ref: EntityRef,
  filter: TargetFilter | undefined,
  fromSpell: boolean,
): boolean {
  const entity = entityFromRef(state, ref);
  const isHero = entity === undefined;
  const heroSide = isHero ? (ref === 'hero:0' ? 0 : ref === 'hero:1' ? 1 : null) : null;
  if (isHero && heroSide === null) return false;

  switch (selector) {
    case 'CHOSEN_ANY':
      break;
    case 'CHOSEN_CREATURE':
      if (isHero) return false;
      break;
    case 'CHOSEN_FRIENDLY_CREATURE':
      if (isHero || entity.controller !== side) return false;
      break;
    case 'CHOSEN_ENEMY_CREATURE':
      if (isHero || entity.controller === side) return false;
      break;
    default:
      return false;
  }

  if (entity && !canBeTargetedByEffect(entity, side, fromSpell)) return false;
  if (!passesFilter(state, ref, filter)) return false;
  return true;
}
