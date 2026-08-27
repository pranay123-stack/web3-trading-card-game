import type { Faction, Rarity } from '@aetherforge/cards';

/**
 * Colour lookups shared by every card surface.
 *
 * Kept as static Tailwind class strings rather than computed template literals
 * because Tailwind can only see classes that appear literally in the source —
 * a `bg-rarity-${rarity}` would be purged out of the build.
 */
export const RARITY_TEXT: Readonly<Record<Rarity, string>> = {
  COMMON: 'text-rarity-common',
  UNCOMMON: 'text-rarity-uncommon',
  RARE: 'text-rarity-rare',
  EPIC: 'text-rarity-epic',
  LEGENDARY: 'text-rarity-legendary',
};

export const RARITY_BORDER: Readonly<Record<Rarity, string>> = {
  COMMON: 'border-rarity-common/45',
  UNCOMMON: 'border-rarity-uncommon/55',
  RARE: 'border-rarity-rare/60',
  EPIC: 'border-rarity-epic/65',
  LEGENDARY: 'border-rarity-legendary/75',
};

export const RARITY_GLOW: Readonly<Record<Rarity, string>> = {
  COMMON: '',
  UNCOMMON: 'shadow-[0_0_18px_-6px_rgba(99,192,138,0.55)]',
  RARE: 'shadow-[0_0_20px_-6px_rgba(79,159,224,0.6)]',
  EPIC: 'shadow-[0_0_24px_-6px_rgba(168,112,232,0.65)]',
  LEGENDARY: 'shadow-[0_0_30px_-6px_rgba(240,182,74,0.8)]',
};

export const RARITY_HEX: Readonly<Record<Rarity, string>> = {
  COMMON: '#9aa3b2',
  UNCOMMON: '#63c08a',
  RARE: '#4f9fe0',
  EPIC: '#a870e8',
  LEGENDARY: '#f0b64a',
};

export const FACTION_TEXT: Readonly<Record<Faction, string>> = {
  NEUTRAL: 'text-faction-neutral',
  EMBERFORGE: 'text-faction-emberforge',
  VERDANT: 'text-faction-verdant',
  TIDEBORN: 'text-faction-tideborn',
  IRONCLAD: 'text-faction-ironclad',
  UMBRAL: 'text-faction-umbral',
};

export const FACTION_BG: Readonly<Record<Faction, string>> = {
  NEUTRAL: 'bg-faction-neutral/15',
  EMBERFORGE: 'bg-faction-emberforge/15',
  VERDANT: 'bg-faction-verdant/15',
  TIDEBORN: 'bg-faction-tideborn/15',
  IRONCLAD: 'bg-faction-ironclad/15',
  UMBRAL: 'bg-faction-umbral/15',
};

export const FACTION_HEX: Readonly<Record<Faction, string>> = {
  NEUTRAL: '#8b93a7',
  EMBERFORGE: '#e0521c',
  VERDANT: '#3f9b52',
  TIDEBORN: '#2b8fb8',
  IRONCLAD: '#9aa4b2',
  UMBRAL: '#8b5fc0',
};

export const RANK_HEX: Readonly<Record<string, string>> = {
  BRONZE: '#b07a48',
  SILVER: '#a9b4c2',
  GOLD: '#e3b23c',
  PLATINUM: '#5fd0c3',
  DIAMOND: '#6aa9ff',
  MASTER: '#b06ae8',
  GRANDMASTER: '#ff6b4a',
};

/** One-line explanations, shown on hover anywhere a keyword appears. */
export const KEYWORD_HELP: Readonly<Record<string, string>> = {
  TAUNT: 'Enemies must attack this before anything behind it.',
  SWIFT: 'Can attack the turn it arrives.',
  WARD: 'The next damage it takes is prevented.',
  LIFESTEAL: 'Damage it deals heals your hero for the same amount.',
  VENOM: 'Any damage it deals to a creature destroys that creature.',
  STEALTH: 'Cannot be targeted by the enemy until it attacks.',
  PIERCE: 'Damage beyond the blocker carries through to the enemy hero.',
  ELUSIVE: 'Cannot be targeted by enemy spells or equipment.',
  REGENERATE: 'Restores 1 health at the end of your turn.',
};
