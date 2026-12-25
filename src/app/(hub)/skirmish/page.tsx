import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import { Suspense } from 'react';
import Screen from '@/app/shell/Screen';
import SkirmishClient from './SkirmishClient';

export const metadata: Metadata = pageMetadata('Custom battle', 'Single-player battle against AI commanders.');

export default function SkirmishPage() {
  return (
    <Suspense
      fallback={
        // The Earth's place stays free, so that nothing moves once the page is there.
        <Screen title="Custom battle" earth={<div className="menu-earth" />}>
          <p className="text-[14px] text-[var(--text-muted)]">Loading setup…</p>
        </Screen>
      }
    >
      <SkirmishClient />
    </Suspense>
  );
}
