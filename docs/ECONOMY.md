# Economy

The design constraints, the flows, and the assumptions behind them — including
the ones that would break the model if they turned out to be wrong.

---

## The starting position: no token

AetherForge has **no ERC-20 token**, and that is a decision rather than an
omission.

A game token is only worth issuing if it does something a database column
cannot. In a game with no players, a token does three things, all bad: it
creates a price to defend, it converts every design decision into a financial
one, and it invites people whose interest is the chart rather than the game.

The soft currency, **Shards**, is an off-chain integer on the player's row. It
can be minted and burned by the server at will, which is exactly the control an
early game economy needs. If a genuine on-chain use appears later — cross-game
liquidity, a DAO treasury, tournament staking — the migration path is open,
because nothing is built on the assumption that Shards are tradable.

The only hard currency in the system is **ETH moving between players** on the
marketplace. The project never takes a position in it.

---

## What is on-chain and what is not

| Asset           | Where                      | Why                                                         |
| --------------- | -------------------------- | ----------------------------------------------------------- |
| Cards           | ERC-1155, on-chain         | Property. Must survive the game shutting down.              |
| Shards          | Postgres                   | A faucet-and-sink dial the server needs to be able to turn. |
| XP and levels   | Postgres                   | Progression, not property. Worthless outside the game.      |
| Rating and rank | Postgres                   | Derived from match history, which is not on-chain.          |
| Season prizes   | ETH + card mints, on-chain | Payouts must be verifiable by the people receiving them.    |

---

## Sources and sinks

An economy is defined by what creates value and what destroys it. Every source
here is bounded; every sink is permanent.

### Card supply — bounded by construction

| Source         | Bound                                     |
| -------------- | ----------------------------------------- |
| Starter pack   | One per account, 30 cards, no legendaries |
| Season rewards | Fixed by the published Merkle root        |
| Crafting       | Consumes Shards                           |

Total supply per card is hard-capped in the contract: 100,000 for a common down
to **1,000 for a legendary**. The cap can be lowered but never below what has
already been minted, so a configuration mistake cannot break the invariant.

There is no pack sale and no infinite faucet. A legendary is scarce because the
contract will not mint the 1,001st, not because a server was asked politely.

### Shards

| Source               | Amount              |
| -------------------- | ------------------- |
| Match win            | 25                  |
| Match loss           | 10                  |
| Draw                 | 15                  |
| First win of the day | +50                 |
| Daily quests         | 25–60 each          |
| Weekly quests        | 220–300 each        |
| Achievements         | 50–1,200, once each |

| Sink              | Amount |
| ----------------- | ------ |
| Craft a common    | 40     |
| Craft an uncommon | 100    |
| Craft a rare      | 400    |
| Craft an epic     | 1,200  |
| Craft a legendary | 3,200  |
| Tournament entry  | Varies |

Practice matches against the bot pay **20%**. An opponent that can be farmed
will be farmed, and a bot that pays full rate turns the whole progression system
into an idle game.

Disenchanting always returns far less than crafting costs — 400 back on a 3,200
legendary. That spread is the primary Shard sink, and it is what stops a player
from cycling cards to accumulate currency.

### The ETH loop

This is the only closed loop with real money in it, and it is deliberately
small:

```
    player sells a card
            │
            ▼
   buyer pays ETH  ──97.5%──▶  seller (withdrawable)
            │
          2.5%
            │
            ▼
    RewardDistributor
            │
            ▼
   season prize pool  ──▶  paid out by Merkle proof to the top of the ladder
```

**Trading funds competition; competition drives trading.** No fee is taken by
the project, and no ETH enters the system from anywhere but players.

The fee is capped at 10% in the contract — not by policy, by the compiler — and
a change to it can never affect a listing that is already escrowed.

---

## Anti-pay-to-win

The starter deck is a **complete, competitive 30-card playset**. Measured across
2,000 simulated matches, all five starter decks sit within four points of an
even win rate against each other.

That is the load-bearing claim: a player who never spends anything is not
playing a worse game. Legendaries are _different_, not _stronger_ — the balance
test would fail if a legendary made a deck dominant, because deck win rates are
checked, not card power in isolation.

Ranked matchmaking pairs on rating alone. Collection size is not an input, so
spending money moves you into harder matches, never easier ones.

---

## Assumptions, and what breaks if they are wrong

These are worth stating plainly, because an economy document that only describes
the happy path is marketing.

1. **Marketplace volume is low at launch.** The prize pool is therefore small at
   launch. It is a bonus on top of card rewards, not the reason to compete. If
   volume never materialises, seasons still pay out cards — which is the part
   players actually want.

2. **Card demand comes from deck building, not speculation.** If cards are
   bought to flip rather than to play, the floor price detaches from usefulness
   and new players get priced out of the meta. The mitigations are that the
   starter deck is already competitive and that crafting sets a hard ceiling on
   what any card can be worth: nobody pays more than 3,200 Shards of effort.

3. **Shard faucets stay smaller than sinks.** Quest and match rewards are tuned
   so an active player earns roughly one epic-equivalent per week. If that drifts
   upward, crafting becomes trivial and the card market collapses. The server
   controls both sides of this dial, which is the main argument for Shards being
   off-chain.

4. **Bots cannot be farmed profitably.** The 20% multiplier assumes a bot match
   takes roughly as long as a human one. If someone finds a way to lose to the
   bot in fifteen seconds repeatedly, that assumption fails and the multiplier
   has to become a daily cap instead.

5. **Season rewards are computed honestly.** The standings come from off-chain
   match history. Publishing the Merkle root makes the _payout_ verifiable — any
   player can check their own leaf — but it does not make the _ranking_
   verifiable. That is a real limitation, and the honest answer is that it is
   the same trust assumption as the ladder itself.

---

## What is not implemented

Stated rather than implied, so nothing here reads as a promise:

- **Crafting** — the cost tables exist and are tested; the redemption flow is not
  built.
- **Tournaments with entry fees** — `RewardDistributor` can pay ETH prizes, and
  the marketplace already funds it, but there is no tournament bracket.
- **Cosmetics** — no card backs or board skins exist, so that Shard sink is
  currently theoretical.
- **Season reward distribution** — the contract, the Merkle verification and the
  claim UI paths exist and are tested, but no season has been finalised on a
  public network.
