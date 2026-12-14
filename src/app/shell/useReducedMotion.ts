'use client';

import { useSyncExternalStore } from 'react';
import { useProfile } from '@/app/identity/useProfile';

const QUERY = '(prefers-reduced-motion: reduce)';

function subscribeSystem(onChange: () => void): () => void {
  const mq = window.matchMedia(QUERY);
  mq.addEventListener('change', onChange);
  return () => mq.removeEventListener('change', onChange);
}

const systemSnapshot = () => window.matchMedia(QUERY).matches;
/** Server and hydration render: assume reduced motion, so animated canvases never mount just to be removed. */
const systemServerSnapshot = () => true;

/**
 * Whether to reduce motion: Settings > Reduced motion ('on' / 'off') wins; 'system' follows the OS
 * (prefers-reduced-motion). The one place canvas animations (which CSS cannot stop) decide motion.
 */
export function useReducedMotion(): boolean {
  const pref = useProfile().prefs.reducedMotion;
  const system = useSyncExternalStore(subscribeSystem, systemSnapshot, systemServerSnapshot);
  return pref === 'on' ? true : pref === 'off' ? false : system;
}
