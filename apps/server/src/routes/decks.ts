import { createDeckSchema, updateDeckSchema } from '@aetherforge/shared';
import type { FastifyInstance } from 'fastify';

import {
  createDeck,
  deleteDeck,
  getDeck,
  listDecks,
  setActiveDeck,
  updateDeck,
  validateDeckForUser,
} from '../services/deckService.js';
import { requireAuth, userIdOf } from './context.js';

export async function deckRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireAuth);

  app.get('/api/decks', async (request) => ({ decks: await listDecks(userIdOf(request)) }));

  app.get('/api/decks/:id', async (request) => {
    const { id } = request.params as { id: string };
    return { deck: await getDeck(userIdOf(request), id) };
  });

  app.post('/api/decks', async (request, reply) => {
    const input = createDeckSchema.parse(request.body);
    const deck = await createDeck(userIdOf(request), input);
    reply.code(201);
    return { deck };
  });

  app.patch('/api/decks/:id', async (request) => {
    const { id } = request.params as { id: string };
    const input = updateDeckSchema.parse(request.body);
    return { deck: await updateDeck(userIdOf(request), id, input) };
  });

  app.delete('/api/decks/:id', async (request) => {
    const { id } = request.params as { id: string };
    await deleteDeck(userIdOf(request), id);
    return { ok: true };
  });

  app.post('/api/decks/:id/activate', async (request) => {
    const { id } = request.params as { id: string };
    return { deck: await setActiveDeck(userIdOf(request), id) };
  });

  /**
   * Live validation for the deck builder. Lets the UI show ownership errors
   * while a player is still editing, without saving a broken deck first.
   */
  app.post('/api/decks/validate', async (request) => {
    const input = createDeckSchema.pick({ cards: true }).parse(request.body);
    const result = await validateDeckForUser(userIdOf(request), input.cards);
    return {
      valid: result.valid,
      faction: result.faction,
      errors: result.errors.map((error) => ({
        code: error.code,
        message: error.message,
        ...(error.cardId !== undefined ? { cardId: error.cardId } : {}),
      })),
    };
  });
}
