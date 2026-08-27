import { validateCardSet } from '@aetherforge/cards';

import { buildApp } from './app.js';
import { disconnectPrisma, prisma } from './db/client.js';
import { env } from './env.js';
import { ChainIndexer } from './indexer/indexer.js';
import { logger } from './logger.js';
import { disconnectRedis, redis } from './redis.js';
import { MatchGateway } from './ws/gateway.js';

/**
 * Boot sequence.
 *
 * Every dependency is checked *before* the port opens. A server that accepts
 * connections and then fails on the first database query looks healthy to a
 * load balancer while being completely broken.
 */
async function main(): Promise<void> {
  const config = env();
  const log = logger();

  // The card set is validated at boot. If the data and the engine disagree, it
  // is better to refuse to start than to serve matches that resolve wrongly.
  const issues = validateCardSet().filter((issue) => issue.severity === 'error');
  if (issues.length > 0) {
    for (const issue of issues) log.fatal({ issue }, 'card set validation failed');
    throw new Error(`Card set has ${issues.length} error(s); refusing to start`);
  }

  await prisma().$queryRaw`SELECT 1`;
  await redis().ping();
  log.info('database and cache reachable');

  const app = await buildApp();
  const indexer = new ChainIndexer();

  await app.listen({ host: config.HOST, port: config.PORT });
  const gateway = new MatchGateway(app.server);
  log.info({ port: config.PORT, host: config.HOST }, 'http and websocket listening');

  // The indexer must never take the API down with it: an unreachable RPC is a
  // degraded service, not a dead one.
  indexer.start().catch((error: unknown) => {
    log.error({ err: error }, 'indexer failed to start; the API will run without on-chain data');
  });

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info({ signal }, 'shutting down');
    const timeout = setTimeout(() => {
      log.error('graceful shutdown timed out; forcing exit');
      process.exit(1);
    }, 10_000);
    timeout.unref();

    await indexer.stop();
    await gateway.close();
    await app.close();
    await disconnectPrisma();
    await disconnectRedis();
    clearTimeout(timeout);
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('unhandledRejection', (reason) => {
    log.error({ err: reason }, 'unhandled promise rejection');
  });
  process.on('uncaughtException', (error) => {
    log.fatal({ err: error }, 'uncaught exception; exiting');
    process.exit(1);
  });
}

main().catch((error: unknown) => {
  // The logger may itself be the thing that failed to configure, so this last
  // resort writes directly to stderr.
  process.stderr.write(`Fatal startup error: ${String(error)}\n`);
  if (error instanceof Error && error.stack) process.stderr.write(`${error.stack}\n`);
  process.exit(1);
});
