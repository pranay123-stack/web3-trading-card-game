import type { Keyword } from '@aetherforge/cards';

/** Board seats. Everything in the engine is expressed relative to one of these two. */
export type PlayerSide = 0 | 1;

/**
 * A reference to something that can be targeted, as an opaque string so that
 * actions, events and network messages all use one representation.
 *
 * - a hero: `hero:0` / `hero:1`
 * - a board entity: its `instanceId`, e.g. `e14`
 */
export type EntityRef = string;

export const HERO_REF: Readonly<Record<PlayerSide, EntityRef>> = { 0: 'hero:0', 1: 'hero:1' };

export function heroRef(side: PlayerSide): EntityRef {
  return side === 0 ? 'hero:0' : 'hero:1';
}

export function isHeroRef(ref: EntityRef): boolean {
  return ref === 'hero:0' || ref === 'hero:1';
}

export function heroSideOf(ref: EntityRef): PlayerSide | null {
  if (ref === 'hero:0') return 0;
  if (ref === 'hero:1') return 1;
  return null;
}

export function opponentOf(side: PlayerSide): PlayerSide {
  return side === 0 ? 1 : 0;
}

// ---------------------------------------------------------------------------
// Entities
// ---------------------------------------------------------------------------

export interface Attachment {
  readonly instanceId: string;
  readonly cardId: number;
}

/**
 * A creature or structure on the board.
 *
 * Stats are stored as *sources* rather than a single total, so that silence,
 * aura recomputation and equipment removal each have exactly one field to
 * clear. The visible numbers are derived by `getAttack` / `getMaxHealth`.
 */
export interface BoardEntity {
  readonly instanceId: string;
  readonly cardId: number;
  kind: 'CREATURE' | 'STRUCTURE';
  /** Who put it into play. Never changes — `STEAL` moves `controller`, not this. */
  readonly owner: PlayerSide;
  controller: PlayerSide;

  baseAttack: number;
  baseHealth: number;
  /** Accumulated damage. Health shown to players is `maxHealth - damage`. */
  damage: number;

  /** Permanent buffs from spells and battlecries. Cleared by silence. */
  buffAttack: number;
  buffHealth: number;
  /** Until end of turn. Cleared by silence and at every turn boundary. */
  tempAttack: number;
  tempHealth: number;
  /** Recomputed from scratch after every mutation. Never persisted between actions. */
  auraAttack: number;
  auraHealth: number;

  /** Printed keywords, minus anything silence removed. */
  keywords: Keyword[];
  /** Keywords currently granted by an aura. Recomputed with the aura stats. */
  auraKeywords: Keyword[];

  /** Number of damage instances that will be nullified before any land. */
  wardCharges: number;
  /** Controller-turns this entity must sit out. Decrements at its controller's turn end. */
  frozenTurns: number;
  /** Damage at the start of its controller's turn. Does not decay. */
  poison: number;
  /** Damage at the end of its controller's turn, then weakens by 1. */
  burn: number;
  silenced: boolean;

  /** The half-turn number it entered play on, for summoning sickness. */
  summonedOnTurn: number;
  attacksThisTurn: number;
  maxAttacksPerTurn: number;
  attachments: Attachment[];
}

export interface HandCard {
  readonly instanceId: string;
  readonly cardId: number;
  /** Accumulated `REDUCE_COST`. Applied as `max(0, printedCost - costReduction)`. */
  costReduction: number;
}

export interface PlayerState {
  readonly side: PlayerSide;
  /** Opaque to the engine — the server's user id, used only for attribution. */
  readonly userId: string;
  readonly displayName: string;
  health: number;
  maxHealth: number;
  energy: number;
  maxEnergy: number;
  /** Card ids, index 0 is the top of the deck. */
  deck: number[];
  hand: HandCard[];
  board: BoardEntity[];
  /** Card ids of everything that left play or was discarded. */
  graveyard: number[];
  /** How many empty-deck draws have happened; the next one costs `fatigue + 1`. */
  fatigue: number;
  mulliganDone: boolean;
  conceded: boolean;
  /** Turns lost to the clock back to back. Three in a row forfeits the match. */
  consecutiveTimeouts: number;
  /** Lifetime counters used for quest and achievement evaluation. */
  stats: PlayerMatchStats;
}

export interface PlayerMatchStats {
  cardsPlayed: number;
  creaturesPlayed: number;
  spellsPlayed: number;
  damageDealtToHero: number;
  healingDone: number;
  creaturesLost: number;
  creaturesKilled: number;
  attacksMade: number;
}

// ---------------------------------------------------------------------------
// Match
// ---------------------------------------------------------------------------

export type MatchStatus = 'MULLIGAN' | 'ACTIVE' | 'ENDED';

export type MatchEndReason =
  'HERO_DEFEATED' | 'BOTH_HEROES_DEFEATED' | 'CONCEDE' | 'TURN_LIMIT' | 'TIMEOUT_FORFEIT';

export interface MatchOutcome {
  /** `null` means a draw. */
  readonly winner: PlayerSide | null;
  readonly reason: MatchEndReason;
  readonly endedOnTurn: number;
}

export interface MatchState {
  readonly matchId: string;
  readonly seed: number;
  /** The live PRNG cursor. Part of the state precisely so replays are exact. */
  rngValue: number;
  status: MatchStatus;
  players: [PlayerState, PlayerState];
  activePlayer: PlayerSide;
  /** Half-turns. Turn 1 is the first player's first turn. */
  turn: number;
  nextInstanceId: number;
  outcome: MatchOutcome | null;
  /** Monotonic counter the server uses to reject replayed or reordered actions. */
  sequence: number;
  /** The set version the match was created under, so mismatched card data is detected. */
  readonly cardSetVersion: string;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export interface MulliganAction {
  readonly type: 'MULLIGAN';
  readonly side: PlayerSide;
  /** Hand instance ids to shuffle back. May be empty (keep everything). */
  readonly replace: readonly string[];
}

export interface PlayCardAction {
  readonly type: 'PLAY_CARD';
  readonly side: PlayerSide;
  readonly handInstanceId: string;
  /** Required when the card has a `CHOSEN_*` effect or is Equipment. */
  readonly target?: EntityRef;
  /** Where on the board to insert a creature/structure. Defaults to the end. */
  readonly boardIndex?: number;
}

export interface AttackAction {
  readonly type: 'ATTACK';
  readonly side: PlayerSide;
  readonly attackerInstanceId: string;
  readonly target: EntityRef;
}

export interface EndTurnAction {
  readonly type: 'END_TURN';
  readonly side: PlayerSide;
}

export interface ConcedeAction {
  readonly type: 'CONCEDE';
  readonly side: PlayerSide;
}

/** Server-issued only. A client can never produce this. */
export interface TimeoutAction {
  readonly type: 'TIMEOUT';
  readonly side: PlayerSide;
}

export type MatchAction =
  MulliganAction | PlayCardAction | AttackAction | EndTurnAction | ConcedeAction | TimeoutAction;

export type MatchActionType = MatchAction['type'];

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

export type StatusName = 'FROZEN' | 'POISON' | 'BURN' | 'WARD' | 'SILENCED';

export type MatchEvent =
  | { type: 'MATCH_STARTED'; firstPlayer: PlayerSide }
  | { type: 'MULLIGAN_RESOLVED'; side: PlayerSide; replaced: number }
  | { type: 'TURN_STARTED'; side: PlayerSide; turn: number; energy: number; maxEnergy: number }
  | { type: 'TURN_ENDED'; side: PlayerSide; turn: number }
  | { type: 'CARD_DRAWN'; side: PlayerSide; instanceId: string; cardId: number }
  | { type: 'HAND_OVERFLOW'; side: PlayerSide; cardId: number }
  | {
      type: 'CARD_PLAYED';
      side: PlayerSide;
      cardId: number;
      instanceId: string;
      target?: EntityRef;
    }
  | { type: 'CARD_DISCARDED'; side: PlayerSide; cardId: number }
  | { type: 'ENTITY_SUMMONED'; side: PlayerSide; instanceId: string; cardId: number; index: number }
  | { type: 'EQUIPMENT_ATTACHED'; targetId: string; cardId: number }
  | { type: 'ATTACK_DECLARED'; attackerId: string; target: EntityRef }
  | { type: 'DAMAGE_DEALT'; target: EntityRef; amount: number; sourceId: EntityRef | null }
  | { type: 'DAMAGE_PREVENTED'; target: EntityRef; reason: 'WARD' }
  | { type: 'HEALED'; target: EntityRef; amount: number }
  | { type: 'ENTITY_DIED'; instanceId: string; cardId: number; side: PlayerSide }
  | { type: 'STATUS_APPLIED'; target: EntityRef; status: StatusName; value: number }
  | { type: 'BUFF_APPLIED'; target: EntityRef; attack: number; health: number; permanent: boolean }
  | { type: 'KEYWORD_GRANTED'; target: EntityRef; keyword: Keyword }
  | { type: 'CONTROL_CHANGED'; instanceId: string; from: PlayerSide; to: PlayerSide }
  | { type: 'ENERGY_CHANGED'; side: PlayerSide; energy: number; maxEnergy: number }
  | { type: 'COST_REDUCED'; side: PlayerSide; amount: number }
  | { type: 'FATIGUE'; side: PlayerSide; amount: number }
  | { type: 'ABILITY_TRIGGERED'; sourceId: string; abilityId: string; name: string }
  | { type: 'MATCH_ENDED'; outcome: MatchOutcome };

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

/**
 * Every way an action can be rejected. The server maps these onto anti-cheat
 * severities: a `NOT_YOUR_TURN` from a real client is a race, a `NOT_ENOUGH_ENERGY`
 * is usually a stale UI, and an `UNKNOWN_CARD` is always tampering.
 */
export type EngineErrorCode =
  | 'MATCH_ENDED'
  | 'WRONG_PHASE'
  | 'NOT_YOUR_TURN'
  | 'UNKNOWN_ACTION'
  | 'UNKNOWN_CARD'
  | 'CARD_NOT_IN_HAND'
  | 'NOT_ENOUGH_ENERGY'
  | 'BOARD_FULL'
  | 'INVALID_BOARD_INDEX'
  | 'TARGET_REQUIRED'
  | 'TARGET_NOT_ALLOWED'
  | 'INVALID_TARGET'
  | 'UNKNOWN_ENTITY'
  | 'NOT_YOUR_ENTITY'
  | 'ATTACKER_CANNOT_ATTACK'
  | 'ATTACKER_EXHAUSTED'
  | 'ATTACKER_FROZEN'
  | 'ATTACKER_SUMMONING_SICK'
  | 'ATTACKER_NO_ATTACK'
  | 'MUST_ATTACK_TAUNT'
  | 'MULLIGAN_ALREADY_DONE'
  | 'MULLIGAN_CARD_NOT_IN_HAND'
  | 'MULLIGAN_TOO_MANY';

export interface EngineError {
  readonly code: EngineErrorCode;
  readonly message: string;
}

export type ActionResult =
  | { readonly ok: true; readonly state: MatchState; readonly events: readonly MatchEvent[] }
  | { readonly ok: false; readonly error: EngineError };
