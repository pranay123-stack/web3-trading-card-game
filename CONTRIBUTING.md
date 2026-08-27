# Contributing

## Setup

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the full local setup. The short
version:

```bash
pnpm install
pnpm db:up
pnpm build:packages
pnpm chain:node          # separate terminal
pnpm chain:deploy:local
cp .env.example apps/server/.env && cp .env.example apps/web/.env.local
pnpm db:migrate && pnpm db:seed
pnpm dev
```

## Before opening a pull request

```bash
pnpm verify:all
```

That runs typecheck, lint, format check, every unit and integration suite, the
contract tests, and a production build. CI runs the same command.

## Where things go

| Change            | Where                                                                                     |
| ----------------- | ----------------------------------------------------------------------------------------- |
| A new card        | `packages/cards/src/definitions/` — data only                                             |
| A new effect verb | `packages/engine/src/effects/handlers.ts`, plus the type in `packages/cards/src/types.ts` |
| A rules change    | `packages/engine/` — never in a React component                                           |
| An API endpoint   | `apps/server/src/routes/`, with the schema in `packages/shared/src/api.ts`                |
| A page            | `apps/web/src/app/`                                                                       |

## Adding a card

A card is data. In the normal case you do not touch the engine at all:

1. Add the definition to the right file in `packages/cards/src/definitions/`.
   Ids are contiguous from 1; tokens use 900+.
2. `pnpm --filter @aetherforge/cards test` — the set validator checks id
   uniqueness, stat budget, effect/target compatibility, and that every summoned
   token exists.
3. `pnpm --filter @aetherforge/cards generate:assets` — regenerates the artwork,
   the ERC-1155 metadata and the on-chain supply table.
4. `pnpm --filter @aetherforge/engine test` — the balance guard plays every
   starter matchup and fails if any deck leaves the 35–65% band.

If the card needs a verb that does not exist yet, add one entry to
`EFFECT_HANDLERS` and one to `EffectType`. That is the whole extension point;
combat and the turn cycle should not need to change.

## Non-negotiables

**The engine is deterministic.** No `Date`, no `Math.random()`, no I/O. A lint
rule enforces it and a test plays 200 matches twice to prove it. Every random
decision draws from the seeded generator in `rng.ts`.

**The client is never trusted.** It sends intent; the server decides what
happened. If you find yourself computing a game outcome in `apps/web`, the logic
belongs in the engine.

**Ownership is read, never written.** Nothing outside `apps/server/src/indexer`
may write `CardOwnership` or the marketplace tables. They are projections of the
chain.

**Every state change emits an event.** The indexer's only input is event logs,
so a contract change that skips an event is a silent bug.

## Testing expectations

New code comes with tests. Specifically:

- Engine changes need a case in `packages/engine/test/` covering the _rule_, not
  just the happy path — what happens when the board is full, the target dies
  first, or the effect has no legal target.
- Contract changes need both the success path and the revert paths. Anything
  touching value or ownership also needs an adversarial test.
- Server routes need an authorisation test: another player must not be able to
  read or modify the resource.

## Style

Prettier and ESLint decide formatting and lint. Beyond that:

- Comments explain _why_, not _what_. If a line needs a comment to say what it
  does, rename something instead.
- Prefer a named function to a clever expression.
- No `any`. `unknown` plus a narrow is fine.
- Errors are `AppError` with a stable machine-readable code, so callers can
  branch on it rather than string-matching a message.
