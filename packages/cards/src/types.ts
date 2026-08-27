/**
 * The card type system.
 *
 * Everything a card can *do* is expressed as structured data in this file's
 * vocabulary. The battle engine implements one handler per `EffectType` and one
 * resolver per `TargetSelector`; adding a card never requires touching the
 * engine, only adding a definition.
 */

// ---------------------------------------------------------------------------
// Taxonomy
// ---------------------------------------------------------------------------

export const RARITIES = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY'] as const;
export type Rarity = (typeof RARITIES)[number];

export const CARD_TYPES = ['CREATURE', 'SPELL', 'EQUIPMENT', 'STRUCTURE'] as const;
export type CardType = (typeof CARD_TYPES)[number];

export const FACTIONS = [
  'NEUTRAL',
  'EMBERFORGE',
  'VERDANT',
  'TIDEBORN',
  'IRONCLAD',
  'UMBRAL',
] as const;
export type Faction = (typeof FACTIONS)[number];

export const ELEMENTS = ['FIRE', 'NATURE', 'WATER', 'METAL', 'SHADOW', 'ARCANE', 'LIGHT'] as const;
export type Element = (typeof ELEMENTS)[number];

/**
 * Keywords are *static* properties an entity carries. They are checked by the
 * combat and targeting rules rather than executed as effects.
 *
 * - `TAUNT`      enemy attackers must resolve this before anything behind it
 * - `SWIFT`      may attack the turn it arrives (no summoning sickness)
 * - `WARD`       the next instance of damage against it is nullified
 * - `LIFESTEAL`  damage it deals heals its controller's hero for the same amount
 * - `VENOM`      any damage it deals to a creature destroys that creature
 * - `STEALTH`    cannot be targeted by the enemy until it attacks or is silenced
 * - `PIERCE`     damage in excess of the blocker's health hits the enemy hero
 * - `ELUSIVE`    cannot be targeted by spells or equipment (attacks still work)
 * - `REGENERATE` restores 1 health at the end of its controller's turn
 */
export const KEYWORDS = [
  'TAUNT',
  'SWIFT',
  'WARD',
  'LIFESTEAL',
  'VENOM',
  'STEALTH',
  'PIERCE',
  'ELUSIVE',
  'REGENERATE',
] as const;
export type Keyword = (typeof KEYWORDS)[number];

// ---------------------------------------------------------------------------
// Effects
// ---------------------------------------------------------------------------

export const EFFECT_TYPES = [
  'DAMAGE',
  'HEAL',
  'DRAW',
  'BUFF_ATTACK',
  'BUFF_HEALTH',
  'REDUCE_COST',
  'DESTROY',
  'SUMMON',
  'SILENCE',
  'FREEZE',
  'POISON',
  'BURN',
  'SHIELD',
  'STEAL',
  'DISCARD',
  'GAIN_ENERGY',
  'GRANT_KEYWORD',
] as const;
export type EffectType = (typeof EFFECT_TYPES)[number];

/**
 * Where an effect lands.
 *
 * `*_CHOSEN` selectors require the player to nominate a target when the card is
 * played; every other selector is resolved by the engine and therefore needs no
 * player input (and no client trust).
 */
export const TARGET_SELECTORS = [
  'SELF',
  'TRIGGER_SOURCE',
  'CHOSEN_CREATURE',
  'CHOSEN_FRIENDLY_CREATURE',
  'CHOSEN_ENEMY_CREATURE',
  'CHOSEN_ANY',
  'FRIENDLY_HERO',
  'ENEMY_HERO',
  'ALL_FRIENDLY_CREATURES',
  'ALL_ENEMY_CREATURES',
  'ALL_CREATURES',
  'ALL_OTHER_FRIENDLY_CREATURES',
  'RANDOM_ENEMY_CREATURE',
  'RANDOM_FRIENDLY_CREATURE',
  'ADJACENT_FRIENDLY_CREATURES',
  'FRIENDLY_PLAYER',
  'ENEMY_PLAYER',
] as const;
export type TargetSelector = (typeof TARGET_SELECTORS)[number];

/** Narrows a multi-target selector. All present fields must match. */
export interface TargetFilter {
  readonly maxCost?: number;
  readonly minCost?: number;
  readonly maxAttack?: number;
  readonly minAttack?: number;
  readonly element?: Element;
  readonly faction?: Faction;
  readonly hasKeyword?: Keyword;
  readonly cardType?: CardType;
  /** Only entities that have already lost health. */
  readonly damaged?: boolean;
}

export interface Effect {
  readonly type: EffectType;
  /** Magnitude. Damage amount, cards drawn, buff size, freeze turns, … */
  readonly value: number;
  readonly target: TargetSelector;
  readonly filter?: TargetFilter;
  /** For `SUMMON`: the card id of the token to create. */
  readonly summonCardId?: number;
  /** For `GRANT_KEYWORD`: which keyword to grant. */
  readonly keyword?: Keyword;
  /** For `BUFF_*`: whether the buff lasts past this turn. Defaults to true. */
  readonly permanent?: boolean;
}

export const TRIGGERS = [
  'ON_PLAY',
  'ON_DEATH',
  'ON_TURN_START',
  'ON_TURN_END',
  'ON_DAMAGED',
  'ON_ATTACK',
  'ON_ALLY_DEATH',
  'AURA',
] as const;
export type Trigger = (typeof TRIGGERS)[number];

/**
 * A named bundle of effects fired by one trigger.
 *
 * `AURA` abilities are special: they are never "fired". The engine recomputes
 * all active auras from scratch after every mutation, which is what keeps buff
 * bookkeeping from drifting over a long match.
 */
export interface Ability {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly trigger: Trigger;
  readonly effects: readonly Effect[];
  /** AURA only — which entities the continuous buff applies to. */
  readonly auraTarget?: TargetSelector;
  readonly auraFilter?: TargetFilter;
}

// ---------------------------------------------------------------------------
// Cards
// ---------------------------------------------------------------------------

export interface CardDefinition {
  /** Stable numeric id. Doubles as the ERC-1155 `tokenId` for collectible cards. */
  readonly id: number;
  /** URL-safe unique key, used for artwork filenames and human-readable logs. */
  readonly slug: string;
  readonly name: string;
  readonly description: string;
  readonly flavor: string;
  readonly type: CardType;
  readonly rarity: Rarity;
  readonly faction: Faction;
  readonly element: Element;
  readonly set: string;
  readonly cost: number;
  /** CREATURE / EQUIPMENT only. */
  readonly attack?: number;
  /** CREATURE / STRUCTURE only. Equipment uses `attack`/`health` as modifiers. */
  readonly health?: number;
  readonly keywords: readonly Keyword[];
  readonly abilities: readonly Ability[];
  /**
   * Tokens are engine-only cards created by `SUMMON`. They are never minted,
   * never appear in a collection, and cannot be put in a deck.
   */
  readonly token?: boolean;
}

/** Maximum number of copies that will ever exist on-chain, by rarity. */
export const MAX_SUPPLY_BY_RARITY: Readonly<Record<Rarity, number>> = {
  COMMON: 100_000,
  UNCOMMON: 50_000,
  RARE: 20_000,
  EPIC: 5_000,
  LEGENDARY: 1_000,
};

/** Deck-building copy limit, by rarity. */
export const MAX_COPIES_BY_RARITY: Readonly<Record<Rarity, number>> = {
  COMMON: 2,
  UNCOMMON: 2,
  RARE: 2,
  EPIC: 2,
  LEGENDARY: 1,
};

/** Shard cost to craft / value gained from disenchanting, by rarity. */
export const CRAFT_COST_BY_RARITY: Readonly<Record<Rarity, number>> = {
  COMMON: 40,
  UNCOMMON: 100,
  RARE: 400,
  EPIC: 1_200,
  LEGENDARY: 3_200,
};

export const DISENCHANT_VALUE_BY_RARITY: Readonly<Record<Rarity, number>> = {
  COMMON: 5,
  UNCOMMON: 20,
  RARE: 50,
  EPIC: 150,
  LEGENDARY: 400,
};

export const FACTION_THEME: Readonly<
  Record<Faction, { readonly label: string; readonly element: Element; readonly blurb: string }>
> = {
  NEUTRAL: {
    label: 'Wandering',
    element: 'ARCANE',
    blurb: 'Sellswords and drifters who answer to coin rather than colours.',
  },
  EMBERFORGE: {
    label: 'Emberforge',
    element: 'FIRE',
    blurb: 'Burn fast, burn everything. Reach lethal before the fuel runs out.',
  },
  VERDANT: {
    label: 'Verdant Pact',
    element: 'NATURE',
    blurb: 'Grow wide, grow tall. Small things that become large problems.',
  },
  TIDEBORN: {
    label: 'Tideborn',
    element: 'WATER',
    blurb: 'Freeze the board, draw the cards, win the long game.',
  },
  IRONCLAD: {
    label: 'Ironclad Dominion',
    element: 'METAL',
    blurb: 'Armour, structures and taunts. Outlast, then grind forward.',
  },
  UMBRAL: {
    label: 'Umbral Covenant',
    element: 'SHADOW',
    blurb: 'Trade life for tempo. Poison, theft and sacrifice.',
  },
};
