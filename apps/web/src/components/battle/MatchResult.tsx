'use client';

import type { MatchRewardSummary } from '@aetherforge/shared';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { Panel } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

/**
 * The end-of-match screen.
 *
 * It shows exactly what was earned and why, because "you won" with no ledger is
 * how players end up suspicious of a progression system. Rating, XP, level and
 * any quest or achievement that completed are all itemised.
 */
export function MatchResult({
  outcome,
  viewerSide,
  rewards,
  onPlayAgain,
}: {
  outcome: { winner: 0 | 1 | null; reason: string };
  viewerSide: 0 | 1;
  rewards: MatchRewardSummary | null;
  onPlayAgain: () => void;
}) {
  const isDraw = outcome.winner === null;
  const won = outcome.winner === viewerSide;

  const title = isDraw ? 'Draw' : won ? 'Victory' : 'Defeat';
  const tone = isDraw ? 'text-gold' : won ? 'text-vitality' : 'text-danger';

  const reasonText: Record<string, string> = {
    HERO_DEFEATED: won ? 'Their hero fell.' : 'Your hero fell.',
    BOTH_HEROES_DEFEATED: 'Both heroes fell in the same instant.',
    CONCEDE: won ? 'Your opponent conceded.' : 'You conceded.',
    TURN_LIMIT: 'The turn limit was reached.',
    TIMEOUT_FORFEIT: won ? 'Your opponent ran out of time.' : 'You ran out of time.',
  };

  return (
    <div className="fixed inset-0 z-90 flex items-center justify-center bg-void/90 p-4 backdrop-blur-sm">
      <Panel
        className="animate-victory w-full max-w-md p-8 text-center"
        role="dialog"
        aria-modal="true"
        aria-label={`Match result: ${title}`}
      >
        <p className={cn('font-display text-4xl tracking-wide', tone)}>{title}</p>
        <p className="mt-2 text-sm text-muted">{reasonText[outcome.reason] ?? outcome.reason}</p>

        {rewards ? (
          <dl className="mt-6 space-y-2 text-sm">
            <Row label="Experience" value={`+${rewards.xpGained} XP`} tone="text-aether" />
            <Row label="Shards" value={`+${rewards.shardsGained}`} tone="text-gold" />
            {rewards.ratingDelta !== 0 ? (
              <Row
                label="Rating"
                value={`${rewards.ratingDelta > 0 ? '+' : ''}${rewards.ratingDelta} → ${rewards.ratingAfter}`}
                tone={rewards.ratingDelta > 0 ? 'text-vitality' : 'text-danger'}
              />
            ) : (
              <Row label="Rating" value="Unchanged (unranked)" tone="text-faint" />
            )}
            {rewards.levelAfter > rewards.levelBefore ? (
              <Row
                label="Level up"
                value={`${rewards.levelBefore} → ${rewards.levelAfter}`}
                tone="text-gold-bright"
              />
            ) : null}
          </dl>
        ) : (
          <p className="mt-6 text-sm text-faint">No rewards for this match.</p>
        )}

        {rewards && rewards.questsCompleted.length > 0 ? (
          <div className="mt-4 rounded-lg border border-gold/30 bg-gold/8 p-3 text-left">
            <p className="text-[11px] uppercase tracking-widest text-gold-bright">
              Quests completed
            </p>
            <ul className="mt-1 space-y-0.5 text-xs text-muted">
              {rewards.questsCompleted.map((quest) => (
                <li key={quest}>{quest} — claim it on the Quests page</li>
              ))}
            </ul>
          </div>
        ) : null}

        {rewards && rewards.achievementsUnlocked.length > 0 ? (
          <div className="mt-3 rounded-lg border border-vitality/30 bg-vitality/8 p-3 text-left">
            <p className="text-[11px] uppercase tracking-widest text-vitality">
              Achievements unlocked
            </p>
            <ul className="mt-1 space-y-0.5 text-xs text-muted">
              {rewards.achievementsUnlocked.map((achievement) => (
                <li key={achievement}>{achievement}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="mt-7 flex flex-col gap-2 sm:flex-row">
          <Button variant="gold" className="flex-1" onClick={onPlayAgain}>
            Play again
          </Button>
          <Link href="/game" className="flex-1">
            <Button variant="secondary" className="w-full">
              Back to hub
            </Button>
          </Link>
        </div>
      </Panel>
    </div>
  );
}

function Row({ label, value, tone }: { label: string; value: string; tone: string }) {
  return (
    <div className="flex items-center justify-between border-b border-edge/40 pb-2">
      <dt className="text-muted">{label}</dt>
      <dd className={cn('font-medium', tone)}>{value}</dd>
    </div>
  );
}
