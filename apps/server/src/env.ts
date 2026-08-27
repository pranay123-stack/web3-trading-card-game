import { readFileSync } from 'node:fs';
import { z } from 'zod';

/**
 * Environment validation.
 *
 * The process refuses to start if anything required is missing or malformed.
 * A server that boots with a broken config and fails later, under load, in a
 * way that looks like a bug, is worse than one that never boots.
 *
 * Nothing here has a default that would be dangerous in production: secrets
 * have no defaults at all, and the few defaults that exist are local-development
 * conveniences that a real deployment overrides.
 */

/** Loads `.env` if present. Deliberately does not overwrite real environment variables. */
function loadDotEnv(path = '.env'): void {
  let contents: string;
  try {
    contents = readFileSync(path, 'utf8');
  } catch {
    return;
  }
  for (const line of contents.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 0) continue;
    const key = trimmed.slice(0, eq).trim();
    if (process.env[key] !== undefined) continue;
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

const hexAddress = z.string().regex(/^0x[a-fA-F0-9]{40}$/, 'must be a 20-byte hex address');
const hexPrivateKey = z.string().regex(/^0x[a-fA-F0-9]{64}$/, 'must be a 32-byte hex private key');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4200),
  /** Comma-separated list of allowed browser origins. */
  CORS_ORIGINS: z.string().default('http://localhost:3200'),
  /** Where the client is served from. Used in the SIWE message. */
  PUBLIC_APP_URL: z.string().url().default('http://localhost:3200'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),

  /**
   * Signs access tokens. Must be at least 32 characters and must differ
   * between environments — a shared secret means a token minted on a staging
   * box is valid in production.
   */
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(86_400).default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),

  CHAIN_ID: z.coerce.number().int().positive().default(31337),
  RPC_URL: z.string().url().default('http://127.0.0.1:8545'),
  CARD_COLLECTION_ADDRESS: hexAddress,
  MARKETPLACE_ADDRESS: hexAddress,
  REWARD_DISTRIBUTOR_ADDRESS: hexAddress,

  /**
   * Signs starter-pack vouchers. This key never holds funds and never sends a
   * transaction; the worst an attacker who steals it can do is mint starter
   * packs, which is why it is separate from any deployer key.
   */
  VOUCHER_SIGNER_PRIVATE_KEY: hexPrivateKey,
  VOUCHER_TTL_MINUTES: z.coerce.number().int().min(5).max(10_080).default(1440),

  INDEXER_ENABLED: z
    .string()
    .default('true')
    .transform((value) => value !== 'false'),
  INDEXER_START_BLOCK: z.coerce.number().int().min(0).default(0),
  INDEXER_POLL_MS: z.coerce.number().int().min(500).max(120_000).default(4_000),
  INDEXER_BLOCK_RANGE: z.coerce.number().int().min(1).max(10_000).default(2_000),
  /** Blocks to stay behind the head, so a short reorg never lands in the index. */
  INDEXER_CONFIRMATIONS: z.coerce.number().int().min(0).max(64).default(2),

  /** Seconds a player has to act before the server ends their turn for them. */
  TURN_TIMER_SECONDS: z.coerce.number().int().min(15).max(300).default(75),
  /** How long a casual queue waits for a human before offering the practice bot. */
  BOT_FALLBACK_SECONDS: z.coerce.number().int().min(0).max(600).default(20),
  MATCHMAKER_TICK_MS: z.coerce.number().int().min(200).max(10_000).default(1_000),

  RATE_LIMIT_MAX: z.coerce.number().int().min(10).max(10_000).default(300),
  RATE_LIMIT_WINDOW: z.string().default('1 minute'),
  /** Messages per second a single socket may send before it is disconnected. */
  WS_MESSAGE_RATE: z.coerce.number().int().min(1).max(200).default(25),
});

export type Env = z.infer<typeof schema>;

let cached: Env | null = null;

export function loadEnv(overrides: Record<string, string | undefined> = {}): Env {
  loadDotEnv();
  const parsed = schema.safeParse({ ...process.env, ...overrides });
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  ${issue.path.join('.') || '(root)'}: ${issue.message}`)
      .join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  if (parsed.data.NODE_ENV === 'production') {
    assertProductionSafety(parsed.data);
  }
  return applyChainDefaults(parsed.data);
}

/** Chains that never reorg and only mine when a transaction arrives. */
const LOCAL_CHAIN_IDS = new Set([31337, 1337]);

/**
 * A local dev chain has no reorgs, and anvil only mines on demand — so waiting
 * for confirmations there leaves the most recent blocks *permanently*
 * unindexed, and a card you just minted never appears. Default to zero
 * confirmations locally, while still honouring an explicit setting.
 */
function applyChainDefaults(config: Env): Env {
  if (LOCAL_CHAIN_IDS.has(config.CHAIN_ID) && process.env.INDEXER_CONFIRMATIONS === undefined) {
    return { ...config, INDEXER_CONFIRMATIONS: 0 };
  }
  return config;
}

/**
 * Extra checks that only matter once real users exist. Kept separate so local
 * development is not obstructed by them.
 */
function assertProductionSafety(env: Env): void {
  const problems: string[] = [];
  if (env.JWT_SECRET.includes('change-me') || env.JWT_SECRET.includes('development')) {
    problems.push('JWT_SECRET still looks like the example value');
  }
  if (env.CORS_ORIGINS.split(',').some((origin) => origin.trim() === '*')) {
    problems.push('CORS_ORIGINS must not be "*" in production');
  }
  if (env.RPC_URL.startsWith('http://') && !env.RPC_URL.includes('127.0.0.1')) {
    problems.push('RPC_URL must use https in production');
  }
  if (problems.length > 0) {
    throw new Error(
      `Unsafe production configuration:\n${problems.map((p) => `  ${p}`).join('\n')}`,
    );
  }
}

export function env(): Env {
  cached ??= loadEnv();
  return cached;
}

/** Test-only: replaces the cached environment. */
export function setEnvForTesting(value: Env | null): void {
  cached = value;
}

export function corsOrigins(value: string): string[] {
  return value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}
