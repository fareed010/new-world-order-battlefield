'use client';

import { useSyncExternalStore, type ReactNode } from 'react';
import { useReducedMotion } from '@/app/shell/useReducedMotion';
import { getGlobeFocus, subscribeGlobeFocus } from './globeFocus';

/**
 * The homepage's right-hand live panels. While a nation pick is hovered or focused (the globe turns
 * to it), they fade back so the globe, its capital pin and battle rings are clearly visible
 * (playtest 5: at 1440x900 the panels covered about 75% of the globe). Wide screens only: on phones
 * the globe is its own band above the launcher. With reduced motion there is no globe behind them
 * (HomeBackdrop shows a static plate), so they stay put.
 */
export default function GlobeStage({ children, className = '' }: { children: ReactNode; className?: string }) {
  const still = useReducedMotion();
  const focused = useSyncExternalStore(subscribeGlobeFocus, getGlobeFocus, () => null) !== null && !still;
  return (
    <div
      data-globe-focused={focused || undefined}
      className={`${className} md:transition-opacity md:duration-300 motion-reduce:transition-none ${focused ? 'md:opacity-[0.06]' : ''}`}
    >
      {children}
    </div>
  );
}
