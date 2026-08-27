import { ALL_CARDS, COLLECTIBLE_CARDS } from './registry.js';
import { DECK_RULES } from './rules.js';
import { STARTER_DECKS } from './starter.js';
import type { CardDefinition, Effect, Keyword, TargetSelector } from './types.js';
import { EFFECT_TYPES, TARGET_SELECTORS } from './types.js';

export interface SetValidationIssue {
  readonly severity: 'error' | 'warning';
  readonly cardId: number | null;
  readonly code: string;
  readonly message: string;
}

/** Selectors that require the player to nominate a target when playing the card. */
const CHOSEN_SELECTORS = new Set<TargetSelector>([
  'CHOSEN_CREATURE',
  'CHOSEN_FRIENDLY_CREATURE',
  'CHOSEN_ENEMY_CREATURE',
  'CHOSEN_ANY',
]);

/** Selectors that address a player rather than a board entity. */
const PLAYER_SELECTORS = new Set<TargetSelector>(['FRIENDLY_PLAYER', 'ENEMY_PLAYER']);

/** Effects that only make sense against a player. */
const PLAYER_ONLY_EFFECTS = new Set(['DRAW', 'DISCARD', 'GAIN_ENERGY', 'REDUCE_COST', 'SUMMON']);

/** Integer rounding on a stat curve is not free; one point either way is acceptable. */
const BUDGET_SLACK = 1;

/**
 * Keywords that convert directly into tempo or reach, and therefore cost stats.
 * TAUNT / ELUSIVE / REGENERATE are defensive or marginal and are priced at zero.
 */
const PREMIUM_KEYWORDS = new Set<Keyword>([
  'SWIFT',
  'WARD',
  'VENOM',
  'LIFESTEAL',
  'PIERCE',
  'STEALTH',
]);

/**
 * The stat budget a creature is allowed to spend.
 *
 * Base rate is `2 * cost + 1` — the industry-standard vanilla curve (a 2-drop
 * is a 3/2, a 3-drop is a 3/4). Text costs stats, so having any ability at all
 * spends 2 points and each premium keyword spends 1. One point of slack is
 * allowed on top, because rounding a curve to integers is not free.
 *
 * Legendaries are exempt: being above rate is the entire point of a card you
 * may only run one copy of.
 */
function statBudget(card: CardDefinition): number {
  const premium = card.keywords.filter((k) => PREMIUM_KEYWORDS.has(k)).length;
  const textCost = card.abilities.length > 0 ? 2 : 0;
  return card.cost * 2 + 1 - premium - textCost;
}

/**
 * Static integrity and balance analysis of the whole card set.
 *
 * This runs in CI and in the server's boot sequence. It is the reason a
 * designer can add a card as pure data with reasonable confidence: the checks
 * below encode the invariants the engine assumes but cannot enforce at runtime.
 */
export function validateCardSet(): readonly SetValidationIssue[] {
  const issues: SetValidationIssue[] = [];
  const err = (cardId: number | null, code: string, message: string): void => {
    issues.push({ severity: 'error', cardId, code, message });
  };
  const warn = (cardId: number | null, code: string, message: string): void => {
    issues.push({ severity: 'warning', cardId, code, message });
  };

  const seenIds = new Set<number>();
  const seenSlugs = new Set<string>();
  const seenAbilityIds = new Set<string>();

  for (const card of ALL_CARDS) {
    if (seenIds.has(card.id)) err(card.id, 'DUPLICATE_ID', `Duplicate card id ${card.id}`);
    seenIds.add(card.id);

    if (seenSlugs.has(card.slug)) err(card.id, 'DUPLICATE_SLUG', `Duplicate slug "${card.slug}"`);
    seenSlugs.add(card.slug);

    if (!/^[a-z0-9-]+$/.test(card.slug)) {
      err(card.id, 'BAD_SLUG', `Slug "${card.slug}" is not lowercase-kebab`);
    }

    const isToken = card.token === true;
    if (isToken !== card.id >= 900) {
      err(card.id, 'TOKEN_ID_RANGE', 'Token cards must use ids >= 900 and only token cards may');
    }

    if (card.cost < 0 || card.cost > 10) {
      err(card.id, 'COST_RANGE', `Cost ${card.cost} outside 0..10`);
    }

    // --- shape by card type -------------------------------------------------
    switch (card.type) {
      case 'CREATURE':
        if (card.attack === undefined || card.health === undefined) {
          err(card.id, 'MISSING_STATS', 'Creatures require both attack and health');
        } else {
          if (card.attack < 0) err(card.id, 'NEGATIVE_ATTACK', 'Attack cannot be negative');
          if (card.health < 1) err(card.id, 'BAD_HEALTH', 'Creature health must be at least 1');
          // Tokens are priced by the card that makes them, not by their own cost.
          if (!isToken && card.rarity !== 'LEGENDARY') {
            const budget = statBudget(card);
            const total = card.attack + card.health;
            const vanilla = card.abilities.length === 0 && card.keywords.length === 0;
            if (total > budget + BUDGET_SLACK) {
              warn(
                card.id,
                'OVER_BUDGET',
                `Stats ${card.attack}/${card.health} total ${total} exceed budget ${budget} (+${BUDGET_SLACK} slack) for cost ${card.cost}`,
              );
            }
            if (vanilla && total < budget - BUDGET_SLACK - 1) {
              warn(
                card.id,
                'UNDER_BUDGET',
                `Vanilla ${card.attack}/${card.health} is ${budget - total} below budget for cost ${card.cost}`,
              );
            }
          }
        }
        break;

      case 'STRUCTURE':
        if (card.health === undefined) {
          err(card.id, 'MISSING_STATS', 'Structures require health');
        } else if (card.health > card.cost * 2 + 1) {
          // A Structure cannot attack, so all of its budget is health.
          warn(
            card.id,
            'OVER_BUDGET',
            `Structure health ${card.health} exceeds ${card.cost * 2 + 1} for cost ${card.cost}`,
          );
        }
        if (card.attack !== undefined) {
          err(card.id, 'STRUCTURE_ATTACK', 'Structures cannot have an attack value');
        }
        break;

      case 'SPELL':
        if (card.attack !== undefined || card.health !== undefined) {
          err(card.id, 'SPELL_STATS', 'Spells cannot have attack or health');
        }
        if (card.abilities.length === 0) {
          err(card.id, 'SPELL_NO_EFFECT', 'A spell with no ability does nothing');
        }
        for (const ability of card.abilities) {
          if (ability.trigger !== 'ON_PLAY') {
            err(
              card.id,
              'SPELL_TRIGGER',
              `Spell abilities must trigger ON_PLAY, got ${ability.trigger}`,
            );
          }
        }
        break;

      case 'EQUIPMENT':
        if (card.attack === undefined && card.health === undefined && card.keywords.length === 0) {
          err(card.id, 'EQUIPMENT_NO_EFFECT', 'Equipment must grant stats or a keyword');
        }
        break;
    }

    // --- abilities ----------------------------------------------------------
    for (const ability of card.abilities) {
      if (seenAbilityIds.has(ability.id)) {
        err(card.id, 'DUPLICATE_ABILITY_ID', `Duplicate ability id "${ability.id}"`);
      }
      seenAbilityIds.add(ability.id);

      if (ability.effects.length === 0) {
        err(card.id, 'EMPTY_ABILITY', `Ability "${ability.id}" has no effects`);
      }

      const isAura = ability.trigger === 'AURA';
      if (isAura && ability.auraTarget === undefined) {
        err(card.id, 'AURA_NO_TARGET', `Aura "${ability.id}" needs auraTarget`);
      }

      for (const effect of ability.effects) {
        validateEffect(card, ability.id, effect, isAura, err);
      }

      // A card that requires a target must be playable: an ON_PLAY chosen-target
      // effect on a card with no other effect is a dead card when the board is
      // empty, so the engine treats those cards as unplayable rather than
      // wasting the player's energy. Flag spells where that is the *only* mode.
      if (
        card.type === 'SPELL' &&
        ability.effects.every((e) => CHOSEN_SELECTORS.has(e.target)) &&
        ability.effects.every((e) => e.target !== 'CHOSEN_ANY')
      ) {
        warn(
          card.id,
          'CONDITIONALLY_DEAD',
          `Spell "${card.name}" is unplayable with no legal target; the engine will hide it`,
        );
      }
    }
  }

  // --- set-level checks -----------------------------------------------------
  const collectibleIds = COLLECTIBLE_CARDS.map((c) => c.id).sort((a, b) => a - b);
  collectibleIds.forEach((id, index) => {
    if (id !== index + 1) {
      err(
        id,
        'ID_NOT_CONTIGUOUS',
        `Collectible ids must be contiguous from 1; found ${id} at position ${index + 1}`,
      );
    }
  });

  if (COLLECTIBLE_CARDS.length < 40) {
    err(
      null,
      'SET_TOO_SMALL',
      `The set has ${COLLECTIBLE_CARDS.length} collectible cards, minimum 40`,
    );
  }

  // Every summoned token must exist and must actually be a token.
  for (const card of ALL_CARDS) {
    for (const ability of card.abilities) {
      for (const effect of ability.effects) {
        if (effect.type !== 'SUMMON') continue;
        const target = ALL_CARDS.find((c) => c.id === effect.summonCardId);
        if (!target) {
          err(card.id, 'SUMMON_UNKNOWN', `Summons unknown card id ${String(effect.summonCardId)}`);
        } else if (target.token !== true) {
          err(card.id, 'SUMMON_NON_TOKEN', `Summons non-token card "${target.slug}"`);
        }
      }
    }
  }

  // Starter decks must be legal under the deck rules they ship with.
  for (const deck of STARTER_DECKS) {
    const total = deck.cards.reduce((sum, entry) => sum + entry.count, 0);
    if (total !== DECK_RULES.size) {
      err(
        null,
        'STARTER_SIZE',
        `Starter deck "${deck.key}" has ${total} cards, expected ${DECK_RULES.size}`,
      );
    }
    const factions = new Set<string>();
    let creatures = 0;
    for (const entry of deck.cards) {
      const card = COLLECTIBLE_CARDS.find((c) => c.id === entry.cardId);
      if (!card) {
        err(
          null,
          'STARTER_UNKNOWN_CARD',
          `Starter deck "${deck.key}" references unknown card ${entry.cardId}`,
        );
        continue;
      }
      const limit =
        card.rarity === 'LEGENDARY' ? DECK_RULES.maxCopiesLegendary : DECK_RULES.maxCopiesDefault;
      if (entry.count > limit) {
        err(
          null,
          'STARTER_COPY_LIMIT',
          `Starter deck "${deck.key}" has ${entry.count}x ${card.slug} (limit ${limit})`,
        );
      }
      if (card.faction !== 'NEUTRAL') factions.add(card.faction);
      if (card.type === 'CREATURE') creatures += entry.count;
    }
    if (factions.size > DECK_RULES.maxNonNeutralFactions) {
      err(
        null,
        'STARTER_MULTI_FACTION',
        `Starter deck "${deck.key}" mixes factions: ${[...factions].join(', ')}`,
      );
    }
    if (creatures < DECK_RULES.minCreatures) {
      err(
        null,
        'STARTER_TOO_FEW_CREATURES',
        `Starter deck "${deck.key}" has ${creatures} creatures, minimum ${DECK_RULES.minCreatures}`,
      );
    }
  }

  return issues;
}

function validateEffect(
  card: CardDefinition,
  abilityId: string,
  effect: Effect,
  isAura: boolean,
  err: (cardId: number | null, code: string, message: string) => void,
): void {
  if (!(EFFECT_TYPES as readonly string[]).includes(effect.type)) {
    err(card.id, 'UNKNOWN_EFFECT', `Unknown effect type "${effect.type}" in "${abilityId}"`);
  }
  if (!(TARGET_SELECTORS as readonly string[]).includes(effect.target)) {
    err(card.id, 'UNKNOWN_SELECTOR', `Unknown target "${effect.target}" in "${abilityId}"`);
  }
  if (effect.value < 0) {
    err(card.id, 'NEGATIVE_VALUE', `Effect value ${effect.value} in "${abilityId}" must be >= 0`);
  }
  if (effect.type === 'SUMMON' && effect.summonCardId === undefined) {
    err(card.id, 'SUMMON_NO_CARD', `SUMMON in "${abilityId}" has no summonCardId`);
  }
  if (effect.type === 'GRANT_KEYWORD' && effect.keyword === undefined) {
    err(card.id, 'GRANT_NO_KEYWORD', `GRANT_KEYWORD in "${abilityId}" has no keyword`);
  }

  const targetsPlayer = PLAYER_SELECTORS.has(effect.target);
  if (PLAYER_ONLY_EFFECTS.has(effect.type) && !targetsPlayer) {
    err(
      card.id,
      'EFFECT_TARGET_MISMATCH',
      `${effect.type} in "${abilityId}" must target a player, got ${effect.target}`,
    );
  }
  if (!PLAYER_ONLY_EFFECTS.has(effect.type) && targetsPlayer) {
    err(
      card.id,
      'EFFECT_TARGET_MISMATCH',
      `${effect.type} in "${abilityId}" cannot target a player`,
    );
  }

  if (isAura) {
    // Auras are recomputed every mutation. A one-shot effect inside an aura
    // would re-apply on every recompute — Ward would become permanent immunity
    // and DAMAGE would be an infinite loop. Only continuous modifiers are legal.
    const continuous = new Set(['BUFF_ATTACK', 'BUFF_HEALTH', 'GRANT_KEYWORD', 'REDUCE_COST']);
    if (!continuous.has(effect.type)) {
      err(
        card.id,
        'AURA_ONESHOT',
        `Aura "${abilityId}" uses one-shot effect ${effect.type}; auras must be continuous modifiers`,
      );
    }
    if (effect.type === 'GRANT_KEYWORD' && effect.keyword === 'WARD') {
      err(
        card.id,
        'AURA_GRANTS_WARD',
        `Aura "${abilityId}" grants WARD, which would refresh every recompute and become permanent immunity`,
      );
    }
  }

  if (!isAura && CHOSEN_SELECTORS.has(effect.target) && card.type === 'CREATURE') {
    // Fine, but the engine must ask for a target when the creature is played.
    // Recorded here so the check exists if the rule ever changes.
  }
}
