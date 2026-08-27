'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';

import { WalletButton } from '@/components/wallet/WalletButton';
import { Panel, Spinner } from '@/components/ui/primitives';
import { useSessionStore } from '@/lib/session-store';

/**
 * Wraps any page that needs a signed-in player.
 *
 * It distinguishes "still checking" from "not signed in" — showing a sign-in
 * prompt for the half-second it takes to validate a stored token would make
 * every page load flicker through a logged-out state.
 */
export function AuthGate({ children, message }: { children: ReactNode; message?: string }) {
  const status = useSessionStore((state) => state.status);

  if (status === 'loading') {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Spinner label="Checking your session…" />
      </div>
    );
  }

  if (status !== 'authenticated') {
    return (
      <div className="mx-auto max-w-lg px-4 py-24">
        <Panel className="p-8 text-center">
          <h1 className="font-display text-2xl text-parchment">Sign in to continue</h1>
          <p className="mx-auto mt-3 max-w-sm text-sm leading-relaxed text-muted">
            {message ??
              'Connect a wallet and sign a message to prove you control it. This costs no gas and sends no transaction.'}
          </p>
          <div className="mt-6 flex justify-center">
            <WalletButton />
          </div>
          <Link
            href="/"
            className="mt-6 inline-block text-xs text-faint underline underline-offset-4 hover:text-muted"
          >
            Back to the landing page
          </Link>
        </Panel>
      </div>
    );
  }

  return <>{children}</>;
}
