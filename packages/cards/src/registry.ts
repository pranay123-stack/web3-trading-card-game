import { EMBERFORGE_CARDS } from './definitions/emberforge.js';
import { IRONCLAD_CARDS } from './definitions/ironclad.js';
import { NEUTRAL_CARDS } from './definitions/neutral.js';
import { TIDEBORN_CARDS } from './definitions/tideborn.js';
import { TOKEN_CARDS } from './definitions/tokens.js';
import { UMBRAL_CARDS } from './definitions/umbral.js';
import { VERDANT_CARDS } from './definitions/verdant.js';
import type { CardDefinition, Faction, Rarity } from './types.js';

/** The 50 collectible cards of the GENESIS set. Each id is an ERC-1155 tokenId. */
export const COLLECTIBLE_CARDS: readonly CardDefinition[] = Object.freeze([
  ...NEUTRAL_CARDS,
  ...EMBERFORGE_CARDS,
  ...VERDANT_CARDS,
  ...TIDEBORN_CARDS,
  ...IRONCLAD_CARDS,
  ...UMBRAL_CARDS,
]);

/** Collectibles plus the match-only tokens. This is what the engine resolves against. */
export const ALL_CARDS: readonly CardDefinition[] = Object.freeze([
  ...COLLECTIBLE_CARDS,
  ...TOKEN_CARDS,
]);

const BY_ID = new Map<number, CardDefinition>(ALL_CARDS.map((c) => [c.id, c]));
const BY_SLUG = new Map<string, CardDefinition>(ALL_CARDS.map((c) => [c.slug, c]));

/** Throws for unknown ids — an unknown card id is always a bug or an attack, never a nullable. */
export function getCard(id: number): CardDefinition {
  const card = BY_ID.get(id);
  if (!card) throw new Error(`Unknown card id: ${id}`);
  return card;
}

export function findCard(id: number): CardDefinition | undefined {
  return BY_ID.get(id);
}

export function getCardBySlug(slug: string): CardDefinition {
  const card = BY_SLUG.get(slug);
  if (!card) throw new Error(`Unknown card slug: ${slug}`);
  return card;
}

export function isCollectible(id: number): boolean {
  const card = BY_ID.get(id);
  return card !== undefined && card.token !== true;
}

export function cardsByFaction(faction: Faction): readonly CardDefinition[] {
  return COLLECTIBLE_CARDS.filter((c) => c.faction === faction);
}

export function cardsByRarity(rarity: Rarity): readonly CardDefinition[] {
  return COLLECTIBLE_CARDS.filter((c) => c.rarity === rarity);
}

export const CARD_SET_VERSION = 'GENESIS-1.0.0';
