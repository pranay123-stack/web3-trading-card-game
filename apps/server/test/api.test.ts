import { COLLECTIBLE_CARDS } from '@aetherforge/cards';
import { rankFor } from '@aetherforge/shared';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { App } from '../src/app.js';
import { prisma } from '../src/db/client.js';
import { syncStandingAchievements } from '../src/services/progressionService.js';
import {
  authHeaders,
  closeTestApp,
  grantCards,
  resetPlayerData,
  signIn,
  TEST_KEYS,
  testApp,
  type TestPlayer,
} from './helpers.js';

let app: App;
let player: TestPlayer;

beforeAll(async () => {
  app = await testApp();
});
afterAll(async () => {
  await closeTestApp();
  await prisma().$disconnect();
});
beforeEach(async () => {
  await resetPlayerData();
  player = await signIn(app, TEST_KEYS.alice);
});

describe('card catalogue', () => {
  it('serves the whole collectible set', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/cards' });
    expect(response.statusCode).toBe(200);
    expect(response.json().total).toBe(COLLECTIBLE_CARDS.length);
  });

  it('serves one card and 404s an unknown one', async () => {
    expect((await app.inject({ method: 'GET', url: '/api/cards/1' })).json().card.slug).toBe(
      'wandering-scout',
    );
    expect((await app.inject({ method: 'GET', url: '/api/cards/99999' })).statusCode).toBe(404);
  });

  it('serves the starter decks', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/starter-decks' });
    expect(response.json().decks).toHaveLength(5);
  });
});

describe('collection', () => {
  it('reports what the indexer says the player owns', async () => {
    await grantCards(player.userId, [
      { cardId: 1, count: 2 },
      { cardId: 5, count: 1 },
    ]);
    const response = await app.inject({
      method: 'GET',
      url: '/api/collection',
      headers: authHeaders(player),
    });
    expect(response.json().owned).toHaveLength(2);
    expect(response.json().summary.totalCards).toBe(3);
    expect(response.json().summary.uniqueCards).toBe(2);
  });

  it('starts empty for a new player', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/collection',
      headers: authHeaders(player),
    });
    expect(response.json().owned).toEqual([]);
  });
});

describe('starter pack', () => {
  it('issues a signed voucher, and the same one on a repeat call', async () => {
    const first = await app.inject({
      method: 'POST',
      url: '/api/starter/claim',
      headers: authHeaders(player),
      payload: { deckKey: 'emberforge-rush' },
    });
    expect(first.statusCode).toBe(200);
    const voucher = first.json().voucher;
    expect(voucher.signature).toMatch(/^0x[0-9a-f]+$/i);
    expect(voucher.recipient).toBe(player.address);
    expect(voucher.cardIds.length).toBeGreaterThan(0);

    // Calling again must not grant a second pack.
    const second = await app.inject({
      method: 'POST',
      url: '/api/starter/claim',
      headers: authHeaders(player),
      payload: { deckKey: 'emberforge-rush' },
    });
    expect(second.json().voucher.nonce).toBe(voucher.nonce);
    expect(await prisma().starterVoucher.count()).toBe(1);
  });

  it('rejects an unknown starter deck', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/starter/claim',
      headers: authHeaders(player),
      payload: { deckKey: 'not-a-deck' },
    });
    expect(response.statusCode).toBe(400);
  });

  it('reports claim status', async () => {
    const before = await app.inject({
      method: 'GET',
      url: '/api/starter/status',
      headers: authHeaders(player),
    });
    expect(before.json().claimed).toBe(false);

    await app.inject({
      method: 'POST',
      url: '/api/starter/claim',
      headers: authHeaders(player),
      payload: { deckKey: 'verdant-swarm' },
    });

    const after = await app.inject({
      method: 'GET',
      url: '/api/starter/status',
      headers: authHeaders(player),
    });
    expect(after.json().claimed).toBe(true);
    expect(after.json().deckKey).toBe('verdant-swarm');
  });
});

describe('profile', () => {
  it('reports a complete profile for a new player', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/profile',
      headers: authHeaders(player),
    });
    const profile = response.json().profile;
    expect(profile.address).toBe(player.address);
    expect(profile.level).toBe(1);
    expect(profile.rating).toBe(1000);
    expect(profile.rank).toBe(rankFor(1000).tier);
    expect(profile.winRate).toBe(0);
    expect(profile.achievementsTotal).toBeGreaterThan(0);
  });

  it('serves a public profile by address', async () => {
    const response = await app.inject({
      method: 'GET',
      url: `/api/profile/address/${player.address}`,
    });
    expect(response.statusCode).toBe(200);
    expect(response.json().profile.userId).toBe(player.userId);
  });

  it('404s an unknown address', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/profile/address/0x0000000000000000000000000000000000000001',
    });
    expect(response.statusCode).toBe(404);
  });
});

describe('leaderboard', () => {
  it('ranks by rating and excludes bots', async () => {
    const bob = await signIn(app, TEST_KEYS.bob);
    await prisma().playerStats.update({
      where: { userId: bob.userId },
      data: { rating: 1800, wins: 20 },
    });
    await prisma().user.create({
      data: { displayName: 'Bot', isBot: true, stats: { create: { rating: 3000 } } },
    });

    const response = await app.inject({ method: 'GET', url: '/api/leaderboard?scope=GLOBAL' });
    const items = response.json().items as { userId: string; rating: number }[];
    expect(items[0]?.userId).toBe(bob.userId);
    expect(items.some((row) => row.rating === 3000)).toBe(false);
  });

  it('paginates', async () => {
    await signIn(app, TEST_KEYS.bob);
    await signIn(app, TEST_KEYS.carol);
    const response = await app.inject({
      method: 'GET',
      url: '/api/leaderboard?scope=GLOBAL&pageSize=2&page=1',
    });
    const body = response.json();
    expect(body.items).toHaveLength(2);
    expect(body.total).toBe(3);
    expect(body.totalPages).toBe(2);
  });

  it('serves the season standings when a season is active', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/leaderboard?scope=SEASON' });
    expect(response.statusCode).toBe(200);
    expect(response.json().season?.number).toBe(1);
  });
});

describe('quests and achievements', () => {
  it('assigns the current period quests on first read', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/quests',
      headers: authHeaders(player),
    });
    const quests = response.json().quests as { cadence: string; progress: number }[];
    expect(quests.length).toBeGreaterThan(0);
    expect(quests.every((quest) => quest.progress === 0)).toBe(true);
    expect(quests.some((quest) => quest.cadence === 'DAILY')).toBe(true);
    expect(quests.some((quest) => quest.cadence === 'WEEKLY')).toBe(true);
  });

  it('refuses to claim an unfinished quest', async () => {
    const listed = await app.inject({
      method: 'GET',
      url: '/api/quests',
      headers: authHeaders(player),
    });
    const questId = listed.json().quests[0].id;
    const response = await app.inject({
      method: 'POST',
      url: `/api/quests/${questId}/claim`,
      headers: authHeaders(player),
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('QUEST_NOT_COMPLETE');
  });

  it('pays a completed quest exactly once', async () => {
    const listed = await app.inject({
      method: 'GET',
      url: '/api/quests',
      headers: authHeaders(player),
    });
    const quest = listed.json().quests[0];
    await prisma().playerQuest.update({
      where: { id: quest.id },
      data: { progress: quest.target, completedAt: new Date() },
    });

    const first = await app.inject({
      method: 'POST',
      url: `/api/quests/${quest.id}/claim`,
      headers: authHeaders(player),
    });
    expect(first.statusCode).toBe(200);
    expect(first.json().xp).toBe(quest.xpReward);

    const user = await prisma().user.findUnique({ where: { id: player.userId } });
    expect(user?.xp).toBe(quest.xpReward);

    const second = await app.inject({
      method: 'POST',
      url: `/api/quests/${quest.id}/claim`,
      headers: authHeaders(player),
    });
    expect(second.statusCode).toBe(409);
    expect(second.json().error.code).toBe('QUEST_ALREADY_CLAIMED');
  });

  it('never lets a player claim someone else quest', async () => {
    const listed = await app.inject({
      method: 'GET',
      url: '/api/quests',
      headers: authHeaders(player),
    });
    const questId = listed.json().quests[0].id;
    const intruder = await signIn(app, TEST_KEYS.bob);
    const response = await app.inject({
      method: 'POST',
      url: `/api/quests/${questId}/claim`,
      headers: authHeaders(intruder),
    });
    expect(response.statusCode).toBe(404);
  });

  it('unlocks a collection achievement from indexed ownership', async () => {
    await grantCards(
      player.userId,
      Array.from({ length: 20 }, (_, index) => ({ cardId: index + 1, count: 1 })),
    );
    const unlocked = await syncStandingAchievements(player.userId);
    expect(unlocked).toContain('Collector');

    const response = await app.inject({
      method: 'GET',
      url: '/api/achievements',
      headers: authHeaders(player),
    });
    const collector = (response.json().achievements as { key: string; unlocked: boolean }[]).find(
      (achievement) => achievement.key === 'collector-20',
    );
    expect(collector?.unlocked).toBe(true);
  });

  it('hides secret achievements until they are unlocked', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/achievements',
      headers: authHeaders(player),
    });
    const keys = (response.json().achievements as { key: string }[]).map((a) => a.key);
    expect(keys).not.toContain('rank-grandmaster');
  });
});

describe('marketplace read model', () => {
  beforeEach(async () => {
    await prisma().marketplaceListing.createMany({
      data: [
        {
          listingId: '1',
          cardId: 1,
          seller: '0x1111111111111111111111111111111111111111',
          amount: 2,
          unitPriceWei: '50000000000000000',
          blockNumber: 1n,
          txHash: '0xaaa',
        },
        {
          listingId: '2',
          cardId: 18,
          seller: '0x2222222222222222222222222222222222222222',
          amount: 1,
          unitPriceWei: '900000000000000000',
          blockNumber: 2n,
          txHash: '0xbbb',
        },
      ],
    });
  });

  it('lists active listings', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/marketplace/listings' });
    expect(response.json().total).toBe(2);
  });

  /** Numeric price ordering is why the column is NUMERIC and not text. */
  it('sorts by price numerically, not lexicographically', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/marketplace/listings?sort=PRICE_ASC',
    });
    const items = response.json().items as { unitPriceWei: string }[];
    expect(items.map((item) => item.unitPriceWei)).toEqual([
      '50000000000000000',
      '900000000000000000',
    ]);
  });

  it('filters by price range in SQL, so the total stays correct', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/marketplace/listings?maxPrice=0.1',
    });
    const body = response.json();
    expect(body.total).toBe(1);
    expect(body.items).toHaveLength(1);
    expect(body.items[0].cardId).toBe(1);
  });

  it('filters by card attributes', async () => {
    const legendary = await app.inject({
      method: 'GET',
      url: '/api/marketplace/listings?rarity=LEGENDARY',
    });
    expect(legendary.json().items.map((item: { cardId: number }) => item.cardId)).toEqual([18]);

    const search = await app.inject({
      method: 'GET',
      url: '/api/marketplace/listings?search=scout',
    });
    expect(search.json().items.map((item: { cardId: number }) => item.cardId)).toEqual([1]);
  });

  it('reports the floor price for a card', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/marketplace/cards/1/activity' });
    expect(response.json().floorWei).toBe('50000000000000000');
  });

  it('has no endpoint that could move a card — settlement is on-chain only', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/marketplace/listings/1/buy',
      headers: authHeaders(player),
      payload: {},
    });
    expect(response.statusCode).toBe(404);
  });
});

describe('errors and hardening', () => {
  it('returns a structured 404 for an unknown route', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/does-not-exist' });
    expect(response.statusCode).toBe(404);
    expect(response.json().error.code).toBe('NOT_FOUND');
    expect(response.json().requestId).toBeTruthy();
  });

  it('rejects an oversized body', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers: authHeaders(player),
      payload: { name: 'x'.repeat(300_000), cards: [] },
    });
    expect(response.statusCode).toBeGreaterThanOrEqual(400);
  });

  it('never leaks a stack trace to the client', async () => {
    const response = await app.inject({ method: 'GET', url: '/api/cards/not-a-number' });
    expect(response.body).not.toContain('at ');
    expect(response.body).not.toContain('/src/');
  });
});
