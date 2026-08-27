/**
 * Chain configuration.
 *
 * Chain ids and explorer URLs are static facts, so they live here. RPC URLs,
 * contract addresses and API keys are deployment-specific and never appear in
 * source — they come from the environment and from the generated deployment
 * table.
 */
export interface ChainConfig {
  readonly id: number;
  readonly name: string;
  readonly shortName: string;
  readonly nativeCurrency: {
    readonly name: string;
    readonly symbol: string;
    readonly decimals: number;
  };
  readonly explorerUrl: string | null;
  readonly isTestnet: boolean;
}

export const SUPPORTED_CHAINS: Readonly<Record<number, ChainConfig>> = {
  31337: {
    id: 31337,
    name: 'Anvil (local)',
    shortName: 'local',
    nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 },
    explorerUrl: null,
    isTestnet: true,
  },
  11155111: {
    id: 11155111,
    name: 'Sepolia',
    shortName: 'sepolia',
    nativeCurrency: { name: 'Sepolia Ether', symbol: 'ETH', decimals: 18 },
    explorerUrl: 'https://sepolia.etherscan.io',
    isTestnet: true,
  },
};

export function chainConfig(chainId: number): ChainConfig | undefined {
  return SUPPORTED_CHAINS[chainId];
}

export function explorerTxUrl(chainId: number, txHash: string): string | null {
  const base = chainConfig(chainId)?.explorerUrl;
  return base ? `${base}/tx/${txHash}` : null;
}

export function explorerAddressUrl(chainId: number, address: string): string | null {
  const base = chainConfig(chainId)?.explorerUrl;
  return base ? `${base}/address/${address}` : null;
}

/** Trims an address for display: `0x1234…abcd`. */
export function shortAddress(address: string, lead = 6, tail = 4): string {
  if (address.length <= lead + tail) return address;
  return `${address.slice(0, lead)}…${address.slice(-tail)}`;
}
