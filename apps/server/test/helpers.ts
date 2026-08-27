import { privateKeyToAccount } from 'viem/accounts';

import { buildApp, type App } from '../src/app.js';
import { seed } from '../src/db/seed.js';
import { prisma } from '../src/db/client.js';
import { redis } from '../src/redis.js';

/**
 * A test harness that runs against a *real* Postgres and Redis.
 *
 * Mocking the database here would test the mock. Deck validation, transaction
 * boundaries, unique constraints and the Prisma query shapes are exactly the
 * things most likely to be wrong, and none of them survive being mocked.
 */
let appInstance: App | null = null;
let seeded = false;

export async function testApp(): Promise<App> {
  if (appInstance) return appInstance;
  if (!seeded) {
    await seed();
    seeded = true;
  }
  appInstance = await buildApp({ disableRateLimit: true });
  await appInstance.ready();
  return appInstance;
}

export async function closeTestApp(): Promise<void> {
  await appInstance?.close();
  appInstance = null;
}

/** Wipes everything a test could have written, leaving the seeded reference data. */
export async function resetPlayerData(): Promise<void> {
  await prisma().$transaction([
    prisma().matchAction.deleteMany(),
    prisma().matchPlayer.deleteMany(),
    prisma().match.deleteMany(),
    prisma().antiCheatEvent.deleteMany(),
    prisma().playerQuest.deleteMany(),
    prisma().playerAchievement.deleteMany(),
    prisma().deckCard.deleteMany(),
    prisma().deck.deleteMany(),
    prisma().cardOwnership.deleteMany(),
    prisma().walletBalance.deleteMany(),
    prisma().starterVoucher.deleteMany(),
    prisma().refreshToken.deleteMany(),
    prisma().marketplaceSale.deleteMany(),
    prisma().marketplaceListing.deleteMany(),
    prisma().seasonStats.deleteMany(),
    prisma().playerStats.deleteMany(),
    prisma().wallet.deleteMany(),
    prisma().user.deleteMany(),
  ]);
  await redis().flushdb();
}

export interface TestPlayer {
  readonly address: string;
  readonly userId: string;
  readonly accessToken: string;
  readonly privateKey: `0x${string}`;
}

/**
 * Signs in through the real SIWE flow: nonce, wallet signature, verification.
 * No shortcut token minting — the auth path is exercised on every test that
 * needs a logged-in player.
 */
export async function signIn(app: App, privateKey: `0x${string}`): Promise<TestPlayer> {
  const account = privateKeyToAccount(privateKey);

  const nonceResponse = await app.inject({
    method: 'POST',
    url: '/api/auth/nonce',
    payload: { address: account.address },
  });
  if (nonceResponse.statusCode !== 200) {
    throw new Error(`nonce failed: ${nonceResponse.statusCode} ${nonceResponse.body}`);
  }
  const { message } = nonceResponse.json() as { message: string };
  const signature = await account.signMessage({ message });

  const verifyResponse = await app.inject({
    method: 'POST',
    url: '/api/auth/verify',
    payload: { message, signature },
  });
  if (verifyResponse.statusCode !== 200) {
    throw new Error(`verify failed: ${verifyResponse.statusCode} ${verifyResponse.body}`);
  }
  const body = verifyResponse.json() as { accessToken: string; user: { id: string } };

  return {
    address: account.address.toLowerCase(),
    userId: body.user.id,
    accessToken: body.accessToken,
    privateKey,
  };
}

export function authHeaders(player: TestPlayer): Record<string, string> {
  return { authorization: `Bearer ${player.accessToken}` };
}

/** Grants cards directly into the ownership projection, as the indexer would. */
export async function grantCards(
  userId: string,
  entries: readonly { cardId: number; count: number }[],
): Promise<void> {
  for (const entry of entries) {
    await prisma().cardOwnership.upsert({
      where: { userId_cardId: { userId, cardId: entry.cardId } },
      create: { userId, cardId: entry.cardId, quantity: entry.count },
      update: { quantity: entry.count },
    });
  }
}

export const TEST_KEYS = {
  alice: '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
  bob: '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
  carol: '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a',
} as const;
