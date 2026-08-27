# AetherForge — Architecture

> A hybrid Web3 trading card game. Ownership is on-chain; gameplay is
> server-authoritative and off-chain. This document is the design contract that
> the implementation follows.

---

## 1. The central principle

A card game has two very different kinds of state:

| State         | Example                               | Frequency                  | Value if wrong          | Home       |
| ------------- | ------------------------------------- | -------------------------- | ----------------------- | ---------- |
| **Ownership** | "wallet `0xA…` owns 3× _Ember Drake_" | Rare, user-initiated       | Someone loses property  | **Chain**  |
| **Gameplay**  | "creature in slot 2 took 4 damage"    | ~50× per match, sub-second | A single match is wrong | **Server** |

Putting gameplay on-chain would mean a signature prompt and a block confirmation
for every card played — 12 seconds and a gas fee to attack. That is not a game.
Putting ownership on the server would mean the "NFT card game" claim is
decorative.

So AetherForge splits them along that line and makes the seam explicit:

```
┌──────────────────────────────────────────────────────────────────────┐
│  WEB3 OWNERSHIP LAYER (Sepolia / anvil)                              │
│  CardCollection (ERC-1155) · CardMarketplace · RewardDistributor      │
│  Source of truth for: who owns which cards, trades, season payouts    │
└───────────────┬──────────────────────────────────────────────────────┘
                │ event logs (one-way, pull)
                ▼
┌──────────────────────────────────────────────────────────────────────┐
│  WEB2 INFRASTRUCTURE LAYER (Fastify · Postgres · Redis)               │
│  Indexer · SIWE auth · decks · matchmaking · WS rooms · ladder ·      │
│  quests · achievements · anti-cheat · marketplace read-model          │
│  Source of truth for: everything that is not property                 │
└───────────────┬──────────────────────────────────────────────────────┘
                │ calls (pure, synchronous)
                ▼
┌──────────────────────────────────────────────────────────────────────┐
│  GAME LOGIC LAYER (@aetherforge/engine — zero runtime dependencies)   │
│  Deterministic reducer:  (state, action, rng) → (state', events[])    │
│  Knows nothing about HTTP, sockets, databases, React or wallets.      │
└──────────────────────────────────────────────────────────────────────┘
```

The arrows only point one way. The engine cannot reach the database. The
database layer cannot reach into the chain except by reading logs. Nothing
downstream can write to the layer above it.

### Why the indexer is pull-only

The backend never treats its own database as authoritative for ownership. It
reads `TransferSingle` / `TransferBatch` / marketplace events from the chain and
projects them into a read-model (`CardOwnership`, `MarketplaceListing`). If the
database is wiped, replaying from `INDEXER_START_BLOCK` reconstructs it exactly.
Deck validation checks the read-model for speed, but the read-model is
reconstructible — it is a cache, not a ledger.

---

## 2. Package layout

```
aetherforge/
├── packages/
│   ├── shared/      @aetherforge/shared    types, zod schemas, WS protocol, ranks, env
│   ├── cards/       @aetherforge/cards     the 50-card set as data + set validation
│   ├── engine/      @aetherforge/engine    deterministic battle engine + AI
│   └── contracts/   @aetherforge/contracts Foundry: Solidity, tests, deploy scripts
├── apps/
│   ├── server/      @aetherforge/server    Fastify REST + WS + Prisma + indexer
│   └── web/         @aetherforge/web       Next.js App Router client
├── infra/           docker-compose (Postgres 16, Redis 7)
├── scripts/         repo-wide verification
└── docs/            GAME_RULES, ECONOMY, SECURITY, DEPLOYMENT, API
```

Dependency direction is strictly acyclic:

```
shared  ←  cards  ←  engine  ←  server
   ↑         ↑         ↑          ↑
   └─────────┴─────────┴──────────┴──  web
```

`engine` has **no third-party runtime dependencies**. Its only import is
`@aetherforge/cards`, which is itself pure data with no dependencies at all — not
even zod. That is what makes the engine trivially testable and safe to run
identically in Node (authoritative) and, if ever wanted, in a worker.

---

## 3. Game engine

### 3.1 Shape

```ts
applyAction(state: MatchState, action: MatchAction): ActionResult
// ActionResult = { ok: true, state, events } | { ok: false, error }
```

Pure. No `Date.now()`, no `Math.random()`, no I/O. Every source of randomness
comes from a seeded PRNG stored **inside** `MatchState` (`rngState: number`), so
`(seed, action[]) → final state` is reproducible byte-for-byte. That property is
what makes replays, tests, and dispute resolution possible.

Determinism is enforced by an actual test that plays 200 random matches twice
and asserts identical terminal state hashes, plus a lint rule banning
`Date`/`Math.random` inside the package.

### 3.2 Directory

```
engine/src/
├── entities/     Match, Player, Creature, Structure, Equipment construction
├── rules/        constants, deck-format validation, win/loss/draw evaluation
├── turns/        turn lifecycle, energy, draw, fatigue, timers
├── combat/       attack legality, damage exchange, taunt, death processing
├── effects/      effect registry, targeting resolution, one handler per effect type
├── validation/   action legality — the anti-cheat surface, used by the server
├── simulation/   deterministic runner + AI opponent
└── view.ts       per-player redaction (fog of war)
```

### 3.3 Effects are data, not code

Every card's behaviour is a list of structured effects:

```ts
{ trigger: 'ON_PLAY', effects: [{ type: 'DAMAGE', value: 3, target: 'ENEMY_CREATURE' }] }
```

Adding a card is adding a row of data. The engine only grows when a genuinely
new _verb_ appears, and then it grows by one entry in the effect registry:

```ts
const EFFECT_HANDLERS: Record<EffectType, EffectHandler> = { DAMAGE, HEAL, DRAW, … };
```

16 effect types cover the whole 50-card set. Triggers: `ON_PLAY`, `ON_DEATH`,
`ON_TURN_START`, `ON_TURN_END`, `ON_DAMAGED`, `ON_ATTACK`, `ON_ALLY_DEATH`,
`AURA` (continuous, recomputed rather than applied).

Auras are recomputed from scratch after every mutation instead of being applied
and un-applied incrementally. Incremental aura bookkeeping is the classic source
of TCG state corruption; recomputation is O(board) and board is ≤ 7 per side.

---

## 4. Contracts

### 4.1 Why ERC-1155 and not ERC-721

A trading card is **semi-fungible**: there is one _Ember Drake_ design and
thousands of interchangeable copies of it. Modelling that as ERC-721 would mean
a distinct `tokenId` for every physical copy — millions of ids, a metadata
lookup per copy, one `transferFrom` per card in a trade, and no cheap way to ask
"how many Ember Drakes does this wallet hold?", which is the exact question deck
validation asks.

ERC-1155 models it natively: `tokenId == cardId`, `balanceOf(player, cardId) ==
copies owned`. Deck validation is one `balanceOfBatch`. A 30-card trade is one
`safeBatchTransferFrom`. Per-id supply caps enforce rarity scarcity on-chain via
`ERC1155Supply`.

The trade-off accepted: individual copies are not distinguishable, so per-copy
provenance ("this specific Drake was owned by a champion") is impossible. For a
card game that is the correct trade — cards are a commodity within a design.

### 4.2 Contracts

| Contract            | Responsibility                                                                          | Key protections                                                                            |
| ------------------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `CardCollection`    | ERC-1155 cards, per-id max supply, metadata URI, EIP-712 starter-pack + reward vouchers | `AccessControl` (MINTER/URI/PAUSER), `Pausable`, supply caps, nonce replay guard, deadline |
| `CardMarketplace`   | Escrowed listings, buy (partial fill), cancel, fee in bps                               | `ReentrancyGuard`, pull-payment for proceeds, `Pausable`, fee ceiling, exact-payment check |
| `RewardDistributor` | Per-season Merkle claims of cards + ETH                                                 | Claim bitmap, per-season roots, funded-balance check, `ReentrancyGuard`                    |

All three use custom errors (cheaper + typed on the client), emit an event for
every state change (the indexer's only input), and validate every input.

**Escrowed listings, deliberately.** A listing transfers the cards into the
marketplace. Approval-based listings let a seller list, then move the cards
away, leaving a listing that reverts on purchase — the buyer pays gas to
discover the lie, and the marketplace's read-model is permanently wrong. Escrow
costs the seller one extra transfer and makes every visible listing fillable.

**Pull payments.** `buy()` credits the seller's balance rather than sending ETH
inline, so a seller contract that reverts on receive cannot brick its own sales
or grief the buyer. Sellers withdraw.

### 4.3 The starter pack

Minting must not be permissionless (infinite free cards) and must not cost the
project gas per player (backend-pays does not scale). So: the backend signs an
**EIP-712 voucher** (`recipient`, `cardIds`, `amounts`, `nonce`, `deadline`);
the player submits it and pays their own gas. The contract verifies the
signature against a `SIGNER_ROLE` key, burns the nonce, and mints. The backend
never holds funds and never sends a transaction.

---

## 5. Backend

**Fastify 5** (schema-first, fast) + **`ws`** + **Prisma 7/Postgres 16** +
**Redis 7** + **pino**.

### 5.1 Auth — SIWE

1. `GET /api/auth/nonce` → random nonce, stored in Redis with a 5-minute TTL
2. Wallet signs an EIP-4361 message
3. `POST /api/auth/verify` → `viem.verifyMessage`, nonce consumed **atomically**
   (Lua `GET`+`DEL`) so a captured message cannot be replayed
4. Server issues a 15-minute JWT access token + a 30-day rotating refresh token
   stored hashed in Postgres

WebSocket auth uses a **single-use ticket** (`POST /api/auth/ws-ticket`, 30 s
TTL in Redis) rather than a JWT in the query string, because URLs leak into
logs and proxies.

### 5.2 Real-time match flow

```
client ──ACTION{matchId, seq, payload}──▶ WS gateway
                                            │ 1. authenticated?
                                            │ 2. in this match?
                                            │ 3. seq == expected? (replay/dup guard)
                                            │ 4. their turn?
                                            ▼
                                        engine.applyAction()  ← the only mutator
                                            │
                              ┌─────────────┴──────────────┐
                              ▼                            ▼
                    redacted view → player A     redacted view → player B
                              │
                              ▼
                      MatchAction row (append-only replay log)
```

The client sends _intent_ (`{type:'PLAY_CARD', handIndex:3, targetId:'c7'}`),
never state. The server holds the authoritative `MatchState` in Redis (with an
in-process cache) and streams back a **redacted view**: an opponent's hand is
sent as card _backs_ with a count, never as card ids. A cheating client cannot
read what it was never sent.

Turn timers are server-side `setTimeout`s. The client's countdown is cosmetic.

### 5.3 Matchmaking

Redis sorted set per queue, scored by MMR. A ticker pops candidates and pairs
players whose MMR gap is within a window that widens with wait time
(±50 → ±400 over 60 s). Casual queues fall back to a **server-side AI opponent**
after 20 seconds — a real engine-driven bot, explicitly labelled as such in the
UI and excluded from ranked and from ladder rating.

---

## 6. Data model

19 Prisma models. The ones that carry the design:

- `User` ← `Wallet` (1:1 for now, modelled 1:N for future multi-wallet)
- `Card` — the static set, seeded from `@aetherforge/cards`, never user-writable
- `CardOwnership` — **indexer-owned projection** of on-chain balances
- `Deck` / `DeckCard` — with a `validationHash` so a deck cannot silently drift
- `Match` / `MatchPlayer` / `MatchAction` — append-only action log = full replay
- `PlayerStats`, `SeasonStats`, `Season` — ladder, separated so seasons reset
  cleanly without destroying lifetime numbers
- `MarketplaceListing` / `MarketplaceSale` — indexed from events, never written
  by the API
- `Quest` / `PlayerQuest`, `Achievement` / `PlayerAchievement`
- `IndexerCursor` — one row per contract, the resumable watermark
- `AntiCheatEvent` — every rejected action, with severity

Every foreign key that is queried is indexed; every list endpoint is paginated;
match history uses a single `include` rather than N+1 lookups.

---

## 7. Frontend

Next.js 15 App Router, React 19, Tailwind v4, wagmi 2 + viem 2,
TanStack Query for server state, Zustand for battle-local UI state.

**No game logic in components.** The battle screen renders a `PlayerView`
pushed by the server and dispatches intents. If the WS drops mid-match, the
client reconnects and asks for a full state resync — it has no local model to
diverge.

Route map: `/`, `/game`, `/collection`, `/deck-builder`, `/battle/[matchId]`,
`/matchmaking`, `/marketplace`, `/profile/[address]`, `/leaderboard`,
`/quests`, `/achievements`.

---

## 8. Economy in one paragraph

No token. A speculative ERC-20 in a game with no players is a liability, not a
feature. The soft currency (**Shards**) is off-chain, earned from matches and
quests, and spent on crafting cards and tournament entry — a closed loop the
server fully controls. The only hard-currency flows are ETH in the marketplace
between players, of which a 2.5% fee is routed to the `RewardDistributor` to
fund the next season's prize pool. Trading funds competition; competition drives
trading. See [`docs/ECONOMY.md`](docs/ECONOMY.md).

---

## 9. Build phases

1. Scaffold + this document
2. `engine` + `cards` — the 50-card set, fully tested in isolation
3. `contracts` — Foundry, unit + fuzz + invariant tests
4. `server` — auth, decks, matchmaking, WS, indexer, progression
5. `web` — full UI
6. Web3 integration — wallet, claim, marketplace
7. Test sweep
8. Security review → `SECURITY.md`
9. Polish — a11y, responsive, loading/error states
10. Documentation

---

## 10. Decisions that changed during implementation

Recorded because the reasoning is more useful than the conclusion.

**Marketplace prices are `NUMERIC(78,0)`, not `VARCHAR`.** A uint256 does not
fit in a JS number, so the obvious move is to store it as a string. But then
"sort by price" sorts lexicographically — `0.9 ETH` before `0.12 ETH` — and a
price range filter has to run in application code _after_ pagination, which
returns short pages and a wrong total. `NUMERIC(78,0)` holds the full range
exactly and sorts numerically in SQL. Prisma surfaces it as a string in
TypeScript, so the application code is unchanged.

**The marketplace needed `withdrawFor`.** Fees are credited to the
`RewardDistributor`'s address, and a contract cannot call `withdraw()` for
itself unless it carries marketplace integration code. Without a permissionless
push, every fee would have been stranded and the prize pool could never be
funded. Found by an integration test that followed the fee all the way to a
season payout.

**Sessions end on wallet _change_, not wallet _disconnect_.** Tying the session
to `isConnected` logs the player out on every page refresh, because wagmi
reports "not connected" for the window in which it is still restoring. The
correct rule is that a session belongs to an address: it ends when a different
address appears.

**Confirmations default to zero on a local chain.** Anvil only mines when a
transaction arrives, so waiting two blocks behind the head leaves the most
recent blocks _permanently_ unindexed — a card you just minted never appears.
Local chains do not reorg, so the wait buys nothing there.

**Starter-deck neutrals are chosen per deck.** All five decks originally shared
one 16-card neutral core. Measured over 2,000 simulated matches, handing the
defensive faction the same pile of neutral Taunts everyone else got pushed its
win rate to 70%. Giving each deck the neutrals its plan actually wants brought
the whole field inside ±4 points of even — a deck-list change, not a card nerf.
