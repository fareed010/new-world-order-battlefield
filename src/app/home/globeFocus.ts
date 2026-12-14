/**
 * Which nation the homepage globe should turn to (hovering or focusing a nation pick). A plain
 * module value, read by the globe's animation loop each frame (never React state); the backdrop
 * subscribes only to brighten while something is focused.
 */
let focused: string | null = null;
const listeners = new Set<() => void>();

export function setGlobeFocus(countryId: string | null): void {
  if (focused === countryId) return;
  focused = countryId;
  for (const l of listeners) l();
}

/** For useSyncExternalStore (the backdrop brightens while a nation is focused). */
export function subscribeGlobeFocus(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getGlobeFocus(): string | null {
  return focused;
}

/** Shortest signed angle (degrees, -180..180) that takes `from` to `to`. */
export function angleDelta(from: number, to: number): number {
  return ((((to - from) % 360) + 540) % 360) - 180;
}
