import { CARD_SET_VERSION } from '@aetherforge/cards';
import {
  applyAction,
  chooseAction,
  createMatch as createEngineMatch,
  toMatchView,
  type MatchAction,
  type MatchEvent,
  type MatchState,
  type PlayerSide,
} from '@aetherforge/engine';
import type { MatchRewardSummary } from '@aetherforge/shared';

import { prisma } from '../db/client.js';
import { env } from '../env.js';
import { AppError } from '../lib/errors.js';
import { secureMatchSeed } from '../lib/ids.js';
import { KeyedMutex } from '../lib/mutex.js';
import { childLogger } from '../logger.js';
import { KEYS, redis } from '../redis.js';
import { recordRejection } from './antiCheat.js';
import { resolveDeckForMatch } from './deckService.js';
import { awardMatchProgression } from './progressionService.js';
import {
  activeSeasonId,
  applyRankedResult,
  applyUnrankedResult,
  ratingOf,
} from './ratingService.js';
import type { MatchMode } from '../generated/prisma/client.js';

const log = childLogger({ component: 'match' });
const mutex = new KeyedMutex();

/** Live match state lives in Redis with a generous TTL, not forever. */
const MATCH_TTL_SECONDS = 60 * 60 * 3;

export interface MatchParticipant {
  readonly userId: string;
  readonly displayName: string;
  readonly deckId: string | null;
  readonly cardIds: readonly number[];
  readonly rating: number;
  readonly isBot: boolean;
}

export interface CreatedMatch {
  readonly matchId: string;
  readonly state: MatchState;
  readonly events: readonly MatchEvent[];
  readonly sides: Readonly<Record<string, PlayerSide>>;
}

/**
 * Creates a match: engine state in Redis, durable rows in Postgres.
 *
 * The seed comes from `crypto.randomInt`, not from the engine's own PRNG — the
 * engine is deterministic *given* a seed, which is only a security property if
 * the seed itself is unpredictable.
 */
export async function createMatch(
  a: MatchParticipant,
  b: MatchParticipant,
  mode: MatchMode,
): Promise<CreatedMatch> {
  const seed = secureMatchSeed();
  const seasonId = mode === 'RANKED' ? await activeSeasonId() : null;

  const record = await prisma().match.create({
    data: {
      mode,
      status: 'ACTIVE',
      seed: BigInt(seed),
      cardSetVersion: CARD_SET_VERSION,
      seasonId,
      players: {
        create: [
          { userId: a.userId, deckId: a.deckId, side: 0, ratingBefore: a.rating },
          { userId: b.userId, deckId: b.deckId, side: 1, ratingBefore: b.rating },
        ],
      },
    },
    select: { id: true },
  });

  const { state, events } = createEngineMatch({
    matchId: record.id,
    seed,
    players: [
      { userId: a.userId, displayName: a.displayName, deck: a.cardIds },
      { userId: b.userId, displayName: b.displayName, deck: b.cardIds },
    ],
  });

  await saveState(state);
  await Promise.all([
    redis().set(KEYS.userMatch(a.userId), record.id, 'EX', MATCH_TTL_SECONDS),
    redis().set(KEYS.userMatch(b.userId), record.id, 'EX', MATCH_TTL_SECONDS),
  ]);

  log.info({ matchId: record.id, mode, a: a.userId, b: b.userId }, 'match created');
  return {
    matchId: record.id,
    state,
    events,
    sides: { [a.userId]: 0, [b.userId]: 1 },
  };
}

export async function loadState(matchId: string): Promise<MatchState | null> {
  const raw = await redis().get(KEYS.matchState(matchId));
  if (!raw) return null;
  return JSON.parse(raw) as MatchState;
}

async function saveState(state: MatchState): Promise<void> {
  await redis().set(KEYS.matchState(state.matchId), JSON.stringify(state), 'EX', MATCH_TTL_SECONDS);
}

export function sideOf(state: MatchState, userId: string): PlayerSide | null {
  if (state.players[0].userId === userId) return 0;
  if (state.players[1].userId === userId) return 1;
  return null;
}

export interface ApplyResult {
  readonly state: MatchState;
  readonly events: readonly MatchEvent[];
  readonly finished: boolean;
}

/**
 * Applies one action, with every check the server owes the other player.
 *
 * Ordering is deliberate: identity first (are you in this match), then sequence
 * (is this the next action, not a replay), then the engine's own legality
 * check. Anything rejected is recorded for anti-cheat and changes no state.
 */
export async function applyPlayerAction(
  matchId: string,
  userId: string,
  sequence: number,
  action: Omit<MatchAction, 'side'>,
): Promise<ApplyResult> {
  return mutex.run(matchId, async () => {
    const state = await loadState(matchId);
    if (!state) throw AppError.notFound('Match');

    const side = sideOf(state, userId);
    if (side === null) {
      await recordRejection('FORGED_SIDE', { userId, matchId, detail: { action: action.type } });
      throw AppError.forbidden('You are not in this match');
    }

    if (sequence !== state.sequence) {
      await recordRejection('SEQUENCE_MISMATCH', {
        userId,
        matchId,
        detail: { expected: state.sequence, received: sequence, action: action.type },
      });
      throw AppError.conflict(
        'SEQUENCE_MISMATCH',
        `Out of step with the server (expected action ${state.sequence}, got ${sequence})`,
      );
    }

    // The side is stamped from the session, never taken from the payload.
    const full = { ...action, side } as MatchAction;
    const result = applyAction(state, full);
    if (!result.ok) {
      await recordRejection(result.error.code, {
        userId,
        matchId,
        detail: { action: action.type, message: result.error.message },
      });
      throw AppError.badRequest(result.error.code, result.error.message);
    }

    await persistAction(matchId, state.sequence, side, full);
    await saveState(result.state);

    const finished = result.state.status === 'ENDED';
    if (finished) await finaliseMatch(result.state);

    return { state: result.state, events: result.events, finished };
  });
}

/** Server-issued turn timeout. Bypasses the sequence check because no client sent it. */
export async function applyTimeout(matchId: string, side: PlayerSide): Promise<ApplyResult | null> {
  return mutex.run(matchId, async () => {
    const state = await loadState(matchId);
    if (!state || state.status === 'ENDED') return null;
    if (state.status === 'ACTIVE' && state.activePlayer !== side) return null;

    const result = applyAction(state, { type: 'TIMEOUT', side });
    if (!result.ok) return null;

    await persistAction(matchId, state.sequence, side, { type: 'TIMEOUT', side });
    await saveState(result.state);
    const finished = result.state.status === 'ENDED';
    if (finished) await finaliseMatch(result.state);
    return { state: result.state, events: result.events, finished };
  });
}

/**
 * Runs the practice bot until it is no longer to act.
 *
 * The bot goes through the exact same `applyAction` a human's move does, so it
 * cannot make an illegal move even in principle — and its actions land in the
 * same append-only log, so a practice match replays like any other.
 */
export async function runBotTurn(matchId: string, botUserId: string): Promise<ApplyResult[]> {
  const results: ApplyResult[] = [];

  for (let step = 0; step < 60; step += 1) {
    const applied = await mutex.run(matchId, async () => {
      const state = await loadState(matchId);
      if (!state || state.status === 'ENDED') return null;

      const side = sideOf(state, botUserId);
      if (side === null) return null;

      const toAct =
        state.status === 'MULLIGAN'
          ? state.players[side].mulliganDone
            ? null
            : side
          : state.activePlayer;
      if (toAct !== side) return null;

      const action = chooseAction(state, side, { randomness: 0.15 });
      const result = applyAction(state, action);
      if (!result.ok) {
        log.error({ matchId, code: result.error.code }, 'bot proposed an illegal action');
        return null;
      }

      await persistAction(matchId, state.sequence, side, action);
      await saveState(result.state);
      const finished = result.state.status === 'ENDED';
      if (finished) await finaliseMatch(result.state);
      return { state: result.state, events: result.events, finished } satisfies ApplyResult;
    });

    if (!applied) break;
    results.push(applied);
    if (applied.finished) break;
  }

  return results;
}

async function persistAction(
  matchId: string,
  sequence: number,
  side: PlayerSide,
  action: MatchAction,
): Promise<void> {
  const { type, ...payload } = action;
  await prisma().matchAction.create({
    data: { matchId, sequence, side, type, payload: payload as object },
  });
}

export function viewFor(state: MatchState, side: PlayerSide): unknown {
  return toMatchView(state, side);
}

// ---------------------------------------------------------------------------
// Completion
// ---------------------------------------------------------------------------

const rewardCache = new Map<string, Record<string, MatchRewardSummary>>();

export function rewardsFor(matchId: string, userId: string): MatchRewardSummary | null {
  return rewardCache.get(matchId)?.[userId] ?? null;
}

/**
 * Writes the result: ratings, XP, quests, achievements and the match row.
 *
 * All of it in one transaction — a player whose rating moved but whose match
 * record says the game is still running is a support ticket that cannot be
 * answered.
 */
export async function finaliseMatch(state: MatchState): Promise<void> {
  const outcome = state.outcome;
  if (!outcome) return;

  const existing = await prisma().match.findUnique({
    where: { id: state.matchId },
    select: { status: true, mode: true, seasonId: true },
  });
  if (!existing || existing.status === 'COMPLETED') return;

  const rewards: Record<string, MatchRewardSummary> = {};

  await prisma().$transaction(async (tx) => {
    const players = await tx.matchPlayer.findMany({
      where: { matchId: state.matchId },
      include: { user: { select: { isBot: true } } },
    });

    for (const player of players) {
      const side = player.side as PlayerSide;
      const opponentSide = side === 0 ? 1 : 0;
      const opponent = players.find((entry) => entry.side === opponentSide);
      const stats = state.players[side].stats;

      const result = outcome.winner === null ? 'DRAW' : outcome.winner === side ? 'WIN' : 'LOSS';

      const ranked =
        existing.mode === 'RANKED' && !player.user.isBot && !(opponent?.user.isBot ?? false);
      const ratingUpdate = ranked
        ? await applyRankedResult(
            tx,
            player.userId,
            opponent?.ratingBefore ?? player.ratingBefore,
            result,
            existing.seasonId,
          )
        : null;
      if (!ranked) await applyUnrankedResult(tx, player.userId, result);

      const progression = player.user.isBot
        ? null
        : await awardMatchProgression(tx, player.userId, {
            result,
            isRanked: ranked,
            againstBot: opponent?.user.isBot ?? false,
            damageDealtToHero: stats.damageDealtToHero,
            creaturesKilled: stats.creaturesKilled,
            cardsPlayed: stats.cardsPlayed,
            creaturesLost: stats.creaturesLost,
            turns: state.turn,
          });

      await tx.matchPlayer.update({
        where: { id: player.id },
        data: {
          result,
          ratingAfter: ratingUpdate?.after ?? player.ratingBefore,
          ratingDelta: ratingUpdate?.delta ?? 0,
          xpGained: progression?.xpGained ?? 0,
          shardsGained: progression?.shardsGained ?? 0,
          damageDealt: stats.damageDealtToHero,
          cardsPlayed: stats.cardsPlayed,
          creaturesKilled: stats.creaturesKilled,
          creaturesLost: stats.creaturesLost,
        },
      });

      if (progression) {
        rewards[player.userId] = {
          xpGained: progression.xpGained,
          shardsGained: progression.shardsGained,
          ratingBefore: player.ratingBefore,
          ratingAfter: ratingUpdate?.after ?? player.ratingBefore,
          ratingDelta: ratingUpdate?.delta ?? 0,
          levelBefore: progression.levelBefore,
          levelAfter: progression.levelAfter,
          questsCompleted: progression.questsCompleted,
          achievementsUnlocked: progression.achievementsUnlocked,
        };
      }
    }

    await tx.match.update({
      where: { id: state.matchId },
      data: {
        status: 'COMPLETED',
        turns: state.turn,
        winnerSide: outcome.winner,
        endReason: outcome.reason,
        endedAt: new Date(),
      },
    });
  });

  rewardCache.set(state.matchId, rewards);
  // Rewards are only needed until both clients have been told; drop them so a
  // long-running process does not accumulate every match it ever hosted.
  setTimeout(() => rewardCache.delete(state.matchId), 120_000).unref();

  await Promise.all([
    redis().del(KEYS.userMatch(state.players[0].userId)),
    redis().del(KEYS.userMatch(state.players[1].userId)),
  ]);

  log.info(
    { matchId: state.matchId, winner: outcome.winner, reason: outcome.reason, turns: state.turn },
    'match completed',
  );
}

/** Builds the participant record for a human player, re-validating their deck. */
export async function participantFor(userId: string, deckId: string): Promise<MatchParticipant> {
  const [user, deck, rating] = await Promise.all([
    prisma().user.findUnique({ where: { id: userId }, select: { displayName: true, isBot: true } }),
    resolveDeckForMatch(userId, deckId),
    ratingOf(userId),
  ]);
  if (!user) throw AppError.notFound('User');
  return {
    userId,
    displayName: user.displayName,
    deckId: deck.deckId,
    cardIds: deck.cardIds,
    rating,
    isBot: user.isBot,
  };
}

export function turnTimerSeconds(): number {
  return env().TURN_TIMER_SECONDS;
}
