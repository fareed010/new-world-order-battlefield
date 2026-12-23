import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import { Suspense } from 'react';
import ProfileClient from '@/app/profile/ProfileClient';

export const metadata: Metadata = pageMetadata('Profile', 'Your call sign, insignia, service record and contacts. Stored on this device.');

export default function ProfilePage() {
  return (
    <Suspense fallback={<p className="p-8 text-xs text-[var(--text-muted)]">Loading service record…</p>}>
      <ProfileClient />
    </Suspense>
  );
}
