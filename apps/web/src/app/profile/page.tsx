'use client';

import { AuthGate } from '@/components/AuthGate';
import { ProfileView } from '@/components/profile/ProfileView';
import { useCollection, useMatchHistory, useProfile } from '@/hooks/useGameData';

export default function MyProfilePage() {
  return (
    <AuthGate message="Sign in to see your own profile.">
      <MyProfile />
    </AuthGate>
  );
}

function MyProfile() {
  const { data: profile, isLoading } = useProfile();
  const { data: collection } = useCollection();
  const { data: history } = useMatchHistory(1);

  return (
    <div className="mx-auto max-w-5xl px-4 py-10">
      <ProfileView
        profile={profile}
        owned={[...(collection?.owned ?? [])]}
        matches={history?.items ? [...history.items] : []}
        isOwnProfile
        loading={isLoading}
      />
    </div>
  );
}
