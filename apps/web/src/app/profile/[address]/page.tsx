'use client';

import type { ProfileDto } from '@aetherforge/shared';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useParams } from 'next/navigation';

import { ProfileView } from '@/components/profile/ProfileView';
import { EmptyState, Spinner } from '@/components/ui/primitives';
import { api } from '@/lib/api';

/** A public profile, readable without signing in — profiles are linkable. */
export default function PublicProfilePage() {
  const params = useParams<{ address: string }>();
  const address = params.address;

  const { data, isLoading, isError } = useQuery({
    queryKey: ['public-profile', address],
    queryFn: () => api.get<{ profile: ProfileDto }>(`/profile/address/${address}`, { auth: false }),
    enabled: Boolean(address),
  });

  const { data: collection } = useQuery({
    queryKey: ['public-collection', address],
    queryFn: () =>
      api.get<{ owned: { cardId: number; quantity: number }[] }>(`/profile/collection/${address}`, {
        auth: false,
      }),
    enabled: Boolean(address),
  });

  if (isLoading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <Spinner label="Loading profile…" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="mx-auto max-w-lg px-4 py-20">
        <EmptyState
          title="No player at that address"
          description="Either the address has never signed in, or it was mistyped."
          action={
            <Link href="/leaderboard" className="text-sm text-aether underline underline-offset-4">
              Browse the leaderboard →
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <ProfileView profile={data.profile} owned={collection?.owned ?? []} isOwnProfile={false} />
    </div>
  );
}
