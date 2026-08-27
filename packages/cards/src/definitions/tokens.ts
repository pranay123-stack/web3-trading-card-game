import type { CardDefinition } from '../types.js';

/**
 * Tokens exist only inside a match. They are created by `SUMMON` effects, are
 * never minted on-chain, never appear in a collection, and are rejected by deck
 * validation. Their ids live in a separate range so a token id can never be
 * confused with an ERC-1155 collectible id.
 */
export const TOKEN_SAPLING = 901;
export const TOKEN_IRON_SENTRY = 902;
export const TOKEN_SHADE = 903;

export const TOKEN_CARDS: readonly CardDefinition[] = [
  {
    id: TOKEN_SAPLING,
    slug: 'token-sapling',
    name: 'Sapling',
    description: 'A 1/1 seedling.',
    flavor: 'Small. Numerous. Patient.',
    type: 'CREATURE',
    rarity: 'COMMON',
    faction: 'VERDANT',
    element: 'NATURE',
    set: 'TOKEN',
    cost: 1,
    attack: 1,
    health: 1,
    keywords: [],
    abilities: [],
    token: true,
  },
  {
    id: TOKEN_IRON_SENTRY,
    slug: 'token-iron-sentry',
    name: 'Iron Sentry',
    description: 'A 0/3 blocker with Taunt.',
    flavor: 'Rubble, reassembled and still on duty.',
    type: 'CREATURE',
    rarity: 'COMMON',
    faction: 'IRONCLAD',
    element: 'METAL',
    set: 'TOKEN',
    cost: 2,
    attack: 0,
    health: 3,
    keywords: ['TAUNT'],
    abilities: [],
    token: true,
  },
  {
    id: TOKEN_SHADE,
    slug: 'token-shade',
    name: 'Shade',
    description: 'A 2/1 remnant.',
    flavor: 'What is left when the cultist is finished being a cultist.',
    type: 'CREATURE',
    rarity: 'COMMON',
    faction: 'UMBRAL',
    element: 'SHADOW',
    set: 'TOKEN',
    cost: 2,
    attack: 2,
    health: 1,
    keywords: [],
    abilities: [],
    token: true,
  },
];
