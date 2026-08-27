import { pino, type Logger } from 'pino';

import { env } from './env.js';

/**
 * Structured logging.
 *
 * Redaction is configured centrally rather than left to call sites: a signature,
 * a token or an authorization header must never reach a log line, and relying on
 * every future call site to remember that is how it eventually does.
 */
const REDACTED_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'signature',
  'token',
  'accessToken',
  'refreshToken',
  'ticket',
  '*.signature',
  '*.privateKey',
  'privateKey',
];

let cached: Logger | null = null;

export function logger(): Logger {
  if (cached) return cached;
  const config = env();
  cached = pino({
    level: config.LOG_LEVEL,
    redact: { paths: REDACTED_PATHS, censor: '[redacted]' },
    base: { service: 'aetherforge-server' },
    ...(config.NODE_ENV === 'development'
      ? {
          transport: {
            target: 'pino-pretty',
            options: { colorize: true, translateTime: 'HH:MM:ss', ignore: 'pid,hostname,service' },
          },
        }
      : {}),
  });
  return cached;
}

export function childLogger(bindings: Record<string, unknown>): Logger {
  return logger().child(bindings);
}
