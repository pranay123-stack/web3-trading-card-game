import { readFileSync } from 'node:fs';

/**
 * Loads `.env.test` *before* any module reads the environment.
 *
 * Registered as a vitest `setupFile`, so it runs ahead of every import in the
 * test files — which matters because `env.ts` caches its parsed configuration
 * on first use.
 *
 * These are defaults, not overrides. A fresh checkout with nothing exported
 * gets the docker-compose ports in `.env.test`; CI, which runs Postgres and
 * Redis as services on different ports, exports its own and those win.
 */
for (const line of readFileSync(new URL('../.env.test', import.meta.url), 'utf8').split('\n')) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith('#')) continue;
  const eq = trimmed.indexOf('=');
  if (eq < 0) continue;
  const key = trimmed.slice(0, eq).trim();
  let value = trimmed.slice(eq + 1).trim();
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    value = value.slice(1, -1);
  }
  if (process.env[key] === undefined) process.env[key] = value;
}
