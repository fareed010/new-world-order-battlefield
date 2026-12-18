/**
 * Touch camera feel (polish loop 68), render-only: pinch zooms and pans together (the world point under
 * the fingers' midpoint stays under it), and a one-finger pan released while moving flings on and
 * slows down. Pure so a check can drive it; the controller owns the state.
 */

/** Single-finger samples this recent set the fling velocity. */
export const FLING_WINDOW_MS = 80;
/** Velocity kept per 16 ms frame while flinging. */
export const FLING_DECAY_PER_16MS = 0.9;
/** A fling stops below this speed (screen px/s); a release slower than FLING_MIN_START does not fling. */
export const FLING_STOP_PX_S = 5;
export const FLING_MIN_START_PX_S = 120;

export interface TouchSample {
  x: number;
  y: number;
  t: number;
}

/** Screen velocity (px/s) of the finger over the last FLING_WINDOW_MS before `now`, or null (too slow / no data). */
export function flingVelocity(samples: readonly TouchSample[], now: number): { vx: number; vy: number } | null {
  const recent = samples.filter((s) => now - s.t <= FLING_WINDOW_MS);
  if (recent.length < 2) return null;
  const a = recent[0];
  const b = recent[recent.length - 1];
  const dt = b.t - a.t;
  if (dt <= 0) return null;
  const vx = ((b.x - a.x) * 1000) / dt;
  const vy = ((b.y - a.y) * 1000) / dt;
  return Math.hypot(vx, vy) < FLING_MIN_START_PX_S ? null : { vx, vy };
}

/** The fling velocity after `dtMs`, or null once it is below FLING_STOP_PX_S. */
export function decayFling(v: { vx: number; vy: number }, dtMs: number): { vx: number; vy: number } | null {
  const k = Math.pow(FLING_DECAY_PER_16MS, Math.max(0, dtMs) / 16);
  const next = { vx: v.vx * k, vy: v.vy * k };
  return Math.hypot(next.vx, next.vy) < FLING_STOP_PX_S ? null : next;
}

/**
 * Camera centre (world units) that keeps world point `anchor` under screen point `mid` at `zoom`, for
 * a view `viewW` x `viewH` (the camera centre sits at the view's middle).
 */
export function anchoredCamera(anchor: { x: number; y: number }, mid: { x: number; y: number }, zoom: number, viewW: number, viewH: number): { x: number; y: number } {
  return { x: anchor.x - (mid.x - viewW / 2) / zoom, y: anchor.y - (mid.y - viewH / 2) / zoom };
}
