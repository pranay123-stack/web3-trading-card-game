import { randomBytes, randomInt, createHash, timingSafeEqual } from 'node:crypto';

/** URL-safe random token. Used for refresh tokens and WebSocket tickets. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

/** SHA-256 hex. Refresh tokens are stored hashed so a database leak is not a session leak. */
export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Constant-time string comparison, for anything an attacker can guess at repeatedly. */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

/**
 * A cryptographically secure 32-bit match seed.
 *
 * The engine's PRNG is not secure, and does not need to be — but the seed it
 * starts from must be, or a player could predict their own shuffle.
 */
export function secureMatchSeed(): number {
  return randomInt(0, 2 ** 31 - 1);
}

/** A random uint256, as a decimal string. Used for voucher nonces. */
export function randomNonce(): string {
  return BigInt(`0x${randomBytes(31).toString('hex')}`).toString();
}

/** Stable hash of a deck's contents, so a saved deck cannot silently drift. */
export function deckHash(cards: readonly { cardId: number; count: number }[]): string {
  const canonical = [...cards]
    .sort((a, b) => a.cardId - b.cardId)
    .map((entry) => `${entry.cardId}x${entry.count}`)
    .join(',');
  return sha256(canonical).slice(0, 64);
}
