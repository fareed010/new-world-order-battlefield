'use client';

import { useSyncExternalStore, type ReactNode } from 'react';
import { getGlobeFocus, subscribeGlobeFocus } from './globeFocus';

/**
 * The homepage's right-hand live panels. While a nation pick is hovered or focused (the globe turns
 * to it), they fade back so the globe, its capital pin and battle rings are clearly visible
 * (playtest 5: at 1440x900 the panels covered about 75% of the globe). Wide screens only: on phones
 * the globe is its own band above the launcher. With reduced motion the globe is still there (a
 * still frame that jumps to the nation), so they fade too, without a transition. Only where the
 * device can hover (polish loop 36): a tablet tap left them faded until the next tap elsewhere.
 * Playtest 11: at 6% they read as ghost text, like a rendering glitch; they now fade out fully, and
 * only for a hover that moves (the picks set the focus on pointermove).
 */
export default function GlobeStage({ children, className = '' }: { children: ReactNode; className?: string }) {
  const focused = useSyncExternalStore(subscribeGlobeFocus, getGlobeFocus, () => null) !== null;
  return (
    <div
      data-globe-focused={focused || undefined}
      className={`${className} md:transition-opacity md:duration-300 motion-reduce:transition-none ${focused ? '[@media(hover:hover)]:md:opacity-0' : ''}`}
    >
      {children}
    </div>
  );
}
