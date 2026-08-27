import Link from 'next/link';

import { ACTIVE_CHAIN } from '@/lib/wagmi';

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-edge/60 bg-obsidian/60">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <p className="font-display text-base text-parchment">AetherForge</p>
          <p className="mt-2 max-w-xs text-sm leading-relaxed text-muted">
            A trading card game where the cards are yours on-chain and the matches are decided by a
            server nobody can lie to.
          </p>
        </div>

        <nav aria-label="Game">
          <p className="text-[11px] uppercase tracking-widest text-faint">Game</p>
          <ul className="mt-3 space-y-2 text-sm">
            {(
              [
                { href: '/game', label: 'Play now' },
                { href: '/collection', label: 'Collection' },
                { href: '/deck-builder', label: 'Deck builder' },
                { href: '/leaderboard', label: 'Leaderboard' },
              ] as const
            ).map(({ href, label }) => (
              <li key={href}>
                <Link href={href} className="text-muted transition-colors hover:text-parchment">
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-label="Economy">
          <p className="text-[11px] uppercase tracking-widest text-faint">Economy</p>
          <ul className="mt-3 space-y-2 text-sm">
            {(
              [
                { href: '/marketplace', label: 'Marketplace' },
                { href: '/quests', label: 'Quests' },
                { href: '/achievements', label: 'Achievements' },
              ] as const
            ).map(({ href, label }) => (
              <li key={href}>
                <Link href={href} className="text-muted transition-colors hover:text-parchment">
                  {label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <div>
          <p className="text-[11px] uppercase tracking-widest text-faint">Network</p>
          <p className="mt-3 text-sm text-muted">
            Running on <span className="text-parchment">{ACTIVE_CHAIN.name}</span>
          </p>
          <p className="mt-2 text-xs leading-relaxed text-faint">
            Testnet only. Cards have no monetary value and nothing here is an investment.
          </p>
        </div>
      </div>

      <div className="border-t border-edge/50 px-4 py-4">
        <p className="mx-auto max-w-7xl text-xs text-faint">
          © {new Date().getFullYear()} AetherForge · Built as a portfolio demonstration.
        </p>
      </div>
    </footer>
  );
}
