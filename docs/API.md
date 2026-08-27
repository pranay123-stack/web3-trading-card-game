# API Reference

Base URL: `/api`. The web client reaches it through a Next rewrite at
`/api/backend/*`, so the browser only ever talks to its own origin.

Authenticated endpoints take `Authorization: Bearer <accessToken>`.

## Errors

Every failure has the same shape:

```json
{
  "error": { "code": "DECK_INVALID", "message": "…", "details": [] },
  "requestId": "b3f1…"
}
```

Branch on `code`, never on `message`. `requestId` appears in the server logs.

| Status | Meaning                                                                            |
| ------ | ---------------------------------------------------------------------------------- |
| 400    | Validation or a rule violation. `code` says which.                                 |
| 401    | Missing, expired or invalid token.                                                 |
| 403    | Authenticated but not allowed to touch this resource.                              |
| 404    | No such resource — also returned instead of 403 where existence itself is private. |
| 409    | Conflict: `SEQUENCE_MISMATCH`, `ALREADY_IN_MATCH`, `QUEST_ALREADY_CLAIMED`.        |
| 429    | Rate limited.                                                                      |
| 500    | A bug. Deliberately carries no detail.                                             |

---

## Auth

| Method | Path              | Auth | Purpose                                                          |
| ------ | ----------------- | ---- | ---------------------------------------------------------------- |
| POST   | `/auth/nonce`     | —    | Issue a nonce and the exact SIWE message to sign                 |
| POST   | `/auth/verify`    | —    | Verify the signature, create or return the account, issue tokens |
| POST   | `/auth/refresh`   | —    | Exchange a refresh token; rotates and revokes the old one        |
| POST   | `/auth/logout`    | ✓    | Revoke every refresh token for this user                         |
| GET    | `/auth/session`   | ✓    | The current session user                                         |
| POST   | `/auth/ws-ticket` | ✓    | A single-use, 30-second WebSocket ticket                         |

The message is built **by the server**, so the client cannot influence the
domain, chain or expiry that will be verified.

---

## Cards and collection

| Method | Path                           | Auth | Purpose                                |
| ------ | ------------------------------ | ---- | -------------------------------------- |
| GET    | `/cards`                       | —    | The whole collectible set              |
| GET    | `/cards/:id`                   | —    | One card                               |
| GET    | `/starter-decks`               | —    | The five starter decks                 |
| GET    | `/collection`                  | ✓    | What this wallet owns, per the indexer |
| GET    | `/profile/collection/:address` | —    | A public collection                    |

The set is served from the card package rather than the database, so a client
always sees exactly the set the engine is playing with.

---

## Starter pack

| Method | Path              | Auth | Purpose                                  |
| ------ | ----------------- | ---- | ---------------------------------------- |
| POST   | `/starter/claim`  | ✓    | Returns a signed EIP-712 voucher         |
| GET    | `/starter/status` | ✓    | Whether it has been claimed and redeemed |

The server signs; it does not mint. The player submits the voucher and pays the
gas. Calling `claim` twice returns the _same_ voucher rather than granting a
second pack.

---

## Decks

| Method | Path                  | Auth | Purpose                                          |
| ------ | --------------------- | ---- | ------------------------------------------------ |
| GET    | `/decks`              | ✓    | All decks, each with live validity               |
| GET    | `/decks/:id`          | ✓    | One deck                                         |
| POST   | `/decks`              | ✓    | Create                                           |
| PATCH  | `/decks/:id`          | ✓    | Rename and/or replace the card list              |
| DELETE | `/decks/:id`          | ✓    | Delete; promotes another deck if this was active |
| POST   | `/decks/:id/activate` | ✓    | Set active — refuses an illegal deck             |
| POST   | `/decks/validate`     | ✓    | Validate without saving, for the builder         |

An illegal deck can be _saved_ (so work is not lost) but not _activated_.

---

## Matchmaking and matches

| Method | Path                    | Auth | Purpose                              |
| ------ | ----------------------- | ---- | ------------------------------------ |
| POST   | `/matchmaking/queue`    | ✓    | Join the ranked or casual queue      |
| DELETE | `/matchmaking/queue`    | ✓    | Leave                                |
| GET    | `/matchmaking/status`   | ✓    | `IDLE`, `QUEUED` or `IN_MATCH`       |
| POST   | `/matchmaking/practice` | ✓    | Start a bot match immediately        |
| GET    | `/matches/:id/state`    | ✓    | The redacted view for the caller     |
| GET    | `/matches/history`      | ✓    | Paginated completed matches          |
| GET    | `/matches/:id/replay`   | ✓    | Seed + full action log; players only |

---

## Ladder and progression

| Method | Path                                        | Auth | Purpose                                         |
| ------ | ------------------------------------------- | ---- | ----------------------------------------------- |
| GET    | `/leaderboard?scope=SEASON\|GLOBAL\|WEEKLY` | —    | Standings; bots excluded                        |
| GET    | `/seasons`                                  | —    | Every season                                    |
| GET    | `/profile`                                  | ✓    | Your own profile                                |
| GET    | `/profile/address/:address`                 | —    | A public profile                                |
| GET    | `/quests`                                   | ✓    | Current-period quests, assigned on read         |
| POST   | `/quests/:id/claim`                         | ✓    | Claim a completed quest, once                   |
| GET    | `/achievements`                             | ✓    | All achievements; secrets hidden until unlocked |

---

## Marketplace

Read-only. **There is no endpoint that can move a card or take a payment** — a
purchase is a transaction the player sends to the contract.

| Method | Path                                  | Auth | Purpose                           |
| ------ | ------------------------------------- | ---- | --------------------------------- |
| GET    | `/marketplace/listings`               | —    | Filter, sort, paginate            |
| GET    | `/marketplace/listings/:id`           | —    | One listing with its sale history |
| GET    | `/marketplace/cards/:cardId/activity` | —    | Recent sales and the floor        |
| GET    | `/marketplace/stats`                  | —    | Listings, sales, volume, fees     |

Query parameters: `search`, `rarity`, `faction`, `cardType`, `minPrice`,
`maxPrice` (ETH), `sort` (`NEWEST`, `PRICE_ASC`, `PRICE_DESC`, `RARITY`), `page`,
`pageSize`.

Prices are `NUMERIC(78,0)` wei, so sorting and range filtering happen in SQL over
the whole result set rather than on the page.

---

## WebSocket

`/ws`. Authenticate with a ticket as the first message; everything else is
refused until that succeeds.

### Client → server

| Type            | Payload                         |
| --------------- | ------------------------------- |
| `AUTH`          | `{ ticket }`                    |
| `QUEUE_JOIN`    | `{ mode, deckId }`              |
| `QUEUE_LEAVE`   | —                               |
| `JOIN_MATCH`    | `{ matchId }`                   |
| `ACTION`        | `{ matchId, sequence, action }` |
| `REQUEST_STATE` | `{ matchId }`                   |
| `PING`          | —                               |

`action` is one of `MULLIGAN`, `PLAY_CARD`, `ATTACK`, `END_TURN`, `CONCEDE`.

Note what is **absent**: a `side` field. The server stamps it from the session,
so a client cannot act for its opponent.

`sequence` must equal the number of actions already applied. Anything else is a
replay, a duplicate or a reordered frame, and is rejected — the client should
respond by requesting a fresh state.

### Server → client

`AUTH_OK`, `ERROR`, `QUEUE_JOINED`, `QUEUE_UPDATE`, `QUEUE_LEFT`, `MATCH_FOUND`,
`MATCH_STATE`, `TURN_TIMER`, `MATCH_ENDED`, `PONG`.

`MATCH_STATE` carries a **redacted view**: the opponent's hand is a count and
their deck is a number. Card ids for an opponent's hand are never sent.

### Limits

64 KB per message, 25 messages per second per socket, 10 seconds to
authenticate. Exceeding the rate disconnects rather than throttles.
