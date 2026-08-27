'use client';

import { createConfig, http } from 'wagmi';
import { sepolia } from 'wagmi/chains';
import { injected, mock, walletConnect } from 'wagmi/connectors';
import { defineChain } from 'viem';

/**
 * Wallet configuration.
 *
 * The chain, RPC URL and WalletConnect project id all come from the
 * environment. Nothing here is hard-coded, so the same build points at a local
 * anvil or at Sepolia depending only on how it is deployed.
 */
const anvil = defineChain({
  id: 31337,
  name: 'Anvil',
  nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
  rpcUrls: { default: { http: ['http://127.0.0.1:8545'] } },
  testnet: true,
});

export const CHAIN_ID = Number(process.env.NEXT_PUBLIC_CHAIN_ID ?? '31337');
export const ACTIVE_CHAIN = CHAIN_ID === sepolia.id ? sepolia : anvil;

const walletConnectProjectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID;

/** Guarded twice: the flag must be set *and* the chain must be a local one. */
const E2E_ENABLED = process.env.NEXT_PUBLIC_E2E === 'true' && CHAIN_ID !== sepolia.id;

export const wagmiConfig = createConfig({
  chains: [anvil, sepolia],
  connectors: [
    // `injected` covers every browser-extension wallet — MetaMask, Rabby, the
    // Coinbase extension — in one connector. The dedicated Coinbase connector
    // is deliberately absent: it pulls in a large SDK that does not resolve
    // under Next's bundler, for wallets `injected` already handles.
    injected({ shimDisconnect: true }),
    /**
     * End-to-end only, and only against a local chain.
     *
     * This is not a fake wallet: the mock connector forwards `personal_sign`
     * and `eth_sendTransaction` straight to the node, and anvil's accounts are
     * unlocked — so the signatures are real EIP-191 signatures the server
     * verifies normally, and the transactions are real transactions. It removes
     * the browser extension from the loop, nothing else.
     */
    ...(E2E_ENABLED
      ? [
          mock({
            accounts: [
              (process.env.NEXT_PUBLIC_E2E_ACCOUNT as `0x${string}`) ??
                '0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266',
            ],
            // A real wallet stays connected across a page load; without this the
            // suite would be testing a reconnect bug that does not exist.
            features: { reconnect: true },
          }),
        ]
      : []),
    // WalletConnect is only offered when a project id is configured. Registering
    // it without one produces a connector that fails at click time, which is a
    // worse experience than not offering it.
    ...(walletConnectProjectId
      ? [
          walletConnect({
            projectId: walletConnectProjectId,
            showQrModal: true,
            metadata: {
              name: 'AetherForge',
              description: 'A Web3 trading card game',
              url: process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3200',
              icons: [],
            },
          }),
        ]
      : []),
  ],
  transports: {
    [anvil.id]: http(process.env.NEXT_PUBLIC_RPC_URL ?? 'http://127.0.0.1:8545'),
    [sepolia.id]: http(process.env.NEXT_PUBLIC_RPC_URL),
  },
  ssr: true,
});

export const HAS_WALLETCONNECT = Boolean(walletConnectProjectId);
export const IS_E2E = process.env.NEXT_PUBLIC_E2E === 'true';

declare module 'wagmi' {
  interface Register {
    config: typeof wagmiConfig;
  }
}
