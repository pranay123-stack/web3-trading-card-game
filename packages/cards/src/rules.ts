/**
 * Deck-format and match constants shared by the engine, the server's deck
 * validator and the deck builder UI. One definition, three consumers — a deck
 * that the builder shows as legal is legal at the server and in the engine.
 */
export const DECK_RULES = {
  /** Decks are a fixed size, not a range: variance in deck size is variance in draw quality. */
  size: 30,
  maxCopiesDefault: 2,
  maxCopiesLegendary: 1,
  /** A deck may contain exactly one non-neutral faction, plus neutral cards. */
  maxNonNeutralFactions: 1,
  /** Tokens and cards outside the legal sets can never be included. */
  allowTokens: false,
  minCreatures: 8,
} as const;

export const MATCH_RULES = {
  startingHeroHealth: 30,
  maxHeroHealth: 30,
  startingHandFirstPlayer: 3,
  startingHandSecondPlayer: 4,
  maxHandSize: 10,
  maxBoardSize: 7,
  startingEnergy: 1,
  energyGainPerTurn: 1,
  maxEnergy: 10,
  /** Turns are counted per player action-phase; 100 half-turns ends in a draw. */
  maxTurns: 100,
  turnSeconds: 75,
  /** Mulligan: how many of the opening hand may be swapped once, before turn 1. */
  mulliganLimit: 3,
  /** Damage taken on the Nth draw from an empty deck. */
  fatigueBase: 1,
} as const;
