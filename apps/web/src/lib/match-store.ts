'use client';

import type { MatchEvent, MatchView } from '@aetherforge/engine';
import type {
  ClientAction,
  MatchOpponentInfo,
  MatchRewardSummary,
  QueueMode,
  ServerMessage,
} from '@aetherforge/shared';
import { create } from 'zustand';

import { MatchSocket, type ConnectionState } from './ws';

/**
 * Live match state, as far as the client is concerned.
 *
 * Note what this store does *not* contain: any game logic. It holds the last
 * view the server sent and forwards intents. When the socket reconnects it asks
 * for a fresh view rather than replaying anything locally, because a client-side
 * model is precisely the thing that can drift from the authoritative one.
 */
export interface QueueStatus {
  mode: QueueMode;
  waitingMs: number;
  searchWindow: number;
  playersInQueue: number;
}

interface MatchState {
  socket: MatchSocket | null;
  connection: ConnectionState;

  queue: QueueStatus | null;
  queued: boolean;

  matchId: string | null;
  side: 0 | 1 | null;
  opponent: MatchOpponentInfo | null;
  view: MatchView | null;
  events: MatchEvent[];
  /** Deadline for the current turn, as an epoch ms timestamp. */
  turnDeadline: number | null;
  activeSide: 0 | 1 | null;

  outcome: { winner: 0 | 1 | null; reason: string } | null;
  rewards: MatchRewardSummary | null;
  error: string | null;

  connect: () => void;
  disconnect: () => void;
  joinQueue: (mode: QueueMode, deckId: string) => void;
  leaveQueue: () => void;
  joinMatch: (matchId: string) => void;
  sendAction: (action: ClientAction) => void;
  requestState: () => void;
  clearError: () => void;
  reset: () => void;
}

export const useMatchStore = create<MatchState>((set, get) => ({
  socket: null,
  connection: 'idle',
  queue: null,
  queued: false,
  matchId: null,
  side: null,
  opponent: null,
  view: null,
  events: [],
  turnDeadline: null,
  activeSide: null,
  outcome: null,
  rewards: null,
  error: null,

  connect: () => {
    if (get().socket) return;
    const socket = new MatchSocket({
      onStateChange: (connection) => set({ connection }),
      onMessage: (message) => handleMessage(message, set, get),
    });
    set({ socket });
    void socket.connect();
  },

  disconnect: () => {
    get().socket?.close();
    set({ socket: null, connection: 'idle' });
  },

  joinQueue: (mode, deckId) => {
    set({ error: null, outcome: null, rewards: null });
    get().socket?.send({ type: 'QUEUE_JOIN', mode, deckId });
  },

  leaveQueue: () => {
    get().socket?.send({ type: 'QUEUE_LEAVE' });
    set({ queued: false, queue: null });
  },

  joinMatch: (matchId) => {
    get().socket?.send({ type: 'JOIN_MATCH', matchId });
  },

  /**
   * Sends an intent, stamped with the sequence number of the state the player
   * was actually looking at. The server rejects anything that is not the exact
   * next action, which is what makes a double-click or a replayed frame fail
   * closed instead of resolving twice.
   */
  sendAction: (action) => {
    const { socket, matchId, view } = get();
    if (!socket || !matchId || !view) return;
    socket.send({ type: 'ACTION', matchId, sequence: view.sequence, action });
  },

  requestState: () => {
    const { socket, matchId } = get();
    if (socket && matchId) socket.send({ type: 'REQUEST_STATE', matchId });
  },

  clearError: () => set({ error: null }),

  reset: () =>
    set({
      matchId: null,
      side: null,
      opponent: null,
      view: null,
      events: [],
      turnDeadline: null,
      activeSide: null,
      outcome: null,
      rewards: null,
      error: null,
      queue: null,
      queued: false,
    }),
}));

type Setter = (partial: Partial<MatchState> | ((state: MatchState) => Partial<MatchState>)) => void;

function handleMessage(message: ServerMessage, set: Setter, get: () => MatchState): void {
  switch (message.type) {
    case 'QUEUE_JOINED':
      set({ queued: true, error: null });
      return;

    case 'QUEUE_UPDATE':
      set({
        queued: true,
        queue: {
          mode: message.mode,
          waitingMs: message.waitingMs,
          searchWindow: message.searchWindow,
          playersInQueue: message.playersInQueue,
        },
      });
      return;

    case 'QUEUE_LEFT':
      set({ queued: false, queue: null });
      return;

    case 'MATCH_FOUND':
      set({
        matchId: message.matchId,
        side: message.side,
        opponent: message.opponent,
        queued: false,
        queue: null,
        outcome: null,
        rewards: null,
        error: null,
      });
      return;

    case 'MATCH_STATE': {
      const view = message.view as MatchView;
      set((state) => ({
        matchId: message.matchId,
        view,
        side: view.viewer,
        // Keep a bounded tail of events for the animation layer; an unbounded
        // log would grow for the whole match and re-render everything.
        events: [...state.events, ...(message.events as MatchEvent[])].slice(-60),
      }));
      return;
    }

    case 'TURN_TIMER':
      set({ turnDeadline: message.deadline, activeSide: message.activeSide });
      return;

    case 'MATCH_ENDED':
      set({
        outcome: message.outcome as { winner: 0 | 1 | null; reason: string },
        rewards: message.rewards,
        turnDeadline: null,
      });
      return;

    case 'ERROR':
      // A sequence mismatch means this client is behind. Rather than showing an
      // error nobody can act on, resynchronise from the server.
      if (message.code === 'SEQUENCE_MISMATCH') {
        get().requestState();
        return;
      }
      set({ error: message.message });
      return;

    default:
      return;
  }
}
