import { getCard, type Keyword } from '@aetherforge/cards';

import {
  getAttack,
  getCurrentHealth,
  getKeywords,
  getMaxHealth,
  handCardCost,
  canAttack,
} from './state.js';
import type { BoardEntity, MatchOutcome, MatchState, MatchStatus, PlayerSide } from './types.js';
import { opponentOf } from './types.js';
import {
  legalAttacks,
  playableCards,
  type LegalAttack,
  type PlayableCard,
} from './validation/action.js';

/**
 * What one player is allowed to know.
 *
 * The server never sends `MatchState` to a client. It sends this, computed
 * separately for each side, with the opponent's hand reduced to a count and
 * their deck to a number. A client cannot read information it was never sent,
 * which removes an entire category of cheat rather than trying to detect it.
 */
export interface EntityView {
  readonly instanceId: string;
  readonly cardId: number;
  readonly kind: 'CREATURE' | 'STRUCTURE';
  readonly controller: PlayerSide;
  readonly attack: number;
  readonly health: number;
  readonly maxHealth: number;
  readonly keywords: readonly Keyword[];
  readonly frozen: boolean;
  readonly poison: number;
  readonly burn: number;
  readonly wardCharges: number;
  readonly silenced: boolean;
  readonly canAttack: boolean;
  readonly attachments: readonly number[];
}

export interface HandCardView {
  readonly instanceId: string;
  /** Present only for the viewer's own hand. */
  readonly cardId?: number;
  readonly cost?: number;
}

export interface PlayerView {
  readonly side: PlayerSide;
  readonly userId: string;
  readonly displayName: string;
  readonly health: number;
  readonly maxHealth: number;
  readonly energy: number;
  readonly maxEnergy: number;
  readonly deckCount: number;
  readonly handCount: number;
  readonly hand: readonly HandCardView[];
  readonly board: readonly EntityView[];
  readonly graveyardCount: number;
  readonly fatigue: number;
  readonly mulliganDone: boolean;
}

export interface MatchView {
  readonly matchId: string;
  readonly status: MatchStatus;
  readonly turn: number;
  readonly activePlayer: PlayerSide;
  readonly viewer: PlayerSide;
  readonly you: PlayerView;
  readonly opponent: PlayerView;
  readonly outcome: MatchOutcome | null;
  readonly sequence: number;
  /** Precomputed legal moves for the viewer, so the UI never has to guess. */
  readonly playable: readonly PlayableCard[];
  readonly attacks: readonly LegalAttack[];
}

function toEntityView(entity: BoardEntity, state: MatchState): EntityView {
  return {
    instanceId: entity.instanceId,
    cardId: entity.cardId,
    kind: entity.kind,
    controller: entity.controller,
    attack: getAttack(entity),
    health: getCurrentHealth(entity),
    maxHealth: getMaxHealth(entity),
    keywords: getKeywords(entity),
    frozen: entity.frozenTurns > 0,
    poison: entity.poison,
    burn: entity.burn,
    wardCharges: entity.wardCharges,
    silenced: entity.silenced,
    canAttack: canAttack(entity, state),
    attachments: entity.attachments.map((a) => a.cardId),
  };
}

function toPlayerView(state: MatchState, side: PlayerSide, reveal: boolean): PlayerView {
  const player = state.players[side];
  return {
    side,
    userId: player.userId,
    displayName: player.displayName,
    health: player.health,
    maxHealth: player.maxHealth,
    energy: player.energy,
    maxEnergy: player.maxEnergy,
    deckCount: player.deck.length,
    handCount: player.hand.length,
    hand: player.hand.map((card) =>
      reveal
        ? {
            instanceId: card.instanceId,
            cardId: card.cardId,
            cost: handCardCost(card.cardId, card.costReduction),
          }
        : { instanceId: card.instanceId },
    ),
    board: player.board.map((entity) => toEntityView(entity, state)),
    graveyardCount: player.graveyard.length,
    fatigue: player.fatigue,
    mulliganDone: player.mulliganDone,
  };
}

export function toMatchView(state: MatchState, viewer: PlayerSide): MatchView {
  return {
    matchId: state.matchId,
    status: state.status,
    turn: state.turn,
    activePlayer: state.activePlayer,
    viewer,
    you: toPlayerView(state, viewer, true),
    opponent: toPlayerView(state, opponentOf(viewer), false),
    outcome: state.outcome,
    sequence: state.sequence,
    playable: playableCards(state, viewer),
    attacks: legalAttacks(state, viewer),
  };
}

/**
 * A spectator/replay view with both hands revealed. Only ever produced for a
 * finished match, so it cannot leak information into a live game.
 */
export function toReplayView(state: MatchState): MatchView & { revealed: true } {
  return {
    ...toMatchView(state, 0),
    you: toPlayerView(state, 0, true),
    opponent: toPlayerView(state, 1, true),
    revealed: true,
  };
}

/** A cheap, stable fingerprint of match state. Used by determinism tests. */
export function stateHash(state: MatchState): string {
  const parts: string[] = [
    String(state.turn),
    String(state.activePlayer),
    String(state.status),
    String(state.rngValue),
    state.outcome ? `${String(state.outcome.winner)}:${state.outcome.reason}` : 'none',
  ];
  for (const player of state.players) {
    parts.push(
      `${player.health}/${player.energy}/${player.maxEnergy}/${player.deck.length}/${player.fatigue}`,
    );
    parts.push(player.hand.map((c) => c.cardId).join(','));
    parts.push(
      player.board
        .map(
          (e) =>
            `${getCard(e.cardId).slug}:${getAttack(e)}/${getCurrentHealth(e)}:${e.frozenTurns}:${e.poison}:${e.burn}:${e.wardCharges}:${e.silenced ? 1 : 0}`,
        )
        .join('|'),
    );
    parts.push(player.graveyard.join(','));
  }
  return parts.join('#');
}
