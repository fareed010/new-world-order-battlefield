/**
 * Where buildings are hurt. A building opens up at the places it was hit: each step of damage tears one more
 * hole, in the wall facing the gun or in the roof under a bomb. Holes close again in reverse order as it is
 * repaired. The shader reads them from a small texture, one row per building drawn with holes.
 */

import { DataTexture, FloatType, NearestFilter, RGBAFormat, type Vector3 } from 'three';
import { SHADE_SIZE } from './kit';

/** Most holes in one building. */
export const MAX_WOUNDS = 6;
/** Texels per row: the holes, then the piece of the model that is drawn, then its heights and how hot it glows. */
export const SCAR_WIDTH = MAX_WOUNDS + 2;
/** Buildings (or falling pieces of one) with holes on screen at once; more than this are drawn whole. */
const ROWS = 256;

/** Damage at which the first hole opens, and between one hole and the next. */
export const FIRST_HOLE = 0.12;
const NEXT_HOLE = 0.14;
/** A hole reaches full size over this much further damage. */
const GROWTH = 0.09;
/** Shots meet walls between these heights, in tiles; a lower building is hit across its own height. */
const AIMED = { low: 0.22, high: 0.72 } as const;

export interface Wound {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Full radius in tiles. */
  readonly size: number;
  readonly roof: boolean;
  /** Level direction out of the wall. */
  readonly ox: number;
  readonly oz: number;
  /** Radius now. */
  r: number;
}

/** What hit the building last: from where (level, unit length), and whether it came down from above. */
export interface Blow {
  dx: number;
  dz: number;
  above: boolean;
}

/** Height of the model over its footprint. */
export interface Relief {
  readonly w: number;
  readonly d: number;
  readonly map: Float32Array;
}

const fract = (v: number) => v - Math.floor(v);
/** The same number for the same building, hole and purpose on every machine. */
export const chance = (seed: number, i: number, k: number) => fract(Math.sin(seed * 311.7 + i * 74.7 + k * 19.19) * 43758.5453);

export function heightOn(r: Relief, x: number, z: number): number {
  const i = Math.round((x / r.w + 0.5) * SHADE_SIZE - 0.5);
  const j = Math.round((z / r.d + 0.5) * SHADE_SIZE - 0.5);
  return i < 0 || j < 0 || i >= SHADE_SIZE || j >= SHADE_SIZE ? 0 : r.map[j * SHADE_SIZE + i];
}

/** The first wall a level shot meets, coming from (dx, dz) and passing `aside` of the centre at height `y`. */
function wallAt(r: Relief, dx: number, dz: number, aside: number, y: number): [number, number] | null {
  const far = Math.hypot(r.w, r.d) / 2;
  for (let s = far; s > -far; s -= 0.03) {
    const [x, z] = [dx * s - dz * aside, dz * s + dx * aside];
    if (heightOn(r, x, z) >= y) return [x, z];
  }
  return null;
}

/** Whether the roof goes on at about the same height all around a point: not a chimney, a mast or an edge. */
function level(r: Relief, x: number, z: number, y: number, reach: number): boolean {
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    if (Math.abs(heightOn(r, x + Math.cos(a) * reach, z + Math.sin(a) * reach) - y) > 0.16) return false;
  }
  return true;
}

/** Damage above which hole number `i` is open. */
const opensAt = (i: number) => FIRST_HOLE + i * NEXT_HOLE;

/** A place for hole number `i`: of a few that fit the blow, the one furthest from the holes already there. */
export function tear(r: Relief, wounds: readonly Wound[], seed: number, blow: Blow | null): Wound | null {
  const i = wounds.length;
  const turn = chance(seed, i, 1) * Math.PI * 2;
  const [dx, dz] = blow && (blow.dx || blow.dz) ? [blow.dx, blow.dz] : [Math.cos(turn), Math.sin(turn)];
  const above = blow ? blow.above : i % 2 === 1;
  const peak = r.map.reduce((m, y) => Math.max(m, y), 0);
  const [low, high] = [Math.min(AIMED.low, peak * 0.5), Math.min(AIMED.high, peak * 0.85)];
  const scale = Math.min(1, 0.45 + Math.min(r.w, r.d) * 0.22);
  let best: Wound | null = null;
  let bestApart = -1;
  for (let k = 0; k < 16; k++) {
    const [a, b, c] = [chance(seed, i, k * 3 + 2), chance(seed, i, k * 3 + 3), chance(seed, i, k * 3 + 4)];
    let at: Wound | null = null;
    if (above) {
      const [x, z] = [(a - 0.5) * r.w * 0.76, (b - 0.5) * r.d * 0.76];
      const y = heightOn(r, x, z);
      const size = (0.3 + c * 0.2) * scale;
      if (y > 0.3 && level(r, x, z, y, size * 0.75)) at = { x, y, z, size, roof: true, ox: dx, oz: dz, r: 0 };
    } else {
      const y = low + b * (high - low);
      const hit = wallAt(r, dx, dz, (a - 0.5) * Math.min(r.w, r.d) * 0.9, y);
      if (hit) at = { x: hit[0], y, z: hit[1], size: (0.19 + c * 0.13) * scale, roof: false, ox: dx, oz: dz, r: 0 };
    }
    if (!at) continue;
    const apart = wounds.reduce((m, o) => Math.min(m, Math.hypot(o.x - at.x, o.y - at.y, o.z - at.z)), 9) + (at.y > 0.3 ? 0.2 : 0);
    if (apart > bestApart) [best, bestApart] = [at, apart];
  }
  return best;
}

/** Open and close holes to fit the damage. `dt` 0: at once. Returns the hole just torn, if any. */
export function suffer(r: Relief, wounds: Wound[], seed: number, damage: number, blow: Blow | null, dt: number): Wound | null {
  let fresh: Wound | null = null;
  while (wounds.length < MAX_WOUNDS && damage > opensAt(wounds.length)) {
    const w = tear(r, wounds, seed, blow) ?? tear(r, wounds, seed, null);
    if (!w) break;
    wounds.push(w);
    fresh = w;
  }
  const k = dt > 0 ? 1 - Math.exp(-dt * 10) : 1;
  for (let i = 0; i < wounds.length; i++) {
    const w = wounds[i];
    const t = Math.min(1, Math.max(0, (damage - opensAt(i)) / GROWTH));
    // Every hole goes on crumbling as the building gets worse.
    const goal = damage > opensAt(i) ? w.size * (0.55 + 0.45 * t) * (0.9 + 0.45 * damage) : 0;
    w.r += (goal - w.r) * k;
  }
  // Mended for good: the next hit may land elsewhere.
  while (wounds.length && wounds[wounds.length - 1].r < 0.01 && damage < opensAt(wounds.length - 1)) wounds.pop();
  return fresh;
}

/** A box of the model in its own space, for drawing one piece of it. */
export interface Piece {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  y0: number;
  y1: number;
}
export const WHOLE: Readonly<Piece> = { x0: -99, z0: -99, x1: 99, z1: 99, y0: -99, y1: 99 };

/** The texture of holes, filled anew each frame. Row 0 means whole. */
export class Scars {
  private readonly data = new Float32Array(SCAR_WIDTH * ROWS * 4);
  readonly texture = new DataTexture(this.data, SCAR_WIDTH, ROWS, RGBAFormat, FloatType);
  private n = 1;

  constructor() {
    this.texture.minFilter = this.texture.magFilter = NearestFilter;
  }

  begin(): void {
    this.n = 1;
  }

  /**
   * A row for this frame. `swell` widens every hole, `glow` 0..1 is the fire inside. `ruin`: 0 = a building; above
   * that, what is left of one, its walls broken off anywhere below the top of the piece, differently for every
   * number; below 0, a heap: dust has settled on both.
   */
  row(wounds: readonly Wound[], piece: Readonly<Piece>, glow: number, swell = 1, ruin = 0): number {
    if (this.n === ROWS) return 0;
    const row = this.n++;
    const d = this.data;
    let o = row * SCAR_WIDTH * 4;
    for (let i = 0; i < MAX_WOUNDS; i++, o += 4) {
      const w = wounds[i];
      d[o] = w ? w.x : 0;
      d[o + 1] = w ? w.y : 0;
      d[o + 2] = w ? w.z : 0;
      d[o + 3] = w ? w.r * swell : 0;
    }
    d[o] = piece.x0;
    d[o + 1] = piece.z0;
    d[o + 2] = piece.x1;
    d[o + 3] = piece.z1;
    d[o + 4] = piece.y0;
    d[o + 5] = piece.y1;
    d[o + 6] = glow;
    d[o + 7] = ruin;
    return row;
  }

  end(): void {
    if (this.n > 1) this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}

/** Unit direction from a building towards a point, written to `out`; false when it is right on top. */
export function towards(out: Blow, fromX: number, fromZ: number, at: Vector3): boolean {
  const [dx, dz] = [at.x - fromX, at.z - fromZ];
  const l = Math.hypot(dx, dz);
  if (l < 0.3) return false;
  out.dx = dx / l;
  out.dz = dz / l;
  return true;
}
