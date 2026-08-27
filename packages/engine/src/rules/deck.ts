import { DECK_RULES, findCard, type CardDefinition, type Faction } from '@aetherforge/cards';

export type DeckErrorCode =
  | 'WRONG_SIZE'
  | 'UNKNOWN_CARD'
  | 'TOKEN_NOT_ALLOWED'
  | 'TOO_MANY_COPIES'
  | 'MULTIPLE_FACTIONS'
  | 'TOO_FEW_CREATURES'
  | 'NOT_OWNED';

export interface DeckError {
  readonly code: DeckErrorCode;
  readonly message: string;
  readonly cardId?: number;
}

export interface DeckValidationResult {
  readonly valid: boolean;
  readonly errors: readonly DeckError[];
  /** The single non-neutral faction the deck belongs to, if it has one. */
  readonly faction: Faction | null;
  readonly counts: ReadonlyMap<number, number>;
}

/**
 * Validates a deck against the format rules and, optionally, against what the
 * player actually owns on-chain.
 *
 * Ownership is a separate concern from legality on purpose: the deck builder
 * validates format while the player is editing, and the server re-validates
 * *both* at matchmaking time against freshly indexed balances. A deck that was
 * legal when saved can stop being legal the moment its owner sells a card.
 */
export function validateDeck(
  cardIds: readonly number[],
  ownership?: ReadonlyMap<number, number>,
): DeckValidationResult {
  const errors: DeckError[] = [];
  const counts = new Map<number, number>();
  const factions = new Set<Faction>();
  let creatures = 0;

  if (cardIds.length !== DECK_RULES.size) {
    errors.push({
      code: 'WRONG_SIZE',
      message: `A deck must contain exactly ${DECK_RULES.size} cards; this one has ${cardIds.length}`,
    });
  }

  const cards = new Map<number, CardDefinition>();
  for (const cardId of cardIds) {
    counts.set(cardId, (counts.get(cardId) ?? 0) + 1);
    const card = findCard(cardId);
    if (!card) {
      if (!errors.some((e) => e.code === 'UNKNOWN_CARD' && e.cardId === cardId)) {
        errors.push({ code: 'UNKNOWN_CARD', message: `Card ${cardId} does not exist`, cardId });
      }
      continue;
    }
    cards.set(cardId, card);
    if (card.token === true) {
      if (!errors.some((e) => e.code === 'TOKEN_NOT_ALLOWED' && e.cardId === cardId)) {
        errors.push({
          code: 'TOKEN_NOT_ALLOWED',
          message: `"${card.name}" is a match-only token and cannot be collected or played from a deck`,
          cardId,
        });
      }
      continue;
    }
    if (card.faction !== 'NEUTRAL') factions.add(card.faction);
    if (card.type === 'CREATURE') creatures += 1;
  }

  for (const [cardId, count] of counts) {
    const card = cards.get(cardId);
    if (!card) continue;
    const limit =
      card.rarity === 'LEGENDARY' ? DECK_RULES.maxCopiesLegendary : DECK_RULES.maxCopiesDefault;
    if (count > limit) {
      errors.push({
        code: 'TOO_MANY_COPIES',
        message: `"${card.name}" is limited to ${limit} ${limit === 1 ? 'copy' : 'copies'}; this deck has ${count}`,
        cardId,
      });
    }
    if (ownership) {
      const owned = ownership.get(cardId) ?? 0;
      if (owned < count) {
        errors.push({
          code: 'NOT_OWNED',
          message: `You own ${owned} × "${card.name}" but the deck uses ${count}`,
          cardId,
        });
      }
    }
  }

  if (factions.size > DECK_RULES.maxNonNeutralFactions) {
    errors.push({
      code: 'MULTIPLE_FACTIONS',
      message: `A deck may use one faction plus neutrals; this one mixes ${[...factions].join(', ')}`,
    });
  }

  if (creatures < DECK_RULES.minCreatures) {
    errors.push({
      code: 'TOO_FEW_CREATURES',
      message: `A deck needs at least ${DECK_RULES.minCreatures} creatures; this one has ${creatures}`,
    });
  }

  const faction = factions.size === 1 ? ([...factions][0] ?? null) : null;
  return { valid: errors.length === 0, errors, faction, counts };
}

/** Expands a `{cardId, count}` list into the flat 30-entry array the engine wants. */
export function expandDeck(entries: readonly { cardId: number; count: number }[]): number[] {
  const cardIds: number[] = [];
  for (const entry of entries) {
    for (let i = 0; i < entry.count; i += 1) cardIds.push(entry.cardId);
  }
  return cardIds;
}
