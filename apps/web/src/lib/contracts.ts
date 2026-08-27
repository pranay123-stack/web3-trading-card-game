import {
  CardCollectionAbi,
  CardMarketplaceAbi,
  DEPLOYMENTS,
  RewardDistributorAbi,
  type DeployedContracts,
} from '@aetherforge/shared';

import { CHAIN_ID } from './wagmi';

/**
 * Contract addresses come from the deployment table the deploy script writes
 * and the build exports. They are never hard-coded here, and an environment
 * variable can override any of them for a one-off deployment.
 */
function fromEnv(): Partial<DeployedContracts> {
  return {
    ...(process.env.NEXT_PUBLIC_CARD_COLLECTION_ADDRESS
      ? { CardCollection: process.env.NEXT_PUBLIC_CARD_COLLECTION_ADDRESS as `0x${string}` }
      : {}),
    ...(process.env.NEXT_PUBLIC_MARKETPLACE_ADDRESS
      ? { CardMarketplace: process.env.NEXT_PUBLIC_MARKETPLACE_ADDRESS as `0x${string}` }
      : {}),
    ...(process.env.NEXT_PUBLIC_REWARD_DISTRIBUTOR_ADDRESS
      ? { RewardDistributor: process.env.NEXT_PUBLIC_REWARD_DISTRIBUTOR_ADDRESS as `0x${string}` }
      : {}),
  };
}

export function contractAddresses(chainId = CHAIN_ID): DeployedContracts | null {
  const deployed = DEPLOYMENTS[chainId];
  const overrides = fromEnv();
  const merged = { ...deployed, ...overrides } as Partial<DeployedContracts>;
  if (!merged.CardCollection || !merged.CardMarketplace || !merged.RewardDistributor) return null;
  return merged as DeployedContracts;
}

export const ABIS = {
  CardCollection: CardCollectionAbi,
  CardMarketplace: CardMarketplaceAbi,
  RewardDistributor: RewardDistributorAbi,
} as const;

export function explorerBase(chainId = CHAIN_ID): string | null {
  return chainId === 11155111 ? 'https://sepolia.etherscan.io' : null;
}

export function txUrl(hash: string, chainId = CHAIN_ID): string | null {
  const base = explorerBase(chainId);
  return base ? `${base}/tx/${hash}` : null;
}

export function addressUrl(address: string, chainId = CHAIN_ID): string | null {
  const base = explorerBase(chainId);
  return base ? `${base}/address/${address}` : null;
}
