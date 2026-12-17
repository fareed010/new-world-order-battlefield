import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import { Suspense } from 'react';
import SettingsClient from '@/app/settings/SettingsClient';

export const metadata: Metadata = pageMetadata('Settings', 'Call sign, audio mix, gameplay preferences and local data.');

export default function SettingsPage() {
  return (
    <Suspense fallback={<p className="p-8 font-mono text-xs uppercase tracking-[0.14em] text-[var(--text-muted)]">Loading settings…</p>}>
      <SettingsClient />
    </Suspense>
  );
}
