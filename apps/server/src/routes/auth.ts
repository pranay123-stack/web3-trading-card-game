import {
  addressSchema,
  nonceRequestSchema,
  refreshRequestSchema,
  verifyRequestSchema,
  type AuthTokens,
} from '@aetherforge/shared';
import type { FastifyInstance } from 'fastify';

import { signJwt } from '../auth/jwt.js';
import { buildSiweMessage, issueNonce, verifySignIn } from '../auth/siwe.js';
import { prisma } from '../db/client.js';
import { env } from '../env.js';
import { AppError } from '../lib/errors.js';
import { randomToken, sha256 } from '../lib/ids.js';
import { reconcileWalletToUser } from '../services/ownershipService.js';
import { ensureQuestAssignments } from '../services/progressionService.js';
import { findOrCreateUserByAddress, getSessionUser } from '../services/userService.js';
import { MatchGateway } from '../ws/gateway.js';
import { requireAuth, userIdOf } from './context.js';

async function issueTokens(userId: string, address: string): Promise<AuthTokens> {
  const config = env();
  const now = Math.floor(Date.now() / 1000);
  const accessToken = signJwt(
    {
      sub: userId,
      addr: address,
      iat: now,
      exp: now + config.ACCESS_TOKEN_TTL_SECONDS,
      jti: randomToken(8),
    },
    config.JWT_SECRET,
  );

  // Refresh tokens are stored hashed. A database dump then contains no usable
  // session — only the digest of one.
  const refreshToken = randomToken(48);
  await prisma().refreshToken.create({
    data: {
      tokenHash: sha256(refreshToken),
      userId,
      expiresAt: new Date(Date.now() + config.REFRESH_TOKEN_TTL_DAYS * 86_400_000),
    },
  });

  return { accessToken, refreshToken, expiresIn: config.ACCESS_TOKEN_TTL_SECONDS };
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  /** Step 1: hand out a nonce bound to the requesting address. */
  app.post('/api/auth/nonce', async (request) => {
    const { address } = nonceRequestSchema.parse(request.body);
    const { nonce, expiresInSeconds } = await issueNonce(address);
    return {
      nonce,
      expiresInSeconds,
      message: buildSiweMessage(address as `0x${string}`, nonce),
      chainId: env().CHAIN_ID,
    };
  });

  /** Step 2: verify the signature, consume the nonce, issue a session. */
  app.post('/api/auth/verify', async (request) => {
    const { message, signature } = verifyRequestSchema.parse(request.body);
    const { address } = await verifySignIn(message, signature as `0x${string}`);

    const { userId, isNew } = await findOrCreateUserByAddress(address);
    // Balances may already have been indexed for this address before it ever
    // signed in; claim them now.
    await reconcileWalletToUser(userId, address);
    await ensureQuestAssignments(userId);

    const tokens = await issueTokens(userId, address);
    const user = await getSessionUser(userId);
    return { ...tokens, user, isNewAccount: isNew };
  });

  /**
   * Rotating refresh. The presented token is revoked as it is exchanged, so a
   * stolen refresh token is usable at most once — and its use invalidates the
   * legitimate holder's token, which is a detectable symptom rather than a
   * silent compromise.
   */
  app.post('/api/auth/refresh', async (request) => {
    const { refreshToken } = refreshRequestSchema.parse(request.body);
    const hash = sha256(refreshToken);

    const stored = await prisma().refreshToken.findUnique({
      where: { tokenHash: hash },
      include: { user: { include: { wallets: { where: { isPrimary: true }, take: 1 } } } },
    });
    if (!stored || stored.revokedAt || stored.expiresAt <= new Date()) {
      throw AppError.unauthorized('Refresh token is invalid or expired');
    }

    await prisma().refreshToken.update({
      where: { id: stored.id },
      data: { revokedAt: new Date() },
    });

    const address = stored.user.wallets[0]?.address ?? '';
    const tokens = await issueTokens(stored.userId, address);
    return { ...tokens, user: await getSessionUser(stored.userId) };
  });

  app.post('/api/auth/logout', { preHandler: requireAuth }, async (request) => {
    await prisma().refreshToken.updateMany({
      where: { userId: userIdOf(request), revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { ok: true };
  });

  app.get('/api/auth/session', { preHandler: requireAuth }, async (request) => {
    const user = await getSessionUser(userIdOf(request));
    if (!user) throw AppError.notFound('User');
    return { user };
  });

  /**
   * Mints the single-use ticket the WebSocket handshake needs. A JWT in the
   * socket URL would end up in proxy logs; this does not.
   */
  app.post('/api/auth/ws-ticket', { preHandler: requireAuth }, async (request) => {
    return MatchGateway.issueTicket(userIdOf(request));
  });

  app.get('/api/auth/address-check/:address', async (request) => {
    const params = request.params as { address: string };
    const address = addressSchema.parse(params.address).toLowerCase();
    const wallet = await prisma().wallet.findUnique({
      where: { address },
      select: { userId: true },
    });
    return { registered: wallet !== null };
  });
}
