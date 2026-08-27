import { DECK_RULES, getCard } from '@aetherforge/cards';
import { expandDeck, validateDeck, type DeckError } from '@aetherforge/engine';
import type { DeckSummary } from '@aetherforge/shared';

import { prisma } from '../db/client.js';
import { AppError } from '../lib/errors.js';
import { deckHash } from '../lib/ids.js';
import { ownedQuantities } from './ownershipService.js';

export interface DeckInput {
  readonly name: string;
  readonly cards: readonly { cardId: number; count: number }[];
}

/**
 * Deck validation happens in two layers, and both matter:
 *
 *   - **Format** (`@aetherforge/engine`) — size, copy limits, one faction,
 *     creature minimum. Pure, shared with the client so the builder can show
 *     errors live.
 *   - **Ownership** — checked against the indexed on-chain balances, and only
 *     ever on the server. A deck that was legal when saved stops being legal
 *     the moment its owner sells a card, which is why this is re-run at
 *     matchmaking time and not trusted from the stored `isValid` flag.
 */
export async function validateDeckForUser(
  userId: string,
  cards: readonly { cardId: number; count: number }[],
): Promise<{ valid: boolean; errors: DeckError[]; faction: string | null }> {
  const ownership = await ownedQuantities(userId);
  const result = validateDeck(expandDeck([...cards]), ownership);
  return { valid: result.valid, errors: [...result.errors], faction: result.faction };
}

function assertNoDuplicateCardIds(cards: readonly { cardId: number; count: number }[]): void {
  const seen = new Set<number>();
  for (const entry of cards) {
    if (seen.has(entry.cardId)) {
      throw AppError.badRequest(
        'DECK_DUPLICATE_ENTRY',
        `Card ${entry.cardId} is listed twice; use a single entry with a count`,
      );
    }
    seen.add(entry.cardId);
    // Reject tokens up front with a clear message rather than letting the
    // generic validator report an id the player never chose.
    let card;
    try {
      card = getCard(entry.cardId);
    } catch {
      throw AppError.badRequest('DECK_UNKNOWN_CARD', `Card ${entry.cardId} does not exist`);
    }
    if (card.token) {
      throw AppError.badRequest(
        'DECK_TOKEN_CARD',
        `"${card.name}" is a match-only token and cannot be collected`,
      );
    }
  }
}

export async function listDecks(userId: string): Promise<DeckSummary[]> {
  const decks = await prisma().deck.findMany({
    where: { userId },
    include: { cards: { select: { cardId: true, count: true }, orderBy: { cardId: 'asc' } } },
    orderBy: [{ isActive: 'desc' }, { updatedAt: 'desc' }],
  });

  // One ownership read for all decks rather than one per deck: the N+1 here
  // would be a query per deck on a page that always renders every deck.
  const ownership = await ownedQuantities(userId);

  return decks.map((deck) => {
    const result = validateDeck(expandDeck(deck.cards), ownership);
    return {
      id: deck.id,
      name: deck.name,
      faction: deck.faction,
      cardCount: deck.cards.reduce((sum, card) => sum + card.count, 0),
      isValid: result.valid,
      isActive: deck.isActive,
      updatedAt: deck.updatedAt.toISOString(),
      cards: deck.cards,
      errors: result.errors.map((error) => ({
        code: error.code,
        message: error.message,
        ...(error.cardId !== undefined ? { cardId: error.cardId } : {}),
      })),
    } satisfies DeckSummary;
  });
}

export async function getDeck(userId: string, deckId: string): Promise<DeckSummary> {
  const decks = await listDecks(userId);
  const deck = decks.find((entry) => entry.id === deckId);
  if (!deck) throw AppError.notFound('Deck');
  return deck;
}

export async function createDeck(userId: string, input: DeckInput): Promise<DeckSummary> {
  assertNoDuplicateCardIds(input.cards);

  const count = await prisma().deck.count({ where: { userId } });
  if (count >= 20) {
    throw AppError.badRequest('DECK_LIMIT', 'You can keep at most 20 decks; delete one first');
  }

  const validation = await validateDeckForUser(userId, input.cards);
  const deck = await prisma().deck.create({
    data: {
      userId,
      name: input.name,
      faction: validation.faction,
      isValid: validation.valid,
      validationHash: deckHash(input.cards),
      // The first legal deck a player saves becomes their active one, so they
      // never have to discover a separate "set active" step before queueing.
      isActive: validation.valid && count === 0,
      cards: { create: input.cards.map((entry) => ({ cardId: entry.cardId, count: entry.count })) },
    },
    select: { id: true },
  });
  return getDeck(userId, deck.id);
}

export async function updateDeck(
  userId: string,
  deckId: string,
  input: { name?: string; cards?: readonly { cardId: number; count: number }[] },
): Promise<DeckSummary> {
  const existing = await prisma().deck.findFirst({
    where: { id: deckId, userId },
    select: { id: true },
  });
  if (!existing) throw AppError.notFound('Deck');

  if (input.cards) assertNoDuplicateCardIds(input.cards);

  const cards = input.cards;
  const validation = cards ? await validateDeckForUser(userId, cards) : null;

  await prisma().$transaction(async (tx) => {
    if (cards) {
      await tx.deckCard.deleteMany({ where: { deckId } });
      await tx.deckCard.createMany({
        data: cards.map((entry) => ({ deckId, cardId: entry.cardId, count: entry.count })),
      });
    }
    await tx.deck.update({
      where: { id: deckId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(cards
          ? {
              faction: validation?.faction ?? null,
              isValid: validation?.valid ?? false,
              validationHash: deckHash(cards),
            }
          : {}),
      },
    });
  });

  return getDeck(userId, deckId);
}

export async function deleteDeck(userId: string, deckId: string): Promise<void> {
  const deck = await prisma().deck.findFirst({
    where: { id: deckId, userId },
    select: { isActive: true },
  });
  if (!deck) throw AppError.notFound('Deck');
  await prisma().deck.delete({ where: { id: deckId } });

  if (deck.isActive) {
    // Promote another deck so the player is never left unable to queue.
    const replacement = await prisma().deck.findFirst({
      where: { userId, isValid: true },
      orderBy: { updatedAt: 'desc' },
      select: { id: true },
    });
    if (replacement) {
      await prisma().deck.update({ where: { id: replacement.id }, data: { isActive: true } });
    }
  }
}

export async function setActiveDeck(userId: string, deckId: string): Promise<DeckSummary> {
  const deck = await getDeck(userId, deckId);
  if (!deck.isValid) {
    throw AppError.badRequest(
      'DECK_INVALID',
      'That deck is not legal; fix it before making it active',
      deck.errors,
    );
  }
  await prisma().$transaction([
    prisma().deck.updateMany({ where: { userId, isActive: true }, data: { isActive: false } }),
    prisma().deck.update({ where: { id: deckId }, data: { isActive: true } }),
  ]);
  return getDeck(userId, deckId);
}

/**
 * Resolves the deck a player will actually take into a match, re-validating
 * ownership at that moment. Returns the flat card list the engine wants.
 */
export async function resolveDeckForMatch(
  userId: string,
  deckId: string,
): Promise<{ deckId: string; cardIds: number[] }> {
  const deck = await prisma().deck.findFirst({
    where: { id: deckId, userId },
    include: { cards: { select: { cardId: true, count: true } } },
  });
  if (!deck) throw AppError.notFound('Deck');

  const validation = await validateDeckForUser(userId, deck.cards);
  if (!validation.valid) {
    throw AppError.badRequest(
      'DECK_INVALID',
      'That deck is no longer legal — check that you still own every card in it',
      validation.errors.map((error) => ({ code: error.code, message: error.message })),
    );
  }
  return { deckId: deck.id, cardIds: expandDeck(deck.cards) };
}

export const DECK_LIMITS = DECK_RULES;
