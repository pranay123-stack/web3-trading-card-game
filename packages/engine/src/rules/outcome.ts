import { MATCH_RULES } from '@aetherforge/cards';

import type { MatchOutcome, MatchState } from '../types.js';

/**
 * Decides whether the match is over, and how.
 *
 * Evaluated after every action. The ordering is deliberate: concessions beat
 * everything (a player who quit does not win on a simultaneous lethal), then
 * simultaneous death is a draw, then normal lethal, then the turn cap.
 */
export function evaluateOutcome(state: MatchState): MatchOutcome | null {
  const [p0, p1] = state.players;

  if (p0.conceded && p1.conceded) {
    return { winner: null, reason: 'CONCEDE', endedOnTurn: state.turn };
  }
  if (p0.conceded) return { winner: 1, reason: 'CONCEDE', endedOnTurn: state.turn };
  if (p1.conceded) return { winner: 0, reason: 'CONCEDE', endedOnTurn: state.turn };

  const p0Dead = p0.health <= 0;
  const p1Dead = p1.health <= 0;
  if (p0Dead && p1Dead) {
    return { winner: null, reason: 'BOTH_HEROES_DEFEATED', endedOnTurn: state.turn };
  }
  if (p0Dead) return { winner: 1, reason: 'HERO_DEFEATED', endedOnTurn: state.turn };
  if (p1Dead) return { winner: 0, reason: 'HERO_DEFEATED', endedOnTurn: state.turn };

  if (state.turn > MATCH_RULES.maxTurns) {
    return { winner: null, reason: 'TURN_LIMIT', endedOnTurn: state.turn };
  }

  return null;
}
