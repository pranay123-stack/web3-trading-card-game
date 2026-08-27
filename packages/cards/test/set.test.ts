import { describe, expect, it } from 'vitest';

import {
  ALL_CARDS,
  CARD_SET_VERSION,
  COLLECTIBLE_CARDS,
  CRAFT_COST_BY_RARITY,
  DECK_RULES,
  DISENCHANT_VALUE_BY_RARITY,
  FACTIONS,
  MAX_SUPPLY_BY_RARITY,
  RARITIES,
  STARTER_DECKS,
  findCard,
  getCard,
  getCardBySlug,
  isCollectible,
  starterGrantFor,
  validateCardSet,
} from '../src/index.js';

describe('card set integrity', () => {
  const issues = validateCardSet();
  const errors = issues.filter((i) => i.severity === 'error');

  it('has no validation errors', () => {
    expect(errors, errors.map((e) => `${e.cardId}:${e.code} ${e.message}`).join('\n')).toEqual([]);
  });

  it('has no card outside its stat budget', () => {
    const overBudget = issues.filter((i) => i.code === 'OVER_BUDGET');
    expect(overBudget, overBudget.map((e) => `${e.cardId}: ${e.message}`).join('\n')).toEqual([]);
  });

  it('only warns about spells that legitimately require a target', () => {
    const warnings = issues.filter((i) => i.severity === 'warning');
    for (const w of warnings) {
      expect(w.code).toBe('CONDITIONALLY_DEAD');
    }
  });

  it('has a sane mana curve — most cards cost 5 or less', () => {
    const cheap = COLLECTIBLE_CARDS.filter((c) => c.cost <= 5).length;
    expect(cheap / COLLECTIBLE_CARDS.length).toBeGreaterThan(0.75);
  });

  it('ships at least 40 collectible cards', () => {
    expect(COLLECTIBLE_CARDS.length).toBeGreaterThanOrEqual(40);
  });

  it('uses contiguous ids from 1 for collectibles', () => {
    const ids = COLLECTIBLE_CARDS.map((c) => c.id).sort((a, b) => a - b);
    expect(ids).toEqual(Array.from({ length: ids.length }, (_, i) => i + 1));
  });

  it('separates tokens from collectibles by id range', () => {
    for (const card of ALL_CARDS) {
      expect(card.token === true).toBe(card.id >= 900);
    }
    expect(isCollectible(1)).toBe(true);
    expect(isCollectible(901)).toBe(false);
  });

  it('covers every faction and rarity', () => {
    for (const faction of FACTIONS) {
      expect(COLLECTIBLE_CARDS.some((c) => c.faction === faction)).toBe(true);
    }
    for (const rarity of RARITIES) {
      expect(COLLECTIBLE_CARDS.some((c) => c.rarity === rarity)).toBe(true);
    }
  });

  it('covers every card type', () => {
    for (const type of ['CREATURE', 'SPELL', 'EQUIPMENT', 'STRUCTURE'] as const) {
      expect(COLLECTIBLE_CARDS.some((c) => c.type === type)).toBe(true);
    }
  });
});

describe('lookups', () => {
  it('resolves by id and slug', () => {
    expect(getCard(1).slug).toBe('wandering-scout');
    expect(getCardBySlug('wandering-scout').id).toBe(1);
  });

  it('throws on unknown ids rather than returning undefined', () => {
    expect(() => getCard(99999)).toThrow(/Unknown card id/);
    expect(() => getCardBySlug('nope')).toThrow(/Unknown card slug/);
    expect(findCard(99999)).toBeUndefined();
  });
});

describe('economy tables', () => {
  it('prices rarer cards higher to craft', () => {
    const costs = RARITIES.map((r) => CRAFT_COST_BY_RARITY[r]);
    expect(costs).toEqual([...costs].sort((a, b) => a - b));
  });

  it('always disenchants for less than it costs to craft, so crafting is a sink', () => {
    for (const rarity of RARITIES) {
      expect(DISENCHANT_VALUE_BY_RARITY[rarity]).toBeLessThan(CRAFT_COST_BY_RARITY[rarity]);
    }
  });

  it('makes rarer cards scarcer on-chain', () => {
    const supplies = RARITIES.map((r) => MAX_SUPPLY_BY_RARITY[r]);
    expect(supplies).toEqual([...supplies].sort((a, b) => b - a));
  });
});

describe('starter decks', () => {
  it('provides one legal deck per non-neutral faction', () => {
    expect(STARTER_DECKS).toHaveLength(5);
    const factions = new Set(STARTER_DECKS.map((d) => d.faction));
    expect(factions.size).toBe(5);
  });

  it.each(STARTER_DECKS.map((d) => [d.key, d] as const))('%s is exactly 30 cards', (_key, deck) => {
    const total = deck.cards.reduce((sum, c) => sum + c.count, 0);
    expect(total).toBe(DECK_RULES.size);
  });

  it.each(STARTER_DECKS.map((d) => [d.key, d] as const))(
    '%s contains no legendaries',
    (_key, deck) => {
      for (const entry of deck.cards) {
        expect(getCard(entry.cardId).rarity).not.toBe('LEGENDARY');
      }
    },
  );

  it('grants at least the deck it ships, so the deck is immediately playable', () => {
    for (const deck of STARTER_DECKS) {
      const grant = new Map(starterGrantFor(deck.key).map((g) => [g.cardId, g.count]));
      for (const entry of deck.cards) {
        expect(grant.get(entry.cardId) ?? 0).toBeGreaterThanOrEqual(entry.count);
      }
    }
  });

  it('never grants more copies than a deck may legally contain', () => {
    for (const deck of STARTER_DECKS) {
      for (const entry of starterGrantFor(deck.key)) {
        const card = getCard(entry.cardId);
        const limit =
          card.rarity === 'LEGENDARY' ? DECK_RULES.maxCopiesLegendary : DECK_RULES.maxCopiesDefault;
        expect(entry.count).toBeLessThanOrEqual(limit);
      }
    }
  });

  it('rejects unknown deck keys', () => {
    expect(() => starterGrantFor('does-not-exist')).toThrow(/Unknown starter deck/);
  });
});

describe('set version', () => {
  it('is pinned so the server can detect a card-data mismatch', () => {
    expect(CARD_SET_VERSION).toMatch(/^GENESIS-\d+\.\d+\.\d+$/);
  });
});
