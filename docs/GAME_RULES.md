# Game Rules

The complete rules of AetherForge, as the engine actually implements them. Where
a rule exists to prevent a specific problem, the reasoning is included — those
are the rules most likely to be questioned later.

---

## The match

Two players. Each starts with **30 health** and no energy.

The player going first draws **3** cards; the player going second draws **4**.
That extra card is the compensation for acting second — the standard fix, and
cheaper than introducing a bonus-resource card that would need its own rules.

Before the first turn, each player may **mulligan**: choose up to 3 cards to
shuffle back and redraw. Both mulligans resolve before the match begins.

### A turn

1. **Energy** — maximum energy increases by 1 (capped at 10) and refills.
2. **Poison ticks** — each of your creatures with Poison takes that much damage.
3. **Start-of-turn abilities** resolve, in board order, left to right.
4. **Draw** one card. An empty deck deals escalating **fatigue** damage instead:
   1, then 2, then 3, and so on.
5. **Act** — play cards and attack in any order.
6. **End** — end-of-turn abilities, then Burn ticks, then Regenerate heals, then
   temporary buffs expire and Freeze counters decrement.

Poison ticks at the _start_ of a turn and Burn at the _end_ so that the two are
never ambiguous when both are on the same creature.

### Winning

- A hero at 0 or less health loses.
- Both heroes reaching 0 in the same instant is a **draw**.
- Conceding loses. Conceding _never_ wins, even against a simultaneous lethal.
- 100 half-turns is a draw. Fatigue normally ends a match long before this; the
  cap exists so a pathological board cannot run forever.
- Three consecutive turn timeouts forfeits the match.

---

## Cards

Every card has an energy cost, a type, a rarity, a faction and an element.

| Type          | Behaviour                                                                             |
| ------------- | ------------------------------------------------------------------------------------- |
| **Creature**  | Occupies a board slot, attacks, can be attacked.                                      |
| **Spell**     | Resolves and goes to the graveyard.                                                   |
| **Equipment** | Attaches to a friendly creature, granting its stats and keywords. Dies with the host. |
| **Structure** | Occupies a board slot, has health, is attackable, but never attacks.                  |

The board holds **7 entities per side**, creatures and structures together. A
summon with no room is lost.

The hand holds **10 cards**. A card drawn into a full hand is destroyed on draw,
and the event is shown — silently discarding it would look like a bug.

### Rarity

| Rarity    | Copies per deck | Maximum ever minted |
| --------- | --------------- | ------------------- |
| Common    | 2               | 100,000             |
| Uncommon  | 2               | 50,000              |
| Rare      | 2               | 20,000              |
| Epic      | 2               | 5,000               |
| Legendary | **1**           | 1,000               |

---

## Keywords

| Keyword        | Effect                                                                           |
| -------------- | -------------------------------------------------------------------------------- |
| **Taunt**      | Enemies must attack this before anything behind it.                              |
| **Swift**      | May attack the turn it arrives.                                                  |
| **Ward**       | The next instance of damage against it is prevented entirely.                    |
| **Lifesteal**  | Damage it deals heals its controller's hero for the same amount.                 |
| **Venom**      | Any damage it deals to a creature destroys that creature.                        |
| **Stealth**    | Cannot be targeted by the enemy until it attacks. Lost permanently on attacking. |
| **Pierce**     | Damage beyond the blocker's remaining health carries to the enemy hero.          |
| **Elusive**    | Cannot be targeted by enemy spells or equipment. Attacks still work.             |
| **Regenerate** | Restores 1 health at the end of its controller's turn.                           |

**Ward is not damage reduction.** It cancels one instance completely, however
large. That is also why Venom does not kill through a Ward: no damage was dealt,
so nothing triggers.

---

## Combat

Attacking is declared by choosing an attacker and a target.

An attacker must be a creature you control, on your turn, that is not frozen,
has attack above zero, has not already attacked this turn, and either has Swift
or arrived on an earlier turn.

Resolution order is fixed:

1. **On-attack abilities** resolve _before_ damage. A creature that dies in the
   exchange still got its trigger in.
2. Both attack values are read **before** any damage is applied — combat damage
   is simultaneous, so a creature that dies still deals its damage back.
3. Damage lands, then Venom, then Pierce, then Lifesteal.
4. Deaths are processed, and deathrattles resolve — which may cause more deaths,
   which are processed in turn.

### Taunt

While the defending side has an untargetable-free Taunt, nothing else on that
side — including the hero — may be attacked. A **stealthed Taunt does not
compel**: if the enemy cannot see it, it cannot be required to attack it.

---

## Targeting

Effects are either **chosen** (the player nominates a target when playing the
card) or **resolved** (the engine works them out, needing no player input and
therefore no client trust).

Two protections apply, and only against the opposing side:

- **Stealth** hides an entity from enemy effects entirely.
- **Elusive** blocks enemy _spells and equipment_ specifically.

Neither protects against your own effects — buffing your own stealthed creature
is legal.

Area effects are not "chosen" and therefore ignore both. A board-wide sweep hits
stealthed creatures.

**Board selectors address creatures and structures alike.** Making structures
immune to every area effect would have left four of the five factions with no
way to answer an Ironclad board.

**A card that requires a target it cannot find is unplayable** — it is greyed
out rather than allowed to waste the energy.

---

## Statuses

| Status      | Behaviour                                                                                                                                                               |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Frozen**  | Cannot attack. Decrements at the end of its controller's turn. Does **not** stack — the longer duration wins, so chain-freezing cannot lock a creature out permanently. |
| **Poison**  | Damage at the start of its controller's turn. Never weakens. Stacks additively.                                                                                         |
| **Burn**    | Damage at the end of its controller's turn, then weakens by 1.                                                                                                          |
| **Silence** | Removes keywords, buffs, Ward and all card text. Damage already taken, and ongoing Poison or Burn, remain — those are consequences, not enchantments.                   |

---

## Deck rules

- Exactly **30** cards.
- At most **2** copies of any card; **1** of a Legendary.
- **One faction plus neutrals.** Two non-neutral factions is illegal.
- At least **8 creatures**.
- Tokens can never be included — they exist only inside a match.
- Every card must be **owned on-chain**, re-checked at matchmaking rather than
  trusted from the saved deck: a deck legal when saved stops being legal the
  moment one of its cards is sold.

---

## Determinism

The engine is a pure function: `(state, action) → (state', events)`.

There is no `Math.random()` and no clock anywhere inside it — a lint rule
enforces this. Every random decision (shuffles, "a random enemy creature", who
goes first) draws from a seeded generator whose entire state is one integer
stored in the match.

Consequently a match is fully reproducible from its seed plus its action log,
which is what makes replays exact and disputes answerable. The test suite proves
it by playing hundreds of matches twice and comparing terminal state hashes.

---

## Balance

Card stats follow a budget: `2 × cost + 1`, minus 1 for each premium keyword
(Swift, Ward, Venom, Lifesteal, Pierce, Stealth) and 2 for having any ability at
all, with one point of slack for rounding. Legendaries are exempt — being above
rate is the point of a card you may only run one of.

The budget is checked in CI, so a balance mistake fails a build rather than
reaching players.

Starter-deck balance is measured by simulation: the bot plays every pairing from
both seats and both initiatives. The shipped set sits within **±4 points of an
even win rate**, with individual matchups ranging from 36% to 64% — a real
counter-triangle rather than a flat field. `packages/engine/scripts/matrix.ts`
reproduces the measurement; `test/balance.test.ts` guards against regressions.
