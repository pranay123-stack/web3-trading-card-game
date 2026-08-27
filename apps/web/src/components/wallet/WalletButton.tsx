'use client';

import { useEffect, useRef, useState } from 'react';
import {
  useAccount,
  useBalance,
  useChainId,
  useConnect,
  useDisconnect,
  useSwitchChain,
} from 'wagmi';

import { Button } from '@/components/ui/button';
import { useSiweLogin } from '@/hooks/useSiweLogin';
import { useSessionStore } from '@/lib/session-store';
import { cn, formatEth, shortAddress } from '@/lib/utils';
import { ACTIVE_CHAIN } from '@/lib/wagmi';

/**
 * The wallet control.
 *
 * It has to make four different states legible without a manual: no wallet,
 * connected-but-not-signed-in, wrong network, and signed in. Collapsing any of
 * them — especially "wrong network" — is how players end up staring at a button
 * that silently does nothing.
 */
export function WalletButton({ className }: { className?: string }) {
  const { address, isConnected } = useAccount();
  const chainId = useChainId();
  const { connectors, connect, isPending: connecting } = useConnect();
  const { disconnect } = useDisconnect();
  const { switchChain, isPending: switching } = useSwitchChain();
  const { data: balance } = useBalance({ address, query: { enabled: Boolean(address) } });
  const { signIn, isSigningIn, error } = useSiweLogin();
  const { status, user, signOut } = useSessionStore();

  const [menuOpen, setMenuOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen && !pickerOpen) return;
    const onPointerDown = (event: MouseEvent): void => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
        setPickerOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setMenuOpen(false);
        setPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen, pickerOpen]);

  const wrongNetwork = isConnected && chainId !== ACTIVE_CHAIN.id;

  // 1. No wallet connected.
  if (!isConnected) {
    return (
      <div className={cn('relative', className)} ref={menuRef}>
        <Button variant="gold" loading={connecting} onClick={() => setPickerOpen((open) => !open)}>
          Connect Wallet
        </Button>
        {pickerOpen ? (
          <div className="panel absolute right-0 z-50 mt-2 w-60 p-1.5" role="menu">
            {connectors.length === 0 ? (
              <p className="p-3 text-xs text-muted">
                No wallet detected. Install a browser wallet to continue.
              </p>
            ) : (
              connectors.map((connector) => (
                <button
                  key={connector.uid}
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    connect({ connector });
                    setPickerOpen(false);
                  }}
                  className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-parchment transition-colors hover:bg-slate-light"
                >
                  {connector.name}
                </button>
              ))
            )}
          </div>
        ) : null}
      </div>
    );
  }

  // 2. Wrong network — nothing else can work until this is fixed.
  if (wrongNetwork) {
    return (
      <Button
        variant="danger"
        loading={switching}
        onClick={() => switchChain({ chainId: ACTIVE_CHAIN.id })}
        className={className}
      >
        Switch to {ACTIVE_CHAIN.name}
      </Button>
    );
  }

  // 3. Connected but not signed in.
  if (status !== 'authenticated') {
    return (
      <div className={cn('flex flex-col items-end gap-1', className)}>
        <Button variant="primary" loading={isSigningIn} onClick={() => void signIn()}>
          Sign in
        </Button>
        {error ? (
          <p role="alert" className="max-w-56 text-right text-[11px] text-danger">
            {error}
          </p>
        ) : null}
      </div>
    );
  }

  // 4. Signed in.
  return (
    <div className={cn('relative', className)} ref={menuRef}>
      <button
        type="button"
        onClick={() => setMenuOpen((open) => !open)}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        className="flex items-center gap-2 rounded-lg border border-edge-bright bg-slate/70 px-3 py-1.5 text-sm transition-colors hover:bg-slate-light"
      >
        <span className="size-2 rounded-full bg-vitality" aria-hidden="true" />
        <span className="font-mono text-xs text-parchment">{shortAddress(address)}</span>
        <svg width="10" height="6" viewBox="0 0 10 6" aria-hidden="true" className="text-faint">
          <path
            d="M1 1l4 4 4-4"
            stroke="currentColor"
            strokeWidth="1.5"
            fill="none"
            strokeLinecap="round"
          />
        </svg>
      </button>

      {menuOpen ? (
        <div className="panel absolute right-0 z-50 mt-2 w-64 p-3" role="menu">
          <p className="text-[11px] uppercase tracking-widest text-faint">Signed in as</p>
          <p className="mt-0.5 truncate font-mono text-xs text-parchment">{address}</p>

          <dl className="mt-3 space-y-1.5 text-xs">
            <div className="flex justify-between">
              <dt className="text-faint">Network</dt>
              <dd className="text-parchment">{ACTIVE_CHAIN.name}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-faint">Balance</dt>
              <dd className="font-mono text-parchment">
                {balance ? `${formatEth(balance.value)} ${balance.symbol}` : '—'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-faint">Shards</dt>
              <dd className="font-mono text-gold-bright">{user?.shards ?? 0}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-faint">Level</dt>
              <dd className="text-parchment">{user?.level ?? 1}</dd>
            </div>
          </dl>

          <Button
            variant="ghost"
            size="sm"
            className="mt-3 w-full justify-center"
            onClick={() => {
              setMenuOpen(false);
              void signOut();
              disconnect();
            }}
          >
            Disconnect
          </Button>
        </div>
      ) : null}
    </div>
  );
}
