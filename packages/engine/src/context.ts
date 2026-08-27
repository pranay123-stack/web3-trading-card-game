import type { EntityRef, MatchEvent, MatchState, PlayerSide } from './types.js';

/**
 * A trigger that has fired but has not yet resolved.
 *
 * Triggers are queued rather than executed inline. Executing them inline would
 * mean `dealDamage` calls the trigger resolver, which calls `dealDamage` — a
 * module cycle and, worse, an unbounded recursive stack when two cards trigger
 * off each other. Queuing turns that into a bounded loop the orchestrator
 * drains, which is also how the ordering ends up deterministic: triggers
 * resolve in the order they were enqueued, and enqueue order is board order.
 */
export interface PendingTrigger {
  readonly entityId: string;
  /**
   * Captured at enqueue time rather than looked up at resolve time: a
   * deathrattle resolves *after* its entity has left the board, so the queue
   * must carry enough context to resolve without it.
   */
  readonly cardId: number;
  readonly controller: PlayerSide;
  readonly abilityId: string;
  readonly triggerSource: EntityRef | null;
}

/**
 * Everything an effect handler is allowed to see and touch.
 *
 * There is exactly one of these per player action. It carries the state being
 * mutated, the events produced so far, and the trigger queue.
 */
export interface EffectContext {
  state: MatchState;
  events: MatchEvent[];
  pending: PendingTrigger[];
  /** The side that controls whatever produced this effect. */
  side: PlayerSide;
  /** The board entity or card producing the effect, if any. */
  sourceRef: EntityRef | null;
  /** The target the player nominated when playing the card. */
  chosenTarget: EntityRef | null;
  /** For `ON_DAMAGED` / `ON_ATTACK`, whatever caused the trigger. */
  triggerSource: EntityRef | null;
  /** Spells and equipment are blocked by `ELUSIVE`; attacks and abilities are not. */
  fromSpell: boolean;
  /**
   * Remaining trigger resolutions. A deliberately finite budget: two cards that
   * trigger each other would otherwise loop forever, and an engine that can
   * hang is an engine that can be used to take the server down.
   */
  budget: number;
}

export const TRIGGER_BUDGET = 200;

export function createContext(
  state: MatchState,
  side: PlayerSide,
  options: {
    sourceRef?: EntityRef | null;
    chosenTarget?: EntityRef | null;
    triggerSource?: EntityRef | null;
    fromSpell?: boolean;
    events?: MatchEvent[];
  } = {},
): EffectContext {
  return {
    state,
    events: options.events ?? [],
    pending: [],
    side,
    sourceRef: options.sourceRef ?? null,
    chosenTarget: options.chosenTarget ?? null,
    triggerSource: options.triggerSource ?? null,
    fromSpell: options.fromSpell ?? false,
    budget: TRIGGER_BUDGET,
  };
}
