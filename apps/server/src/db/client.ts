import { PrismaPg } from '@prisma/adapter-pg';

import { PrismaClient } from '../generated/prisma/client.js';

import { env } from '../env.js';

/**
 * The Prisma client.
 *
 * Prisma 7 takes its connection through a driver adapter rather than a URL in
 * the schema, which is why the URL is read here from the validated environment
 * — there is exactly one path a connection string can travel.
 *
 * A single instance is shared process-wide. Creating clients per request
 * exhausts the connection pool under any real load.
 *
 * The client is generated into `src/generated/prisma` rather than the default
 * `node_modules/.prisma`, because pnpm's strict module layout leaves the
 * default location unable to resolve its own runtime.
 */
let cached: PrismaClient | null = null;

export function prisma(): PrismaClient {
  if (cached) return cached;
  const config = env();
  const adapter = new PrismaPg({ connectionString: config.DATABASE_URL });
  cached = new PrismaClient({
    adapter,
    log: config.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });
  return cached;
}

export async function disconnectPrisma(): Promise<void> {
  if (!cached) return;
  await cached.$disconnect();
  cached = null;
}

/** Test-only: swaps in a client pointed at a different database. */
export function setPrismaForTesting(client: PrismaClient | null): void {
  cached = client;
}
