#!/usr/bin/env bash
#
# Deploys to Sepolia and verifies on Etherscan.
#
# Every value comes from the environment. Nothing here is hard-coded, and no key
# is ever written to disk by this script.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${SEPOLIA_RPC_URL:?set SEPOLIA_RPC_URL}"
: "${PRIVATE_KEY:?set PRIVATE_KEY (deployer)}"
: "${VOUCHER_SIGNER_ADDRESS:?set VOUCHER_SIGNER_ADDRESS (the backend signing key's address)}"
: "${METADATA_BASE_URI:?set METADATA_BASE_URI}"
export ADMIN_ADDRESS="${ADMIN_ADDRESS:-$(cast wallet address --private-key "$PRIVATE_KEY")}"
export MARKETPLACE_FEE_BPS="${MARKETPLACE_FEE_BPS:-250}"
export ROYALTY_BPS="${ROYALTY_BPS:-500}"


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

VERIFY_ARGS=()
if [[ -n "${ETHERSCAN_API_KEY:-}" ]]; then
  VERIFY_ARGS=(--verify --etherscan-api-key "$ETHERSCAN_API_KEY")
else
  echo "warning: ETHERSCAN_API_KEY is unset — deploying without source verification" >&2
fi

echo "==> Deploying to Sepolia as $ADMIN_ADDRESS"
forge script script/Deploy.s.sol:Deploy \
  --rpc-url "$SEPOLIA_RPC_URL" \
  --broadcast \
  --slow \
  "${VERIFY_ARGS[@]}" \
  -vvv

stamp_block 11155111 "$SEPOLIA_RPC_URL"
echo "==> Deployment written to packages/contracts/deployments/11155111.json"
echo "==> Set INDEXER_START_BLOCK to the blockNumber recorded there."
bash script/export-abi.sh
