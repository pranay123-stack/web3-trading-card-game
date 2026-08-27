import { STARTER_DECKS, expandDeckEntries } from './deck-fixtures.js';
import { applyAction, createMatch } from '../src/match.js';
import { createEntity } from '../src/mutations.js';
import { recomputeAuras } from '../src/effects/auras.js';
import type { BoardEntity, MatchState, PlayerSide } from '../src/types.js';

export { STARTER_DECKS, expandDeckEntries };

/** A 30-card deck of one repeated card. Handy for isolating a single interaction. */
export function monoDeck(cardId: number, size = 30): number[] {
  return Array.from({ length: size }, () => cardId);
}

export interface NewMatchOptions {
  deckA?: number[];
  deckB?: number[];
  seed?: number;
  firstPlayer?: PlayerSide;
  /** Skip the mulligan phase and start turn 1 immediately. Default true. */
  start?: boolean;
}

/**
 * Builds a match ready for assertions. By default both players keep their
 * opening hand, so the state returned is on turn 1 with `firstPlayer` to act.
 */
export function newMatch(options: NewMatchOptions = {}): MatchState {
  const { state } = createMatch({
    matchId: 'test-match',
    seed: options.seed ?? 12345,
    firstPlayer: options.firstPlayer ?? 0,
    players: [
      { userId: 'user-a', displayName: 'Player A', deck: options.deckA ?? monoDeck(1) },
      { userId: 'user-b', displayName: 'Player B', deck: options.deckB ?? monoDeck(1) },
    ],
  });
  if (options.start === false) return state;

  const afterA = applyAction(state, { type: 'MULLIGAN', side: 0, replace: [] });
  if (!afterA.ok) throw new Error(`mulligan A failed: ${afterA.error.code}`);
  const afterB = applyAction(afterA.state, { type: 'MULLIGAN', side: 1, replace: [] });
  if (!afterB.ok) throw new Error(`mulligan B failed: ${afterB.error.code}`);
  return afterB.state;
}

/** Replaces a hand outright. Instance ids are stable within a test. */
export function setHand(state: MatchState, side: PlayerSide, cardIds: number[]): void {
  state.players[side].hand = cardIds.map((cardId, index) => ({
    instanceId: `hand-${side}-${index}`,
    cardId,
    costReduction: 0,
  }));
}

/** Puts an entity straight onto the board, bypassing cost and battlecries. */
export function putOnBoard(
  state: MatchState,
  side: PlayerSide,
  cardId: number,
  overrides: Partial<BoardEntity> = {},
): BoardEntity {
  const entity = createEntity(state, cardId, side);
  // Board-placed test entities are assumed to have been there a turn already.
  entity.summonedOnTurn = state.turn - 1;
  Object.assign(entity, overrides);
  state.players[side].board.push(entity);
  recomputeAuras(state);
  return entity;
}

export function setEnergy(state: MatchState, side: PlayerSide, energy: number, max = energy): void {
  state.players[side].energy = energy;
  state.players[side].maxEnergy = max;
}

/** Applies an action and fails the test loudly if the engine rejected it. */
export function play(state: MatchState, action: Parameters<typeof applyAction>[1]): MatchState {
  const result = applyAction(state, action);
  if (!result.ok) {
    throw new Error(
      `Expected ${action.type} to succeed, got ${result.error.code}: ${result.error.message}`,
    );
  }
  return result.state;
}

/** Applies an action and returns the error code, failing if it unexpectedly succeeded. */
export function expectRejected(
  state: MatchState,
  action: Parameters<typeof applyAction>[1],
): string {
  const result = applyAction(state, action);
  if (result.ok) throw new Error(`Expected ${action.type} to be rejected, but it succeeded`);
  return result.error.code;
}

export function handIdOf(state: MatchState, side: PlayerSide, index: number): string {
  const card = state.players[side].hand[index];
  if (!card) throw new Error(`No card at hand index ${index}`);
  return card.instanceId;
}

export function boardEntity(state: MatchState, side: PlayerSide, index: number): BoardEntity {
  const entity = state.players[side].board[index];
  if (!entity) throw new Error(`No entity at board index ${index} for side ${side}`);
  return entity;
}
