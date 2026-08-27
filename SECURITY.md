# Security

The threat model, the mitigations, and the things that are still weak.

This is a testnet project built as a portfolio piece. It has not had a
third-party audit, and the "Known weaknesses" section is not a formality — read
it before deploying anything that matters.

---

## Threat model

Four adversaries, in descending order of likelihood:

1. **A player with a modified client.** Wants to see the opponent's hand, play
   cards they cannot afford, attack out of turn, or replay a winning action.
2. **An opportunist watching the chain.** Wants to buy a listing out from under
   someone, replay a signature, or claim a reward twice.
3. **Someone probing the API.** Wants another player's data, a session that is
   not theirs, or to exhaust the server.
4. **A compromised operator key.** The blast radius of losing each key we hold.

The two things that must never happen: **a player loses a card they own**, and
**a match is decided by anything other than the rules**.

---

## Smart contracts

### Reentrancy

`CardMarketplace.buy` transfers an ERC-1155, which calls the recipient's
`onERC1155Received` hook — a reentry point _inside_ the purchase. `nonReentrant`
guards it, and there is a test that re-enters with the exact price for one more
copy, so nothing but the guard can be what stops it. The same applies to
`RewardDistributor.claim`, which sends ETH at the end of a payout.

Beyond the guard, state is written before every external call.

### Pull payments

`buy` credits a balance rather than forwarding ETH. A seller contract that
reverts on receive would otherwise brick its own sales _and_ burn the buyer's
gas — and could grief specific buyers by reverting conditionally. Everyone
withdraws their own funds. Tested with a seller that always reverts: the sale
completes, the buyer gets the card, and only that seller's own withdrawal fails.

`withdrawFor(account)` is deliberately permissionless. The money can only go to
the address it is already owed to, and it exists because the fee recipient is
the `RewardDistributor` — a contract with no reason to carry marketplace
integration code. Without it, accrued fees would be credited to an address that
cannot call `withdraw()` and the prize pool could never be funded.

### Signature replay

Starter-pack vouchers are EIP-712 typed data binding recipient, card ids,
amounts, a per-recipient nonce and a deadline. The nonce is consumed **before**
minting, so reentry through the ERC-1155 receiver hook cannot find it unused.

Tested: replay, expiry, redirection to another wallet, inflated amounts, a
forged signer, and a revoked signer all revert.

Anyone may _submit_ a voucher, but the cards can only ever land at `recipient` —
so a relayer or a front-runner gains nothing.

### Access control

`CardCollection` uses role separation rather than one owner: `MINTER_ROLE`,
`SIGNER_ROLE`, `PAUSER_ROLE`, `URI_SETTER_ROLE`, `SUPPLY_ADMIN_ROLE`. The deploy
script hands every role to the configured admin and then renounces the
deployer's, so a hot deployer key is not a permanent backdoor.

`CardMarketplace` uses `Ownable2Step`: an ownership transfer to a wrong or
unreachable address cannot complete by accident.

### Supply integrity

Every mint checks a per-id cap. A batch mint **aggregates duplicate ids first** —
without that, a batch listing the same id twice could slip past the cap one
entry at a time. A cap may be lowered but never below what has already been
minted.

### Marketplace manipulation

Listings are **escrowed**. The alternative — hold an approval and pull on
purchase — lets a seller list, move the cards elsewhere, and leave a listing
that reverts on purchase: the buyer pays gas to discover the lie, and the
indexer's view of the market is permanently wrong. Escrow costs one extra
transfer and makes every visible listing fillable.

Payment must be **exact**. Accepting an overpayment and refunding the difference
means sending ETH to the buyer mid-call, which is another reentrancy surface for
no benefit — the price is knowable before the call.

### Front-running

Fixed-price listings are first-come-first-served, so a bot can win a race for an
underpriced card. This is inherent to a public mempool and is **not mitigated**.
It costs the seller nothing (they set the price and receive it) and only affects
which buyer wins. An auction design would need commit-reveal; a fixed-price
board does not justify it.

A fee change cannot be applied retroactively to escrowed goods in any way that
exceeds the hard-coded 10% ceiling, and never changes the price a buyer sees.

### Emergency stop

`CardCollection` and `CardMarketplace` are pausable. Pausing the marketplace
stops listing and buying but deliberately **leaves `cancel` and `withdraw`
working** — a pause is for stopping trade during an incident, not for trapping
other people's cards and money.

### Merkle claims

Season leaves are double-hashed (`keccak256(bytes.concat(keccak256(...)))`),
following OpenZeppelin's standard layout, which prevents passing an internal
node off as a leaf. Tested directly.

A root can be set **once** per season. A rewritable root would let an admin
change who won after the fact, which defeats the point of publishing it.
Unclaimed prizes can only be swept after a deadline that has already passed.

---

## Backend

### Authentication

SIWE (EIP-4361). A nonce is issued server-side, bound to the requesting address,
and stored in Redis with a five-minute TTL. On verification it is consumed
**atomically** — a Lua `GET`+`DEL` — so two concurrent submissions of the same
captured message cannot both succeed.

Verification goes through viem's `verifySiweMessage`, which handles ERC-1271, so
smart-contract wallets work without a special case.

Tested: nonce replay, a nonce issued to one wallet being spent by another, a
signature from the wrong key, and a wrong-chain message all fail.

### Sessions

Access tokens are 15-minute HS256 JWTs. The algorithm is **fixed by the server
and never read from the token**, so `alg: none` is simply a bad signature —
tested. Signatures are compared with `timingSafeEqual`.

Refresh tokens are 30-day, **rotating**, and stored only as a SHA-256 digest. A
database dump therefore contains no usable session. A presented refresh token is
revoked as it is exchanged, so a stolen one is usable at most once — and its use
invalidates the legitimate holder's, which is a detectable symptom rather than a
silent compromise.

### The game is server-authoritative

This is the central control, so it is worth being precise about what it means.

The client sends **intent** — "play the card at this hand position, at this
target" — never state. The server runs the engine and decides what that means.
Every action passes three gates before the engine sees it:

1. Is this player in this match? (A forged side is logged as HIGH severity.)
2. Is this the exact next sequence number? (Anything else is a replay, a
   duplicate, or a reordered frame, and fails closed.)
3. Is the action legal? (The engine's own validator — the same code the client
   uses to grey out illegal moves, so the two cannot disagree.)

A rejected action changes no state.

### Information hiding

Each side receives a **redacted view**. The opponent's hand is a count and a
list of card backs; their deck is a number. A client cannot reveal what it was
never sent, which removes the entire category rather than trying to detect it.
Enforced by a test that asserts no opponent card id and no deck array ever
appears on the wire.

### Turn timers

Server-side `setTimeout`. The client's countdown is cosmetic. Closing a laptop
does not stall a match; three consecutive timeouts forfeit it.

### WebSocket security

The socket authenticates with a **single-use ticket** (30-second TTL, consumed
atomically), not a JWT in the query string — URLs leak into proxy logs and
browser history.

Every inbound message is zod-validated at the edge. Payloads are capped at 64 KB.
A socket exceeding 25 messages per second is disconnected rather than throttled:
a well-behaved client never comes close, so exceeding it means a bug or a flood.
Unauthenticated sockets are closed after 10 seconds. Dead sockets are reaped by
a heartbeat.

Crucially, the action payload has **no `side` field**. The server stamps it from
the authenticated session, so a client cannot act on its opponent's behalf by
setting a value.

### Anti-cheat

The server has already refused anything illegal by the time anti-cheat runs — it
is a _record_, not a gate. Each rejection is scored:

- **INFO** — races and stale UI (`NOT_YOUR_TURN`, `NOT_ENOUGH_ENERGY`).
- **LOW** — a client out of step (`SEQUENCE_MISMATCH`, `CARD_NOT_IN_HAND`).
- **MEDIUM** — rule-breaking a correct client would never attempt
  (`MUST_ATTACK_TAUNT`, `INVALID_TARGET`).
- **HIGH** — only reachable by sending fabricated identifiers (`UNKNOWN_CARD`,
  `UNKNOWN_ENTITY`, `FORGED_SIDE`).

A single event is noise. A pattern identifies a modified client, which is what
`suspicionReport` surfaces.

### Ownership

Card ownership is **never** written by the API. It is a projection the indexer
builds from chain events, and it can be rebuilt from scratch by replaying from
the start block. Deck validation reads the projection for speed, but the deck is
re-validated against it at matchmaking time — a deck legal when saved stops
being legal the moment one of its cards is sold.

The indexer never adds and subtracts its way to a balance from event deltas: it
re-reads the authoritative `balanceOfBatch`, so a missed log or a reorg converges
rather than corrupting the projection permanently. It also stays behind the head
by a configurable number of confirmations.

### Input validation and injection

Every request body and every socket message is parsed with zod before a handler
runs. All database access goes through Prisma's parameterised queries — there is
no string-built SQL anywhere in the codebase.

Rate limiting is keyed by authenticated user where possible, falling back to IP,
so several players behind one NAT do not throttle each other.

### Error handling

`AppError` and `ZodError` become structured 4xx responses. Everything else is
treated as a bug: logged with its stack, answered with a bare 500. An unexpected
error's message is as likely to contain a connection string as anything useful.
Tested: no stack trace and no source path ever reaches a client.

Logging redacts `authorization`, `cookie`, `signature`, `token`, `ticket` and
`privateKey` centrally, rather than relying on every call site to remember.

### Configuration

The process refuses to start on an invalid environment. In production it
additionally refuses an example-looking `JWT_SECRET`, a wildcard CORS origin, or
a plaintext RPC URL. No secret has a default.

---

## Frontend

- No private key ever touches application code; signing is the wallet's job.
- No secret is in the bundle. Everything `NEXT_PUBLIC_*` is public by definition.
- **No game logic in the client.** It renders the view the server pushed and
  sends intents. On reconnect it asks for a fresh view rather than reconciling a
  local model — a local model is precisely the thing that can diverge.
- The mock wallet connector used by the E2E suite is gated on both an
  environment flag _and_ the chain not being Sepolia.
- Security headers (`X-Content-Type-Options`, `Referrer-Policy`,
  `X-Frame-Options`, `Permissions-Policy`) are set at the framework level.

---

## Key management

| Key            | Holds funds  | Can                                        | Blast radius if stolen                                                                              |
| -------------- | ------------ | ------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| Deployer       | Yes, briefly | Deploy, then renounces every role          | None after deployment — roles are handed over and renounced                                         |
| Admin          | No           | Pause, set URI, set caps, finalise seasons | Serious: could pause trading or publish a false season root. Should be a multisig.                  |
| Voucher signer | **No**       | Sign starter-pack vouchers                 | Bounded: an attacker can mint starter packs. Cannot move anyone's assets, cannot send transactions. |

The voucher signer is deliberately separated for exactly this reason: it is the
key that has to be online, so it is the one that must be able to do the least.

---

## Known weaknesses

Stated plainly, because a security document that only lists mitigations is not
one.

1. **No third-party audit.** The contracts are tested (94 tests, including fuzz
   and three invariants over 12,288 calls) but not audited. Do not deploy to
   mainnet.

2. **The admin role is a single key.** It can pause trading and publish season
   roots. In any real deployment this must be a multisig with a timelock.

3. **Season standings are not verifiable.** Publishing the Merkle root makes the
   _payout_ checkable — any player can verify their own leaf — but the _ranking_
   comes from off-chain match history. Players trust the operator for that, the
   same as they trust the ladder itself.

4. **Matches are pinned to one server instance.** Match state lives in Redis but
   the mutex serialising actions is in-process. Running two instances would let
   two actions on one match interleave. Horizontal scaling needs a distributed
   lock and pub/sub for broadcasts.

5. **Front-running of listings is unmitigated**, as described above.

6. **No CAPTCHA or proof-of-humanity on account creation.** Any wallet can sign
   in and claim a starter pack, so a determined attacker can farm starter packs
   at the cost of gas. On a testnet this is free. On mainnet, gas is the only
   thing making it expensive.

7. **The bot is exploitable in principle.** Rewards are cut to 20%, but there is
   no daily cap, so a scripted client that beats the bot quickly could still
   accumulate Shards faster than intended.

8. **No DoS protection beyond rate limiting.** There is no proof-of-work, no
   connection cap per IP, and no protection against a distributed flood.

---

## Reporting

This is a demonstration project with no bug bounty. If you find something,
open an issue — or, for anything you believe is genuinely exploitable, describe
the class of problem without a working exploit until it is fixed.
