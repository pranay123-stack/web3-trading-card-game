import { getCard } from '@aetherforge/cards';

import { applyAction } from '../match.js';
import { boardOf, getAttack, getCurrentHealth, hasKeyword } from '../state.js';
import type { MatchAction, MatchState, PlayerSide } from '../types.js';
import { opponentOf } from '../types.js';
import { legalAttacks, playableCards } from '../validation/action.js';

/**
 * The practice opponent.
 *
 * A one-ply greedy search that uses the real engine as its simulator: it
 * enumerates every legal action, applies each one to a *copy* of the state via
 * the same `applyAction` a human's move goes through, scores the result, and
 * keeps the best. That means the bot can never make an illegal move and can
 * never desynchronise from the rules — it plays the same game the server
 * adjudicates, by construction.
 *
 * One ply is deliberate. Deeper search would beat most new players, which is
 * the wrong goal for an opponent whose job is to teach the game while a real
 * queue fills up.
 */
export interface AiOptions {
  /** 0 = plays the best move found, 1 = plays a random legal move. */
  readonly randomness?: number;
}

/**
 * Hero health is weighted asymmetrically: pressuring the opponent is worth more
 * than preserving yourself, because the game is won by reducing their total,
 * not by protecting yours. A symmetric weight makes the bot value a trade and a
 * race identically, which turns every deck into a midrange deck and makes
 * aggressive decks look far weaker than they are.
 */
const OWN_HERO_WEIGHT = 2;
const ENEMY_HERO_WEIGHT = 3.5;
/**
 * A card in hand is worth more than a point of hero health. At 1.5 the bot
 * refused to cast a 2-mana "draw two, take one" — the health loss outweighed
 * the cards — which is not how the card is actually valued in play.
 */
const CARD_WEIGHT = 2.5;
/** Attack wins games; health only postpones losing them. */
const ATTACK_WEIGHT = 1.2;
const HEALTH_WEIGHT = 0.9;
const KEYWORD_BONUS: Record<string, number> = {
  TAUNT: 1,
  WARD: 2,
  VENOM: 2,
  LIFESTEAL: 1,
  SWIFT: 0.5,
  PIERCE: 0.5,
  STEALTH: 1,
  ELUSIVE: 0.5,
  REGENERATE: 0.5,
};

/**
 * Positive means `side` is winning. Board presence is worth roughly its stats,
 * a point of hero health is worth three, and cards in hand are worth a point
 * and a half — which is why the bot will trade a small creature for a big one
 * but will not chump-block for no reason.
 */
export function evaluate(state: MatchState, side: PlayerSide): number {
  const enemy = opponentOf(side);
  const me = state.players[side];
  const them = state.players[enemy];

  if (state.outcome) {
    if (state.outcome.winner === side) return 10_000;
    if (state.outcome.winner === enemy) return -10_000;
    return 0;
  }

  let score = me.health * OWN_HERO_WEIGHT - them.health * ENEMY_HERO_WEIGHT;
  score += (me.hand.length - them.hand.length) * CARD_WEIGHT;

  for (const entity of boardOf(state, side)) score += entityValue(state, entity);
  for (const entity of boardOf(state, enemy)) score -= entityValue(state, entity);

  return score;
}

function entityValue(state: MatchState, entity: { instanceId: string }): number {
  const board = [...state.players[0].board, ...state.players[1].board];
  const found = board.find((e) => e.instanceId === entity.instanceId);
  if (!found) return 0;
  let value = getAttack(found) * ATTACK_WEIGHT + getCurrentHealth(found) * HEALTH_WEIGHT;
  for (const keyword of found.keywords) value += KEYWORD_BONUS[keyword] ?? 0;
  if (found.frozenTurns > 0) value -= 1;
  value -= found.poison * 1.5;
  value -= found.burn;
  return value;
}

/** Every action the bot could take right now, including ending the turn. */
export function enumerateActions(state: MatchState, side: PlayerSide): MatchAction[] {
  const actions: MatchAction[] = [];

  if (state.status === 'MULLIGAN') {
    const player = state.players[side];
    // Keep cheap cards, throw back anything that costs 5 or more.
    const replace = player.hand
      .filter((card) => getCard(card.cardId).cost >= 5)
      .slice(0, 3)
      .map((card) => card.instanceId);
    return [{ type: 'MULLIGAN', side, replace }];
  }

  for (const play of playableCards(state, side)) {
    if (!play.requiresTarget) {
      actions.push({ type: 'PLAY_CARD', side, handInstanceId: play.handInstanceId });
      continue;
    }
    for (const target of play.legalTargets) {
      actions.push({ type: 'PLAY_CARD', side, handInstanceId: play.handInstanceId, target });
    }
  }

  for (const attack of legalAttacks(state, side)) {
    for (const target of attack.targets) {
      actions.push({
        type: 'ATTACK',
        side,
        attackerInstanceId: attack.attackerInstanceId,
        target,
      });
    }
  }

  actions.push({ type: 'END_TURN', side });
  return actions;
}

/**
 * Chooses one action. Returns `END_TURN` when nothing improves the position,
 * which is what keeps the bot from making pointless plays just because it can.
 */
export function chooseAction(
  state: MatchState,
  side: PlayerSide,
  options: AiOptions = {},
): MatchAction {
  const actions = enumerateActions(state, side);
  const endTurn: MatchAction = { type: 'END_TURN', side };
  if (actions.length === 0) return endTurn;
  if (state.status === 'MULLIGAN') return actions[0] ?? endTurn;

  const randomness = options.randomness ?? 0;
  const baseline = evaluate(state, side);

  let best: MatchAction = endTurn;
  let bestScore = baseline;

  for (const action of actions) {
    if (action.type === 'END_TURN') continue;
    const result = applyAction(state, action);
    if (!result.ok) continue;
    let score = evaluate(result.state, side);
    if (randomness > 0) score += (hashJitter(action) - 0.5) * randomness * 10;
    // Ties go to the earlier action, which is the cheaper card or the
    // left-most attacker — stable, and therefore reproducible.
    if (score > bestScore) {
      bestScore = score;
      best = action;
    }
  }

  return best;
}

/**
 * Deterministic jitter derived from the action itself rather than from a
 * generator, so a "random" bot is still perfectly reproducible in a replay.
 */
function hashJitter(action: MatchAction): number {
  const key = JSON.stringify(action);
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return ((hash >>> 0) % 1000) / 1000;
}

/** Convenience wrapper: does the bot see lethal this turn? Used by tests and telemetry. */
export function hasLethal(state: MatchState, side: PlayerSide): boolean {
  const enemy = opponentOf(side);
  const enemyHealth = state.players[enemy].health;
  const taunts = boardOf(state, enemy).filter(
    (e) => hasKeyword(e, 'TAUNT') && !hasKeyword(e, 'STEALTH'),
  );
  if (taunts.length > 0) return false;
  const available = boardOf(state, side)
    .filter(
      (e) =>
        e.kind === 'CREATURE' && e.attacksThisTurn < e.maxAttacksPerTurn && e.frozenTurns === 0,
    )
    .filter((e) => hasKeyword(e, 'SWIFT') || e.summonedOnTurn < state.turn)
    .reduce((sum, e) => sum + getAttack(e), 0);
  return available >= enemyHealth;
}
