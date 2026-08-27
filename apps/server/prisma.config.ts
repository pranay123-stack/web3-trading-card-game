import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';

/**
 * Prisma 7 configuration.
 *
 * The connection URL lives here (for migrations and introspection) and in the
 * driver adapter the client is constructed with (for runtime) — never in
 * `schema.prisma`, which is committed. Both read the same environment variable,
 * so there is one place a URL can come from.
 */
export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx src/db/seed.ts',
  },
  datasource: {
    url: env('DATABASE_URL'),
  },
});
