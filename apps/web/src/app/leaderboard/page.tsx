'use client';

import { RANK_BANDS } from '@aetherforge/shared';
import Link from 'next/link';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { EmptyState, Panel, SectionHeading, Skeleton } from '@/components/ui/primitives';
import { useLeaderboard } from '@/hooks/useGameData';
import { RANK_HEX } from '@/lib/theme';
import { cn, formatPercent, shortAddress } from '@/lib/utils';

type Scope = 'SEASON' | 'GLOBAL' | 'WEEKLY';

export default function LeaderboardPage() {
  const [scope, setScope] = useState<Scope>('SEASON');
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, refetch } = useLeaderboard(scope, page);

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <SectionHeading
        as="h1"
        title="Leaderboard"
        subtitle="Elo rating from ranked play. Practice matches and the AI opponent are excluded."
      />

      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div
          className="flex gap-1 rounded-lg border border-edge p-1"
          role="tablist"
          aria-label="Leaderboard scope"
        >
          {(['SEASON', 'GLOBAL', 'WEEKLY'] as const).map((option) => (
            <button
              key={option}
              type="button"
              role="tab"
              aria-selected={scope === option}
              onClick={() => {
                setScope(option);
                setPage(1);
              }}
              className={cn(
                'rounded-md px-4 py-1.5 text-sm transition-colors',
                scope === option
                  ? 'bg-slate-light text-gold-bright'
                  : 'text-muted hover:text-parchment',
              )}
            >
              {option.charAt(0) + option.slice(1).toLowerCase()}
            </button>
          ))}
        </div>

        {data?.season ? (
          <p className="text-sm text-muted">
            <span className="text-parchment">{data.season.name}</span> · ends{' '}
            {new Date(data.season.endsAt).toLocaleDateString()}
          </p>
        ) : null}
      </div>

      {/* Rank ladder legend */}
      <Panel className="mb-6 overflow-x-auto p-4">
        <p className="text-[11px] uppercase tracking-widest text-faint">Ranks</p>
        <div className="mt-3 flex min-w-max items-center gap-2">
          {RANK_BANDS.map((band, index) => (
            <div key={band.tier} className="flex items-center gap-2">
              <div className="text-center">
                <span
                  className="block rounded-md border px-3 py-1 text-xs font-medium"
                  style={{
                    color: band.color,
                    borderColor: `${band.color}55`,
                    background: `${band.color}14`,
                  }}
                >
                  {band.label}
                </span>
                <span className="mt-1 block text-[10px] text-faint">{band.minRating}+</span>
              </div>
              {index < RANK_BANDS.length - 1 ? (
                <span className="text-faint" aria-hidden="true">
                  →
                </span>
              ) : null}
            </div>
          ))}
        </div>
      </Panel>

      {isError ? (
        <EmptyState
          title="Could not load the leaderboard"
          action={
            <Button variant="secondary" size="sm" onClick={() => void refetch()}>
              Try again
            </Button>
          }
        />
      ) : isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 10 }, (_, index) => (
            <Skeleton key={index} className="h-14" />
          ))}
        </div>
      ) : (data?.items.length ?? 0) === 0 ? (
        <EmptyState
          title="Nobody has played a ranked match yet"
          description="Be the first to put a name on the ladder."
          action={
            <Link href="/matchmaking?mode=RANKED">
              <Button variant="gold" size="sm">
                Play ranked
              </Button>
            </Link>
          }
        />
      ) : (
        <>
          <Panel className="overflow-hidden p-0">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[42rem] text-sm">
                <caption className="sr-only">Ranked players ordered by rating</caption>
                <thead>
                  <tr className="border-b border-edge/70 text-left text-[11px] uppercase tracking-widest text-faint">
                    <th scope="col" className="px-4 py-3 font-medium">
                      #
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Player
                    </th>
                    <th scope="col" className="px-4 py-3 font-medium">
                      Rank
                    </th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">
                      Rating
                    </th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">
                      W / L / D
                    </th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">
                      Win rate
                    </th>
                    <th scope="col" className="px-4 py-3 text-right font-medium">
                      Streak
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data?.items.map((row) => (
                    <tr
                      key={row.userId}
                      className="border-b border-edge/40 transition-colors last:border-0 hover:bg-slate/40"
                    >
                      <td className="px-4 py-3">
                        <span
                          className={cn(
                            'font-display',
                            row.position === 1 && 'text-gold',
                            row.position === 2 && 'text-[#c8ccd4]',
                            row.position === 3 && 'text-[#b07a48]',
                            row.position > 3 && 'text-faint',
                          )}
                        >
                          {row.position}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {row.address ? (
                          <Link
                            href={`/profile/${row.address}`}
                            className="text-parchment transition-colors hover:text-gold-bright"
                          >
                            {row.displayName}
                            <span className="ml-2 font-mono text-[10px] text-faint">
                              {shortAddress(row.address, 4, 3)}
                            </span>
                          </Link>
                        ) : (
                          <span className="text-parchment">{row.displayName}</span>
                        )}
                        <span className="ml-2 text-[10px] text-faint">Lv{row.level}</span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className="rounded px-2 py-0.5 text-[11px] font-medium"
                          style={{
                            color: RANK_HEX[row.rank] ?? '#9aa1b4',
                            background: `${RANK_HEX[row.rank] ?? '#9aa1b4'}18`,
                          }}
                        >
                          {row.rank.charAt(0) + row.rank.slice(1).toLowerCase()}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-display text-parchment">
                        {row.rating}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs text-muted">
                        {row.wins} / {row.losses} / {row.draws}
                      </td>
                      <td className="px-4 py-3 text-right text-muted">
                        {formatPercent(row.winRate, 0)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        {row.streak === 0 ? (
                          <span className="text-faint">—</span>
                        ) : (
                          <span className={row.streak > 0 ? 'text-vitality' : 'text-danger'}>
                            {row.streak > 0 ? `W${row.streak}` : `L${Math.abs(row.streak)}`}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>

          {(data?.totalPages ?? 1) > 1 ? (
            <nav className="mt-6 flex items-center justify-center gap-3" aria-label="Pagination">
              <Button
                variant="ghost"
                size="sm"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
              >
                ← Previous
              </Button>
              <span className="text-sm text-muted">
                Page {page} of {data?.totalPages}
              </span>
              <Button
                variant="ghost"
                size="sm"
                disabled={page >= (data?.totalPages ?? 1)}
                onClick={() => setPage((p) => p + 1)}
              >
                Next →
              </Button>
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
