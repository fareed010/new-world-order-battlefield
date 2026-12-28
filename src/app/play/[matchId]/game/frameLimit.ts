/**
 * How often the battle is drawn. A phone's screen may ask for 120 pictures a second, and drawing them all makes it
 * hot, slow and empty within minutes. While nothing is under the player's thumb the battle is only watched.
 * And on every machine a battle that stands still needs few pictures, until the player touches anything.
 */

/** Riding, or a finger on the screen: as smooth as the eye asks for. */
export const ACTIVE_FPS = 60;
/** Watching from above. The simulation makes 20 steps a second. */
export const REST_FPS = 30;
/** The battle is paused or over: only smoke and water move, and the words over it. */
export const STILL_FPS = 12;
/** The flag of the winner waves round the Earth behind the results. */
export const WAVING_FPS = 30;
/** After the last touch, for the map to glide out and the next touch to come. */
export const LINGER_MS = 1500;

export interface Scene {
  phone: boolean;
  /** The view moves by itself, or a finger or key is down. */
  moving: boolean;
  /** The player sits in a unit. */
  riding: boolean;
  /** The battle stands still: null = it runs. */
  still: 'paused' | 'waving' | null;
  /** Since the last key, touch, button or move of the mouse, ms. */
  sinceInputMs: number;
}

/** Pictures a second, or null for every one the screen shows. */
export function frameRate({ phone, moving, riding, still, sinceInputMs }: Scene): number | null {
  const awake = moving || sinceInputMs < LINGER_MS;
  if (still && !awake) return still === 'waving' ? WAVING_FPS : STILL_FPS;
  if (!phone) return null;
  return awake || riding ? ACTIVE_FPS : REST_FPS;
}

/** Which of the screen's refreshes to draw at. */
export class FrameLimit {
  private nextMs = -Infinity;

  due(nowMs: number, fps: number | null): boolean {
    if (fps === null) return true;
    const gap = 1000 / fps;
    // A refresh a little early counts: waiting for the next would lose a whole one.
    if (this.nextMs - nowMs > gap / 8 && this.nextMs - nowMs <= gap) return false;
    // Counted from when it was due, so that the average holds on a screen whose refreshes do not divide evenly.
    this.nextMs = Math.max(this.nextMs, nowMs - gap / 2) + gap;
    if (this.nextMs - nowMs > gap * 1.5) this.nextMs = nowMs + gap;
    return true;
  }
}
