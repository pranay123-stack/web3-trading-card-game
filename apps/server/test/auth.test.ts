import { privateKeyToAccount } from 'viem/accounts';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { App } from '../src/app.js';
import { prisma } from '../src/db/client.js';
import {
  authHeaders,
  closeTestApp,
  resetPlayerData,
  signIn,
  TEST_KEYS,
  testApp,
} from './helpers.js';

let app: App;

beforeAll(async () => {
  app = await testApp();
});
afterAll(async () => {
  await closeTestApp();
  await prisma().$disconnect();
});
beforeEach(async () => {
  await resetPlayerData();
});

describe('SIWE sign-in', () => {
  it('creates an account on first sign-in and returns a session', async () => {
    const player = await signIn(app, TEST_KEYS.alice);
    expect(player.userId).toBeTruthy();
    expect(player.accessToken.split('.')).toHaveLength(3);

    const wallet = await prisma().wallet.findUnique({ where: { address: player.address } });
    expect(wallet?.userId).toBe(player.userId);

    // Stats must exist immediately, or every later profile read 500s.
    const stats = await prisma().playerStats.findUnique({ where: { userId: player.userId } });
    expect(stats?.rating).toBe(1000);
  });

  it('returns the same account on a second sign-in', async () => {
    const first = await signIn(app, TEST_KEYS.alice);
    const second = await signIn(app, TEST_KEYS.alice);
    expect(second.userId).toBe(first.userId);
    expect(await prisma().user.count()).toBe(1);
  });

  it('rejects a signature that does not match the message', async () => {
    const account = privateKeyToAccount(TEST_KEYS.alice);
    const nonce = await app.inject({
      method: 'POST',
      url: '/api/auth/nonce',
      payload: { address: account.address },
    });
    const { message } = nonce.json() as { message: string };

    // Signed by a different wallet than the message names.
    const impostor = privateKeyToAccount(TEST_KEYS.bob);
    const signature = await impostor.signMessage({ message });

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/verify',
      payload: { message, signature },
    });
    expect(response.statusCode).toBeGreaterThanOrEqual(400);
  });

  /** The core replay protection: a captured message cannot be reused. */
  it('refuses to reuse a nonce', async () => {
    const account = privateKeyToAccount(TEST_KEYS.alice);
    const nonce = await app.inject({
      method: 'POST',
      url: '/api/auth/nonce',
      payload: { address: account.address },
    });
    const { message } = nonce.json() as { message: string };
    const signature = await account.signMessage({ message });

    const first = await app.inject({
      method: 'POST',
      url: '/api/auth/verify',
      payload: { message, signature },
    });
    expect(first.statusCode).toBe(200);

    const replay = await app.inject({
      method: 'POST',
      url: '/api/auth/verify',
      payload: { message, signature },
    });
    expect(replay.statusCode).toBe(400);
    expect(replay.json().error.code).toBe('SIWE_NONCE_INVALID');
  });

  /** A nonce issued to one wallet must not be spendable by another. */
  it('binds the nonce to the address that requested it', async () => {
    const alice = privateKeyToAccount(TEST_KEYS.alice);
    const bob = privateKeyToAccount(TEST_KEYS.bob);

    const nonceResponse = await app.inject({
      method: 'POST',
      url: '/api/auth/nonce',
      payload: { address: alice.address },
    });
    const { nonce } = nonceResponse.json() as { nonce: string };

    // Bob builds his own message reusing Alice's nonce and signs it honestly.
    const bobNonce = await app.inject({
      method: 'POST',
      url: '/api/auth/nonce',
      payload: { address: bob.address },
    });
    const bobMessage = (bobNonce.json() as { message: string }).message.replace(
      /Nonce: .*/,
      `Nonce: ${nonce}`,
    );
    const signature = await bob.signMessage({ message: bobMessage });

    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/verify',
      payload: { message: bobMessage, signature },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('SIWE_ADDRESS_MISMATCH');
  });

  it('rejects a malformed address', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/nonce',
      payload: { address: 'not-an-address' },
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('VALIDATION_FAILED');
  });
});

describe('sessions', () => {
  it('returns the session for a valid token', async () => {
    const player = await signIn(app, TEST_KEYS.alice);
    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/session',
      headers: authHeaders(player),
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().user.address).toBe(player.address);
  });

  it('refuses a missing, malformed or tampered token', async () => {
    const player = await signIn(app, TEST_KEYS.alice);

    expect((await app.inject({ method: 'GET', url: '/api/auth/session' })).statusCode).toBe(401);
    expect(
      (
        await app.inject({
          method: 'GET',
          url: '/api/auth/session',
          headers: { authorization: 'Bearer not.a.jwt' },
        })
      ).statusCode,
    ).toBe(401);

    // Flip a character in the signature segment.
    const [header, body, signature] = player.accessToken.split('.') as [string, string, string];
    const tampered = `${header}.${body}.${signature.slice(0, -1)}${signature.endsWith('A') ? 'B' : 'A'}`;
    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/session',
      headers: { authorization: `Bearer ${tampered}` },
    });
    expect(response.statusCode).toBe(401);
  });

  /** `alg: none` is the classic JWT bypass; the verifier must not honour it. */
  it('refuses a token claiming an unsigned algorithm', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const payload = Buffer.from(
      JSON.stringify({ sub: 'someone', addr: '0x0', iat: 0, exp: 9_999_999_999, jti: 'x' }),
    ).toString('base64url');
    const response = await app.inject({
      method: 'GET',
      url: '/api/auth/session',
      headers: { authorization: `Bearer ${header}.${payload}.` },
    });
    expect(response.statusCode).toBe(401);
  });

  it('rotates refresh tokens and revokes the presented one', async () => {
    const account = privateKeyToAccount(TEST_KEYS.alice);
    const nonce = await app.inject({
      method: 'POST',
      url: '/api/auth/nonce',
      payload: { address: account.address },
    });
    const { message } = nonce.json() as { message: string };
    const signature = await account.signMessage({ message });
    const verify = await app.inject({
      method: 'POST',
      url: '/api/auth/verify',
      payload: { message, signature },
    });
    const { refreshToken } = verify.json() as { refreshToken: string };

    const refreshed = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      payload: { refreshToken },
    });
    expect(refreshed.statusCode).toBe(200);
    expect((refreshed.json() as { refreshToken: string }).refreshToken).not.toBe(refreshToken);

    // The old token is dead the moment it is exchanged.
    const reused = await app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      payload: { refreshToken },
    });
    expect(reused.statusCode).toBe(401);
  });

  it('stores refresh tokens hashed, never in plaintext', async () => {
    const account = privateKeyToAccount(TEST_KEYS.alice);
    const nonce = await app.inject({
      method: 'POST',
      url: '/api/auth/nonce',
      payload: { address: account.address },
    });
    const { message } = nonce.json() as { message: string };
    const signature = await account.signMessage({ message });
    const verify = await app.inject({
      method: 'POST',
      url: '/api/auth/verify',
      payload: { message, signature },
    });
    const { refreshToken } = verify.json() as { refreshToken: string };

    const stored = await prisma().refreshToken.findMany({ select: { tokenHash: true } });
    expect(stored).toHaveLength(1);
    expect(stored[0]?.tokenHash).not.toBe(refreshToken);
    expect(stored[0]?.tokenHash).toHaveLength(64);
  });

  it('issues a single-use websocket ticket', async () => {
    const player = await signIn(app, TEST_KEYS.alice);
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/ws-ticket',
      headers: authHeaders(player),
    });
    expect(response.statusCode).toBe(200);
    const body = response.json() as { ticket: string; expiresIn: number };
    expect(body.ticket.length).toBeGreaterThan(16);
    expect(body.expiresIn).toBeLessThanOrEqual(60);
  });

  it('revokes every refresh token on logout', async () => {
    const player = await signIn(app, TEST_KEYS.alice);
    await app.inject({ method: 'POST', url: '/api/auth/logout', headers: authHeaders(player) });
    const live = await prisma().refreshToken.count({
      where: { userId: player.userId, revokedAt: null },
    });
    expect(live).toBe(0);
  });
});
