# AetherForge

**A production-grade Web3 trading card game.** On-chain card ownership,
off-chain server-authoritative gameplay, real-time PvP, and a marketplace
settled by contract.

No gas to play a match. No token to buy. The cards are yours whether or not this
server keeps running.

![The landing page](docs/screenshots/landing.png)

---

## What this is

A complete, playable trading card game built the way one actually has to be
built: the parts that are _property_ live on the blockchain, and the parts that
are _a game_ do not.

Putting each card play on-chain would mean a wallet prompt and a block
confirmation per action — twelve seconds and a fee to attack. Putting ownership
on the server would make the "NFT card game" claim decorative. AetherForge
splits them along that line and makes the seam explicit.

A player connects a wallet, signs a message, claims a 53-card set's starter deck
as a signed voucher they redeem themselves, builds a deck, queues, and plays a
real-time turn-based match adjudicated by a deterministic engine on a server
that never trusts their client. Wins move an Elo rating. Spare cards go on a
marketplace whose 2.5% fee funds the next season's prize pool.

---

## Features

**Game**

- 53-card Genesis set across 5 factions, 4 card types, 5 rarities, 9 keywords
- A deterministic battle engine: `(state, action) → (state', events)`, no clock, no ambient randomness
- 17 effect verbs and 8 triggers — a new card is a row of data, not engine code
- Real-time PvP over WebSockets, with server-side turn timers
- A practice opponent that plays through the same engine a human does
- Mulligan, fatigue, statuses, auras, equipment, structures, deathrattle chains

**Progression**

- Elo rating across 7 ranks, seasons, three leaderboard scopes
- XP, 60 levels, daily and weekly quests, 15 achievements
- Full match history and exact replays from a seed plus an action log

**Web3**

- ERC-1155 cards with per-id supply caps and ERC-2981 royalties
- EIP-712 starter-pack vouchers — the backend signs, the player pays the gas
- An escrowed, partially-fillable marketplace with pull payments
- Merkle-proof season rewards paying ETH and card mints
- A pull-based chain indexer that rebuilds its projections from scratch

**Engineering**

- 411 automated tests — 306 unit across five packages, 94 Foundry contract tests
  including fuzz and invariants, 11 Playwright end-to-end
- Strict TypeScript everywhere, zero `any`
- Balance verified by simulation: every starter deck within ±4 points of even

---

## Screenshots

| Marketplace                                      | Ladder                                           |
| ------------------------------------------------ | ------------------------------------------------ |
| ![Marketplace](docs/screenshots/marketplace.png) | ![Leaderboard](docs/screenshots/leaderboard.png) |

![The battle screen](docs/screenshots/battle.png)

---

## Architecture

```
┌──────────────────────────────────────────────────────────────────────┐
│  WEB3 OWNERSHIP LAYER (Sepolia / anvil)                              │
│  CardCollection (ERC-1155) · CardMarketplace · RewardDistributor      │
│  Source of truth for: who owns which cards, trades, season payouts    │
└───────────────┬──────────────────────────────────────────────────────┘
                │ event logs (one-way, pull)
                ▼
┌──────────────────────────────────────────────────────────────────────┐
│  WEB2 INFRASTRUCTURE (Fastify · Postgres · Redis)                     │
│  Indexer · SIWE auth · decks · matchmaking · WS rooms · ladder ·      │
│  quests · achievements · anti-cheat · marketplace read-model          │
└───────────────┬──────────────────────────────────────────────────────┘
                │ calls (pure, synchronous)
                ▼
┌──────────────────────────────────────────────────────────────────────┐
│  GAME LOGIC (@aetherforge/engine — no third-party runtime deps)       │
│  Deterministic reducer. Knows nothing about HTTP, sockets, databases, │
│  React or wallets.                                                    │
└──────────────────────────────────────────────────────────────────────┘
```

The arrows point one way. The engine cannot reach the database. The database
layer reads the chain but never writes it. Nothing downstream writes upstream.

Full detail — including why ERC-1155 rather than ERC-721, and the decisions that
changed during the build — is in [ARCHITECTURE.md](ARCHITECTURE.md).

---

## Tech stack

| Layer     | Choice                                                                                  |
| --------- | --------------------------------------------------------------------------------------- |
| Contracts | Solidity 0.8.28, OpenZeppelin 5.6, Foundry                                              |
| Backend   | Node 20, Fastify 5, Prisma 7, PostgreSQL 16, Redis 7, `ws`, pino                        |
| Frontend  | Next.js 15 (App Router), React 19, Tailwind 4, wagmi 2, viem 2, TanStack Query, Zustand |
| Testing   | Vitest, Foundry (fuzz + invariant), Playwright                                          |
| Language  | TypeScript 5.9, `strict` plus `noUncheckedIndexedAccess`                                |

---

## Repository layout

```
aetherforge/
├── packages/
│   ├── cards/       the 53-card set as data, plus set validation and generative art
│   ├── engine/      the deterministic battle engine and the practice AI
│   ├── shared/      zod schemas, the WS protocol, ranks, generated ABIs
│   └── contracts/   Solidity, Foundry tests, deploy scripts
├── apps/
│   ├── server/      Fastify REST + WebSocket + Prisma + chain indexer
│   └── web/         Next.js client
├── infra/           docker-compose for Postgres and Redis
└── docs/            game rules, economy, deployment, API
```

---

## Local setup

Requires Node ≥ 20.11, pnpm ≥ 9, Docker, and [Foundry](https://getfoundry.sh).

```bash
pnpm install
pnpm db:up                 # Postgres on 5480, Redis on 6390
pnpm build:packages

pnpm chain:node            # anvil on 8545 — leave running
pnpm chain:deploy:local    # deploys, wires roles, seeds sample listings

cp .env.example apps/server/.env
cp .env.example apps/web/.env.local
# copy the addresses from packages/contracts/deployments/31337.json into apps/server/.env

pnpm db:migrate
pnpm db:seed               # cards, quests, achievements, Season 1

pnpm dev                   # server on 4200, web on 3200
```

Open <http://localhost:3200>, connect a wallet on the anvil network, and claim a
starter deck.

[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) covers this in full, plus Sepolia.

### Environment

Everything is environment-driven; no RPC URL, key, address or password appears
in source. [`.env.example`](.env.example) documents every variable. The server
validates its environment at boot and refuses to start on anything invalid — in
production it additionally rejects an example-looking `JWT_SECRET`, a wildcard
CORS origin, or a plaintext RPC URL.

---

## Testing

```bash
pnpm verify:all      # everything CI runs
```

| Suite     | Command                                 | What it covers                                                                             |
| --------- | --------------------------------------- | ------------------------------------------------------------------------------------------ |
| Cards     | `pnpm --filter @aetherforge/cards test` | Set integrity, stat budgets, starter-deck legality                                         |
| Engine    | `pnpm test:engine`                      | Rules, combat, effects, determinism, balance                                               |
| Contracts | `pnpm test:contracts`                   | Minting, marketplace, rewards, access control, reentrancy, fuzz, invariants                |
| Server    | `pnpm test:server`                      | SIWE, sessions, decks, matches, WebSocket, marketplace — against a real Postgres and Redis |
| Web       | `pnpm test:web`                         | Components and formatting logic                                                            |
| E2E       | `pnpm test:e2e`                         | The whole player journey in a browser                                                      |

Three of these are worth calling out.

**Determinism** is proven, not asserted: 25 seeds are played twice and compared
by terminal state hash, and 15 recorded action logs are replayed to the same
final state. A lint rule bans `Date` and `Math.random` inside the engine.

**Reentrancy** tests re-enter with the exact price for one more copy, and assert
the revert selector is `ReentrancyGuardReentrantCall` — so nothing but the guard
can be what stopped it.

**The E2E suite uses a real wallet.** The mock connector forwards `personal_sign`
and `eth_sendTransaction` straight to anvil, whose accounts are unlocked, so the
signatures are real EIP-191 signatures the server verifies normally and the
transactions are real transactions. Only the browser extension is removed.

---

## Security

The threat model, every mitigation, and an honest list of what is still weak are
in [SECURITY.md](SECURITY.md). In brief:

- The client sends **intent**; the server decides what happened.
- Each side receives a **redacted view** — an opponent's hand is never on the wire.
- Actions carry a **sequence number**; a replay or a duplicate fails closed.
- SIWE nonces and WebSocket tickets are **single-use, consumed atomically**.
- Refresh tokens **rotate** and are stored only as a digest.
- Marketplace listings are **escrowed**; proceeds are **pull payments**.
- Ownership is a **projection of the chain**, never written by the API.

**Not audited. Testnet only.** The admin role is a single key in this
configuration and should be a multisig anywhere real.

---

## Known limitations

Stated plainly rather than left to be discovered:

1. **Match hosting does not scale horizontally.** Match state is in Redis, but
   the mutex serialising actions is in-process. Two instances could interleave
   two actions on one match. Needs a distributed lock and pub/sub broadcasts.
2. **Crafting is designed and costed but not built.** The tables exist and are
   tested; there is no redemption flow.
3. **Tournaments are not built.** `RewardDistributor` can pay ETH prizes and the
   marketplace already funds it, but there is no bracket.
4. **No season has been finalised on a public network.** The contract, the
   Merkle verification and the claim paths are tested; the operational flow has
   only run locally.
5. **Season standings are not verifiable.** The Merkle root makes the payout
   checkable; the ranking behind it comes from off-chain match history.
6. **Front-running of listings is unmitigated** — inherent to a public mempool
   for a fixed-price board.
7. **The practice bot is one-ply.** It plays legally and competently but will not
   trouble a good player.
8. **No mobile-native client.** The web client is responsive and the battle
   screen is usable on a phone, but it is not an app.

---

## Roadmap

- **Next** — draft mode, crafting redemption, spectating, a replay viewer
- **Later** — a second card set, tournaments with on-chain prizes, guilds

---

## Further reading

| Document                                 | Contents                                                            |
| ---------------------------------------- | ------------------------------------------------------------------- |
| [ARCHITECTURE.md](ARCHITECTURE.md)       | Layering, the ERC-1155 decision, data model, decisions that changed |
| [docs/GAME_RULES.md](docs/GAME_RULES.md) | The complete rules as implemented                                   |
| [docs/ECONOMY.md](docs/ECONOMY.md)       | Sources, sinks, and the assumptions that would break the model      |
| [SECURITY.md](SECURITY.md)               | Threat model, mitigations, known weaknesses                         |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Local and Sepolia deployment                                        |
| [docs/API.md](docs/API.md)               | REST and WebSocket reference                                        |
| [CONTRIBUTING.md](CONTRIBUTING.md)       | How to add a card, and the non-negotiables                          |

---

## Licence

MIT.

Built as a portfolio demonstration. Cards have no monetary value and nothing
here is an investment.
