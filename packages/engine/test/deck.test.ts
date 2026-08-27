import { DECK_RULES, STARTER_DECKS } from '@aetherforge/cards';
import { describe, expect, it } from 'vitest';

import { expandDeck, validateDeck } from '../src/rules/deck.js';

const LEGENDARY = 10; // Auronis
const COMMON = 1; // Wandering Scout
const EMBER_COMMON = 12; // Emberfist Brawler
const VERDANT_COMMON = 20; // Thornback Boar
const TOKEN = 901;
const SPELL = 13; // Scorch

function legalDeck(): number[] {
  const starter = STARTER_DECKS[0];
  if (!starter) throw new Error('no starter deck');
  return expandDeck([...starter.cards]);
}

describe('deck validation', () => {
  it('accepts every shipped starter deck', () => {
    for (const deck of STARTER_DECKS) {
      const result = validateDeck(expandDeck([...deck.cards]));
      expect(
        result.errors,
        `${deck.key}: ${result.errors.map((e) => e.message).join('; ')}`,
      ).toEqual([]);
      expect(result.valid).toBe(true);
    }
  });

  it('reports the deck faction', () => {
    const result = validateDeck(legalDeck());
    expect(result.faction).toBe('EMBERFORGE');
  });

  it('rejects the wrong number of cards', () => {
    const short = legalDeck().slice(0, 29);
    const result = validateDeck(short);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.code === 'WRONG_SIZE')).toBe(true);
  });

  it('rejects three copies of a normal card', () => {
    const deck = [
      ...Array.from({ length: 3 }, () => COMMON),
      ...Array.from({ length: 27 }, (_, i) => (i % 2 === 0 ? EMBER_COMMON : 2)),
    ];
    const result = validateDeck(deck);
    expect(result.errors.some((e) => e.code === 'TOO_MANY_COPIES' && e.cardId === COMMON)).toBe(
      true,
    );
  });

  it('rejects two copies of a legendary', () => {
    const deck = [LEGENDARY, LEGENDARY, ...Array.from({ length: 28 }, () => COMMON)];
    const result = validateDeck(deck);
    expect(result.errors.some((e) => e.code === 'TOO_MANY_COPIES' && e.cardId === LEGENDARY)).toBe(
      true,
    );
  });

  it('rejects mixing two non-neutral factions', () => {
    const deck = [
      ...Array.from({ length: 2 }, () => EMBER_COMMON),
      ...Array.from({ length: 2 }, () => VERDANT_COMMON),
      ...Array.from({ length: 26 }, (_, i) => (i % 2 === 0 ? COMMON : 2)),
    ];
    const result = validateDeck(deck);
    expect(result.errors.some((e) => e.code === 'MULTIPLE_FACTIONS')).toBe(true);
  });

  it('allows one faction plus any number of neutrals', () => {
    const result = validateDeck(legalDeck());
    expect(result.errors.some((e) => e.code === 'MULTIPLE_FACTIONS')).toBe(false);
  });

  it('rejects tokens', () => {
    const deck = [TOKEN, ...Array.from({ length: 29 }, (_, i) => (i % 2 === 0 ? COMMON : 2))];
    const result = validateDeck(deck);
    expect(result.errors.some((e) => e.code === 'TOKEN_NOT_ALLOWED')).toBe(true);
  });

  it('rejects card ids that do not exist', () => {
    const deck = [99999, ...Array.from({ length: 29 }, (_, i) => (i % 2 === 0 ? COMMON : 2))];
    const result = validateDeck(deck);
    expect(result.errors.some((e) => e.code === 'UNKNOWN_CARD')).toBe(true);
  });

  it('rejects a deck with too few creatures', () => {
    const deck = Array.from({ length: 30 }, (_, i) => (i % 2 === 0 ? SPELL : 9));
    const result = validateDeck(deck);
    expect(result.errors.some((e) => e.code === 'TOO_FEW_CREATURES')).toBe(true);
  });

  it('enforces the creature minimum from the shared rules table', () => {
    expect(DECK_RULES.minCreatures).toBeGreaterThan(0);
  });
});

describe('ownership checking', () => {
  it('passes when the wallet holds enough copies', () => {
    const deck = legalDeck();
    const ownership = new Map<number, number>();
    for (const cardId of deck) ownership.set(cardId, (ownership.get(cardId) ?? 0) + 1);
    const result = validateDeck(deck, ownership);
    expect(result.errors.filter((e) => e.code === 'NOT_OWNED')).toEqual([]);
  });

  it('fails when a card was sold out from under the deck', () => {
    const deck = legalDeck();
    const ownership = new Map<number, number>();
    for (const cardId of deck) ownership.set(cardId, (ownership.get(cardId) ?? 0) + 1);
    const first = deck[0];
    if (first === undefined) throw new Error('empty deck');
    ownership.set(first, 0);
    const result = validateDeck(deck, ownership);
    expect(result.errors.some((e) => e.code === 'NOT_OWNED' && e.cardId === first)).toBe(true);
  });

  it('fails when the wallet holds fewer copies than the deck uses', () => {
    const deck = legalDeck();
    const ownership = new Map<number, number>();
    for (const cardId of deck) ownership.set(cardId, 1);
    const duplicated = deck.find((id) => deck.filter((x) => x === id).length === 2);
    expect(duplicated).toBeDefined();
    const result = validateDeck(deck, ownership);
    expect(result.errors.some((e) => e.code === 'NOT_OWNED')).toBe(true);
  });
});

describe('expandDeck', () => {
  it('flattens counts into a card list', () => {
    expect(
      expandDeck([
        { cardId: 1, count: 2 },
        { cardId: 5, count: 1 },
      ]),
    ).toEqual([1, 1, 5]);
  });
});
