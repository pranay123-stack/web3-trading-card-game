import { z } from 'zod';

/**
 * REST request schemas and response shapes.
 *
 * Fastify validates request bodies with these before a handler runs. Response
 * types are interfaces rather than schemas for the same reason as the WS
 * protocol: the server is the only producer.
 */

// ---------------------------------------------------------------------------
// Auth
// ---------------------------------------------------------------------------

export const addressSchema = z
  .string()
  .regex(/^0x[a-fA-F0-9]{40}$/, 'Must be a 0x-prefixed 20-byte address');

export const nonceRequestSchema = z.object({ address: addressSchema });

export const verifyRequestSchema = z.object({
  message: z.string().min(1).max(4096),
  signature: z
    .string()
    .regex(/^0x[a-fA-F0-9]+$/)
    .max(1024),
});

export const refreshRequestSchema = z.object({ refreshToken: z.string().min(16).max(512) });

export interface AuthTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresIn: number;
}

export interface SessionUser {
  readonly id: string;
  readonly address: string;
  readonly displayName: string;
  readonly level: number;
  readonly xp: number;
  readonly shards: number;
  readonly rating: number;
  readonly rank: string;
  readonly hasClaimedStarter: boolean;
}

// ---------------------------------------------------------------------------
// Decks
// ---------------------------------------------------------------------------

export const deckCardSchema = z.object({
  cardId: z.number().int().positive().max(899),
  count: z.number().int().min(1).max(2),
});

export const createDeckSchema = z.object({
  name: z.string().trim().min(1).max(40),
  cards: z.array(deckCardSchema).min(1).max(30),
});

export const updateDeckSchema = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  cards: z.array(deckCardSchema).min(1).max(30).optional(),
});

export interface DeckSummary {
  readonly id: string;
  readonly name: string;
  readonly faction: string | null;
  readonly cardCount: number;
  readonly isValid: boolean;
  readonly isActive: boolean;
  readonly updatedAt: string;
  readonly cards: readonly { cardId: number; count: number }[];
  readonly errors: readonly { code: string; message: string; cardId?: number }[];
}

// ---------------------------------------------------------------------------
// Collection and starter pack
// ---------------------------------------------------------------------------

export const claimStarterSchema = z.object({ deckKey: z.string().min(1).max(64) });

export interface StarterVoucher {
  readonly recipient: string;
  readonly cardIds: readonly number[];
  readonly amounts: readonly number[];
  readonly nonce: string;
  readonly deadline: number;
  readonly signature: string;
  readonly contract: string;
  readonly chainId: number;
}

export interface OwnedCard {
  readonly cardId: number;
  readonly quantity: number;
}

// ---------------------------------------------------------------------------
// Marketplace
// ---------------------------------------------------------------------------

export const marketplaceQuerySchema = z.object({
  search: z.string().trim().max(60).optional(),
  rarity: z.string().max(20).optional(),
  faction: z.string().max(20).optional(),
  cardType: z.string().max(20).optional(),
  minPrice: z.coerce.number().nonnegative().optional(),
  maxPrice: z.coerce.number().nonnegative().optional(),
  sort: z.enum(['PRICE_ASC', 'PRICE_DESC', 'NEWEST', 'RARITY']).default('NEWEST'),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(60).default(24),
});
export type MarketplaceQuery = z.infer<typeof marketplaceQuerySchema>;

export interface MarketplaceListingDto {
  readonly listingId: string;
  readonly cardId: number;
  readonly seller: string;
  readonly amount: number;
  readonly unitPriceWei: string;
  readonly expiresAt: string | null;
  readonly createdAt: string;
  readonly txHash: string;
}

export interface Paginated<T> {
  readonly items: readonly T[];
  readonly page: number;
  readonly pageSize: number;
  readonly total: number;
  readonly totalPages: number;
}

// ---------------------------------------------------------------------------
// Leaderboard, matches, progression
// ---------------------------------------------------------------------------

export const leaderboardQuerySchema = z.object({
  scope: z.enum(['GLOBAL', 'WEEKLY', 'SEASON']).default('SEASON'),
  page: z.coerce.number().int().min(1).max(500).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export interface LeaderboardRow {
  readonly position: number;
  readonly userId: string;
  readonly address: string;
  readonly displayName: string;
  readonly rating: number;
  readonly rank: string;
  readonly wins: number;
  readonly losses: number;
  readonly draws: number;
  readonly winRate: number;
  readonly streak: number;
  readonly level: number;
}

export const matchHistoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(500).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export interface MatchHistoryRow {
  readonly id: string;
  readonly mode: string;
  readonly result: 'WIN' | 'LOSS' | 'DRAW';
  readonly opponentName: string;
  readonly opponentAddress: string | null;
  readonly opponentIsBot: boolean;
  readonly ratingDelta: number;
  readonly xpGained: number;
  readonly turns: number;
  readonly endedAt: string;
  readonly deckName: string | null;
}

export interface QuestDto {
  readonly id: string;
  readonly key: string;
  readonly name: string;
  readonly description: string;
  readonly cadence: 'DAILY' | 'WEEKLY';
  readonly target: number;
  readonly progress: number;
  readonly completed: boolean;
  readonly claimed: boolean;
  readonly xpReward: number;
  readonly shardReward: number;
  readonly expiresAt: string;
}

export interface AchievementDto {
  readonly key: string;
  readonly name: string;
  readonly description: string;
  readonly category: string;
  readonly target: number;
  readonly progress: number;
  readonly unlocked: boolean;
  readonly unlockedAt: string | null;
  readonly xpReward: number;
  readonly shardReward: number;
}

export interface ProfileDto {
  readonly userId: string;
  readonly address: string;
  readonly displayName: string;
  readonly level: number;
  readonly xp: number;
  readonly xpIntoLevel: number;
  readonly xpForLevel: number;
  readonly shards: number;
  readonly rating: number;
  readonly rank: string;
  readonly wins: number;
  readonly losses: number;
  readonly draws: number;
  readonly winRate: number;
  readonly streak: number;
  readonly bestStreak: number;
  readonly matchesPlayed: number;
  readonly collectionSize: number;
  readonly uniqueCards: number;
  readonly favouriteDeck: string | null;
  readonly achievementsUnlocked: number;
  readonly achievementsTotal: number;
  readonly joinedAt: string;
}
