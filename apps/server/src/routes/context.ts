import type { FastifyReply, FastifyRequest } from 'fastify';

import { env } from '../env.js';
import { bearerFrom, verifyJwt, type JwtPayload } from '../auth/jwt.js';
import { AppError } from '../lib/errors.js';

declare module 'fastify' {
  interface FastifyRequest {
    auth?: JwtPayload;
  }
}

/**
 * Authentication preHandler.
 *
 * Attaches the verified token payload. Every protected route uses this rather
 * than reading the header itself, so there is exactly one place a token is
 * accepted.
 */
export async function requireAuth(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const token = bearerFrom(request.headers.authorization);
  if (!token) throw AppError.unauthorized();
  request.auth = verifyJwt(token, env().JWT_SECRET);
}

/** Reads the session if one is present, without requiring it. */
export async function optionalAuth(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const token = bearerFrom(request.headers.authorization);
  if (!token) return;
  try {
    request.auth = verifyJwt(token, env().JWT_SECRET);
  } catch {
    // An invalid token on an optional route is simply an anonymous request.
  }
}

export function userIdOf(request: FastifyRequest): string {
  const userId = request.auth?.sub;
  if (!userId) throw AppError.unauthorized();
  return userId;
}
