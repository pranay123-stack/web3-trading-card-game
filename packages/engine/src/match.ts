import { CARD_SET_VERSION, MATCH_RULES, getCard } from '@aetherforge/cards';

import { createContext, type EffectContext } from './context.js';
import { recomputeAuras } from './effects/auras.js';
import { drainTriggers, resolveAbilityNow } from './effects/resolve.js';
import { processDeaths, returnToDeckAndShuffle, summonEntity, drawCard } from './mutations.js';
import { resolveAttack } from './combat/attack.js';
import { evaluateOutcome } from './rules/outcome.js';
import { nextInt, shuffle, withRng } from './rng.js';
import { entityFromRef, handCardCost, playerOf } from './state.js';
import { endTurn, startTurn } from './turns/cycle.js';
import type {
  ActionResult,
  MatchAction,
  MatchEvent,
  MatchState,
  PlayerSide,
  PlayerState,
} from './types.js';
import { opponentOf } from './types.js';
import { validateAction } from './validation/action.js';

/** How many timeouts in a row cost a player the match. */
export const TIMEOUT_FORFEIT_LIMIT = 3;

export interface MatchPlayerSetup {
  readonly userId: string;
  readonly displayName: string;
  /** 30 card ids. Assumed already validated against the deck rules and ownership. */
  readonly deck: readonly number[];
}

export interface CreateMatchOptions {
  readonly matchId: string;
  /** Generated with a CSPRNG by the server, then used deterministically from here. */
  readonly seed: number;
  readonly players: readonly [MatchPlayerSetup, MatchPlayerSetup];
  /** Omit to let the seed decide, which is what ranked play does. */
  readonly firstPlayer?: PlayerSide;
}

function emptyStats(): PlayerState['stats'] {
  return {
    cardsPlayed: 0,
    creaturesPlayed: 0,
    spellsPlayed: 0,
    damageDealtToHero: 0,
    healingDone: 0,
    creaturesLost: 0,
    creaturesKilled: 0,
    attacksMade: 0,
  };
}

function createPlayer(side: PlayerSide, setup: MatchPlayerSetup): PlayerState {
  return {
    side,
    userId: setup.userId,
    displayName: setup.displayName,
    health: MATCH_RULES.startingHeroHealth,
    maxHealth: MATCH_RULES.maxHeroHealth,
    energy: 0,
    maxEnergy: 0,
    deck: [...setup.deck],
    hand: [],
    board: [],
    graveyard: [],
    fatigue: 0,
    mulliganDone: false,
    conceded: false,
    consecutiveTimeouts: 0,
    stats: emptyStats(),
  };
}

/**
 * Builds a fresh match and deals opening hands.
 *
 * Everything random here — who goes first, both shuffles — comes from `seed`,
 * so a match can be reconstructed exactly from its seed plus its action log.
 * That is the property the replay viewer and any dispute review depend on.
 */
export function createMatch(options: CreateMatchOptions): {
  state: MatchState;
  events: MatchEvent[];
} {
  const [setupA, setupB] = options.players;
  const state: MatchState = {
    matchId: options.matchId,
    seed: options.seed,
    rngValue: options.seed | 0,
    status: 'MULLIGAN',
    players: [createPlayer(0, setupA), createPlayer(1, setupB)],
    activePlayer: 0,
    turn: 0,
    nextInstanceId: 1,
    outcome: null,
    sequence: 0,
    cardSetVersion: CARD_SET_VERSION,
  };

  const firstPlayer: PlayerSide =
    options.firstPlayer ?? ((withRng(state, (rng) => nextInt(rng, 2)) === 0 ? 0 : 1) as PlayerSide);
  state.activePlayer = firstPlayer;

  for (const side of [0, 1] as const) {
    withRng(state, (rng) => shuffle(rng, state.players[side].deck));
  }

  const ctx = createContext(state, firstPlayer);
  ctx.events.push({ type: 'MATCH_STARTED', firstPlayer });

  // The player going second draws an extra card as compensation for tempo.
  for (const side of [0, 1] as const) {
    const count =
      side === firstPlayer
        ? MATCH_RULES.startingHandFirstPlayer
        : MATCH_RULES.startingHandSecondPlayer;
    for (let i = 0; i < count; i += 1) drawCard(ctx, side);
  }

  recomputeAuras(state);
  return { state, events: ctx.events };
}

/**
 * The single entry point for changing match state.
 *
 * Deep-clones first, so a rejected or partially-applied action can never leave
 * the caller's state corrupted — the server keeps the old object on failure and
 * swaps in the new one on success. `structuredClone` is used rather than a
 * hand-written copy because a missed field in a hand-written clone is a bug
 * that only shows up as a desync days later.
 */
export function applyAction(previous: MatchState, action: MatchAction): ActionResult {
  const error = validateAction(previous, action);
  if (error) return { ok: false, error };

  const state = structuredClone(previous) as MatchState;
  const ctx = createContext(state, action.side);

  switch (action.type) {
    case 'MULLIGAN':
      applyMulligan(ctx, action.side, action.replace);
      break;
    case 'PLAY_CARD':
      applyPlayCard(
        ctx,
        action.side,
        action.handInstanceId,
        action.target ?? null,
        action.boardIndex,
      );
      break;
    case 'ATTACK': {
      const attacker = entityFromRef(state, action.attackerInstanceId);
      if (attacker) resolveAttack(ctx, attacker, action.target);
      break;
    }
    case 'END_TURN':
      playerOf(state, action.side).consecutiveTimeouts = 0;
      passTurn(ctx, action.side);
      break;
    case 'TIMEOUT': {
      const player = playerOf(state, action.side);
      player.consecutiveTimeouts += 1;
      if (player.consecutiveTimeouts >= TIMEOUT_FORFEIT_LIMIT) {
        player.conceded = true;
      } else if (state.status === 'MULLIGAN') {
        applyMulligan(ctx, action.side, []);
      } else {
        passTurn(ctx, action.side);
      }
      break;
    }
    case 'CONCEDE':
      playerOf(state, action.side).conceded = true;
      break;
  }

  finalise(ctx, action.type);
  state.sequence = previous.sequence + 1;
  return { ok: true, state, events: ctx.events };
}

function passTurn(ctx: EffectContext, side: PlayerSide): void {
  endTurn(ctx, side);
  if (evaluateOutcome(ctx.state) === null) {
    startTurn(ctx, opponentOf(side));
  }
}

function applyMulligan(ctx: EffectContext, side: PlayerSide, replace: readonly string[]): void {
  const state = ctx.state;
  const player = playerOf(state, side);
  const replaced = returnToDeckAndShuffle(state, side, replace);
  for (let i = 0; i < replaced; i += 1) drawCard(ctx, side);
  player.mulliganDone = true;
  ctx.events.push({ type: 'MULLIGAN_RESOLVED', side, replaced });

  if (state.players[0].mulliganDone && state.players[1].mulliganDone) {
    state.status = 'ACTIVE';
    startTurn(ctx, state.activePlayer);
  }
}

/**
 * Plays a card from hand.
 *
 * Energy is spent before anything resolves, and the card leaves the hand before
 * its own battlecry runs — so a battlecry that draws cards cannot draw the card
 * that is currently being played.
 */
function applyPlayCard(
  ctx: EffectContext,
  side: PlayerSide,
  handInstanceId: string,
  target: string | null,
  boardIndex: number | undefined,
): void {
  const state = ctx.state;
  const player = playerOf(state, side);
  const index = player.hand.findIndex((c) => c.instanceId === handInstanceId);
  if (index < 0) return;
  const handCard = player.hand[index];
  if (!handCard) return;

  const card = getCard(handCard.cardId);
  const cost = handCardCost(handCard.cardId, handCard.costReduction);
  player.hand.splice(index, 1);
  player.energy -= cost;

  player.stats.cardsPlayed += 1;
  if (card.type === 'CREATURE') player.stats.creaturesPlayed += 1;
  if (card.type === 'SPELL') player.stats.spellsPlayed += 1;

  ctx.events.push({
    type: 'CARD_PLAYED',
    side,
    cardId: card.id,
    instanceId: handCard.instanceId,
    ...(target !== null ? { target } : {}),
  });
  ctx.events.push({
    type: 'ENERGY_CHANGED',
    side,
    energy: player.energy,
    maxEnergy: player.maxEnergy,
  });

  switch (card.type) {
    case 'CREATURE':
    case 'STRUCTURE': {
      const entity = summonEntity(ctx, card.id, side, boardIndex);
      if (entity) {
        for (const ability of card.abilities) {
          if (ability.trigger !== 'ON_PLAY') continue;
          resolveAbilityNow(ctx, ability, entity.instanceId, target, false);
        }
      }
      break;
    }
    case 'SPELL': {
      for (const ability of card.abilities) {
        if (ability.trigger !== 'ON_PLAY') continue;
        resolveAbilityNow(ctx, ability, null, target, true);
      }
      player.graveyard.push(card.id);
      break;
    }
    case 'EQUIPMENT': {
      const host = target === null ? undefined : entityFromRef(state, target);
      if (host) {
        host.attachments.push({ instanceId: handCard.instanceId, cardId: card.id });
        ctx.events.push({ type: 'EQUIPMENT_ATTACHED', targetId: host.instanceId, cardId: card.id });
        for (const ability of card.abilities) {
          if (ability.trigger !== 'ON_PLAY') continue;
          resolveAbilityNow(ctx, ability, host.instanceId, target, true);
        }
      } else {
        player.graveyard.push(card.id);
      }
      break;
    }
  }

  processDeaths(ctx);
  drainTriggers(ctx);
}

/** Recomputes auras, settles deaths and stamps the outcome if the match is over. */
function finalise(ctx: EffectContext, actionType: MatchAction['type']): void {
  const state = ctx.state;
  processDeaths(ctx);
  recomputeAuras(state);

  const outcome = evaluateOutcome(state);
  if (outcome === null) return;

  const reason =
    actionType === 'TIMEOUT' && outcome.reason === 'CONCEDE' ? 'TIMEOUT_FORFEIT' : outcome.reason;
  const final = { ...outcome, reason } as typeof outcome;
  state.status = 'ENDED';
  state.outcome = final;
  ctx.events.push({ type: 'MATCH_ENDED', outcome: final });
}
