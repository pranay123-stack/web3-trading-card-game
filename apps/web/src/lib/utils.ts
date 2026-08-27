import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Merges class names, letting later Tailwind utilities win over earlier ones. */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/** Formats a wei string as ETH with a sensible number of decimals. */
export function formatEth(wei: string | bigint, maxDecimals = 4): string {
  const value = typeof wei === 'bigint' ? wei : BigInt(wei || '0');
  const whole = value / 10n ** 18n;
  const fraction = value % 10n ** 18n;
  if (fraction === 0n) return whole.toString();
  const padded = fraction.toString().padStart(18, '0').slice(0, maxDecimals).replace(/0+$/, '');
  return padded ? `${whole}.${padded}` : whole.toString();
}

/** Parses a decimal ETH string into whole wei, without going through a float. */
export function parseEth(value: string): bigint {
  const trimmed = value.trim();
  if (!/^\d*\.?\d*$/.test(trimmed) || trimmed === '' || trimmed === '.') return 0n;
  const [whole = '0', fraction = ''] = trimmed.split('.');
  return BigInt(`${whole || '0'}${fraction.padEnd(18, '0').slice(0, 18)}`);
}

export function shortAddress(address: string | null | undefined, lead = 6, tail = 4): string {
  if (!address) return '—';
  if (address.length <= lead + tail) return address;
  return `${address.slice(0, lead)}…${address.slice(-tail)}`;
}

export function formatPercent(value: number, decimals = 1): string {
  return `${(value * 100).toFixed(decimals)}%`;
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('en-US').format(value);
}

/**
 * "3 minutes ago" style relative time, for match history and listings.
 *
 * Each entry pairs the divisor for a unit with the upper bound at which that
 * unit stops being the right one to use — keeping the two together is what
 * avoids the classic off-by-one where a five-minute-old row reads "5 hours ago".
 */
export function timeAgo(input: string | Date): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  const seconds = Math.floor((Date.now() - date.getTime()) / 1000);
  if (!Number.isFinite(seconds)) return '—';
  if (seconds < 45) return 'just now';
  // Clock skew between server and browser can make a fresh row look future-dated.
  if (seconds < 0) return 'just now';

  const units: [divisor: number, unit: Intl.RelativeTimeFormatUnit, upperBound: number][] = [
    [60, 'minute', 3_600],
    [3_600, 'hour', 86_400],
    [86_400, 'day', 604_800],
    [604_800, 'week', 2_629_800],
    [2_629_800, 'month', 31_557_600],
    [31_557_600, 'year', Number.POSITIVE_INFINITY],
  ];

  const formatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  for (const [divisor, unit, upperBound] of units) {
    if (seconds < upperBound) return formatter.format(-Math.floor(seconds / divisor), unit);
  }
  return formatter.format(-Math.floor(seconds / 31_557_600), 'year');
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

/** A stable list key for things that have no natural id. */
export function keyOf(...parts: (string | number)[]): string {
  return parts.join(':');
}
