import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import { Suspense } from 'react';
import PlayClient from './PlayClient';

export const metadata: Metadata = pageMetadata('Battle', 'Command your forces in a live lockstep match.', {
  robots: { index: false, follow: false },
});

function PlayFallback() {
  return (
    <div className="flex h-full items-center justify-center font-mono text-sm uppercase tracking-[0.3em] text-teal-300/70">
      Establishing battlefield uplink…
    </div>
  );
}

/**
 * /play/[matchId]?player=&seed=
 * Static shell + browser-only client: PlayClient reads the route params / search params
 * and the live relay socket, so it renders inside <Suspense> (cacheComponents).
 */
export default function PlayPage() {
  return (
    <div className="fixed inset-0 bg-black text-slate-200">
      <Suspense fallback={<PlayFallback />}>
        <PlayClient />
      </Suspense>
    </div>
  );
}
