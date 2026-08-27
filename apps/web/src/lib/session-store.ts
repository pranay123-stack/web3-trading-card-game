'use client';

import type { SessionUser } from '@aetherforge/shared';
import { create } from 'zustand';

import { api, readTokens, writeTokens, type StoredTokens } from './api';

/**
 * Session state.
 *
 * The wallet connection and the *game session* are deliberately separate
 * concepts: a connected wallet has not proved it controls the address until it
 * signs the SIWE message. `status` tracks that second step.
 */
export type SessionStatus = 'loading' | 'anonymous' | 'wallet-connected' | 'authenticated';

interface SessionState {
  status: SessionStatus;
  user: SessionUser | null;
  error: string | null;
  signingIn: boolean;
  setUser: (user: SessionUser | null) => void;
  setStatus: (status: SessionStatus) => void;
  setError: (error: string | null) => void;
  setSigningIn: (signingIn: boolean) => void;
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
  applyTokens: (tokens: StoredTokens, user: SessionUser) => void;
}

export const useSessionStore = create<SessionState>((set, get) => ({
  status: 'loading',
  user: null,
  error: null,
  signingIn: false,

  setUser: (user) => set({ user }),
  setStatus: (status) => set({ status }),
  setError: (error) => set({ error }),
  setSigningIn: (signingIn) => set({ signingIn }),

  applyTokens: (tokens, user) => {
    writeTokens(tokens);
    set({ user, status: 'authenticated', error: null, signingIn: false });
  },

  /** Re-reads the session from the server, e.g. after a match pays out XP. */
  refresh: async () => {
    if (!readTokens()) {
      set({ status: 'anonymous', user: null });
      return;
    }
    try {
      const { user } = await api.get<{ user: SessionUser }>('/auth/session');
      set({ user, status: 'authenticated' });
    } catch {
      writeTokens(null);
      set({ status: 'anonymous', user: null });
    }
  },

  signOut: async () => {
    try {
      if (readTokens()) await api.post('/auth/logout');
    } catch {
      // Logging out locally matters more than the server acknowledging it.
    }
    writeTokens(null);
    set({ user: null, status: 'anonymous', error: null });
    void get;
  },
}));
