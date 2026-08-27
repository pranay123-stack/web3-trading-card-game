import { queueModeSchema } from '@aetherforge/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';

import { KEYS, redis } from '../redis.js';
import { AppError } from '../lib/errors.js';
import {
  joinQueue,
  leaveQueue,
  queueEntryFor,
  queueSize,
  searchWindowFor,
  startPracticeMatch,
} from '../services/matchmakingService.js';
import { loadState, sideOf, viewFor } from '../services/matchService.js';
import { requireAuth, userIdOf } from './context.js';

const queueBodySchema = z.object({
  mode: queueModeSchema,
  deckId: z.string().min(1).max(64),
});

/**
 * REST matchmaking, so a client can queue without a socket open — and so the
 * flow is testable without a WebSocket. The gateway sends the live updates and
 * the `MATCH_FOUND` push; these endpoints are the same operations by another
 * door.
 */
export async function matchmakingRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireAuth);

  app.post('/api/matchmaking/queue', async (request) => {
    const { mode, deckId } = queueBodySchema.parse(request.body);
    const entry = await joinQueue(userIdOf(request), mode, deckId);
    return { queued: true, mode: entry.mode, queuedAt: entry.queuedAt };
  });

  app.delete('/api/matchmaking/queue', async (request) => {
    await leaveQueue(userIdOf(request));
    return { queued: false };
  });

  app.get('/api/matchmaking/status', async (request) => {
    const userId = userIdOf(request);
    const [entry, matchId] = await Promise.all([
      queueEntryFor(userId),
      redis().get(KEYS.userMatch(userId)),
    ]);
    if (matchId) {
      return { state: 'IN_MATCH' as const, matchId };
    }
    if (!entry) return { state: 'IDLE' as const };
    const waitingMs = Date.now() - entry.queuedAt;
    return {
      state: 'QUEUED' as const,
      mode: entry.mode,
      waitingMs,
      searchWindow: searchWindowFor(waitingMs),
      playersInQueue: await queueSize(entry.mode),
    };
  });

  /** Starts a practice match immediately, without waiting out the queue. */
  app.post('/api/matchmaking/practice', async (request) => {
    const { deckId } = z.object({ deckId: z.string().min(1).max(64) }).parse(request.body);
    const pairing = await startPracticeMatch(userIdOf(request), deckId);
    return { matchId: pairing.match.matchId };
  });

  app.get('/api/matches/:id/state', async (request) => {
    const { id } = request.params as { id: string };
    const userId = userIdOf(request);
    const state = await loadState(id);
    if (!state) throw AppError.notFound('Match');
    const side = sideOf(state, userId);
    if (side === null) throw AppError.forbidden('You are not in that match');
    return { view: viewFor(state, side) };
  });
}
