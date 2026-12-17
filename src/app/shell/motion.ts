/**
 * Reduced motion outside React (the match canvas): html[data-motion] (Settings > Reduced motion, set by
 * MotionBinder and the boot script) wins; without it, the OS setting (prefers-reduced-motion).
 * useReducedMotion is the React twin.
 */
let query: MediaQueryList | null = null;

export function reducedMotionNow(): boolean {
  if (typeof document === 'undefined') return false;
  const m = document.documentElement.dataset.motion;
  if (m === 'reduce') return true;
  if (m === 'full') return false;
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  query ??= window.matchMedia('(prefers-reduced-motion: reduce)');
  return query.matches;
}
