import {
  createSiweMessage,
  generateSiweNonce,
  parseSiweMessage,
  verifySiweMessage,
} from 'viem/siwe';
import { createPublicClient, http, type PublicClient } from 'viem';

import { env } from '../env.js';
import { AppError } from '../lib/errors.js';
import { KEYS, consumeKey, redis } from '../redis.js';

/**
 * Sign-In With Ethereum (EIP-4361).
 *
 * The flow, and why each step is there:
 *
 *   1. The client asks for a nonce. It is generated server-side and stored in
 *      Redis with a five-minute TTL.
 *   2. The wallet signs a structured message containing that nonce, this
 *      server's domain, and an expiry.
 *   3. The client returns the message and signature. The nonce is consumed
 *      *atomically* — read and deleted in one Redis call — so two concurrent
 *      submissions of the same captured message cannot both succeed.
 *
 * Verification goes through viem's `verifySiweMessage`, which handles ERC-1271
 * as well as EOA signatures, so smart-contract wallets work without a special
 * case.
 */
const NONCE_TTL_SECONDS = 300;

let clientCache: PublicClient | null = null;

function publicClient(): PublicClient {
  clientCache ??= createPublicClient({ transport: http(env().RPC_URL) }) as PublicClient;
  return clientCache;
}

export function siweDomain(): string {
  return new URL(env().PUBLIC_APP_URL).host;
}

export interface NonceResult {
  readonly nonce: string;
  readonly expiresInSeconds: number;
}

export async function issueNonce(address: string): Promise<NonceResult> {
  const nonce = generateSiweNonce();
  // The nonce is bound to the address that asked for it, so a nonce handed to
  // one wallet cannot be spent by another.
  await redis().set(KEYS.siweNonce(nonce), address.toLowerCase(), 'EX', NONCE_TTL_SECONDS);
  return { nonce, expiresInSeconds: NONCE_TTL_SECONDS };
}

/** Builds the exact message the client should ask the wallet to sign. */
export function buildSiweMessage(address: `0x${string}`, nonce: string): string {
  const config = env();
  return createSiweMessage({
    address,
    chainId: config.CHAIN_ID,
    domain: siweDomain(),
    nonce,
    uri: config.PUBLIC_APP_URL,
    version: '1',
    statement: 'Sign in to AetherForge. This request will not trigger a transaction or cost gas.',
    issuedAt: new Date(),
    expirationTime: new Date(Date.now() + NONCE_TTL_SECONDS * 1000),
  });
}

export interface VerifiedSignIn {
  readonly address: `0x${string}`;
  readonly chainId: number;
}

export async function verifySignIn(
  message: string,
  signature: `0x${string}`,
): Promise<VerifiedSignIn> {
  const config = env();

  const fields = parseSiweMessage(message);
  const address = fields.address;
  const nonce = fields.nonce;
  if (!address || !nonce)
    throw AppError.badRequest('SIWE_MALFORMED', 'The sign-in message is malformed');

  const boundAddress = await consumeKey(KEYS.siweNonce(nonce));
  if (!boundAddress) {
    throw AppError.badRequest(
      'SIWE_NONCE_INVALID',
      'That sign-in request has expired or was already used',
    );
  }
  if (boundAddress !== address.toLowerCase()) {
    throw AppError.badRequest(
      'SIWE_ADDRESS_MISMATCH',
      'That sign-in request was issued to a different wallet',
    );
  }

  const valid = await verifySiweMessage(publicClient(), {
    message,
    signature,
    domain: siweDomain(),
    nonce,
    address,
  });
  if (!valid) throw AppError.unauthorized('Signature verification failed');

  if (fields.chainId !== undefined && fields.chainId !== config.CHAIN_ID) {
    throw AppError.badRequest(
      'SIWE_WRONG_CHAIN',
      `Sign in on chain ${config.CHAIN_ID}; the message was signed for chain ${fields.chainId}`,
    );
  }

  return { address: address.toLowerCase() as `0x${string}`, chainId: config.CHAIN_ID };
}

/** Test seam: lets the suite point verification at a mock chain. */
export function setPublicClientForTesting(client: PublicClient | null): void {
  clientCache = client;
}
