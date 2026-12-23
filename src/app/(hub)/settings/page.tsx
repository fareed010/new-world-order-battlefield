import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import { Suspense } from 'react';
import Screen from '@/app/shell/Screen';
import { PartTabs } from '@/app/menu/parts';
import { SETTINGS_PARTS } from '@/app/settings/parts';
import SettingsClient from '@/app/settings/SettingsClient';

export const metadata: Metadata = pageMetadata('Settings', 'Call sign, audio mix, gameplay preferences and local data.');

export default function SettingsPage() {
  return (
    <Screen title="Settings" tabs={<PartTabs parts={SETTINGS_PARTS} label="Settings" />}>
      <Suspense fallback={<p className="text-[14px] text-[var(--text-muted)]">Loading settings…</p>}>
        <SettingsClient />
      </Suspense>
    </Screen>
  );
}
