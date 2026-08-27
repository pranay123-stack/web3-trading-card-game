#!/usr/bin/env bash
#
# Exports the ABIs and deployed addresses into the shared package, so the server
# and the web client consume generated types rather than a hand-copied ABI that
# silently drifts from the contract.
set -euo pipefail
cd "$(dirname "$0")/.."
node ../../scripts/export-contract-artifacts.mjs
