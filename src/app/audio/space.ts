/** Where a sound is heard from: how loud, how dull, how late and on which side. Pure maths, no Web Audio. */

/** The listener, in world tiles (x east, y up, z south). */
export interface Ear {
  x: number;
  y: number;
  z: number;
  /** Unit vector to the right of the view, level. */
  rightX: number;
  rightZ: number;
  /** Unit vector the view looks along. */
  lookX: number;
  lookY: number;
  lookZ: number;
  /** Everything within this many tiles is as loud as it gets: the general hears the field he looks at, not the air under the camera. */
  near: number;
  /** 0 = sounds from behind are as clear as from ahead (command view), 1 = the listener has a back. */
  back: number;
}

export interface Heard {
  gain: number;
  /** -1 (left) .. 1 (right). */
  pan: number;
  /** Low-pass corner: distance takes the treble away. */
  cutoffHz: number;
  delayS: number;
}

export const OPEN_HZ = 20_000;
/** Tiles per second (a tile is some 8 m). */
export const SOUND_SPEED = 42;
const MAX_DELAY_S = 1.1;
/** Quieter than this is not worth a voice. */
export const SILENT = 0.02;

/**
 * A sound at (x, y, z) that is half as loud `reach` tiles beyond the listener's near field. False = too
 * faint to play; `out` is filled in either way.
 */
export function hear(ear: Readonly<Ear>, x: number, y: number, z: number, reach: number, out: Heard): boolean {
  const dx = x - ear.x;
  const dy = y - ear.y;
  const dz = z - ear.z;
  const d = Math.hypot(dx, dy, dz);
  const far = Math.max(0, d - ear.near);
  out.gain = 1 / (1 + (far / reach) ** 1.6);
  const side = (dx * ear.rightX + dz * ear.rightZ) / Math.max(1, d);
  out.pan = Math.max(-1, Math.min(1, side * 0.9));
  const behind = ear.back * Math.max(0, -(dx * ear.lookX + dy * ear.lookY + dz * ear.lookZ) / Math.max(1, d));
  out.cutoffHz = Math.max(350, (OPEN_HZ / (1 + (far / 9) ** 1.5)) * (1 - 0.6 * behind));
  out.delayS = Math.min(MAX_DELAY_S, far / SOUND_SPEED);
  return out.gain >= SILENT;
}

/** Pitch factor of something whose distance to the listener changes by `closing` tiles per second (positive = coming nearer). */
export function doppler(closing: number): number {
  // Units here cross the ground far slower than their real counterparts: exaggerated so a fly-past still bends.
  const v = Math.max(-0.2, Math.min(0.2, (closing * 1.8) / SOUND_SPEED));
  return 1 / (1 - v);
}
