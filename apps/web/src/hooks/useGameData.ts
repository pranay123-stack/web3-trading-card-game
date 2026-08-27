'use client';

import type {
  AchievementDto,
  DeckSummary,
  LeaderboardRow,
  MarketplaceListingDto,
  MatchHistoryRow,
  OwnedCard,
  ProfileDto,
  QuestDto,
  StarterVoucher,
} from '@aetherforge/shared';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';

import { api } from '@/lib/api';
import { useSessionStore } from '@/lib/session-store';

/**
 * Query keys are centralised so an invalidation cannot miss a cache entry
 * because a key was spelled differently at the call site.
 */
export const queryKeys = {
  collection: ['collection'] as const,
  decks: ['decks'] as const,
  profile: ['profile'] as const,
  matchHistory: (page: number) => ['match-history', page] as const,
  leaderboard: (scope: string, page: number) => ['leaderboard', scope, page] as const,
  quests: ['quests'] as const,
  achievements: ['achievements'] as const,
  listings: (query: string) => ['listings', query] as const,
  cardActivity: (cardId: number) => ['card-activity', cardId] as const,
  starterStatus: ['starter-status'] as const,
  marketStats: ['market-stats'] as const,
} as const;

function useAuthed(): boolean {
  return useSessionStore((state) => state.status === 'authenticated');
}

export function useCollection(): UseQueryResult<{
  owned: OwnedCard[];
  summary: { totalCards: number; uniqueCards: number; setCompletion: number };
}> {
  const enabled = useAuthed();
  return useQuery({
    queryKey: queryKeys.collection,
    queryFn: () =>
      api.get<{
        owned: OwnedCard[];
        summary: { totalCards: number; uniqueCards: number; setCompletion: number };
      }>('/collection'),
    enabled,
  });
}

export function useDecks(): UseQueryResult<DeckSummary[]> {
  const enabled = useAuthed();
  return useQuery({
    queryKey: queryKeys.decks,
    queryFn: async () => (await api.get<{ decks: DeckSummary[] }>('/decks')).decks,
    enabled,
  });
}

export function useProfile(): UseQueryResult<ProfileDto> {
  const enabled = useAuthed();
  return useQuery({
    queryKey: queryKeys.profile,
    queryFn: async () => (await api.get<{ profile: ProfileDto }>('/profile')).profile,
    enabled,
  });
}

export function useMatchHistory(page = 1) {
  const enabled = useAuthed();
  return useQuery({
    queryKey: queryKeys.matchHistory(page),
    queryFn: () =>
      api.get<{ items: MatchHistoryRow[]; total: number; totalPages: number }>(
        `/matches/history?page=${page}&pageSize=10`,
      ),
    enabled,
  });
}

export function useLeaderboard(scope: 'GLOBAL' | 'WEEKLY' | 'SEASON', page = 1) {
  return useQuery({
    queryKey: queryKeys.leaderboard(scope, page),
    queryFn: () =>
      api.get<{
        items: LeaderboardRow[];
        total: number;
        totalPages: number;
        season: { number: number; name: string; endsAt: string } | null;
      }>(`/leaderboard?scope=${scope}&page=${page}&pageSize=25`, { auth: false }),
  });
}

export function useQuests(): UseQueryResult<QuestDto[]> {
  const enabled = useAuthed();
  return useQuery({
    queryKey: queryKeys.quests,
    queryFn: async () => (await api.get<{ quests: QuestDto[] }>('/quests')).quests,
    enabled,
  });
}

export function useAchievements() {
  const enabled = useAuthed();
  return useQuery({
    queryKey: queryKeys.achievements,
    queryFn: () =>
      api.get<{ achievements: AchievementDto[]; unlocked: number; total: number }>('/achievements'),
    enabled,
  });
}

export function useListings(query: string) {
  return useQuery({
    queryKey: queryKeys.listings(query),
    queryFn: () =>
      api.get<{
        items: MarketplaceListingDto[];
        total: number;
        totalPages: number;
        page: number;
        contract: string;
        chainId: number;
      }>(`/marketplace/listings?${query}`, { auth: false }),
  });
}

export function useCardActivity(cardId: number | null) {
  return useQuery({
    queryKey: queryKeys.cardActivity(cardId ?? 0),
    queryFn: () =>
      api.get<{
        sales: {
          buyer: string;
          seller: string;
          amount: number;
          totalPriceWei: string;
          txHash: string;
          soldAt: string;
        }[];
        floorWei: string | null;
      }>(`/marketplace/cards/${cardId}/activity`, { auth: false }),
    enabled: cardId !== null,
  });
}

export function useMarketStats() {
  return useQuery({
    queryKey: queryKeys.marketStats,
    queryFn: () =>
      api.get<{ activeListings: number; totalSales: number; volumeWei: string; feesWei: string }>(
        '/marketplace/stats',
        { auth: false },
      ),
  });
}

export function useStarterStatus() {
  const enabled = useAuthed();
  return useQuery({
    queryKey: queryKeys.starterStatus,
    queryFn: () =>
      api.get<{
        claimed: boolean;
        deckKey: string | null;
        redeemed: boolean;
        voucherExpiresAt: string | null;
        signerAddress: string;
      }>('/starter/status'),
    enabled,
  });
}

// ---------------------------------------------------------------------------
// Mutations
// ---------------------------------------------------------------------------

export function useClaimStarter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (deckKey: string) =>
      api.post<{ voucher: StarterVoucher }>('/starter/claim', { deckKey }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.starterStatus });
    },
  });
}

export function useSaveDeck() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      id?: string;
      name: string;
      cards: { cardId: number; count: number }[];
    }) =>
      input.id
        ? api.patch<{ deck: DeckSummary }>(`/decks/${input.id}`, {
            name: input.name,
            cards: input.cards,
          })
        : api.post<{ deck: DeckSummary }>('/decks', { name: input.name, cards: input.cards }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.decks });
    },
  });
}

export function useDeleteDeck() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (deckId: string) => api.delete(`/decks/${deckId}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.decks });
    },
  });
}

export function useActivateDeck() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (deckId: string) => api.post<{ deck: DeckSummary }>(`/decks/${deckId}/activate`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.decks });
    },
  });
}

export function useClaimQuest() {
  const queryClient = useQueryClient();
  const refreshSession = useSessionStore((state) => state.refresh);
  return useMutation({
    mutationFn: (playerQuestId: string) =>
      api.post<{ xp: number; shards: number }>(`/quests/${playerQuestId}/claim`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.quests });
      void queryClient.invalidateQueries({ queryKey: queryKeys.profile });
      void refreshSession();
    },
  });
}

/** Live deck validation while the builder is being edited. */
export function useValidateDeck() {
  return useMutation({
    mutationFn: (cards: { cardId: number; count: number }[]) =>
      api.post<{
        valid: boolean;
        faction: string | null;
        errors: { code: string; message: string; cardId?: number }[];
      }>('/decks/validate', { cards }),
  });
}
