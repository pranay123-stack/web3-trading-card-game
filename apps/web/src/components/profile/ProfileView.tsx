'use client';

import { COLLECTIBLE_CARDS } from '@aetherforge/cards';
import { levelFromXp, pointsToNextRank, rankFor, type ProfileDto } from '@aetherforge/shared';
import Link from 'next/link';

import { GameCard } from '@/components/card/GameCard';
import {
  Badge,
  EmptyState,
  Panel,
  ProgressBar,
  SectionHeading,
  Skeleton,
  Stat,
} from '@/components/ui/primitives';
import { addressUrl } from '@/lib/contracts';
import { RANK_HEX } from '@/lib/theme';
import { cn, formatPercent, shortAddress } from '@/lib/utils';

/**
 * Shared by the signed-in profile and the public one at `/profile/[address]`,
 * so the two can never drift apart in what they show.
 */
export function ProfileView({
  profile,
  owned,
  matches,
  isOwnProfile,
  loading,
}: {
  profile: ProfileDto | undefined;
  owned: { cardId: number; quantity: number }[];
  matches?: {
    id: string;
    result: 'WIN' | 'LOSS' | 'DRAW';
    opponentName: string;
    opponentIsBot: boolean;
    ratingDelta: number;
    xpGained: number;
    turns: number;
    endedAt: string;
    mode: string;
  }[];
  isOwnProfile: boolean;
  loading?: boolean;
}) {
  if (loading || !profile) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-40" />
        <Skeleton className="h-32" />
      </div>
    );
  }

  const rank = rankFor(profile.rating);
  const level = levelFromXp(profile.xp);
  const toNext = pointsToNextRank(profile.rating);
  const explorer = addressUrl(profile.address);

  return (
    <>
      <Panel className="overflow-hidden p-0">
        <div
          className="h-1.5"
          style={{ background: `linear-gradient(90deg, ${rank.color}, transparent)` }}
          aria-hidden="true"
        />
        <div className="grid gap-6 p-6 sm:grid-cols-[auto_1fr] sm:items-center">
          <div
            className="flex size-20 items-center justify-center rounded-full border-2 sm:size-24"
            style={{ borderColor: rank.color, background: `${rank.color}14` }}
            aria-hidden="true"
          >
            <svg viewBox="0 0 40 40" className="size-12">
              <polygon
                points="20,3 35,12 35,28 20,37 5,28 5,12"
                fill="none"
                stroke={rank.color}
                strokeWidth="2"
              />
              <circle cx="20" cy="20" r="6" fill={rank.color} opacity="0.55" />
            </svg>
          </div>

          <div className="min-w-0">
            <h1 className="font-display text-2xl text-parchment sm:text-3xl">
              {profile.displayName}
            </h1>
            <p className="mt-1 font-mono text-xs text-faint">
              {explorer ? (
                <a
                  href={explorer}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="hover:text-aether"
                >
                  {shortAddress(profile.address, 10, 8)} ↗
                </a>
              ) : (
                shortAddress(profile.address, 10, 8)
              )}
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span
                className="rounded-full border px-3 py-0.5 text-xs font-medium"
                style={{
                  color: rank.color,
                  borderColor: `${rank.color}66`,
                  background: `${rank.color}18`,
                }}
              >
                {rank.label}
              </span>
              <Badge tone="gold">Level {level.level}</Badge>
              <span className="text-xs text-muted">{profile.rating} MMR</span>
              {toNext !== null ? (
                <span className="text-xs text-faint">{toNext} to next rank</span>
              ) : (
                <span className="text-xs text-gold-bright">Top rank reached</span>
              )}
            </div>

            {!level.isMaxLevel ? (
              <div className="mt-4 max-w-sm">
                <div className="mb-1 flex justify-between text-[11px] text-faint">
                  <span>Level {level.level}</span>
                  <span>
                    {level.xpIntoLevel} / {level.xpForLevel} XP
                  </span>
                </div>
                <ProgressBar
                  value={level.xpIntoLevel}
                  max={level.xpForLevel}
                  label="Level progress"
                />
              </div>
            ) : null}
          </div>
        </div>
      </Panel>

      <div className="mt-6 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Matches" value={profile.matchesPlayed} />
        <Stat label="Wins" value={profile.wins} />
        <Stat label="Losses" value={profile.losses} />
        <Stat label="Win rate" value={formatPercent(profile.winRate, 0)} />
        <Stat
          label="Streak"
          value={
            profile.streak === 0
              ? '—'
              : profile.streak > 0
                ? `W${profile.streak}`
                : `L${Math.abs(profile.streak)}`
          }
          hint={`Best: ${profile.bestStreak}`}
        />
        <Stat label="Shards" value={profile.shards} />
      </div>

      <section className="mt-10">
        <SectionHeading
          title="Collection"
          subtitle={`${profile.uniqueCards} of ${COLLECTIBLE_CARDS.length} cards · ${profile.collectionSize} total`}
          action={
            isOwnProfile ? (
              <Link href="/collection" className="text-sm text-aether underline underline-offset-4">
                View all →
              </Link>
            ) : undefined
          }
        />
        {owned.length === 0 ? (
          <EmptyState
            title="No cards yet"
            description="This player has not claimed a starter deck."
          />
        ) : (
          <div className="scrollbar-thin flex gap-3 overflow-x-auto pb-3">
            {owned.slice(0, 14).map((entry) => (
              <GameCard key={entry.cardId} card={entry.cardId} size="sm" owned={entry.quantity} />
            ))}
          </div>
        )}
      </section>

      {matches ? (
        <section className="mt-10">
          <SectionHeading title="Recent matches" />
          {matches.length === 0 ? (
            <EmptyState
              title="No matches yet"
              description="Play a game and it will show up here."
              action={
                isOwnProfile ? (
                  <Link
                    href="/matchmaking"
                    className="text-sm text-aether underline underline-offset-4"
                  >
                    Find a match →
                  </Link>
                ) : undefined
              }
            />
          ) : (
            <Panel className="overflow-hidden p-0">
              <ul>
                {matches.map((match) => (
                  <li
                    key={match.id}
                    className="flex flex-wrap items-center gap-3 border-b border-edge/40 px-4 py-3 last:border-0"
                  >
                    <span
                      className={cn(
                        'w-16 shrink-0 font-display text-sm',
                        match.result === 'WIN'
                          ? 'text-vitality'
                          : match.result === 'LOSS'
                            ? 'text-danger'
                            : 'text-gold',
                      )}
                    >
                      {match.result === 'WIN'
                        ? 'Victory'
                        : match.result === 'LOSS'
                          ? 'Defeat'
                          : 'Draw'}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-sm text-muted">
                      vs {match.opponentName}
                      {match.opponentIsBot ? (
                        <span className="ml-1.5 rounded border border-edge px-1 text-[9px] uppercase text-faint">
                          AI
                        </span>
                      ) : null}
                    </span>
                    <span className="text-xs text-faint">{match.turns} turns</span>
                    <span className="text-xs text-faint">{match.mode.toLowerCase()}</span>
                    {match.ratingDelta !== 0 ? (
                      <span
                        className={cn(
                          'w-12 text-right text-xs',
                          match.ratingDelta > 0 ? 'text-vitality' : 'text-danger',
                        )}
                      >
                        {match.ratingDelta > 0 ? '+' : ''}
                        {match.ratingDelta}
                      </span>
                    ) : (
                      <span className="w-12 text-right text-xs text-faint">—</span>
                    )}
                    <span className="w-14 text-right text-xs text-aether">
                      +{match.xpGained} XP
                    </span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </section>
      ) : null}

      <section className="mt-10">
        <SectionHeading
          title="Achievements"
          action={
            isOwnProfile ? (
              <Link
                href="/achievements"
                className="text-sm text-aether underline underline-offset-4"
              >
                View all →
              </Link>
            ) : undefined
          }
        />
        <Panel className="p-4">
          <div className="flex items-center justify-between">
            <p className="font-display text-xl text-parchment">
              {profile.achievementsUnlocked}
              <span className="text-sm text-faint"> / {profile.achievementsTotal}</span>
            </p>
            <span className="text-sm" style={{ color: RANK_HEX[profile.rank] ?? '#9aa1b4' }}>
              {profile.achievementsTotal > 0
                ? Math.round((profile.achievementsUnlocked / profile.achievementsTotal) * 100)
                : 0}
              %
            </span>
          </div>
          <ProgressBar
            className="mt-3"
            value={profile.achievementsUnlocked}
            max={Math.max(1, profile.achievementsTotal)}
            label="Achievements"
          />
        </Panel>
      </section>

      <p className="mt-8 text-center text-xs text-faint">
        Joined {new Date(profile.joinedAt).toLocaleDateString()}
      </p>
    </>
  );
}
