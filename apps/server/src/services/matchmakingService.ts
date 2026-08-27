import { STARTER_DECKS } from '@aetherforge/cards';
import { expandDeck } from '@aetherforge/engine';
import type { QueueMode } from '@aetherforge/shared';

import { prisma } from '../db/client.js';
import { env } from '../env.js';
import { AppError } from '../lib/errors.js';
import { childLogger } from '../logger.js';
import { KEYS, redis } from '../redis.js';
import {
  createMatch,
  participantFor,
  type CreatedMatch,
  type MatchParticipant,
} from './matchService.js';
import { ratingOf } from './ratingService.js';
import { ensureBotUser } from './userService.js';

const log = childLogger({ component: 'matchmaking' });

/**
 * Matchmaking.
 *
 * Each queue is a Redis sorted set scored by rating, so finding the closest
 * opponent is a range query rather than a scan. A ticker pairs players whose
 * ratings sit inside a window that widens the longer they have waited: ±50 at
 * first, growing to ±400 over a minute. Tight enough that early matches are
 * fair, loose enough that a low-population ladder still finds games.
 *
 * Casual queues fall back to a practice bot after a configurable wait. That is
 * a real match against a real engine-driven opponent, recorded like any other
 * — it is simply flagged, excluded from rating, and pays a fraction of the
 * rewards. Ranked never falls back: a rank you got from a bot is not a rank.
 */

const INITIAL_WINDOW = 50;
const MAX_WINDOW = 400;
const WINDOW_GROWTH_PER_SECOND = 6;

export interface QueueEntry {
  readonly userId: string;
  readonly deckId: string;
  readonly mode: QueueMode;
  readonly rating: number;
  readonly queuedAt: number;
}

export function searchWindowFor(waitedMs: number): number {
  return Math.min(
    MAX_WINDOW,
    INITIAL_WINDOW + Math.floor(waitedMs / 1000) * WINDOW_GROWTH_PER_SECOND,
  );
}

export async function joinQueue(
  userId: string,
  mode: QueueMode,
  deckId: string,
): Promise<QueueEntry> {
  const inMatch = await redis().get(KEYS.userMatch(userId));
  if (inMatch) {
    throw AppError.conflict('ALREADY_IN_MATCH', 'Finish or concede your current match first');
  }
  const existing = await redis().get(KEYS.queueEntry(userId));
  if (existing) throw AppError.conflict('ALREADY_QUEUED', 'You are already in a queue');

  // Validate the deck *before* queueing, not when a match is found: discovering
  // an illegal deck at pairing time wastes the opponent's queue as well.
  await participantFor(userId, deckId);

  const rating = await ratingOf(userId);
  const entry: QueueEntry = { userId, deckId, mode, rating, queuedAt: Date.now() };

  await redis()
    .multi()
    .zadd(KEYS.queue(mode), rating, userId)
    .set(KEYS.queueEntry(userId), JSON.stringify(entry), 'EX', 3600)
    .exec();

  log.info({ userId, mode, rating }, 'joined queue');
  return entry;
}

export async function leaveQueue(userId: string): Promise<void> {
  const raw = await redis().get(KEYS.queueEntry(userId));
  if (!raw) return;
  const entry = JSON.parse(raw) as QueueEntry;
  await redis().multi().zrem(KEYS.queue(entry.mode), userId).del(KEYS.queueEntry(userId)).exec();
  log.info({ userId, mode: entry.mode }, 'left queue');
}

export async function queueEntryFor(userId: string): Promise<QueueEntry | null> {
  const raw = await redis().get(KEYS.queueEntry(userId));
  return raw ? (JSON.parse(raw) as QueueEntry) : null;
}

export async function queueSize(mode: QueueMode): Promise<number> {
  return redis().zcard(KEYS.queue(mode));
}

export interface Pairing {
  readonly match: CreatedMatch;
  readonly mode: QueueMode;
  readonly participants: readonly [MatchParticipant, MatchParticipant];
  readonly againstBot: boolean;
}

/**
 * One matchmaking pass. Returns every pairing it made.
 *
 * Entries are removed from the queue *before* the match is created, so a
 * failure to create (an opponent whose deck just became illegal) drops that
 * player from the queue rather than leaving a ghost that can be paired twice.
 */
export async function runMatchmakingTick(): Promise<Pairing[]> {
  const pairings: Pairing[] = [];
  for (const mode of ['RANKED', 'CASUAL'] as const) {
    pairings.push(...(await pairWithinMode(mode)));
  }
  pairings.push(...(await pairAgainstBots()));
  return pairings;
}

async function pairWithinMode(mode: QueueMode): Promise<Pairing[]> {
  const pairings: Pairing[] = [];
  const userIds = await redis().zrange(KEYS.queue(mode), 0, -1);
  if (userIds.length < 2) return pairings;

  const entries: QueueEntry[] = [];
  for (const userId of userIds) {
    const entry = await queueEntryFor(userId);
    if (entry) entries.push(entry);
    else await redis().zrem(KEYS.queue(mode), userId); // stale index row
  }
  entries.sort((a, b) => a.rating - b.rating);

  const paired = new Set<string>();
  const now = Date.now();

  for (let i = 0; i < entries.length; i += 1) {
    const a = entries[i];
    if (!a || paired.has(a.userId)) continue;

    for (let j = i + 1; j < entries.length; j += 1) {
      const b = entries[j];
      if (!b || paired.has(b.userId)) continue;

      // Each side must be willing to accept the other's rating, so the player
      // who has waited longer widens the window for the pair.
      const window = Math.max(searchWindowFor(now - a.queuedAt), searchWindowFor(now - b.queuedAt));
      if (Math.abs(a.rating - b.rating) > window) break; // sorted: nothing further is closer

      paired.add(a.userId);
      paired.add(b.userId);
      const pairing = await tryCreatePairing(a, b, mode);
      if (pairing) pairings.push(pairing);
      break;
    }
  }

  return pairings;
}

async function tryCreatePairing(
  a: QueueEntry,
  b: QueueEntry,
  mode: QueueMode,
): Promise<Pairing | null> {
  await Promise.all([leaveQueue(a.userId), leaveQueue(b.userId)]);
  try {
    const [participantA, participantB] = await Promise.all([
      participantFor(a.userId, a.deckId),
      participantFor(b.userId, b.deckId),
    ]);
    const match = await createMatch(participantA, participantB, mode);
    return { match, mode, participants: [participantA, participantB], againstBot: false };
  } catch (error) {
    log.warn({ err: error, a: a.userId, b: b.userId }, 'failed to create a pairing');
    return null;
  }
}

/**
 * Offers the practice bot to casual players who have waited long enough.
 *
 * The bot's deck is one of the five starter decks, chosen by rotating on the
 * queue position so a player who queues repeatedly does not face the same list
 * every time.
 */
async function pairAgainstBots(): Promise<Pairing[]> {
  const config = env();
  if (config.BOT_FALLBACK_SECONDS <= 0) return [];

  const pairings: Pairing[] = [];
  const userIds = await redis().zrange(KEYS.queue('CASUAL'), 0, -1);
  const now = Date.now();

  for (const [index, userId] of userIds.entries()) {
    const entry = await queueEntryFor(userId);
    if (!entry) continue;
    if (now - entry.queuedAt < config.BOT_FALLBACK_SECONDS * 1000) continue;

    await leaveQueue(userId);
    try {
      const human = await participantFor(userId, entry.deckId);
      const bot = await botParticipant(index);
      const match = await createMatch(human, bot, 'PRACTICE');
      pairings.push({ match, mode: 'CASUAL', participants: [human, bot], againstBot: true });
    } catch (error) {
      log.warn({ err: error, userId }, 'failed to create a practice match');
    }
  }

  return pairings;
}

export async function botParticipant(rotation = 0): Promise<MatchParticipant> {
  const botUserId = await ensureBotUser();
  const deck = STARTER_DECKS[rotation % STARTER_DECKS.length] ?? STARTER_DECKS[0];
  if (!deck) throw AppError.internal('No starter decks are configured');
  const user = await prisma().user.findUnique({
    where: { id: botUserId },
    select: { displayName: true },
  });
  return {
    userId: botUserId,
    displayName: user?.displayName ?? 'Forge Sentinel',
    deckId: null,
    cardIds: expandDeck([...deck.cards]),
    rating: 1000,
    isBot: true,
  };
}

/** Creates a practice match immediately, bypassing the queue. */
export async function startPracticeMatch(userId: string, deckId: string): Promise<Pairing> {
  const inMatch = await redis().get(KEYS.userMatch(userId));
  if (inMatch)
    throw AppError.conflict('ALREADY_IN_MATCH', 'Finish or concede your current match first');

  await leaveQueue(userId);
  const human = await participantFor(userId, deckId);
  const bot = await botParticipant(Math.floor(Date.now() / 60_000));
  const match = await createMatch(human, bot, 'PRACTICE');
  return { match, mode: 'CASUAL', participants: [human, bot], againstBot: true };
}
