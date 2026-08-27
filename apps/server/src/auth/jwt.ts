import { createHmac } from 'node:crypto';

import { AppError } from '../lib/errors.js';
import { safeEqual } from '../lib/ids.js';

/**
 * Minimal HS256 JWT.
 *
 * Deliberately hand-rolled over the standard algorithm rather than pulling a
 * dependency: the surface is a signed, base64url-encoded JSON object, and the
 * only cryptography involved is `crypto.createHmac`. What *is* worth being
 * careful about — and is handled here — is the two ways this goes wrong in
 * practice: accepting the `alg` field from the token (algorithm confusion), and
 * comparing signatures with `===` (timing oracle).
 */
export interface JwtPayload {
  /** Subject: the user id. */
  sub: string;
  /** Wallet address, for logging and display. */
  addr: string;
  /** Issued at, seconds. */
  iat: number;
  /** Expiry, seconds. */
  exp: number;
  /** Token id, so a specific token can be identified in logs. */
  jti: string;
}

function base64url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

function sign(data: string, secret: string): string {
  return createHmac('sha256', secret).update(data).digest('base64url');
}

export function signJwt(payload: JwtPayload, secret: string): string {
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = base64url(JSON.stringify(payload));
  const data = `${header}.${body}`;
  return `${data}.${sign(data, secret)}`;
}

export function verifyJwt(token: string, secret: string): JwtPayload {
  const parts = token.split('.');
  if (parts.length !== 3) throw AppError.unauthorized('Malformed token');
  const [header, body, signature] = parts as [string, string, string];

  // The algorithm is fixed by this server, never read from the token. A token
  // claiming `alg: none` or `alg: RS256` is simply a token with a bad signature.
  const expected = sign(`${header}.${body}`, secret);
  if (!safeEqual(signature, expected)) throw AppError.unauthorized('Invalid token signature');

  let parsedHeader: { alg?: unknown; typ?: unknown };
  let payload: JwtPayload;
  try {
    parsedHeader = JSON.parse(
      Buffer.from(header, 'base64url').toString('utf8'),
    ) as typeof parsedHeader;
    payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as JwtPayload;
  } catch {
    throw AppError.unauthorized('Malformed token');
  }

  if (parsedHeader.alg !== 'HS256') throw AppError.unauthorized('Unsupported token algorithm');
  if (typeof payload.sub !== 'string' || typeof payload.exp !== 'number') {
    throw AppError.unauthorized('Malformed token');
  }
  if (payload.exp * 1000 <= Date.now()) throw AppError.unauthorized('Token expired');

  return payload;
}

export function bearerFrom(header: string | undefined): string | null {
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token) return null;
  return token;
}
