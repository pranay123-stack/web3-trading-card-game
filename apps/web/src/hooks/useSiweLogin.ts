'use client';

import type { SessionUser } from '@aetherforge/shared';
import { useCallback } from 'react';
import { useAccount, useSignMessage } from 'wagmi';

import { api, type StoredTokens } from '@/lib/api';
import { useSessionStore } from '@/lib/session-store';

interface NonceResponse {
  nonce: string;
  message: string;
  expiresInSeconds: number;
  chainId: number;
}

interface VerifyResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: SessionUser;
  isNewAccount: boolean;
}

/**
 * Sign-In With Ethereum, from the client's side.
 *
 * The message is built *by the server* and returned with the nonce, so the
 * client cannot influence the domain, the chain or the expiry that will be
 * verified. All the wallet does is sign what it was handed.
 */
export function useSiweLogin(): {
  signIn: () => Promise<boolean>;
  isSigningIn: boolean;
  error: string | null;
} {
  const { address, isConnected } = useAccount();
  const { signMessageAsync } = useSignMessage();
  const { setSigningIn, setError, applyTokens, signingIn, error } = useSessionStore();

  const signIn = useCallback(async (): Promise<boolean> => {
    if (!isConnected || !address) {
      setError('Connect a wallet first.');
      return false;
    }

    setSigningIn(true);
    setError(null);
    try {
      const { message } = await api.post<NonceResponse>(
        '/auth/nonce',
        { address },
        { auth: false },
      );
      const signature = await signMessageAsync({ message });
      const result = await api.post<VerifyResponse>(
        '/auth/verify',
        { message, signature },
        { auth: false },
      );

      const tokens: StoredTokens = {
        accessToken: result.accessToken,
        refreshToken: result.refreshToken,
        expiresAt: Date.now() + result.expiresIn * 1000,
      };
      applyTokens(tokens, result.user);
      return true;
    } catch (caught) {
      const message =
        caught instanceof Error
          ? // A user closing the wallet popup is a normal outcome, not an error
            // worth alarming them about.
            /rejected|denied|User rejected/i.test(caught.message)
            ? 'Signature request was cancelled.'
            : caught.message
          : 'Sign-in failed.';
      setError(message);
      setSigningIn(false);
      return false;
    }
  }, [address, isConnected, signMessageAsync, applyTokens, setError, setSigningIn]);

  return { signIn, isSigningIn: signingIn, error };
}
