'use client';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { WagmiProvider, useAccount } from 'wagmi';

import { readTokens } from '@/lib/api';
import { useSessionStore } from '@/lib/session-store';
import { wagmiConfig } from '@/lib/wagmi';

import { ToastProvider } from './toast';

/**
 * Keeps the session store in step with the wallet.
 *
 * The rule is deliberately *account change*, not *disconnect*. A session proves
 * one address signed a challenge, so it must end the moment a different address
 * appears — but a wallet that merely disconnects, or a page reload during which
 * wagmi has not finished restoring the connection, is not a different address.
 * Ending the session on disconnect makes a 30-day refresh token behave like a
 * 30-second one, because every refresh briefly reports "not connected".
 */
function SessionBridge({ children }: { children: ReactNode }) {
  const { address, isConnected } = useAccount();
  const { status, user, setStatus, refresh, signOut } = useSessionStore();
  const lastAddress = useRef<string | null>(null);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (status === 'authenticated') return;
    setStatus(isConnected ? 'wallet-connected' : readTokens() ? 'loading' : 'anonymous');
  }, [isConnected, status, setStatus]);

  useEffect(() => {
    const current = address?.toLowerCase() ?? null;
    const previous = lastAddress.current;
    lastAddress.current = current;

    if (status !== 'authenticated' || !user) return;

    // A different wallet is now connected than the one this session belongs to.
    if (current && user.address && current !== user.address.toLowerCase()) {
      void signOut();
      return;
    }
    // The wallet switched accounts without passing through a disconnect.
    if (previous && current && previous !== current) void signOut();
  }, [address, status, user, signOut]);

  return <>{children}</>;
}

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 20_000,
            retry: (failureCount, error) => {
              // Never retry an auth or validation failure — it will fail again.
              const status = (error as { status?: number }).status;
              if (status && status >= 400 && status < 500) return false;
              return failureCount < 2;
            },
            refetchOnWindowFocus: false,
          },
        },
      }),
  );

  return (
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <SessionBridge>{children}</SessionBridge>
        </ToastProvider>
      </QueryClientProvider>
    </WagmiProvider>
  );
}
