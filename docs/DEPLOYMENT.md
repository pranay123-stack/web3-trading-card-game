# Deployment

Local first, then Sepolia. Every value comes from the environment; nothing in
this repository contains a working secret.

---

## Local development

### Prerequisites

| Tool    | Version    | Notes                                                       |
| ------- | ---------- | ----------------------------------------------------------- |
| Node    | ≥ 20.11    | `node --version`                                            |
| pnpm    | ≥ 9        | `corepack enable && corepack prepare pnpm@9 --activate`     |
| Docker  | any recent | For Postgres and Redis                                      |
| Foundry | latest     | `curl -L https://foundry.paradigm.xyz \| bash && foundryup` |

### 1. Install and start the data stores

```bash
pnpm install
pnpm db:up          # Postgres on 5480, Redis on 6390
```

### 2. Build the workspace packages

```bash
pnpm build:packages
```

This compiles `cards`, `engine` and `shared`. The server and the web app import
the built output, so this must happen before either will start.

### 3. Start a local chain and deploy

```bash
pnpm chain:node     # anvil on 8545 — leave this running
```

In a second terminal:

```bash
pnpm chain:deploy:local
```

This deploys all three contracts, wires the roles, seeds a handful of cards and
listings, and writes:

- `packages/contracts/deployments/31337.json` — the addresses
- `packages/shared/src/generated/` — ABIs and the address table the apps import

### 4. Configure the apps

```bash
cp .env.example apps/server/.env
cp .env.example apps/web/.env.local
```

Then copy the three addresses from `deployments/31337.json` into
`apps/server/.env`. The web app reads them from the generated table, so it needs
no addresses of its own.

For local development the anvil account `0xf39F…2266` is fine as
`VOUCHER_SIGNER_PRIVATE_KEY` — the deploy script grants it `SIGNER_ROLE`. Its
key is public and must never be used anywhere else.

### 5. Migrate and seed

```bash
pnpm db:migrate
pnpm db:seed        # cards, quests, achievements, Season 1
```

### 6. Run

```bash
pnpm dev            # server on 4200, web on 3200
```

Open <http://localhost:3200>.

### Resetting

Anvil is in-memory, so restarting it wipes the chain while the database still
holds indexed rows from the old one. After restarting anvil, clear the
projections so the indexer re-reads from block zero:

```sql
TRUNCATE "IndexerCursor", "WalletBalance", "MarketplaceSale", "MarketplaceListing" CASCADE;
```

Then redeploy. The addresses are deterministic, so your `.env` stays valid.

---

## Sepolia

### 1. Prepare keys

Three roles, which should be three different keys:

- **Deployer** — needs Sepolia ETH. Holds every role during setup, then
  renounces them.
- **Admin** — receives every role. **Use a multisig.** It can pause trading and
  publish season roots.
- **Voucher signer** — signs starter packs. Holds no funds and sends no
  transactions. This is the key that has to be online, so it is the one that
  must be able to do the least.

Get Sepolia ETH from a faucet such as <https://sepoliafaucet.com>.

### 2. Publish metadata

```bash
pnpm --filter @aetherforge/cards generate:assets
```

This writes 53 artwork SVGs and 53 metadata JSON files under
`apps/web/public/`. Host them anywhere addressable — pinning to IPFS is the
usual choice:

```bash
METADATA_IMAGE_BASE=ipfs://<image-cid> \
  pnpm --filter @aetherforge/cards generate:assets
# then pin apps/web/public/metadata and use ipfs://<metadata-cid>/ below
```

The base URI can be changed later by an account holding `URI_SETTER_ROLE`, so
this is not irreversible.

### 3. Deploy

```bash
export SEPOLIA_RPC_URL="https://sepolia.infura.io/v3/<key>"
export PRIVATE_KEY="0x<deployer>"
export ADMIN_ADDRESS="0x<multisig>"
export VOUCHER_SIGNER_ADDRESS="0x<signer address, not its key>"
export METADATA_BASE_URI="ipfs://<cid>/"
export MARKETPLACE_FEE_BPS=250
export ROYALTY_BPS=500
export ETHERSCAN_API_KEY="<key>"   # optional, enables verification

pnpm --filter @aetherforge/contracts deploy:sepolia
```

The script deploys, configures all 53 supply caps, wires the roles, hands
everything to `ADMIN_ADDRESS`, renounces the deployer's roles, verifies on
Etherscan, and writes `deployments/11155111.json`.

Deploying costs roughly 0.05–0.1 Sepolia ETH, most of it the 53 supply caps.

### 4. Verify the deployment

```bash
cast call <CardCollection> "maxCardId()(uint256)" --rpc-url $SEPOLIA_RPC_URL
# 53

cast call <CardCollection> "hasRole(bytes32,address)(bool)" \
  $(cast keccak "SIGNER_ROLE") <voucher signer> --rpc-url $SEPOLIA_RPC_URL
# true

cast call <Marketplace> "feeRecipient()(address)" --rpc-url $SEPOLIA_RPC_URL
# must equal the RewardDistributor address
```

Confirm the deployer no longer holds `DEFAULT_ADMIN_ROLE`.

### 5. Configure and run the services

Server environment, beyond the local values:

```bash
NODE_ENV=production
CHAIN_ID=11155111
RPC_URL=https://sepolia.infura.io/v3/<key>
CORS_ORIGINS=https://your-domain
PUBLIC_APP_URL=https://your-domain
JWT_SECRET=<openssl rand -base64 48>
VOUCHER_SIGNER_PRIVATE_KEY=0x<signer key>
CARD_COLLECTION_ADDRESS=0x...
MARKETPLACE_ADDRESS=0x...
REWARD_DISTRIBUTOR_ADDRESS=0x...
INDEXER_START_BLOCK=<the deployment block>
INDEXER_CONFIRMATIONS=3
```

Set `INDEXER_START_BLOCK` to the deployment block. Leaving it at 0 makes the
indexer walk the entire chain, which on a public network takes a very long time
and a very large number of RPC requests.

In production the server **refuses to start** with an example-looking
`JWT_SECRET`, a wildcard CORS origin, or a plaintext RPC URL.

```bash
pnpm build
pnpm --filter @aetherforge/server db:deploy   # migrations, no prompts
pnpm --filter @aetherforge/server db:seed
pnpm --filter @aetherforge/server start
```

Web environment:

```bash
NEXT_PUBLIC_API_URL=https://api.your-domain
NEXT_PUBLIC_WS_URL=wss://api.your-domain
NEXT_PUBLIC_CHAIN_ID=11155111
NEXT_PUBLIC_RPC_URL=https://sepolia.infura.io/v3/<key>
NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID=<from cloud.reown.com>
```

`NEXT_PUBLIC_E2E` must be unset. It is ignored on Sepolia regardless, but do not
rely on that.

```bash
pnpm --filter @aetherforge/web build
pnpm --filter @aetherforge/web start
```

---

## Operating notes

### Reverse proxy

Both the API and the WebSocket are served by the same process on one port. The
proxy must forward the upgrade:

```nginx
location /ws {
    proxy_pass http://127.0.0.1:4200;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 3600s;   # matches can outlive a default 60s timeout
}
```

### Health

`GET /health` returns 200 once the database and Redis are reachable — both are
checked _before_ the port opens, so a healthy response means a working service
rather than a process that will fail on its first query.

### Scaling

The API and the indexer scale horizontally; **match hosting does not**. Match
state lives in Redis, but the mutex serialising actions is in-process, so two
instances could interleave two actions on the same match. Run exactly one
instance that hosts matches until that is replaced with a distributed lock and
pub/sub broadcasts.

### Backups

Back up Postgres. Everything except the on-chain projections is authoritative
there: users, decks, ratings, match history, quests.

The projections (`CardOwnership`, `WalletBalance`, `MarketplaceListing`,
`MarketplaceSale`) do not need backing up. Truncate them along with
`IndexerCursor` and the indexer rebuilds them from the chain.

Redis holds only ephemeral state — losing it costs in-flight queues and live
matches, not player data.
