import { STARTER_DECKS as SETS } from '@aetherforge/cards';

export const STARTER_DECKS = SETS;

export function expandDeckEntries(entries: readonly { cardId: number; count: number }[]): number[] {
  const out: number[] = [];
  for (const entry of entries) {
    for (let i = 0; i < entry.count; i += 1) out.push(entry.cardId);
  }
  return out;
}
