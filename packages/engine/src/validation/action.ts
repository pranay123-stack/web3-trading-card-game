import {
  MATCH_RULES,
  getCard,
  type CardDefinition,
  type TargetFilter,
  type TargetSelector,
} from '@aetherforge/cards';

import { CHOSEN_SELECTORS, isLegalChosenTarget } from '../effects/targeting.js';
import {
  boardOf,
  canAttack,
  entityFromRef,
  handCardCost,
  hasKeyword,
  legalAttackTargets,
  playerOf,
} from '../state.js';
import type {
  EngineError,
  EngineErrorCode,
  EntityRef,
  MatchAction,
  MatchState,
  PlayerSide,
} from '../types.js';

function fail(code: EngineErrorCode, message: string): EngineError {
  return { code, message };
}

/**
 * What target, if any, a card demands when played.
 *
 * Equipment always attaches to a friendly creature. Everything else is derived
 * from the first `CHOSEN_*` selector among its `ON_PLAY` effects — a card with
 * several chosen effects (Frostbind damages *and* freezes) shares one target.
 */
export function requiredTargetOf(
  card: CardDefinition,
): { selector: TargetSelector; filter?: TargetFilter } | null {
  if (card.type === 'EQUIPMENT') return { selector: 'CHOSEN_FRIENDLY_CREATURE' };
  for (const ability of card.abilities) {
    if (ability.trigger !== 'ON_PLAY') continue;
    for (const effect of ability.effects) {
      if (CHOSEN_SELECTORS.has(effect.target)) {
        return effect.filter
          ? { selector: effect.target, filter: effect.filter }
          : { selector: effect.target };
      }
    }
  }
  return null;
}

/** Spells and equipment are subject to `ELUSIVE`; creature battlecries are not. */
function isSpellLike(card: CardDefinition): boolean {
  return card.type === 'SPELL' || card.type === 'EQUIPMENT';
}

/** Every ref a card could legally be pointed at right now. */
export function legalTargetsFor(
  state: MatchState,
  side: PlayerSide,
  card: CardDefinition,
): EntityRef[] {
  const requirement = requiredTargetOf(card);
  if (!requirement) return [];
  const candidates: EntityRef[] = [
    ...boardOf(state, 0).map((e) => e.instanceId),
    ...boardOf(state, 1).map((e) => e.instanceId),
    'hero:0',
    'hero:1',
  ];
  return candidates.filter((ref) =>
    isLegalChosenTarget(
      state,
      side,
      requirement.selector,
      ref,
      requirement.filter,
      isSpellLike(card),
    ),
  );
}

export interface PlayableCard {
  readonly handInstanceId: string;
  readonly cardId: number;
  readonly cost: number;
  readonly requiresTarget: boolean;
  readonly legalTargets: readonly EntityRef[];
}

/**
 * The full set of legal plays for a side.
 *
 * Used by the AI, by the deck-builder preview, and by the client to grey out
 * unplayable cards — the client's copy is a convenience, and the server checks
 * every play against `validateAction` regardless.
 */
export function playableCards(state: MatchState, side: PlayerSide): PlayableCard[] {
  if (state.status !== 'ACTIVE' || state.activePlayer !== side) return [];
  const player = playerOf(state, side);
  const boardFull = player.board.length >= MATCH_RULES.maxBoardSize;
  const result: PlayableCard[] = [];

  for (const handCard of player.hand) {
    const card = getCard(handCard.cardId);
    const cost = handCardCost(handCard.cardId, handCard.costReduction);
    if (cost > player.energy) continue;
    if ((card.type === 'CREATURE' || card.type === 'STRUCTURE') && boardFull) continue;

    const requirement = requiredTargetOf(card);
    if (!requirement) {
      result.push({
        handInstanceId: handCard.instanceId,
        cardId: handCard.cardId,
        cost,
        requiresTarget: false,
        legalTargets: [],
      });
      continue;
    }

    const targets = legalTargetsFor(state, side, card);
    // A card that demands a target it cannot find is not playable. Letting the
    // player spend energy on it would be a trap with no upside.
    if (targets.length === 0) continue;
    result.push({
      handInstanceId: handCard.instanceId,
      cardId: handCard.cardId,
      cost,
      requiresTarget: true,
      legalTargets: targets,
    });
  }
  return result;
}

export interface LegalAttack {
  readonly attackerInstanceId: string;
  readonly targets: readonly EntityRef[];
}

export function legalAttacks(state: MatchState, side: PlayerSide): LegalAttack[] {
  if (state.status !== 'ACTIVE' || state.activePlayer !== side) return [];
  const targets = legalAttackTargets(state, side);
  if (targets.length === 0) return [];
  return boardOf(state, side)
    .filter((entity) => canAttack(entity, state))
    .map((entity) => ({ attackerInstanceId: entity.instanceId, targets }));
}

/**
 * The single gate every action passes through.
 *
 * The server calls this before mutating anything, so a rejected action leaves
 * no trace in match state. Each branch corresponds to a class of cheat the
 * client could attempt; the error codes are what the anti-cheat layer scores.
 */
export function validateAction(state: MatchState, action: MatchAction): EngineError | null {
  if (state.status === 'ENDED') return fail('MATCH_ENDED', 'The match has already ended');

  if (action.type === 'MULLIGAN') {
    if (state.status !== 'MULLIGAN') return fail('WRONG_PHASE', 'The mulligan phase is over');
    const player = playerOf(state, action.side);
    if (player.mulliganDone) return fail('MULLIGAN_ALREADY_DONE', 'You have already mulliganed');
    if (action.replace.length > MATCH_RULES.mulliganLimit) {
      return fail(
        'MULLIGAN_TOO_MANY',
        `You may replace at most ${MATCH_RULES.mulliganLimit} cards`,
      );
    }
    const unique = new Set(action.replace);
    if (unique.size !== action.replace.length) {
      return fail('MULLIGAN_CARD_NOT_IN_HAND', 'Duplicate card in mulligan selection');
    }
    for (const instanceId of action.replace) {
      if (!player.hand.some((c) => c.instanceId === instanceId)) {
        return fail('MULLIGAN_CARD_NOT_IN_HAND', `Card ${instanceId} is not in your hand`);
      }
    }
    return null;
  }

  if (action.type === 'CONCEDE') return null;
  if (action.type === 'TIMEOUT') return null;

  if (state.status !== 'ACTIVE') return fail('WRONG_PHASE', 'The match has not started');
  if (action.side !== state.activePlayer) return fail('NOT_YOUR_TURN', 'It is not your turn');

  switch (action.type) {
    case 'END_TURN':
      return null;
    case 'PLAY_CARD':
      return validatePlayCard(state, action.side, action);
    case 'ATTACK':
      return validateAttack(state, action.side, action);
    default:
      return fail('UNKNOWN_ACTION', 'Unrecognised action');
  }
}

function validatePlayCard(
  state: MatchState,
  side: PlayerSide,
  action: { handInstanceId: string; target?: EntityRef; boardIndex?: number },
): EngineError | null {
  const player = playerOf(state, side);
  const handCard = player.hand.find((c) => c.instanceId === action.handInstanceId);
  if (!handCard) return fail('CARD_NOT_IN_HAND', 'That card is not in your hand');

  let card: CardDefinition;
  try {
    card = getCard(handCard.cardId);
  } catch {
    return fail('UNKNOWN_CARD', 'That card does not exist in this set');
  }

  const cost = handCardCost(handCard.cardId, handCard.costReduction);
  if (cost > player.energy) {
    return fail('NOT_ENOUGH_ENERGY', `That card costs ${cost} and you have ${player.energy}`);
  }

  if (card.type === 'CREATURE' || card.type === 'STRUCTURE') {
    if (player.board.length >= MATCH_RULES.maxBoardSize) {
      return fail('BOARD_FULL', `Your board already holds ${MATCH_RULES.maxBoardSize} entities`);
    }
    if (
      action.boardIndex !== undefined &&
      (!Number.isInteger(action.boardIndex) ||
        action.boardIndex < 0 ||
        action.boardIndex > player.board.length)
    ) {
      return fail('INVALID_BOARD_INDEX', 'That board position does not exist');
    }
  }

  const requirement = requiredTargetOf(card);
  if (!requirement) {
    if (action.target !== undefined) {
      return fail('TARGET_NOT_ALLOWED', 'That card does not take a target');
    }
    return null;
  }

  if (action.target === undefined) return fail('TARGET_REQUIRED', 'That card needs a target');
  if (
    !isLegalChosenTarget(
      state,
      side,
      requirement.selector,
      action.target,
      requirement.filter,
      isSpellLike(card),
    )
  ) {
    return fail('INVALID_TARGET', 'That is not a legal target for this card');
  }
  return null;
}

function validateAttack(
  state: MatchState,
  side: PlayerSide,
  action: { attackerInstanceId: string; target: EntityRef },
): EngineError | null {
  const attacker = entityFromRef(state, action.attackerInstanceId);
  if (!attacker) return fail('UNKNOWN_ENTITY', 'That creature is not on the board');
  if (attacker.controller !== side) return fail('NOT_YOUR_ENTITY', 'That creature is not yours');
  if (attacker.kind !== 'CREATURE')
    return fail('ATTACKER_CANNOT_ATTACK', 'Structures cannot attack');
  if (attacker.frozenTurns > 0) return fail('ATTACKER_FROZEN', 'That creature is frozen');
  if (attacker.attacksThisTurn >= attacker.maxAttacksPerTurn) {
    return fail('ATTACKER_EXHAUSTED', 'That creature has already attacked this turn');
  }
  if (!canAttack(attacker, state)) {
    if (attacker.summonedOnTurn >= state.turn && !hasKeyword(attacker, 'SWIFT')) {
      return fail('ATTACKER_SUMMONING_SICK', 'That creature arrived this turn');
    }
    return fail('ATTACKER_NO_ATTACK', 'That creature cannot attack right now');
  }

  const legal = legalAttackTargets(state, side);
  if (!legal.includes(action.target)) {
    const defender = entityFromRef(state, action.target);
    if (defender === undefined && action.target !== 'hero:0' && action.target !== 'hero:1') {
      return fail('UNKNOWN_ENTITY', 'That target is not on the board');
    }
    const hasTaunt = boardOf(state, side === 0 ? 1 : 0).some(
      (e) => hasKeyword(e, 'TAUNT') && !hasKeyword(e, 'STEALTH'),
    );
    if (hasTaunt) return fail('MUST_ATTACK_TAUNT', 'You must attack a Taunt first');
    return fail('INVALID_TARGET', 'That is not a legal attack target');
  }
  return null;
}
