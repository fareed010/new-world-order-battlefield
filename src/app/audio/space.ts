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
  /** 0 = down among them, 1 = high over the field: from up there every gun is a distant one. */
  aloft: number;
  /** 0 = over the battlefield, 1 = in orbit: only a dull murmur of the war comes up there. */
  orbit: number;
}

export interface Heard {
  gain: number;
  /** -1 (left) .. 1 (right). */
  pan: number;
  /** Low-pass corner: distance takes the treble away. */
  cutoffHz: number;
  delayS: number;
  /** 0 = heard as it is close by, 1 = as it is from far off: the air and the ground have changed it. */
  far: number;
}

export const OPEN_HZ = 20_000;
/** Tiles per second (a tile is some 8 m). */
export const SOUND_SPEED = 42;
const MAX_DELAY_S = 2.4;
/** From this share of its reach a report begins to turn into the rumble of a distant one, and beyond this it is nothing else. */
const TURNS_FAR = { from: 0.5, to: 2.2 } as const;
/** How much of the distant sound the highest listener gets even right below him. */
const ALOFT_FAR = 0.62;
/** Low-pass corner of whatever reaches orbit. */
const ORBIT_HZ = 1100;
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
  out.cutoffHz = Math.min(OPEN_HZ * (ORBIT_HZ / OPEN_HZ) ** ear.orbit, Math.max(350, (OPEN_HZ / (1 + (far / 9) ** 1.5)) * (1 - 0.6 * behind)));
  out.delayS = Math.min(MAX_DELAY_S, far / SOUND_SPEED);
  const k = Math.max(0, Math.min(1, (far / reach - TURNS_FAR.from) / (TURNS_FAR.to - TURNS_FAR.from)));
  out.far = Math.max(ear.aloft * ALOFT_FAR, ear.orbit, k * k * (3 - 2 * k));
  return out.gain >= SILENT;
}

/** A blast has this much of the listener's hearing: 0 = nothing, 1 = he is stunned. `tiles` away, `size` 0..1 (a tank shell 0.5, a missile 1). */
export function stunOf(tiles: number, size: number): number {
  const within = 0.7 + 3.2 * size;
  return tiles >= within ? 0 : (1 - tiles / within) ** 1.5 * (0.4 + 0.6 * size);
}

export interface Echo {
  delayS: number;
  gain: number;
  pan: number;
}
/** How far off a slope still answers, in tiles, and in how many directions one is looked for. */
const ECHO_WITHIN = 40;
const ECHO_WAYS = 12;

/**
 * What throws sound back at the listener: the nearest rising ground in each direction, the strongest three of them. A slope
 * `d` tiles off answers after the way there and back.
 */
export function echoesOf(x: number, z: number, rightX: number, rightZ: number, groundAt: (x: number, z: number) => number): Echo[] {
  const base = groundAt(x, z);
  const found: Echo[] = [];
  for (let w = 0; w < ECHO_WAYS; w++) {
    const [dx, dz] = [Math.cos((w / ECHO_WAYS) * Math.PI * 2), Math.sin((w / ECHO_WAYS) * Math.PI * 2)];
    let best = 0;
    let at = 0;
    for (let d = 4; d <= ECHO_WITHIN; d += 3) {
      // The face of the slope as the sound meets it, weaker with the way it has to go.
      const face = groundAt(x + dx * d, z + dz * d) - Math.max(base, groundAt(x + dx * (d - 3), z + dz * (d - 3)));
      const strength = Math.min(1, Math.max(0, face - 0.25) / 1.5) / (1 + d / 14);
      if (strength > best) [best, at] = [strength, d];
    }
    if (best > 0.03) found.push({ delayS: Math.min(1.95, (2 * at) / SOUND_SPEED), gain: best, pan: (dx * rightX + dz * rightZ) * 0.8 });
  }
  return found.sort((a, b) => b.gain - a.gain).slice(0, 3);
}

/** Pitch factor of something whose distance to the listener changes by `closing` tiles per second (positive = coming nearer). */
export function doppler(closing: number): number {
  // Units here cross the ground far slower than their real counterparts: exaggerated so a fly-past still bends.
  const v = Math.max(-0.2, Math.min(0.2, (closing * 1.8) / SOUND_SPEED));
  return 1 / (1 - v);
}
