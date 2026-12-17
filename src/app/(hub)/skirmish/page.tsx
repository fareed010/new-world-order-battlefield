import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import { Suspense } from 'react';
import SkirmishClient from './SkirmishClient';

export const metadata: Metadata = pageMetadata('Skirmish', 'Single-player battle against AI commanders.');

export default function SkirmishPage() {
  return (
    <div className="flex flex-1 flex-col text-slate-200">
      <Suspense fallback={<p className="p-8 font-mono text-xs uppercase tracking-[0.14em] text-[var(--text-muted)]">Loading setup…</p>}>
        <SkirmishClient />
      </Suspense>
    </div>
  );
}
