import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import Fastify from 'fastify';
import { ZodError } from 'zod';

import { corsOrigins, env } from './env.js';
import { AppError, isAppError } from './lib/errors.js';
import { logger } from './logger.js';
import { authRoutes } from './routes/auth.js';
import { cardRoutes } from './routes/cards.js';
import { deckRoutes } from './routes/decks.js';
import { leaderboardRoutes } from './routes/leaderboard.js';
import { marketplaceRoutes } from './routes/marketplace.js';
import { matchmakingRoutes } from './routes/matchmaking.js';
import { profileRoutes } from './routes/profile.js';
import { progressionRoutes } from './routes/progression.js';
import { starterRoutes } from './routes/starter.js';

export interface BuildOptions {
  /** Disables the rate limiter, which otherwise makes the test suite flaky. */
  readonly disableRateLimit?: boolean;
}

/**
 * The return type is inferred rather than annotated as `FastifyInstance`:
 * passing a concrete pino instance specialises Fastify's logger generic, and a
 * widened annotation makes every route registration a type error.
 */
export async function buildApp(options: BuildOptions = {}) {
  const config = env();
  const app = Fastify({
    loggerInstance: logger(),
    trustProxy: true,
    bodyLimit: 256 * 1024,
    // A request id per request, so a client-reported error can be found in the
    // logs without guessing.
    genReqId: () => crypto.randomUUID(),
  });

  await app.register(helmet, {
    // The API serves JSON to a separate origin; a CSP here would only ever
    // constrain error pages, and the client sets its own.
    contentSecurityPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  });

  await app.register(cors, {
    origin: corsOrigins(config.CORS_ORIGINS),
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  if (!options.disableRateLimit) {
    await app.register(rateLimit, {
      max: config.RATE_LIMIT_MAX,
      timeWindow: config.RATE_LIMIT_WINDOW,
      // Rate limit by authenticated user where possible, so several players
      // behind one NAT do not throttle each other.
      keyGenerator: (request) => request.auth?.sub ?? request.ip,
    });
  }

  /**
   * One error hook.
   *
   * `AppError` and `ZodError` become structured 4xx responses. Anything else is
   * a bug: it is logged with its stack and answered with a bare 500, because an
   * unexpected error's message is as likely to contain a connection string as
   * anything a user can act on.
   */
  app.setErrorHandler((error, request, reply) => {
    if (error instanceof ZodError) {
      void reply.code(400).send({
        error: {
          code: 'VALIDATION_FAILED',
          message: 'Request failed validation',
          details: error.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        },
        requestId: request.id,
      });
      return;
    }

    if (isAppError(error)) {
      void reply.code(error.statusCode).send({
        error: { code: error.code, message: error.message, details: error.details },
        requestId: request.id,
      });
      return;
    }

    // Fastify's own errors (body too large, unsupported media type, and the
    // rate limiter's 429) already carry a usable status and code.
    const fastifyError = error as { statusCode?: number; code?: string; message?: string };
    if (typeof fastifyError.statusCode === 'number' && fastifyError.statusCode < 500) {
      void reply.code(fastifyError.statusCode).send({
        error: {
          code: fastifyError.code ?? 'BAD_REQUEST',
          message: fastifyError.message ?? 'Bad request',
        },
        requestId: request.id,
      });
      return;
    }

    request.log.error({ err: error }, 'unhandled error');
    void reply.code(500).send({
      error: { code: 'INTERNAL', message: 'Something went wrong' },
      requestId: request.id,
    });
  });

  app.setNotFoundHandler((request, reply) => {
    void reply.code(404).send({
      error: { code: 'NOT_FOUND', message: `No route for ${request.method} ${request.url}` },
      requestId: request.id,
    });
  });

  app.get('/health', async () => ({
    status: 'ok',
    service: 'aetherforge-server',
    chainId: config.CHAIN_ID,
    time: new Date().toISOString(),
  }));

  app.get('/api/config', async () => ({
    chainId: config.CHAIN_ID,
    contracts: {
      cardCollection: config.CARD_COLLECTION_ADDRESS,
      marketplace: config.MARKETPLACE_ADDRESS,
      rewardDistributor: config.REWARD_DISTRIBUTOR_ADDRESS,
    },
    turnTimerSeconds: config.TURN_TIMER_SECONDS,
    botFallbackSeconds: config.BOT_FALLBACK_SECONDS,
  }));

  await app.register(authRoutes);
  await app.register(cardRoutes);
  await app.register(deckRoutes);
  await app.register(starterRoutes);
  await app.register(profileRoutes);
  await app.register(leaderboardRoutes);
  await app.register(marketplaceRoutes);
  await app.register(matchmakingRoutes);
  await app.register(progressionRoutes);

  return app;
}

export type App = Awaited<ReturnType<typeof buildApp>>;

export { AppError };
