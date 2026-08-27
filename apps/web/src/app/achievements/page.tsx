'use client';

import { useMemo, useState } from 'react';

import { AuthGate } from '@/components/AuthGate';
import {
  Badge,
  EmptyState,
  Panel,
  ProgressBar,
  SectionHeading,
  Skeleton,
} from '@/components/ui/primitives';
import { useAchievements } from '@/hooks/useGameData';
import { cn } from '@/lib/utils';

export default function AchievementsPage() {
  return (
    <AuthGate message="Achievements track your own record.">
      <Achievements />
    </AuthGate>
  );
}

const CATEGORY_LABELS: Record<string, string> = {
  COMBAT: 'Combat',
  MASTERY: 'Mastery',
  COLLECTION: 'Collection',
  LADDER: 'Ladder',
};

function Achievements() {
  const { data, isLoading } = useAchievements();
  const [category, setCategory] = useState('ALL');

  const categories = useMemo(
    () => [
      'ALL',
      ...new Set((data?.achievements ?? []).map((achievement) => achievement.category)),
    ],
    [data],
  );

  const visible = (data?.achievements ?? []).filter(
    (achievement) => category === 'ALL' || achievement.category === category,
  );

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <SectionHeading
        as="h1"
        title="Achievements"
        subtitle="Permanent milestones. Each one pays out once, the moment it unlocks."
      />

      {data ? (
        <Panel className="mb-6 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="font-display text-2xl text-parchment">
              {data.unlocked}
              <span className="text-base text-faint"> / {data.total} unlocked</span>
            </p>
            <p className="text-sm text-muted">
              {data.total > 0 ? Math.round((data.unlocked / data.total) * 100) : 0}% complete
            </p>
          </div>
          <ProgressBar
            className="mt-3"
            value={data.unlocked}
            max={Math.max(1, data.total)}
            label="Achievements unlocked"
          />
        </Panel>
      ) : null}

      <div
        className="mb-6 flex flex-wrap gap-1 rounded-lg border border-edge p-1"
        role="tablist"
        aria-label="Category"
      >
        {categories.map((option) => (
          <button
            key={option}
            type="button"
            role="tab"
            aria-selected={category === option}
            onClick={() => setCategory(option)}
            className={cn(
              'rounded-md px-4 py-1.5 text-sm transition-colors',
              category === option
                ? 'bg-slate-light text-gold-bright'
                : 'text-muted hover:text-parchment',
            )}
          >
            {option === 'ALL' ? 'All' : (CATEGORY_LABELS[option] ?? option)}
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {Array.from({ length: 8 }, (_, index) => (
            <Skeleton key={index} className="h-28" />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <EmptyState
          title="Nothing here yet"
          description="Play a few matches to start unlocking milestones."
        />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {visible.map((achievement) => (
            <Panel
              key={achievement.key}
              className={cn(
                'p-4 transition-colors',
                achievement.unlocked ? 'border-gold/40' : 'opacity-80',
              )}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p
                      className={cn(
                        'font-display text-base',
                        achievement.unlocked ? 'text-gold-bright' : 'text-parchment',
                      )}
                    >
                      {achievement.name}
                    </p>
                    {achievement.unlocked ? <Badge tone="gold">Unlocked</Badge> : null}
                  </div>
                  <p className="mt-1 text-sm text-muted">{achievement.description}</p>
                </div>
                <div className="shrink-0 text-right text-xs">
                  <p className="text-aether">+{achievement.xpReward} XP</p>
                  <p className="text-gold">+{achievement.shardReward}</p>
                </div>
              </div>

              {!achievement.unlocked ? (
                <div className="mt-3">
                  <div className="mb-1 flex justify-between text-[11px] text-faint">
                    <span>
                      {achievement.progress} / {achievement.target}
                    </span>
                  </div>
                  <ProgressBar
                    value={achievement.progress}
                    max={achievement.target}
                    label={`${achievement.name} progress`}
                  />
                </div>
              ) : achievement.unlockedAt ? (
                <p className="mt-2 text-[11px] text-faint">
                  Unlocked {new Date(achievement.unlockedAt).toLocaleDateString()}
                </p>
              ) : null}
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
}
