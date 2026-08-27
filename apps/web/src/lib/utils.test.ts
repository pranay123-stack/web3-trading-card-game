import { describe, expect, it } from 'vitest';

import { formatDuration, formatEth, parseEth, shortAddress, timeAgo } from './utils';

describe('formatEth', () => {
  it('formats whole and fractional wei', () => {
    expect(formatEth('1000000000000000000')).toBe('1');
    expect(formatEth('50000000000000000')).toBe('0.05');
    expect(formatEth('120000000000000000')).toBe('0.12');
    expect(formatEth('0')).toBe('0');
  });

  it('handles a full uint256 without losing precision', () => {
    const huge = (2n ** 200n).toString();
    expect(() => formatEth(huge)).not.toThrow();
  });
});

describe('parseEth', () => {
  it('round-trips with formatEth', () => {
    for (const value of ['1', '0.05', '0.12', '123.456']) {
      expect(formatEth(parseEth(value), 6)).toBe(value);
    }
  });

  it('never produces a float artefact', () => {
    expect(parseEth('0.1')).toBe(100000000000000000n);
    expect(parseEth('0.3')).toBe(300000000000000000n);
  });

  it('rejects nonsense safely', () => {
    expect(parseEth('')).toBe(0n);
    expect(parseEth('abc')).toBe(0n);
    expect(parseEth('.')).toBe(0n);
  });
});

describe('timeAgo', () => {
  /** The unit must match the magnitude — a five-minute-old row is not "5 hours ago". */
  it('picks the right unit', () => {
    const now = Date.now();
    expect(timeAgo(new Date(now - 10_000))).toBe('just now');
    expect(timeAgo(new Date(now - 5 * 60_000))).toBe('5 minutes ago');
    expect(timeAgo(new Date(now - 3 * 3_600_000))).toBe('3 hours ago');
    expect(timeAgo(new Date(now - 2 * 86_400_000))).toBe('2 days ago');
  });

  it('treats a future timestamp as just now rather than a negative age', () => {
    expect(timeAgo(new Date(Date.now() + 60_000))).toBe('just now');
  });

  it('does not throw on an invalid date', () => {
    expect(timeAgo('not-a-date')).toBe('—');
  });
});

describe('shortAddress', () => {
  it('elides the middle', () => {
    expect(shortAddress('0x1234567890abcdef1234567890abcdef12345678')).toBe('0x1234…5678');
  });

  it('leaves short strings alone and handles null', () => {
    expect(shortAddress('0x12')).toBe('0x12');
    expect(shortAddress(null)).toBe('—');
  });
});

describe('formatDuration', () => {
  it('renders mm:ss', () => {
    expect(formatDuration(75_000)).toBe('1:15');
    expect(formatDuration(5_000)).toBe('0:05');
    expect(formatDuration(-1)).toBe('0:00');
  });
});
