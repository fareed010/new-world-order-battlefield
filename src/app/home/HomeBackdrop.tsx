'use client';

import { useEffect, useState } from 'react';
import { Globe } from './Globe';
import { useFeed } from './HomeLive';

/**
 * The live globe behind the launcher, dimmed (docs/player-flows.md 6.1). With reduced motion it is a
 * static dim plate (no spinning canvas). Phones get a 160 px band (PLAY stays well above the fold).
 */
export default function HomeBackdrop() {
  const snap = useFeed();
  const [still, setStill] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setStill(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);
  return (
    <div aria-hidden className="pointer-events-none h-[160px] overflow-hidden opacity-60 md:absolute md:inset-y-0 md:right-0 md:h-auto md:w-[62%] md:opacity-40">
      {still ? (
        <div className="h-full w-full bg-[radial-gradient(circle_at_60%_45%,rgba(45,212,191,0.12),transparent_60%)]" />
      ) : (
        <div className="flex h-full w-full items-center justify-center [&_canvas]:max-h-full max-md:[&_canvas]:h-full max-md:[&_canvas]:w-auto">
          <Globe battles={snap.battles} />
        </div>
      )}
    </div>
  );
}
