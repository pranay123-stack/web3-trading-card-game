import { prisma } from '../db/client.js';
import { childLogger } from '../logger.js';
import type { Severity } from '../generated/prisma/client.js';

/**
 * Anti-cheat is not a detector that decides whether to allow an action — the
 * server has already refused anything illegal by the time this is called. It is
 * a *record*, so that a pattern of refusals can be seen.
 *
 * The distinction matters for triage. A single `NOT_YOUR_TURN` is almost always
 * a race between a click and an opponent's move. A hundred `UNKNOWN_CARD`
 * rejections from one account in a minute is a modified client. The severity
 * assigned here is what separates the two.
 */
const SEVERITY_BY_CODE: Readonly<Record<string, Severity>> = {
  // Ordinary races and stale UI. Expected in normal play.
  NOT_YOUR_TURN: 'INFO',
  NOT_ENOUGH_ENERGY: 'INFO',
  ATTACKER_EXHAUSTED: 'INFO',
  MATCH_ENDED: 'INFO',
  WRONG_PHASE: 'INFO',

  // A client that is out of step with the server, or retrying carelessly.
  SEQUENCE_MISMATCH: 'LOW',
  CARD_NOT_IN_HAND: 'LOW',
  ATTACKER_SUMMONING_SICK: 'LOW',
  ATTACKER_FROZEN: 'LOW',
  MULLIGAN_ALREADY_DONE: 'LOW',

  // Rule-breaking that a correct client would never attempt.
  MUST_ATTACK_TAUNT: 'MEDIUM',
  INVALID_TARGET: 'MEDIUM',
  TARGET_NOT_ALLOWED: 'MEDIUM',
  BOARD_FULL: 'MEDIUM',
  NOT_YOUR_ENTITY: 'MEDIUM',
  MULLIGAN_TOO_MANY: 'MEDIUM',

  // Only reachable by sending fabricated identifiers.
  UNKNOWN_CARD: 'HIGH',
  UNKNOWN_ENTITY: 'HIGH',
  UNKNOWN_ACTION: 'HIGH',
  DECK_OWNERSHIP: 'HIGH',
  FORGED_SIDE: 'HIGH',
};

export function severityFor(code: string): Severity {
  return SEVERITY_BY_CODE[code] ?? 'LOW';
}

export interface AntiCheatContext {
  readonly userId?: string | null;
  readonly matchId?: string | null;
  readonly detail?: Record<string, unknown>;
}

/**
 * Records a rejected action. Never throws: an anti-cheat write failing must not
 * take down the match loop that produced it.
 */
export async function recordRejection(code: string, context: AntiCheatContext = {}): Promise<void> {
  const severity = severityFor(code);
  try {
    await prisma().antiCheatEvent.create({
      data: {
        userId: context.userId ?? null,
        matchId: context.matchId ?? null,
        code,
        severity,
        detail: (context.detail ?? {}) as object,
      },
    });
    if (severity === 'HIGH' || severity === 'MEDIUM') {
      childLogger({ component: 'anticheat' }).warn(
        {
          code,
          severity,
          userId: context.userId,
          matchId: context.matchId,
          detail: context.detail,
        },
        'suspicious gameplay action rejected',
      );
    }
  } catch (error) {
    childLogger({ component: 'anticheat' }).error(
      { err: error, code },
      'failed to record anti-cheat event',
    );
  }
}

export interface SuspicionReport {
  readonly userId: string;
  readonly high: number;
  readonly medium: number;
  readonly total: number;
  readonly topCodes: readonly { code: string; count: number }[];
}

/**
 * Summarises recent rejections for one account. Used by the operator endpoint
 * and by the match loop's own throttle.
 */
export async function suspicionReport(userId: string, sinceMinutes = 60): Promise<SuspicionReport> {
  const since = new Date(Date.now() - sinceMinutes * 60_000);
  const events = await prisma().antiCheatEvent.findMany({
    where: { userId, createdAt: { gte: since } },
    select: { code: true, severity: true },
  });

  const counts = new Map<string, number>();
  let high = 0;
  let medium = 0;
  for (const event of events) {
    counts.set(event.code, (counts.get(event.code) ?? 0) + 1);
    if (event.severity === 'HIGH') high += 1;
    if (event.severity === 'MEDIUM') medium += 1;
  }

  return {
    userId,
    high,
    medium,
    total: events.length,
    topCodes: [...counts.entries()]
      .map(([code, count]) => ({ code, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5),
  };
}
