'use client';

import { useSyncExternalStore } from 'react';
import { useReducedMotion } from '@/app/shell/useReducedMotion';
import { getGlobeFocus, subscribeGlobeFocus } from './globeFocus';
import { Globe } from './Globe';
import { useFeed } from './HomeLive';

/**
 * The live globe behind the launcher, dimmed (docs/player-flows.md 6.1). With reduced motion it is a
 * static dim plate (no spinning canvas). Phones get a 200 px band (docs/player-flows.md 6.1; PLAY stays above the fold).
 */
export default function HomeBackdrop() {
  const snap = useFeed();
  // Settings > Reduced motion (or the OS when set to System); static on the server and first render.
  const still = useReducedMotion();
  // Hovering a nation pick turns the globe to it; brighten the dimmed plate meanwhile (not the static
  // reduced-motion plate: there is no globe to show).
  const focused = useSyncExternalStore(subscribeGlobeFocus, getGlobeFocus, () => null) !== null && !still;
  return (
    <div aria-hidden className={`pointer-events-none h-[200px] overflow-hidden opacity-60 md:absolute md:inset-y-0 md:right-0 md:h-auto md:w-[62%] md:transition-opacity md:duration-300 ${focused ? 'md:opacity-100' : 'md:opacity-40'}`}>
      {still ? (
        <div className="h-full w-full bg-[radial-gradient(circle_at_60%_45%,rgba(45,212,191,0.12),transparent_60%)]" />
      ) : (
        <div className="flex h-full w-full items-center justify-center [&_canvas]:max-h-full max-md:[&_canvas]:h-full max-md:[&_canvas]:w-auto">
          <Globe battles={snap.battles} reduceMotion={still} focusShiftDeg={55} />
        </div>
      )}
    </div>
  );
}
