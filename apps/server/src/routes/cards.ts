import { COLLECTIBLE_CARDS, STARTER_DECKS, getCard } from '@aetherforge/cards';
import type { FastifyInstance } from 'fastify';

import { AppError } from '../lib/errors.js';
import { collectionOf, collectionSummary } from '../services/ownershipService.js';
import { requireAuth, userIdOf } from './context.js';

/**
 * The card set is static data. It is served from the package rather than the
 * database so that a client always sees exactly the set the engine is playing
 * with — a seeded table that drifted from the code would produce matches the
 * client cannot render.
 */
export async function cardRoutes(app: FastifyInstance): Promise<void> {
  app.get('/api/cards', async () => ({
    cards: COLLECTIBLE_CARDS,
    total: COLLECTIBLE_CARDS.length,
  }));

  app.get('/api/cards/:id', async (request) => {
    const { id } = request.params as { id: string };
    const cardId = Number(id);
    if (!Number.isInteger(cardId))
      throw AppError.badRequest('BAD_CARD_ID', 'Card id must be a number');
    try {
      return { card: getCard(cardId) };
    } catch {
      throw AppError.notFound('Card');
    }
  });

  app.get('/api/starter-decks', async () => ({ decks: STARTER_DECKS }));

  app.get('/api/collection', { preHandler: requireAuth }, async (request) => {
    const userId = userIdOf(request);
    const [owned, summary] = await Promise.all([collectionOf(userId), collectionSummary(userId)]);
    return { owned, summary };
  });

  app.get('/api/collection/:address', async (request) => {
    const { address } = request.params as { address: string };
    return { address: address.toLowerCase() };
  });
}
