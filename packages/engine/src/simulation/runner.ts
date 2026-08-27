import { applyAction } from '../match.js';
import type { MatchAction, MatchState, MatchEvent } from '../types.js';
import { chooseAction, type AiOptions } from './ai.js';

export interface SimulationResult {
  readonly state: MatchState;
  readonly actions: readonly MatchAction[];
  readonly events: readonly MatchEvent[];
  /** True when the match reached a natural conclusion rather than the safety cap. */
  readonly completed: boolean;
}

/**
 * Plays a match to completion with a bot on both sides.
 *
 * This is the workhorse of the engine's test suite: it is how "500 random
 * matches never throw, never hang and always terminate" is verified, and how
 * the determinism test produces two identical action logs from one seed.
 */
export function simulateMatch(
  initial: MatchState,
  options: { readonly ai?: AiOptions; readonly maxActions?: number } = {},
): SimulationResult {
  const maxActions = options.maxActions ?? 2000;
  const actions: MatchAction[] = [];
  const events: MatchEvent[] = [];
  let state = initial;

  for (let i = 0; i < maxActions; i += 1) {
    if (state.status === 'ENDED') {
      return { state, actions, events, completed: true };
    }
    const side = state.status === 'MULLIGAN' ? pendingMulliganSide(state) : state.activePlayer;
    if (side === null) return { state, actions, events, completed: false };

    const action = chooseAction(state, side, options.ai ?? {});
    const result = applyAction(state, action);
    if (!result.ok) {
      // The bot only ever proposes actions it enumerated as legal, so a
      // rejection here means the enumerator and the validator disagree — a real
      // bug worth surfacing loudly rather than skipping past.
      throw new Error(
        `Simulation produced an illegal action ${action.type}: ${result.error.code} ${result.error.message}`,
      );
    }
    state = result.state;
    actions.push(action);
    events.push(...result.events);
  }

  return { state, actions, events, completed: state.status === 'ENDED' };
}

function pendingMulliganSide(state: MatchState): 0 | 1 | null {
  if (!state.players[0].mulliganDone) return 0;
  if (!state.players[1].mulliganDone) return 1;
  return null;
}

/** Replays a recorded action log. The engine's determinism guarantee, exercised. */
export function replayActions(
  initial: MatchState,
  actions: readonly MatchAction[],
): { state: MatchState; events: MatchEvent[] } {
  let state = initial;
  const events: MatchEvent[] = [];
  for (const action of actions) {
    const result = applyAction(state, action);
    if (!result.ok) {
      throw new Error(`Replay diverged on ${action.type}: ${result.error.code}`);
    }
    state = result.state;
    events.push(...result.events);
  }
  return { state, events };
}
