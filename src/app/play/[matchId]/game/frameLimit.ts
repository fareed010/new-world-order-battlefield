/**
 * How often a phone draws the battle. Its screen may ask for 120 pictures a second, and drawing them all makes it
 * hot, slow and empty within minutes. While nothing is under the player's thumb the battle is only watched.
 */

/** Riding, or a finger on the screen: as smooth as the eye asks for. */
export const ACTIVE_FPS = 60;
/** Watching from above. The simulation makes 20 steps a second. */
export const REST_FPS = 30;
/** After the last touch, for the map to glide out and the next touch to come. */
export const LINGER_MS = 1500;

/** Pictures a second, or null for every one the screen shows. */
export function frameRate(phone: boolean, busy: boolean, sinceTouchMs: number): number | null {
  if (!phone) return null;
  return busy || sinceTouchMs < LINGER_MS ? ACTIVE_FPS : REST_FPS;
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
