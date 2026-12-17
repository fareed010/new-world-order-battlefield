'use client';

import { useSyncExternalStore } from 'react';
import { useReducedMotion } from '@/app/shell/useReducedMotion';
import { getGlobeFocus, subscribeGlobeFocus } from './globeFocus';
import { Globe } from './Globe';
import { useFeed } from './HomeLive';

/**
 * The live globe behind the launcher, dimmed (docs/player-flows.md 6.1). With reduced motion it is a
 * still globe (no spin, frozen pulses, redrawn only on changes; polish loop 36: it used to be an empty
 * plate that left a blank band above PLAY on phones). Phones get a 140 px band
 * (docs/player-flows.md 6.1; PLAY and all five nation picks stay above the fold, playtest 11).
 * The canvas takes pointer events (polish loop 57): drag to spin; on phones a sideways swipe, while
 * vertical swipes still scroll (touch-pan-y). The launcher columns over it keep their own clicks.
 */
export default function HomeBackdrop() {
  const snap = useFeed();
  // Settings > Reduced motion (or the OS when set to System); static on the server and first render.
  const still = useReducedMotion();
  // Hovering a nation pick turns the globe to it (a jump with reduced motion); brighten the dimmed plate meanwhile.
  const focused = useSyncExternalStore(subscribeGlobeFocus, getGlobeFocus, () => null) !== null;
  return (
    // Playtest 12: centred on the right 62% at 1440x900, the globe sat behind the live panels and only a
    // sliver could be dragged. Centred on the row (a little right of the middle, where the gap between
    // the launcher and the panels is), its face shows between them.
    <div aria-hidden className={`pointer-events-none h-[140px] overflow-hidden opacity-60 md:absolute md:inset-0 md:h-auto md:pl-[60px] md:transition-opacity md:duration-300 ${focused ? 'md:opacity-100' : 'md:opacity-40'}`}>
      <div className="flex h-full w-full items-center justify-center [&_canvas]:pointer-events-auto [&_canvas]:max-h-full max-md:[&_canvas]:h-full max-md:[&_canvas]:w-auto">
        {/* A small shift only (playtest 8: 55 deg parked the US on the left limb, its label clipped);
            the live panels over the globe fade while a nation is hovered (GlobeStage). */}
        <Globe battles={snap.battles} reduceMotion={still} focusShiftDeg={20} />
      </div>
    </div>
  );
}
