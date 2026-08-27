'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';

import { WalletButton } from '@/components/wallet/WalletButton';
import { useSessionStore } from '@/lib/session-store';
import { cn } from '@/lib/utils';

const NAV = [
  { href: '/game', label: 'Play' },
  { href: '/collection', label: 'Collection' },
  { href: '/deck-builder', label: 'Decks' },
  { href: '/marketplace', label: 'Market' },
  { href: '/leaderboard', label: 'Ladder' },
  { href: '/quests', label: 'Quests' },
] as const;

export function SiteHeader() {
  const pathname = usePathname();
  const { status } = useSessionStore();
  const [open, setOpen] = useState(false);

  // The battle screen is deliberately chrome-free: a nav bar during a match is
  // both a distraction and an accidental way to leave a game in progress.
  if (pathname?.startsWith('/battle/')) return null;

  return (
    <header className="sticky top-0 z-50 border-b border-edge/70 bg-void/85 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-4 px-4">
        <Link href="/" className="flex shrink-0 items-center gap-2" aria-label="AetherForge home">
          <svg viewBox="0 0 32 32" className="size-7" aria-hidden="true">
            <polygon
              points="16,2 29,10 29,22 16,30 3,22 3,10"
              fill="none"
              stroke="var(--color-gold)"
              strokeWidth="1.8"
            />
            <polygon
              points="16,9 23,13 23,20 16,24 9,20 9,13"
              fill="var(--color-ember)"
              opacity="0.75"
            />
          </svg>
          <span className="font-display text-lg font-semibold tracking-wide text-parchment">
            Aether<span className="text-gold">Forge</span>
          </span>
        </Link>

        <nav className="hidden flex-1 items-center gap-1 md:flex" aria-label="Main">
          {NAV.map((item) => {
            const active = pathname === item.href || pathname?.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'rounded-md px-3 py-1.5 text-sm transition-colors',
                  active
                    ? 'bg-slate-light text-gold-bright'
                    : 'text-muted hover:bg-slate/60 hover:text-parchment',
                )}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {status === 'authenticated' ? (
            <Link
              href="/profile"
              className="hidden rounded-md px-3 py-1.5 text-sm text-muted transition-colors hover:text-parchment sm:block"
            >
              Profile
            </Link>
          ) : null}
          <WalletButton />
          <button
            type="button"
            className="rounded-md border border-edge p-2 md:hidden"
            aria-label={open ? 'Close menu' : 'Open menu'}
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <path
                d={open ? 'M3 3l10 10M13 3L3 13' : 'M2 4h12M2 8h12M2 12h12'}
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </div>

      {open ? (
        <nav
          className="border-t border-edge/70 bg-obsidian px-4 py-2 md:hidden"
          aria-label="Mobile"
        >
          {[
            ...NAV,
            { href: '/profile', label: 'Profile' },
            { href: '/achievements', label: 'Achievements' },
          ].map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setOpen(false)}
              className="block rounded-md px-3 py-2 text-sm text-muted transition-colors hover:bg-slate hover:text-parchment"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      ) : null}
    </header>
  );
}
