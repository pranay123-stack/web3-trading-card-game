'use client';

import Link from 'next/link';

import { AuthGate } from '@/components/AuthGate';
import { useToast } from '@/components/toast';
import { Button } from '@/components/ui/button';
import {
  Badge,
  EmptyState,
  Panel,
  ProgressBar,
  SectionHeading,
  Skeleton,
} from '@/components/ui/primitives';
import { useClaimQuest, useQuests } from '@/hooks/useGameData';
import { cn, timeAgo } from '@/lib/utils';

export default function QuestsPage() {
  return (
    <AuthGate message="Quests track your own progress, so we need to know who you are.">
      <Quests />
    </AuthGate>
  );
}

function Quests() {
  const { data: quests, isLoading } = useQuests();
  const claim = useClaimQuest();
  const { push } = useToast();

  const daily = quests?.filter((quest) => quest.cadence === 'DAILY') ?? [];
  const weekly = quests?.filter((quest) => quest.cadence === 'WEEKLY') ?? [];

  const onClaim = async (id: string, name: string): Promise<void> => {
    try {
      const reward = await claim.mutateAsync(id);
      push({
        variant: 'success',
        title: `${name} claimed`,
        description: `+${reward.xp} XP and +${reward.shards} Shards`,
      });
    } catch (error) {
      push({
        variant: 'error',
        title: 'Could not claim',
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-4 py-10">
      <SectionHeading
        as="h1"
        title="Quests"
        subtitle="Daily quests reset at midnight UTC; weekly quests on Monday. Rewards are claimed here, not paid automatically."
      />

      {isLoading ? (
        <div className="space-y-3">
          {Array.from({ length: 5 }, (_, index) => (
            <Skeleton key={index} className="h-24" />
          ))}
        </div>
      ) : (quests?.length ?? 0) === 0 ? (
        <EmptyState
          title="No quests assigned"
          description="Quests are assigned when you visit this page. Try refreshing."
        />
      ) : (
        <div className="space-y-8">
          <QuestGroup title="Daily" quests={daily} onClaim={onClaim} claiming={claim.isPending} />
          <QuestGroup title="Weekly" quests={weekly} onClaim={onClaim} claiming={claim.isPending} />
        </div>
      )}

      <p className="mt-10 text-center text-sm text-muted">
        Need matches to make progress?{' '}
        <Link href="/matchmaking" className="text-aether underline underline-offset-4">
          Find a game →
        </Link>
      </p>
    </div>
  );
}

function QuestGroup({
  title,
  quests,
  onClaim,
  claiming,
}: {
  title: string;
  quests: {
    id: string;
    name: string;
    description: string;
    target: number;
    progress: number;
    completed: boolean;
    claimed: boolean;
    xpReward: number;
    shardReward: number;
    expiresAt: string;
  }[];
  onClaim: (id: string, name: string) => Promise<void>;
  claiming: boolean;
}) {
  if (quests.length === 0) return null;

  return (
    <section>
      <h2 className="mb-3 font-display text-lg text-parchment">{title}</h2>
      <div className="space-y-3">
        {quests.map((quest) => (
          <Panel
            key={quest.id}
            className={cn('p-4 transition-colors', quest.claimed && 'opacity-55')}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-display text-base text-parchment">{quest.name}</p>
                  {quest.claimed ? (
                    <Badge tone="neutral">Claimed</Badge>
                  ) : quest.completed ? (
                    <Badge tone="success">Ready</Badge>
                  ) : null}
                </div>
                <p className="mt-1 text-sm text-muted">{quest.description}</p>

                <div className="mt-3 max-w-md">
                  <div className="mb-1 flex justify-between text-[11px] text-faint">
                    <span>
                      {quest.progress} / {quest.target}
                    </span>
                    <span>expires {timeAgo(quest.expiresAt)}</span>
                  </div>
                  <ProgressBar
                    value={quest.progress}
                    max={quest.target}
                    tone={quest.completed ? 'vitality' : 'gold'}
                    label={`${quest.name} progress`}
                  />
                </div>
              </div>

              <div className="text-right">
                <p className="text-xs text-aether">+{quest.xpReward} XP</p>
                <p className="text-xs text-gold">+{quest.shardReward} Shards</p>
                {quest.completed && !quest.claimed ? (
                  <Button
                    variant="gold"
                    size="sm"
                    className="mt-2"
                    loading={claiming}
                    onClick={() => void onClaim(quest.id, quest.name)}
                  >
                    Claim
                  </Button>
                ) : null}
              </div>
            </div>
          </Panel>
        ))}
      </div>
    </section>
  );
}
