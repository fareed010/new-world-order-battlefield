import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import { Suspense } from 'react';
import Screen from '@/app/shell/Screen';
import ProfileClient from '@/app/profile/ProfileClient';

export const metadata: Metadata = pageMetadata('Profile', 'Your call sign, insignia, service record and contacts. Stored on this device.');

export default function ProfilePage() {
  return (
    <Screen title="Profile" size="wide">
      <Suspense fallback={<p className="text-[14px] text-[var(--text-muted)]">Loading service record…</p>}>
        <ProfileClient />
      </Suspense>
    </Screen>
  );
}
