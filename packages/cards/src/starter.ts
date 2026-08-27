import type { Faction } from './types.js';

export interface DeckEntry {
  readonly cardId: number;
  readonly count: number;
}

export interface StarterDeck {
  readonly key: string;
  readonly name: string;
  readonly faction: Exclude<Faction, 'NEUTRAL'>;
  readonly description: string;
  readonly cards: readonly DeckEntry[];
}

/**
 * Five 30-card decks, one per faction, each a full playset: eight neutral
 * designs and seven faction designs, two copies of each.
 *
 * The neutral half is chosen *per deck* rather than shared. An identical
 * neutral core would make every starter deck 53% the same list, and — measured
 * across 2,000 simulated matches — handing the defensive faction the same pile
 * of neutral Taunts everyone else got pushed its win rate to nearly 70%. Giving
 * each deck the neutrals its plan actually wants is both better play and better
 * balance: the aggressive deck gets cheap bodies and cost reduction, the
 * control deck gets card draw and ramp, and the wall deck gets *no* extra
 * walls.
 *
 * Legendaries are deliberately absent: they are the reward from crafting, the
 * marketplace and season prizes, not the welcome gift.
 */
export const STARTER_DECKS: readonly StarterDeck[] = [
  {
    key: 'emberforge-rush',
    name: 'Emberforge Rush',
    faction: 'EMBERFORGE',
    description:
      'Cheap attackers, direct damage and cost reduction. Close the game before turn ten.',
    cards: [
      // Neutral: curve fillers and reach enablers.
      { cardId: 1, count: 2 }, // Wandering Scout
      { cardId: 2, count: 2 }, // Hearthwarden
      { cardId: 3, count: 2 }, // Ironpath Mercenary
      { cardId: 4, count: 2 }, // Sellsword Captain
      { cardId: 5, count: 2 }, // Relic Hunter
      { cardId: 6, count: 2 }, // Aether Adept
      { cardId: 52, count: 2 }, // Sundering Word
      { cardId: 53, count: 2 }, // Quartermaster Ledger
      // Faction
      { cardId: 11, count: 2 }, // Cinder Imp
      { cardId: 12, count: 2 }, // Emberfist Brawler
      { cardId: 13, count: 2 }, // Scorch
      { cardId: 14, count: 2 }, // Flame Herald
      { cardId: 15, count: 2 }, // Magma Hurler
      { cardId: 16, count: 2 }, // Pyre Rite
      { cardId: 17, count: 2 }, // Ashfall Drake
    ],
  },
  {
    key: 'verdant-swarm',
    name: 'Verdant Swarm',
    faction: 'VERDANT',
    description: 'Flood the board with small bodies, then make all of them large at once.',
    cards: [
      { cardId: 1, count: 2 }, // Wandering Scout
      { cardId: 2, count: 2 }, // Hearthwarden
      { cardId: 3, count: 2 }, // Ironpath Mercenary
      { cardId: 4, count: 2 }, // Sellsword Captain
      { cardId: 5, count: 2 }, // Relic Hunter
      { cardId: 6, count: 2 }, // Aether Adept
      { cardId: 7, count: 2 }, // Vault Sentinel
      { cardId: 8, count: 2 }, // Bulwark Colossus
      { cardId: 19, count: 2 }, // Sapling Tender
      { cardId: 20, count: 2 }, // Thornback Boar
      { cardId: 21, count: 2 }, // Grovecall
      { cardId: 22, count: 2 }, // Bloomwarden
      { cardId: 23, count: 2 }, // Wildgrowth
      { cardId: 24, count: 2 }, // Ancient Oakheart
      { cardId: 25, count: 2 }, // Verdant Surge
    ],
  },
  {
    key: 'tideborn-control',
    name: 'Tideborn Control',
    faction: 'TIDEBORN',
    description: 'Freeze what you cannot kill, draw more cards than they do, win late.',
    cards: [
      { cardId: 2, count: 2 }, // Hearthwarden
      { cardId: 4, count: 2 }, // Sellsword Captain
      { cardId: 6, count: 2 }, // Aether Adept
      { cardId: 7, count: 2 }, // Vault Sentinel
      { cardId: 8, count: 2 }, // Bulwark Colossus
      { cardId: 9, count: 2 }, // Chronicle of Ash
      { cardId: 51, count: 2 }, // Aether Well
      { cardId: 52, count: 2 }, // Sundering Word
      { cardId: 27, count: 2 }, // Tidepool Sprite
      { cardId: 28, count: 2 }, // Frostbind
      { cardId: 29, count: 2 }, // Current Reader
      { cardId: 30, count: 2 }, // Glacial Warden
      { cardId: 31, count: 2 }, // Deepwater Oracle
      { cardId: 32, count: 2 }, // Riptide Ritual
      { cardId: 33, count: 2 }, // Abyssal Leviathan
    ],
  },
  {
    key: 'ironclad-bulwark',
    name: 'Ironclad Bulwark',
    faction: 'IRONCLAD',
    description: 'Taunts, Structures and Ward. Make every attack a bad trade.',
    cards: [
      // No neutral Taunts: the faction already brings more than enough.
      { cardId: 1, count: 2 }, // Wandering Scout
      { cardId: 3, count: 2 }, // Ironpath Mercenary
      { cardId: 4, count: 2 }, // Sellsword Captain
      { cardId: 5, count: 2 }, // Relic Hunter
      { cardId: 6, count: 2 }, // Aether Adept
      { cardId: 9, count: 2 }, // Chronicle of Ash
      { cardId: 51, count: 2 }, // Aether Well
      { cardId: 52, count: 2 }, // Sundering Word
      { cardId: 35, count: 2 }, // Ironclad Recruit
      { cardId: 36, count: 2 }, // Bastion Wall
      { cardId: 37, count: 2 }, // Forge Plating
      { cardId: 38, count: 2 }, // Shieldbearer Adjutant
      { cardId: 39, count: 2 }, // Siege Engine
      { cardId: 40, count: 2 }, // Aegis Foundry
      { cardId: 41, count: 2 }, // Colossus Frame
    ],
  },
  {
    key: 'umbral-covenant',
    name: 'Umbral Covenant',
    faction: 'UMBRAL',
    description: 'Pay in health and cards for removal nobody else has.',
    cards: [
      { cardId: 1, count: 2 }, // Wandering Scout
      { cardId: 3, count: 2 }, // Ironpath Mercenary
      { cardId: 4, count: 2 }, // Sellsword Captain
      { cardId: 5, count: 2 }, // Relic Hunter
      { cardId: 6, count: 2 }, // Aether Adept
      { cardId: 9, count: 2 }, // Chronicle of Ash
      { cardId: 52, count: 2 }, // Sundering Word
      { cardId: 53, count: 2 }, // Quartermaster Ledger
      { cardId: 43, count: 2 }, // Gloom Stalker
      { cardId: 44, count: 2 }, // Nightblade Cultist
      { cardId: 45, count: 2 }, // Soul Tithe
      { cardId: 46, count: 2 }, // Venomfang Lurker
      { cardId: 47, count: 2 }, // Grave Whisper
      { cardId: 48, count: 2 }, // Shadow Broker
      { cardId: 49, count: 2 }, // Plaguebearer
    ],
  },
];

/**
 * What a wallet receives when it claims the starter pack for a faction: exactly
 * the deck, as a full playset. The player can start a match immediately and can
 * still rebuild within the pool, because every design arrives at its legal
 * maximum of two copies.
 */
export function starterGrantFor(deckKey: string): readonly DeckEntry[] {
  const deck = STARTER_DECKS.find((d) => d.key === deckKey);
  if (!deck) throw new Error(`Unknown starter deck: ${deckKey}`);
  return [...deck.cards].sort((a, b) => a.cardId - b.cardId);
}
