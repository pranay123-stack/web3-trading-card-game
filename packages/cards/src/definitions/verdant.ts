import type { CardDefinition } from '../types.js';

import { TOKEN_SAPLING } from './tokens.js';

/**
 * Verdant Pact — go wide, then make wide matter.
 *
 * The faction's whole tension is that its individual bodies are below rate; it
 * only pulls ahead once a board-wide buff resolves. That makes it structurally
 * weak to Emberforge sweepers and strong against single-target removal, which
 * is the triangle the set is built on.
 */
export const VERDANT_CARDS: readonly CardDefinition[] = [
  {
    id: 19,
    slug: 'sapling-tender',
    name: 'Sapling Tender',
    description: 'Leaves something behind when it dies.',
    flavor: '"Plant on the way out. Always plant on the way out."',
    type: 'CREATURE',
    rarity: 'COMMON',
    faction: 'VERDANT',
    element: 'NATURE',
    set: 'GENESIS',
    cost: 1,
    attack: 1,
    health: 1,
    keywords: [],
    abilities: [
      {
        id: 'sapling-tender-death',
        name: 'Last Planting',
        description: 'On death: summon a 1/1 Sapling.',
        trigger: 'ON_DEATH',
        effects: [
          { type: 'SUMMON', value: 1, target: 'FRIENDLY_PLAYER', summonCardId: TOKEN_SAPLING },
        ],
      },
    ],
  },
  {
    id: 20,
    slug: 'thornback-boar',
    name: 'Thornback Boar',
    description: 'A durable three-drop that survives the sweepers.',
    flavor: 'Twice the temper, half the sense, all of the bristles.',
    type: 'CREATURE',
    rarity: 'COMMON',
    faction: 'VERDANT',
    element: 'NATURE',
    set: 'GENESIS',
    cost: 3,
    attack: 3,
    health: 4,
    keywords: [],
    abilities: [],
  },
  {
    id: 21,
    slug: 'grovecall',
    name: 'Grovecall',
    description: 'Two bodies for two energy — fuel for every Verdant payoff.',
    flavor: 'The grove does not send heroes. It sends numbers.',
    type: 'SPELL',
    rarity: 'UNCOMMON',
    faction: 'VERDANT',
    element: 'NATURE',
    set: 'GENESIS',
    cost: 2,
    keywords: [],
    abilities: [
      {
        id: 'grovecall-summon',
        name: 'Grovecall',
        description: 'Summon two 1/1 Saplings.',
        trigger: 'ON_PLAY',
        effects: [
          { type: 'SUMMON', value: 2, target: 'FRIENDLY_PLAYER', summonCardId: TOKEN_SAPLING },
        ],
      },
    ],
  },
  {
    id: 22,
    slug: 'bloomwarden',
    name: 'Bloomwarden',
    description: 'Turns chip damage into a temporary problem.',
    flavor: 'Wounds close. Grudges do not.',
    type: 'CREATURE',
    rarity: 'UNCOMMON',
    faction: 'VERDANT',
    element: 'NATURE',
    set: 'GENESIS',
    cost: 4,
    attack: 3,
    health: 5,
    keywords: [],
    abilities: [
      {
        id: 'bloomwarden-aura',
        name: 'Second Bloom',
        description: 'Aura: your other creatures have Regenerate.',
        trigger: 'AURA',
        auraTarget: 'ALL_OTHER_FRIENDLY_CREATURES',
        effects: [
          {
            type: 'GRANT_KEYWORD',
            value: 1,
            target: 'ALL_OTHER_FRIENDLY_CREATURES',
            keyword: 'REGENERATE',
          },
        ],
      },
    ],
  },
  {
    id: 23,
    slug: 'wildgrowth',
    name: 'Wildgrowth',
    description: 'Makes one creature genuinely threatening.',
    flavor: 'Growth is not gentle. Ask any tree what it displaced.',
    type: 'SPELL',
    rarity: 'UNCOMMON',
    faction: 'VERDANT',
    element: 'NATURE',
    set: 'GENESIS',
    cost: 3,
    keywords: [],
    abilities: [
      {
        id: 'wildgrowth-buff',
        name: 'Wildgrowth',
        description: 'Give a friendly creature +2/+2 permanently.',
        trigger: 'ON_PLAY',
        effects: [
          { type: 'BUFF_ATTACK', value: 2, target: 'CHOSEN_FRIENDLY_CREATURE', permanent: true },
          { type: 'BUFF_HEALTH', value: 2, target: 'CHOSEN_FRIENDLY_CREATURE', permanent: true },
        ],
      },
    ],
  },
  {
    id: 24,
    slug: 'ancient-oakheart',
    name: 'Ancient Oakheart',
    description: 'A taunt that also lifts the board out of sweeper range.',
    flavor: 'It remembers when the mountain was a hill.',
    type: 'CREATURE',
    rarity: 'RARE',
    faction: 'VERDANT',
    element: 'NATURE',
    set: 'GENESIS',
    cost: 6,
    attack: 5,
    health: 7,
    keywords: ['TAUNT'],
    abilities: [
      {
        id: 'oakheart-thicken',
        name: 'Deep Roots',
        description: 'On play: give your other creatures +0/+2.',
        trigger: 'ON_PLAY',
        effects: [
          {
            type: 'BUFF_HEALTH',
            value: 2,
            target: 'ALL_OTHER_FRIENDLY_CREATURES',
            permanent: true,
          },
        ],
      },
    ],
  },
  {
    id: 25,
    slug: 'verdant-surge',
    name: 'Verdant Surge',
    description: 'The payoff the whole faction is building toward.',
    flavor: 'One season of growth, spent in a single afternoon.',
    type: 'SPELL',
    rarity: 'EPIC',
    faction: 'VERDANT',
    element: 'NATURE',
    set: 'GENESIS',
    cost: 5,
    keywords: [],
    abilities: [
      {
        id: 'verdant-surge-buff',
        name: 'Verdant Surge',
        description: 'Give your creatures +2/+1 permanently.',
        trigger: 'ON_PLAY',
        effects: [
          { type: 'BUFF_ATTACK', value: 2, target: 'ALL_FRIENDLY_CREATURES', permanent: true },
          { type: 'BUFF_HEALTH', value: 1, target: 'ALL_FRIENDLY_CREATURES', permanent: true },
        ],
      },
    ],
  },
  {
    id: 26,
    slug: 'sylvaeth-root-of-the-world',
    name: 'Sylvaeth, Root of the World',
    description: 'Rebuilds a swept board while making it bigger.',
    flavor: 'Cut it down and you have merely pruned.',
    type: 'CREATURE',
    rarity: 'LEGENDARY',
    faction: 'VERDANT',
    element: 'NATURE',
    set: 'GENESIS',
    cost: 7,
    attack: 6,
    health: 6,
    keywords: [],
    abilities: [
      {
        id: 'sylvaeth-aura',
        name: 'World Root',
        description: 'Aura: your other creatures have +1/+1.',
        trigger: 'AURA',
        auraTarget: 'ALL_OTHER_FRIENDLY_CREATURES',
        effects: [
          { type: 'BUFF_ATTACK', value: 1, target: 'ALL_OTHER_FRIENDLY_CREATURES' },
          { type: 'BUFF_HEALTH', value: 1, target: 'ALL_OTHER_FRIENDLY_CREATURES' },
        ],
      },
      {
        id: 'sylvaeth-sprout',
        name: 'Endless Sprouting',
        description: 'At the start of your turn: summon a 1/1 Sapling.',
        trigger: 'ON_TURN_START',
        effects: [
          { type: 'SUMMON', value: 1, target: 'FRIENDLY_PLAYER', summonCardId: TOKEN_SAPLING },
        ],
      },
    ],
  },
];
