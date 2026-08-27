import { STARTER_DECKS, starterGrantFor } from '@aetherforge/cards';
import { CardCollectionAbi } from '@aetherforge/shared';
import type { StarterVoucher } from '@aetherforge/shared';
import { createWalletClient, http, type Address } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';

import { prisma } from '../db/client.js';
import { env } from '../env.js';
import { AppError } from '../lib/errors.js';
import { randomNonce } from '../lib/ids.js';

/**
 * Starter-pack vouchers.
 *
 * The design question was: how does a new wallet get its first cards without
 * either (a) letting anyone mint freely, or (b) making the project pay gas for
 * every signup?
 *
 * The answer is an EIP-712 voucher. The backend signs a struct binding the
 * recipient, the exact cards, a nonce and an expiry; the player submits it and
 * pays their own gas. The signing key holds no funds and never sends a
 * transaction, so compromising it lets an attacker mint starter packs — and
 * nothing else.
 *
 * Vouchers are stored. A player who signs and then closes the tab gets the
 * *same* voucher back rather than a second one, so a refresh cannot double a
 * grant.
 */

const DOMAIN_NAME = 'AetherForgeCards';
const DOMAIN_VERSION = '1';

const MINT_VOUCHER_TYPES = {
  MintVoucher: [
    { name: 'recipient', type: 'address' },
    { name: 'cardIds', type: 'uint256[]' },
    { name: 'amounts', type: 'uint256[]' },
    { name: 'nonce', type: 'uint256' },
    { name: 'deadline', type: 'uint256' },
  ],
} as const;

function signerAccount() {
  return privateKeyToAccount(env().VOUCHER_SIGNER_PRIVATE_KEY as `0x${string}`);
}

export function voucherSignerAddress(): Address {
  return signerAccount().address;
}

export async function issueStarterVoucher(
  userId: string,
  address: string,
  deckKey: string,
): Promise<StarterVoucher> {
  const config = env();
  const deck = STARTER_DECKS.find((entry) => entry.key === deckKey);
  if (!deck) {
    throw AppError.badRequest(
      'UNKNOWN_STARTER_DECK',
      `Choose one of: ${STARTER_DECKS.map((entry) => entry.key).join(', ')}`,
    );
  }

  const user = await prisma().user.findUnique({
    where: { id: userId },
    select: { hasClaimedStarter: true },
  });
  if (!user) throw AppError.notFound('User');

  const normalised = address.toLowerCase();

  // An unredeemed, unexpired voucher is re-served rather than reissued. This is
  // what makes the endpoint safe to call twice — a refresh mid-flow returns the
  // same signature instead of granting a second pack.
  const existing = await prisma().starterVoucher.findFirst({
    where: { userId, redeemedAt: null, deadline: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
  });
  if (existing) {
    return {
      recipient: existing.address,
      cardIds: existing.cardIds,
      amounts: existing.amounts,
      nonce: existing.nonce,
      deadline: Math.floor(existing.deadline.getTime() / 1000),
      signature: existing.signature,
      contract: config.CARD_COLLECTION_ADDRESS,
      chainId: config.CHAIN_ID,
    };
  }

  if (user.hasClaimedStarter) {
    throw AppError.conflict(
      'STARTER_ALREADY_CLAIMED',
      'This account has already claimed a starter pack',
    );
  }

  const grant = starterGrantFor(deckKey);
  const cardIds = grant.map((entry) => entry.cardId);
  const amounts = grant.map((entry) => entry.count);
  const nonce = randomNonce();
  const deadline = new Date(Date.now() + config.VOUCHER_TTL_MINUTES * 60_000);
  const deadlineSeconds = Math.floor(deadline.getTime() / 1000);

  const account = signerAccount();
  const walletClient = createWalletClient({ account, transport: http(config.RPC_URL) });
  const signature = await walletClient.signTypedData({
    account,
    domain: {
      name: DOMAIN_NAME,
      version: DOMAIN_VERSION,
      chainId: config.CHAIN_ID,
      verifyingContract: config.CARD_COLLECTION_ADDRESS as Address,
    },
    types: MINT_VOUCHER_TYPES,
    primaryType: 'MintVoucher',
    message: {
      recipient: normalised as Address,
      cardIds: cardIds.map((id) => BigInt(id)),
      amounts: amounts.map((amount) => BigInt(amount)),
      nonce: BigInt(nonce),
      deadline: BigInt(deadlineSeconds),
    },
  });

  await prisma().$transaction([
    prisma().starterVoucher.create({
      data: { userId, address: normalised, nonce, cardIds, amounts, deadline, signature },
    }),
    prisma().user.update({
      where: { id: userId },
      data: { hasClaimedStarter: true, starterDeckKey: deckKey },
    }),
  ]);

  return {
    recipient: normalised,
    cardIds,
    amounts,
    nonce,
    deadline: deadlineSeconds,
    signature,
    contract: config.CARD_COLLECTION_ADDRESS,
    chainId: config.CHAIN_ID,
  };
}

/** Marks a voucher redeemed once the indexer sees its `VoucherRedeemed` event. */
export async function markVoucherRedeemed(address: string, nonce: string): Promise<void> {
  await prisma().starterVoucher.updateMany({
    where: { address: address.toLowerCase(), nonce, redeemedAt: null },
    data: { redeemedAt: new Date() },
  });
}

export const CARD_COLLECTION_ABI = CardCollectionAbi;
