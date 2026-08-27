import { STARTER_DECKS } from '@aetherforge/cards';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import type { App } from '../src/app.js';
import { prisma } from '../src/db/client.js';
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

const starter = STARTER_DECKS[0];
if (!starter) throw new Error('no starter deck fixture');
const legalCards = starter.cards.map((entry) => ({ cardId: entry.cardId, count: entry.count }));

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
  await grantCards(player.userId, legalCards);
});

async function createDeck(cards = legalCards, name = 'Test Deck') {
  return app.inject({
    method: 'POST',
    url: '/api/decks',
    headers: authHeaders(player),
    payload: { name, cards },
  });
}

describe('deck creation', () => {
  it('creates a legal deck and makes the first one active', async () => {
    const response = await createDeck();
    expect(response.statusCode).toBe(201);
    const { deck } = response.json();
    expect(deck.isValid).toBe(true);
    expect(deck.cardCount).toBe(30);
    expect(deck.faction).toBe('EMBERFORGE');
    expect(deck.isActive).toBe(true);
  });

  it('saves an illegal deck but marks it invalid, with the reasons', async () => {
    const short = legalCards.slice(0, 3);
    const response = await createDeck(short, 'Too Small');
    expect(response.statusCode).toBe(201);
    const { deck } = response.json();
    expect(deck.isValid).toBe(false);
    expect(deck.errors.some((error: { code: string }) => error.code === 'WRONG_SIZE')).toBe(true);
    expect(deck.isActive).toBe(false);
  });

  /** Ownership is the check a client cannot be trusted with. */
  it('marks a deck invalid when the player does not own the cards', async () => {
    await prisma().cardOwnership.deleteMany({ where: { userId: player.userId } });
    const response = await createDeck();
    const { deck } = response.json();
    expect(deck.isValid).toBe(false);
    expect(deck.errors.some((error: { code: string }) => error.code === 'NOT_OWNED')).toBe(true);
  });

  it('rejects a deck that lists the same card twice', async () => {
    const response = await createDeck(
      [...legalCards, { cardId: legalCards[0]!.cardId, count: 1 }],
      'Duplicate',
    );
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('DECK_DUPLICATE_ENTRY');
  });

  it('rejects a deck containing a match-only token', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers: authHeaders(player),
      payload: { name: 'Tokens', cards: [{ cardId: 901, count: 2 }] },
    });
    expect(response.statusCode).toBe(400);
    expect(['DECK_TOKEN_CARD', 'VALIDATION_FAILED']).toContain(response.json().error.code);
  });

  it('rejects more copies than the format allows', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/decks',
      headers: authHeaders(player),
      payload: { name: 'Too Many', cards: [{ cardId: 1, count: 5 }] },
    });
    expect(response.statusCode).toBe(400);
  });

  it('requires authentication', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/decks',
      payload: { name: 'Anon', cards: legalCards },
    });
    expect(response.statusCode).toBe(401);
  });
});

describe('deck management', () => {
  it('lists, renames and deletes', async () => {
    const created = await createDeck();
    const deckId = created.json().deck.id;

    const listed = await app.inject({
      method: 'GET',
      url: '/api/decks',
      headers: authHeaders(player),
    });
    expect(listed.json().decks).toHaveLength(1);

    const renamed = await app.inject({
      method: 'PATCH',
      url: `/api/decks/${deckId}`,
      headers: authHeaders(player),
      payload: { name: 'Renamed' },
    });
    expect(renamed.json().deck.name).toBe('Renamed');

    const deleted = await app.inject({
      method: 'DELETE',
      url: `/api/decks/${deckId}`,
      headers: authHeaders(player),
    });
    expect(deleted.statusCode).toBe(200);
    expect(await prisma().deck.count()).toBe(0);
  });

  it('replaces the card list on update and revalidates', async () => {
    const created = await createDeck();
    const deckId = created.json().deck.id;

    const updated = await app.inject({
      method: 'PATCH',
      url: `/api/decks/${deckId}`,
      headers: authHeaders(player),
      payload: { cards: legalCards.slice(0, 2) },
    });
    expect(updated.json().deck.isValid).toBe(false);
    expect(await prisma().deckCard.count({ where: { deckId } })).toBe(2);
  });

  it('refuses to activate an illegal deck', async () => {
    const created = await createDeck(legalCards.slice(0, 3), 'Broken');
    const deckId = created.json().deck.id;
    const response = await app.inject({
      method: 'POST',
      url: `/api/decks/${deckId}/activate`,
      headers: authHeaders(player),
    });
    expect(response.statusCode).toBe(400);
    expect(response.json().error.code).toBe('DECK_INVALID');
  });

  it('moves the active flag rather than duplicating it', async () => {
    const first = (await createDeck(legalCards, 'One')).json().deck.id;
    const second = (await createDeck(legalCards, 'Two')).json().deck.id;

    await app.inject({
      method: 'POST',
      url: `/api/decks/${second}/activate`,
      headers: authHeaders(player),
    });

    const decks = await prisma().deck.findMany({ where: { userId: player.userId } });
    expect(decks.filter((deck) => deck.isActive).map((deck) => deck.id)).toEqual([second]);
    expect(first).not.toBe(second);
  });

  it('promotes another deck when the active one is deleted', async () => {
    const first = (await createDeck(legalCards, 'One')).json().deck.id;
    await createDeck(legalCards, 'Two');

    await app.inject({
      method: 'DELETE',
      url: `/api/decks/${first}`,
      headers: authHeaders(player),
    });
    const remaining = await prisma().deck.findMany({ where: { userId: player.userId } });
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.isActive).toBe(true);
  });

  it('never lets one player touch another player deck', async () => {
    const created = await createDeck();
    const deckId = created.json().deck.id;
    const intruder = await signIn(app, TEST_KEYS.bob);

    for (const request of [
      app.inject({ method: 'GET', url: `/api/decks/${deckId}`, headers: authHeaders(intruder) }),
      app.inject({
        method: 'PATCH',
        url: `/api/decks/${deckId}`,
        headers: authHeaders(intruder),
        payload: { name: 'Stolen' },
      }),
      app.inject({ method: 'DELETE', url: `/api/decks/${deckId}`, headers: authHeaders(intruder) }),
    ]) {
      expect((await request).statusCode).toBe(404);
    }
  });
});

describe('live validation', () => {
  it('reports validity without saving anything', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/decks/validate',
      headers: authHeaders(player),
      payload: { cards: legalCards },
    });
    expect(response.json().valid).toBe(true);
    expect(await prisma().deck.count()).toBe(0);
  });

  it('explains why a deck is illegal', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/decks/validate',
      headers: authHeaders(player),
      payload: { cards: legalCards.slice(0, 4) },
    });
    const body = response.json();
    expect(body.valid).toBe(false);
    expect(body.errors.length).toBeGreaterThan(0);
  });
});
