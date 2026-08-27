#!/usr/bin/env bash
#
# Deploys the AetherForge contracts to a local anvil node and seeds sample data.
#
# The key below is anvil's first well-known development account. It is public by
# design and must never hold anything on a real network.
set -euo pipefail
cd "$(dirname "$0")/.."

ANVIL_KEY_0="0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"

# `block.number` inside a forge script is the block it forked at, not the block
# the deployment landed in — and DEPLOYMENT.md tells operators to set
# INDEXER_START_BLOCK from this value. Stamp the real one from the node.
stamp_block() {
  local chain_id="$1" rpc="$2" file="packages/contracts/deployments/${1}.json"
  local block
  block="$(cast block-number --rpc-url "$rpc")"
  node -e '
    const fs = require("fs");
    const [file, block] = process.argv.slice(1);
    const json = JSON.parse(fs.readFileSync(file, "utf8"));
    json.blockNumber = Number(block);
    fs.writeFileSync(file, JSON.stringify(json, null, 2) + "\n");
  ' "../../$file" "$block"
  echo "==> Recorded deployment block $block"
}


export RPC_URL="${RPC_URL:-http://127.0.0.1:8545}"
export PRIVATE_KEY="${PRIVATE_KEY:-$ANVIL_KEY_0}"
export ADMIN_ADDRESS="${ADMIN_ADDRESS:-$(cast wallet address --private-key "$PRIVATE_KEY")}"
export VOUCHER_SIGNER_ADDRESS="${VOUCHER_SIGNER_ADDRESS:-$ADMIN_ADDRESS}"
export METADATA_BASE_URI="${METADATA_BASE_URI:-http://localhost:3200/metadata/}"
export MARKETPLACE_FEE_BPS="${MARKETPLACE_FEE_BPS:-250}"
export ROYALTY_BPS="${ROYALTY_BPS:-500}"

if ! cast chain-id --rpc-url "$RPC_URL" >/dev/null 2>&1; then
  echo "error: no chain reachable at $RPC_URL — start one with 'pnpm chain:node'" >&2
  exit 1
fi

echo "==> Deploying to $RPC_URL"
forge script script/Deploy.s.sol:Deploy --rpc-url "$RPC_URL" --broadcast -vv

if [[ "${SEED:-1}" == "1" ]]; then
  echo "==> Seeding sample cards and listings"
  forge script script/SeedLocal.s.sol:SeedLocal --rpc-url "$RPC_URL" --broadcast -vv
fi

CHAIN_ID="$(cast chain-id --rpc-url "$RPC_URL")"
stamp_block "$CHAIN_ID" "$RPC_URL"
echo "==> Deployment written to packages/contracts/deployments/${CHAIN_ID}.json"
bash script/export-abi.sh
