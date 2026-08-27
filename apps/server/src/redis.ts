import { Redis } from 'ioredis';

import { env } from './env.js';
import { logger } from './logger.js';

/**
 * Redis holds only ephemeral state: SIWE nonces, WebSocket tickets, matchmaking
 * queues and live match state. Nothing here is a system of record — losing the
 * whole instance costs in-flight queues and live matches, not player data.
 */
let cached: Redis | null = null;
let subscriberCache: Redis | null = null;

function create(role: string): Redis {
  const client = new Redis(env().REDIS_URL, {
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
    lazyConnect: false,
    retryStrategy: (times) => Math.min(times * 200, 5_000),
  });
  client.on('error', (error) => {
    logger().error({ err: error, role }, 'redis error');
  });
  return client;
}

export function redis(): Redis {
  cached ??= create('primary');
  return cached;
}

/** A second connection, because a subscribed client cannot run normal commands. */
export function redisSubscriber(): Redis {
  subscriberCache ??= create('subscriber');
  return subscriberCache;
}

export async function disconnectRedis(): Promise<void> {
  await Promise.allSettled([cached?.quit(), subscriberCache?.quit()]);
  cached = null;
  subscriberCache = null;
}

export const KEYS = {
  siweNonce: (nonce: string) => `siwe:nonce:${nonce}`,
  wsTicket: (ticket: string) => `ws:ticket:${ticket}`,
  queue: (mode: string) => `mm:queue:${mode}`,
  queueEntry: (userId: string) => `mm:entry:${userId}`,
  matchState: (matchId: string) => `match:state:${matchId}`,
  matchLock: (matchId: string) => `match:lock:${matchId}`,
  userMatch: (userId: string) => `user:match:${userId}`,
  wsRate: (connectionId: string) => `ws:rate:${connectionId}`,
} as const;

/**
 * Reads and deletes a key atomically.
 *
 * Used for single-use secrets — SIWE nonces and WebSocket tickets. A separate
 * GET then DEL leaves a window in which two concurrent requests both see the
 * value and both succeed, which is exactly the replay the nonce exists to
 * prevent.
 */
const CONSUME_SCRIPT = `
local value = redis.call('GET', KEYS[1])
if value then redis.call('DEL', KEYS[1]) end
return value
`;

export async function consumeKey(key: string): Promise<string | null> {
  const result = await redis().eval(CONSUME_SCRIPT, 1, key);
  return typeof result === 'string' ? result : null;
}
