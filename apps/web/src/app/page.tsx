import { COLLECTIBLE_CARDS, FACTION_THEME, STARTER_DECKS } from '@aetherforge/cards';
import type { Metadata } from 'next';
import Link from 'next/link';

import { GameCard } from '@/components/card/GameCard';
import { Badge, Panel } from '@/components/ui/primitives';
import { FACTION_HEX } from '@/lib/theme';

export const metadata: Metadata = {
  title: 'AetherForge — Own your cards. Earn your rank.',
};

/**
 * The landing page is a server component: it renders from the card package at
 * build time, so it is static HTML with no client JavaScript needed to read it.
 */
const SHOWCASE = [18, 26, 34, 42, 50, 10];

const HOW_IT_WORKS = [
  {
    step: '01',
    title: 'Connect and claim',
    body: 'Sign in with your wallet — a signature, not a transaction. Choose a faction and claim a 30-card starter deck as a signed voucher you redeem yourself.',
  },
  {
    step: '02',
    title: 'Build a deck',
    body: 'Thirty cards, one faction plus neutrals, two copies of anything and one of a legendary. The builder checks the format and your on-chain balances as you edit.',
  },
  {
    step: '03',
    title: 'Fight',
    body: 'Real-time turn-based PvP over a WebSocket. Every action is validated by a server-side engine — the client sends intent and is told what happened.',
  },
  {
    step: '04',
    title: 'Climb and trade',
    body: 'Wins move your Elo rating and rank. Cards you no longer need go on the marketplace, settled on-chain, with the fee funding next season’s prize pool.',
  },
];

const FAQ = [
  {
    q: 'Do I need to pay gas to play a match?',
    a: 'No. Gameplay is entirely off-chain. You only send a transaction when you do something that changes ownership: claiming your starter pack, listing a card, or buying one. A match costs nothing and confirms instantly.',
  },
  {
    q: 'Why is the game not on-chain?',
    a: 'Because it would not be a game. Putting each card play on-chain means a wallet prompt and a block confirmation per action — twelve seconds and a fee to attack. Ownership belongs on-chain; a 50-action match does not.',
  },
  {
    q: 'What stops someone cheating with a modified client?',
    a: 'The client never holds authoritative state. It sends intent — "play the card at this hand position" — and the server runs a deterministic engine that decides what that means. Your opponent’s hand is never sent to you, so it cannot be read.',
  },
  {
    q: 'Is there a token?',
    a: 'No. A speculative token in a game with no players is a liability, not a feature. The soft currency is off-chain and spent on crafting and tournament entry. The only hard currency is ETH moving between players on the marketplace.',
  },
  {
    q: 'What happens to the cards I own?',
    a: 'They are ERC-1155 balances in your wallet. The game reads them; it cannot take them. If this server disappeared tomorrow, your cards would still be yours.',
  },
];

const ROADMAP = [
  {
    phase: 'Live now',
    items: ['53-card Genesis set', 'Ranked and casual PvP', 'Marketplace', 'Seasons and ladder'],
    done: true,
  },
  {
    phase: 'Next',
    items: ['Draft mode', 'Card crafting from Shards', 'Spectating', 'Replay viewer'],
    done: false,
  },
  {
    phase: 'Later',
    items: ['Second card set', 'Tournaments with on-chain prizes', 'Mobile app', 'Guilds'],
    done: false,
  },
];

export default function LandingPage() {
  const rarities = COLLECTIBLE_CARDS.reduce<Record<string, number>>((counts, card) => {
    counts[card.rarity] = (counts[card.rarity] ?? 0) + 1;
    return counts;
  }, {});

  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden border-b border-edge/60">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-40"
          style={{
            background:
              'radial-gradient(ellipse 60% 50% at 50% 0%, rgba(224,101,28,0.22), transparent 70%), radial-gradient(ellipse 40% 40% at 80% 60%, rgba(106,169,255,0.14), transparent 70%)',
          }}
        />
        <div className="relative mx-auto max-w-7xl px-4 py-20 sm:py-28">
          <div className="grid items-center gap-12 lg:grid-cols-[1.1fr_1fr]">
            <div>
              <Badge tone="gold">Genesis set · {COLLECTIBLE_CARDS.length} cards</Badge>
              <h1 className="mt-5 font-display text-4xl leading-[1.1] text-parchment text-balance sm:text-5xl lg:text-6xl">
                Own your cards.
                <br />
                <span className="text-gold">Earn</span> your rank.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-muted sm:text-lg">
                A competitive trading card game where the collection is an on-chain asset and the
                match is decided by a deterministic engine on a server that never trusts your
                client. No gas to play. No token to buy.
              </p>

              <div className="mt-8 flex flex-wrap gap-3">
                <Link
                  href="/game"
                  className="inline-flex h-12 items-center rounded-lg border border-gold-bright/50 bg-gradient-to-b from-gold to-[#a87a24] px-7 font-semibold text-void shadow-[0_8px_28px_-10px_rgba(217,164,65,0.9)] transition-all hover:from-gold-bright hover:to-gold active:translate-y-px"
                >
                  Play now
                </Link>
                <Link
                  href="/collection"
                  className="inline-flex h-12 items-center rounded-lg border border-edge-bright px-7 text-parchment transition-colors hover:bg-slate-light"
                >
                  Browse the set
                </Link>
              </div>

              <dl className="mt-10 grid max-w-lg grid-cols-3 gap-4">
                {[
                  ['5', 'Factions'],
                  ['30', 'Cards per deck'],
                  ['7', 'Ranks to climb'],
                ].map(([value, label]) => (
                  <div key={label}>
                    <dt className="sr-only">{label}</dt>
                    <dd>
                      <span className="block font-display text-3xl text-gold">{value}</span>
                      <span className="text-xs uppercase tracking-widest text-faint">{label}</span>
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* Fanned card showcase */}
            <div className="relative hidden h-[26rem] lg:block" aria-hidden="true">
              {SHOWCASE.slice(0, 5).map((cardId, index) => (
                <div
                  key={cardId}
                  className="absolute left-1/2 top-1/2 transition-transform duration-500 hover:z-20 hover:-translate-y-4"
                  style={{
                    transform: `translate(-50%, -50%) rotate(${(index - 2) * 8}deg) translateX(${(index - 2) * 58}px)`,
                    zIndex: 10 - Math.abs(index - 2),
                  }}
                >
                  <GameCard card={cardId} size="md" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* How it works */}
      <section className="mx-auto max-w-7xl px-4 py-20" aria-labelledby="how-heading">
        <h2 id="how-heading" className="font-display text-3xl text-parchment">
          How it works
        </h2>
        <div className="rule-gold mt-3 w-20" aria-hidden="true" />
        <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {HOW_IT_WORKS.map((item) => (
            <Panel key={item.step} className="p-5">
              <span className="font-display text-sm text-gold">{item.step}</span>
              <h3 className="mt-2 font-display text-lg text-parchment">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">{item.body}</p>
            </Panel>
          ))}
        </div>
      </section>

      {/* Factions */}
      <section
        className="border-y border-edge/60 bg-obsidian/40 py-20"
        aria-labelledby="factions-heading"
      >
        <div className="mx-auto max-w-7xl px-4">
          <h2 id="factions-heading" className="font-display text-3xl text-parchment">
            Five ways to win
          </h2>
          <div className="rule-gold mt-3 w-20" aria-hidden="true" />
          <p className="mt-4 max-w-2xl text-sm leading-relaxed text-muted">
            Each faction has a distinct plan and a real weakness. Across two thousand simulated
            matches, every starter deck sits within four points of an even win rate — and each one
            still beats something and loses to something else.
          </p>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-5">
            {STARTER_DECKS.map((deck) => {
              const theme = FACTION_THEME[deck.faction];
              const color = FACTION_HEX[deck.faction];
              return (
                <Panel key={deck.key} className="overflow-hidden p-0">
                  <div className="h-1" style={{ background: color }} aria-hidden="true" />
                  <div className="p-5">
                    <h3 className="font-display text-lg" style={{ color }}>
                      {theme.label}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-muted">{theme.blurb}</p>
                    <p className="mt-3 text-[11px] uppercase tracking-widest text-faint">
                      {theme.element}
                    </p>
                  </div>
                </Panel>
              );
            })}
          </div>
        </div>
      </section>

      {/* Card system */}
      <section className="mx-auto max-w-7xl px-4 py-20" aria-labelledby="cards-heading">
        <div className="grid gap-12 lg:grid-cols-[1fr_1.2fr] lg:items-center">
          <div>
            <h2 id="cards-heading" className="font-display text-3xl text-parchment">
              A set built to be played
            </h2>
            <div className="rule-gold mt-3 w-20" aria-hidden="true" />
            <p className="mt-5 text-sm leading-relaxed text-muted">
              Every card is data: a cost, a statline, keywords, and a list of structured effects.
              The engine implements sixteen effect verbs and eight triggers, so a new card is a new
              row — not a new special case buried in the combat code.
            </p>
            <dl className="mt-8 grid grid-cols-2 gap-4 sm:grid-cols-3">
              {(['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY'] as const).map((rarity) => (
                <div key={rarity} className="panel-inset p-3">
                  <dt className="text-[10px] uppercase tracking-widest text-faint">{rarity}</dt>
                  <dd className="mt-0.5 font-display text-xl text-parchment">
                    {rarities[rarity] ?? 0}
                  </dd>
                </div>
              ))}
            </dl>
          </div>

          <div className="flex flex-wrap justify-center gap-4">
            {SHOWCASE.map((cardId) => (
              <GameCard key={cardId} card={cardId} size="sm" />
            ))}
          </div>
        </div>
      </section>

      {/* Web3 + battle split */}
      <section className="border-y border-edge/60 bg-obsidian/40 py-20">
        <div className="mx-auto grid max-w-7xl gap-6 px-4 md:grid-cols-2">
          <Panel className="p-7">
            <h2 className="font-display text-2xl text-parchment">On-chain where it counts</h2>
            <div className="rule-gold mt-3 w-16" aria-hidden="true" />
            <p className="mt-4 text-sm leading-relaxed text-muted">
              Cards are ERC-1155 balances — one token id per card design, because a trading card is
              semi-fungible. Checking a whole deck is a single call, a 30-card trade is one
              transaction, and rarity scarcity is enforced by a per-id supply cap in the contract.
            </p>
            <ul className="mt-5 space-y-2 text-sm text-muted">
              {[
                'Escrowed listings, so every visible listing is fillable',
                'Pull payments, so a seller cannot grief a buyer',
                'Merkle-proof season rewards anyone can verify',
              ].map((item) => (
                <li key={item} className="flex gap-2">
                  <span
                    className="mt-1.5 size-1.5 shrink-0 rounded-full bg-gold"
                    aria-hidden="true"
                  />
                  {item}
                </li>
              ))}
            </ul>
            <Link
              href="/marketplace"
              className="mt-6 inline-block text-sm text-aether underline underline-offset-4 hover:text-gold-bright"
            >
              Open the marketplace →
            </Link>
          </Panel>

          <Panel className="p-7">
            <h2 className="font-display text-2xl text-parchment">Off-chain where it matters</h2>
            <div className="rule-gold mt-3 w-16" aria-hidden="true" />
            <p className="mt-4 text-sm leading-relaxed text-muted">
              The battle engine is a pure function: state plus action produces new state and a list
              of events, with every random decision drawn from a seed stored in the match. That
              makes matches replayable exactly, and it makes cheating a matter of the server simply
              saying no.
            </p>
            <ul className="mt-5 space-y-2 text-sm text-muted">
              {[
                'Server-side turn timers — closing your laptop does not stall a match',
                'Your opponent’s hand is never sent to your client',
                'Every rejected action is scored and logged',
              ].map((item) => (
                <li key={item} className="flex gap-2">
                  <span
                    className="mt-1.5 size-1.5 shrink-0 rounded-full bg-aether"
                    aria-hidden="true"
                  />
                  {item}
                </li>
              ))}
            </ul>
            <Link
              href="/game"
              className="mt-6 inline-block text-sm text-aether underline underline-offset-4 hover:text-gold-bright"
            >
              Enter the arena →
            </Link>
          </Panel>
        </div>
      </section>

      {/* Roadmap */}
      <section className="mx-auto max-w-7xl px-4 py-20" aria-labelledby="roadmap-heading">
        <h2 id="roadmap-heading" className="font-display text-3xl text-parchment">
          Roadmap
        </h2>
        <div className="rule-gold mt-3 w-20" aria-hidden="true" />
        <div className="mt-10 grid gap-5 md:grid-cols-3">
          {ROADMAP.map((column) => (
            <Panel key={column.phase} className="p-5">
              <Badge tone={column.done ? 'success' : 'neutral'}>{column.phase}</Badge>
              <ul className="mt-4 space-y-2 text-sm text-muted">
                {column.items.map((item) => (
                  <li key={item} className="flex gap-2">
                    <span
                      className={`mt-1.5 size-1.5 shrink-0 rounded-full ${column.done ? 'bg-vitality' : 'bg-edge-bright'}`}
                      aria-hidden="true"
                    />
                    {item}
                  </li>
                ))}
              </ul>
            </Panel>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section
        className="border-t border-edge/60 bg-obsidian/40 py-20"
        aria-labelledby="faq-heading"
      >
        <div className="mx-auto max-w-3xl px-4">
          <h2 id="faq-heading" className="font-display text-3xl text-parchment">
            Questions
          </h2>
          <div className="rule-gold mt-3 w-20" aria-hidden="true" />
          <div className="mt-8 space-y-3">
            {FAQ.map((entry) => (
              <details
                key={entry.q}
                className="panel group p-5 [&_summary::-webkit-details-marker]:hidden"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-display text-base text-parchment">
                  {entry.q}
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 14 14"
                    className="shrink-0 text-gold transition-transform group-open:rotate-45"
                    aria-hidden="true"
                  >
                    <path
                      d="M7 2v10M2 7h10"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                    />
                  </svg>
                </summary>
                <p className="mt-3 text-sm leading-relaxed text-muted">{entry.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Final CTA */}
      <section className="mx-auto max-w-3xl px-4 py-24 text-center">
        <h2 className="font-display text-3xl text-parchment text-balance sm:text-4xl">
          The forge is lit
        </h2>
        <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-muted">
          Claim a starter deck, learn the game against the practice opponent, and take your first
          ranked match when you are ready.
        </p>
        <Link
          href="/game"
          className="mt-8 inline-flex h-12 items-center rounded-lg border border-gold-bright/50 bg-gradient-to-b from-gold to-[#a87a24] px-8 font-semibold text-void transition-all hover:from-gold-bright hover:to-gold active:translate-y-px"
        >
          Start playing
        </Link>
      </section>
    </>
  );
}
