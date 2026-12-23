import type { Metadata } from 'next';
import { pageMetadata } from '@/lib/pageMetadata';
import { Suspense } from 'react';
import PlayClient from './PlayClient';
import { figureFont } from './hud/font';
import './hud/hud.css';
import './hud/message.css';

export const metadata: Metadata = pageMetadata('Battle', 'Command your forces in a live lockstep match.', {
  robots: { index: false, follow: false },
});

function PlayFallback() {
  return (
    <div className="flex h-full items-center justify-center">
      <span className="hud-fact">Establishing battlefield uplink…</span>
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
    <div className={`${figureFont.variable} fixed inset-0 bg-[var(--bg)] text-[var(--text)]`}>
      <Suspense fallback={<PlayFallback />}>
        <PlayClient />
      </Suspense>
    </div>
  );
}
