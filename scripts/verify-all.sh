#!/usr/bin/env bash
#
# Everything CI runs, in the order that fails fastest.
#
# Typecheck and lint before tests, because a type error surfaces in seconds
# while the server suite needs a database.
set -euo pipefail
cd "$(dirname "$0")/.."

step() { printf '\n\033[1;36m==> %s\033[0m\n' "$1"; }

step "Building workspace packages"
pnpm build:packages

step "Typecheck"
pnpm -r typecheck

step "Lint"
pnpm exec eslint packages apps

step "Format check"
pnpm format:check

step "Card set"
pnpm --filter @aetherforge/cards test

step "Game engine"
pnpm --filter @aetherforge/engine test

step "Shared"
pnpm --filter @aetherforge/shared test

step "Smart contracts"
pnpm --filter @aetherforge/contracts test

step "Web components"
pnpm --filter @aetherforge/web test

step "Server (needs Postgres and Redis)"
pnpm --filter @aetherforge/server test

step "Production build"
pnpm --filter @aetherforge/server build
pnpm --filter @aetherforge/web build

printf '\n\033[1;32m==> Everything passed\033[0m\n'
