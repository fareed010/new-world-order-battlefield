/**
 * Geometry kit for structure models. A `Kit` collects parts into two merged geometries: `core` (always
 * drawn) and `detail` (small fittings, drawn near the camera). Models are in tiles, +X east, +Z south,
 * Y up, origin at the footprint centre on the ground.
 */

import { BufferGeometry, Color, Float32BufferAttribute, Matrix4, Uint8BufferAttribute, Vector3 } from 'three';

// ---------------------------------------------------------------------------
// Surfaces
// ---------------------------------------------------------------------------

/** Layers of textures/color.webp and textures/surface.jpg, top to bottom, then the ones made at load time. */
export const LAYER = {
  concrete: 0,
  panel: 1,
  corrugated: 2,
  asphalt: 3,
  brick: 4,
  plate: 5,
  paint: 6,
  tread: 7,
  gravel: 8,
  fabric: 9,
  planks: 10,
  rust: 11,
  plaster: 12,
  decal: 13,
  flat: 14,
  tile: 15,
} as const;
export type LayerName = keyof typeof LAYER;
export const PHOTO_LAYERS = 13;
export const LAYER_COUNT = 16;

/** Rows of the stencil layer. Each is an eighth of the height. */
export const STENCIL_ROWS = ['hazard', 'highVoltage', 'digits', 'restricted', 'hospital', 'checkpoint', 'flammable', 'plusH'] as const;
export type Stencil = (typeof STENCIL_ROWS)[number];

/** Tiles covered by one repeat of each texture. */
export const REPEAT: Readonly<Record<LayerName, number>> = {
  concrete: 0.55,
  panel: 0.6,
  corrugated: 0.36,
  asphalt: 0.8,
  brick: 0.19,
  plate: 0.5,
  paint: 0.42,
  tread: 0.22,
  gravel: 0.3,
  fabric: 0.09,
  planks: 0.3,
  rust: 0.5,
  plaster: 1.6,
  decal: 1,
  flat: 1,
  tile: 0.42,
};

/** How the shader treats a surface. */
export const KIND = { solid: 0, glass: 1, lamp: 2, beacon: 3, decal: 4, fence: 5, ground: 6, metal: 7, raw: 8, bay: 9, weld: 10, window: 11, hall: 12 } as const;
export type KindName = keyof typeof KIND;

/**
 * What a surface is to the nation that builds with it: each nation has its own finish for every role
 * (styles.ts). `loft` is plant on a flat roof, left out where the nation puts a roof of its own over it.
 */
export const ROLE = { none: 0, cladding: 1, walls: 2, roof: 3, trim: 4, field: 5, ground: 6, loft: 7 } as const;
export type RoleName = keyof typeof ROLE;

export interface Surface {
  readonly layer: LayerName;
  /** Average colour, linear. */
  readonly tint: Color;
  /** Painted in the owner's colour. */
  readonly team: boolean;
  readonly kind: KindName;
  /** Turn the texture a quarter. */
  readonly turned: boolean;
  readonly role: RoleName;
}

export function surface(layer: LayerName, tint: string, opts: Partial<Omit<Surface, 'layer' | 'tint'>> = {}): Surface {
  return { layer, tint: new Color(tint), team: false, kind: 'solid', turned: false, role: 'none', ...opts };
}

// ---------------------------------------------------------------------------
// Moving parts
// ---------------------------------------------------------------------------

/** Motions the vertex shader knows (material.ts). */
export const MOTION = { none: 0, yaw: 1, gun: 2, spin: 3, roll: 4, rock: 5, bob: 6, flag: 7, slide: 9, slew: 10, leave: 11, hop: 12, kick: 13, rotor: 14 } as const;
export type MotionName = keyof typeof MOTION;
export const AXIS = { x: 0, y: 1, z: 2 } as const;

export interface Part {
  readonly kind: MotionName;
  readonly pivot: Vector3;
  readonly args: readonly [number, number, number, number];
}
export const MAX_PARTS = 12;

export interface Lamp {
  readonly at: Vector3;
  readonly power: number;
}
export const MAX_LAMPS = 6;

/** Cells along each side of a type's height map (Kit.heightMap), for contact shade and for finding walls. */
export const SHADE_SIZE = 64;

/** A place that smokes or burns. */
export interface Vent {
  readonly at: Vector3;
  readonly size: number;
}
export interface Chimney extends Vent {
  readonly steam: boolean;
}

// ---------------------------------------------------------------------------
// Kit
// ---------------------------------------------------------------------------

interface Buffers {
  position: number[];
  normal: number[];
  uv: number[];
  tint: number[];
  mat: number[];
  /** Where on its face, and half that face's size: only on boxes, whose edges wear. */
  edge: number[];
}
const buffers = (): Buffers => ({ position: [], normal: [], uv: [], tint: [], mat: [], edge: [] });

/** Half the longest side a box can have, in tiles, for `Buffers.edge`. */
export const EDGE_REACH = 3;
const CORNERS: readonly (readonly [number, number])[] = [[0, 0], [1, 0], [1, 1], [0, 1]];

export type P3 = readonly [number, number, number];
type P2 = readonly [number, number];

const UP = new Vector3(0, 1, 0);
const EAST = new Vector3(1, 0, 0);

/**
 * How coarsely a model is drawn. Everything is the same model: a coarser one leaves out what is thinner than
 * `least` tiles, gives round things fewer sides and boxes fewer bevels, and from level 2 on has no fittings.
 */
export type Level = 0 | 1 | 2 | 3;
export const LEVELS: readonly Level[] = [0, 1, 2, 3];
/** The coarsest level that still has its small fittings. */
export const FITTED: Level = 1;
const LEAST: Readonly<Record<Level, number>> = { 0: 0, 1: 0.016, 2: 0.032, 3: 0.1 };
/** The same for bars, which a lattice or a web of ribs is made of: many thin ones still make a pattern. */
const THIN: Readonly<Record<Level, number>> = { ...LEAST, 1: 0.0075 };
/** Edge bevels narrower than this are left out. */
const BEVEL: Readonly<Record<Level, number>> = { 0: 0, 1: 0.026, 2: Infinity, 3: Infinity };
/** Share of the sides round things keep, the fewest and the most. */
const ROUND: Readonly<Record<Level, readonly [number, number, number]>> = { 0: [1, 3, 64], 1: [0.75, 6, 24], 2: [0.55, 6, 14], 3: [0.35, 5, 8] };

/** Where a model made in a unit space goes on a building: moved and stretched, turned a quarter first if need be. */
export interface Fit {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly sx: number;
  readonly sy: number;
  readonly sz: number;
  readonly turned: boolean;
}

export interface BoxOpts {
  /** Edge bevel. */
  bevel?: number;
  /** A different surface on top. */
  top?: Surface;
  /** Draw the underside (default only when it is off the ground). */
  bottom?: boolean;
}

/** The shader does the same (material.ts). */
export function fitted(p: readonly number[], f: Fit): number[] {
  const out = [...p];
  for (let i = 0; i < p.length; i += 3) {
    const [x, z] = f.turned ? [-p[i + 2], p[i]] : [p[i], p[i + 2]];
    out[i] = f.x + x * f.sx;
    out[i + 1] = f.y + p[i + 1] * f.sy;
    out[i + 2] = f.z + z * f.sz;
  }
  return out;
}

export class Kit {
  readonly core = buffers();
  readonly fine = buffers();
  readonly parts: Part[] = [{ kind: 'none', pivot: new Vector3(), args: [0, 0, 0, 0] }];
  readonly lamps: Lamp[] = [];
  readonly chimneys: Chimney[] = [];
  readonly fires: Vent[] = [];
  readonly muzzles: Vector3[] = [];
  /** Turret facing for muzzle positions: the part the muzzles ride on, 0 = fixed. */
  gunPart = 0;
  private out = this.core;
  private part = 0;
  private seed = 1;
  private matrix = new Matrix4();
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  private readonly n = new Vector3();
  private readonly t = new Vector3();
  private readonly s = new Vector3();
  private readonly least: number;
  private loft = false;

  constructor(readonly level: Level = 0) {
    this.least = LEAST[level];
  }

  private round(sides: number): number {
    const [share, fewest, most] = ROUND[this.level];
    return Math.max(Math.min(sides, fewest), Math.min(most, Math.round(sides * share)));
  }

  // --- context ------------------------------------------------------------

  /** Build with the origin moved to (x, y, z) and turned `yaw` radians clockwise seen from above. */
  at(x: number, y: number, z: number, yaw: number, build: () => void): void {
    const before = this.matrix;
    this.matrix = before.clone().multiply(new Matrix4().makeRotationY(-yaw).setPosition(x, y, z));
    build();
    this.matrix = before;
  }

  /** Small fittings: only drawn near the camera. */
  detail(build: () => void): void {
    if (this.level > FITTED) return;
    const before = this.out;
    this.out = this.fine;
    build();
    this.out = before;
  }

  /** Plant on a flat roof, out of the way of a nation's own roof. */
  onRoof(build: () => void): void {
    const before = this.loft;
    this.loft = true;
    build();
    this.loft = before;
  }

  /** Everything built inside moves with the part. Its pivot is in the current space. */
  moving(kind: MotionName, pivot: P3, args: readonly number[], build: () => void): number {
    if (this.parts.length === MAX_PARTS) throw new Error('too many moving parts');
    const [a = 0, b = 0, c = 0, d = 0] = args;
    this.parts.push({ kind, pivot: this.world(pivot), args: [a, b, c, d] });
    const before = this.part;
    const id = (this.part = this.parts.length - 1);
    build();
    this.part = before;
    return id;
  }

  /** The current space's point in model space. */
  world(p: P3): Vector3 {
    return new Vector3(...p).applyMatrix4(this.matrix);
  }

  lamp(p: P3, power = 1): void {
    if (this.lamps.length < MAX_LAMPS) this.lamps.push({ at: this.world(p), power });
  }
  chimney(p: P3, size: number, steam = false): void {
    this.chimneys.push({ at: this.world(p), size, steam });
  }
  fire(p: P3, size: number): void {
    this.fires.push({ at: this.world(p), size });
  }
  muzzle(p: P3): void {
    this.muzzles.push(this.world(p));
  }

  // --- primitives -----------------------------------------------------------

  private vertex(p: Vector3, n: Vector3, u: number, v: number, m: Surface, corner?: P2, half?: P2): void {
    const o = this.out;
    this.t.copy(p).applyMatrix4(this.matrix);
    this.s.copy(n).transformDirection(this.matrix);
    const r = REPEAT[m.layer];
    o.position.push(this.t.x, this.t.y, this.t.z);
    o.normal.push(this.s.x, this.s.y, this.s.z);
    if (m.turned) o.uv.push(v / r, u / r);
    else o.uv.push(u / r, v / r);
    // Square root keeps dark tints from banding in 8 bits; the shader squares it.
    const c = (x: number) => Math.round(Math.sqrt(Math.min(1, x)) * 255);
    o.tint.push(c(m.tint.r), c(m.tint.g), c(m.tint.b), this.loft ? ROLE.loft : m.team ? 255 : ROLE[m.role]);
    o.mat.push(LAYER[m.layer], KIND[m.kind], this.part, this.seed);
    // Square root again: small faces need the finer steps.
    const e = (x: number) => Math.round(Math.sqrt(Math.min(1, x / EDGE_REACH)) * 255);
    if (corner && half) o.edge.push(corner[0] * 255, corner[1] * 255, e(half[0]), e(half[1]));
    else o.edge.push(0, 0, 0, 0);
  }

  /** Flat convex polygon, counter-clockwise seen from outside, textured by its own plane. */
  poly(points: readonly P3[], m: Surface, uvs?: readonly P2[]): void {
    if (this.level) {
      const spread = [0, 1, 2].map((i) => Math.max(...points.map((p) => p[i])) - Math.min(...points.map((p) => p[i])));
      if (Math.max(...spread) < this.least * 1.5) return;
    }
    this.face(points, m, uvs);
  }

  private face(points: readonly P3[], m: Surface, uvs?: readonly P2[], worn = false): void {
    const [p0, p1, p2] = points;
    this.a.set(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
    this.b.set(p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]);
    const n = new Vector3().crossVectors(this.a, this.b).normalize();
    const u = new Vector3();
    if (Math.abs(n.y) > 0.95) u.copy(EAST);
    else u.crossVectors(UP, n).normalize();
    const v = new Vector3().crossVectors(n, u);
    const q = new Vector3();
    const half: P2 | undefined = worn ? [this.a.length() / 2, this.b.set(p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]).length() / 2] : undefined;
    const emit = (i: number) => {
      q.set(...points[i]);
      const uv = uvs?.[i];
      this.vertex(q, n, uv ? uv[0] : q.dot(u), uv ? uv[1] : q.dot(v), m, CORNERS[i], half);
    };
    for (let i = 1; i + 1 < points.length; i++) {
      emit(0);
      emit(i);
      emit(i + 1);
    }
  }

  /** Box centred on (x, z) standing on y. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, m: Surface, opts: BoxOpts = {}): void {
    this.seed = (this.seed * 73 + 41) & 255;
    const { top = m } = opts;
    const { least } = this;
    if (least && [w, h, d].sort((a, b) => a - b)[1] < least) return;
    const wanted = opts.bevel ?? 0;
    const c = wanted < BEVEL[this.level] ? 0 : wanted;
    const bottom = this.level > FITTED ? false : (opts.bottom ?? y > 0.12);
    const [x0, x1, y0, y1, z0, z1] = [x - w / 2, x + w / 2, y, y + h, z - d / 2, z + d / 2];
    // The bevels themselves have no edges to wear.
    const f = (pts: readonly P3[], s: Surface, worn = false) => this.face(pts, s, undefined, worn);
    f([[x0 + c, y1, z1 - c], [x1 - c, y1, z1 - c], [x1 - c, y1, z0 + c], [x0 + c, y1, z0 + c]], top, true);
    if (bottom) f([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], m);
    // From afar a thin plate is its two broad faces.
    const [slimX, slimY, slimZ] = [w < least, h < least, d < least];
    if (slimY) return;
    if (!slimX) f([[x0 + c, y0, z1], [x1 - c, y0, z1], [x1 - c, y1 - c, z1], [x0 + c, y1 - c, z1]], m, true);
    if (!slimX) f([[x1 - c, y0, z0], [x0 + c, y0, z0], [x0 + c, y1 - c, z0], [x1 - c, y1 - c, z0]], m, true);
    if (slimZ) return;
    f([[x1, y0, z1 - c], [x1, y0, z0 + c], [x1, y1 - c, z0 + c], [x1, y1 - c, z1 - c]], m, true);
    f([[x0, y0, z0 + c], [x0, y0, z1 - c], [x0, y1 - c, z1 - c], [x0, y1 - c, z0 + c]], m, true);
    if (!c) return;
    f([[x0 + c, y1 - c, z1], [x1 - c, y1 - c, z1], [x1 - c, y1, z1 - c], [x0 + c, y1, z1 - c]], m);
    f([[x1 - c, y1 - c, z0], [x0 + c, y1 - c, z0], [x0 + c, y1, z0 + c], [x1 - c, y1, z0 + c]], m);
    f([[x1, y1 - c, z1 - c], [x1, y1 - c, z0 + c], [x1 - c, y1, z0 + c], [x1 - c, y1, z1 - c]], m);
    f([[x0, y1 - c, z0 + c], [x0, y1 - c, z1 - c], [x0 + c, y1, z1 - c], [x0 + c, y1, z0 + c]], m);
    f([[x1 - c, y0, z1], [x1, y0, z1 - c], [x1, y1 - c, z1 - c], [x1 - c, y1 - c, z1]], m);
    f([[x1, y0, z0 + c], [x1 - c, y0, z0], [x1 - c, y1 - c, z0], [x1, y1 - c, z0 + c]], m);
    f([[x0 + c, y0, z0], [x0, y0, z0 + c], [x0, y1 - c, z0 + c], [x0 + c, y1 - c, z0]], m);
    f([[x0, y0, z1 - c], [x0 + c, y0, z1], [x0 + c, y1 - c, z1], [x0, y1 - c, z1 - c]], m);
    f([[x1 - c, y1 - c, z1], [x1, y1 - c, z1 - c], [x1 - c, y1, z1 - c]], m);
    f([[x1, y1 - c, z0 + c], [x1 - c, y1 - c, z0], [x1 - c, y1, z0 + c]], m);
    f([[x0 + c, y1 - c, z0], [x0, y1 - c, z0 + c], [x0 + c, y1, z0 + c]], m);
    f([[x0, y1 - c, z1 - c], [x0 + c, y1 - c, z1], [x0 + c, y1, z1 - c]], m);
  }

  /** Straight bar of square (sides = 4) or round section between two points. */
  bar(from: P3, to: P3, radius: number, m: Surface, sides = 4, endRadius = radius): void {
    if (Math.max(radius, endRadius) * 2 < THIN[this.level]) return;
    if (this.level) sides = sides > 4 ? this.round(sides) : this.level > FITTED || radius * 2 < this.least ? 3 : sides;
    const a = new Vector3(...from);
    const b = new Vector3(...to);
    const dir = b.clone().sub(a);
    const len = dir.length();
    dir.normalize();
    const u = new Vector3().crossVectors(Math.abs(dir.y) > 0.9 ? EAST : UP, dir).normalize();
    const v = new Vector3().crossVectors(dir, u);
    const smooth = sides > 4;
    const slope = smooth && len > 1e-6 ? (radius - endRadius) / len : 0;
    const p = new Vector3();
    const n = new Vector3();
    const put = (k: number, end: boolean, face: number) => {
      const ang = ((k + (smooth ? 0 : 0.5)) / sides) * Math.PI * 2;
      const na = smooth ? ang : ((face + 1) / sides) * Math.PI * 2;
      const r = end ? endRadius : radius;
      n.copy(u).multiplyScalar(Math.cos(na)).addScaledVector(v, Math.sin(na)).addScaledVector(dir, slope).normalize();
      p.copy(end ? b : a).addScaledVector(u, Math.cos(ang) * r).addScaledVector(v, Math.sin(ang) * r);
      this.vertex(p, n, (k / sides) * Math.PI * 2 * radius, end ? len : 0, m);
    };
    for (let i = 0; i < sides; i++) {
      put(i, false, i);
      put(i + 1, false, i);
      put(i + 1, true, i);
      put(i, false, i);
      put(i + 1, true, i);
      put(i, true, i);
    }
  }

  /**
   * Surface of revolution about the vertical through (x, z). `profile` lists [radius, y] from the bottom up
   * on the outside; a repeated point makes a hard edge.
   */
  lathe(x: number, z: number, profile: readonly P2[], m: Surface, sides = 16, from = 0, to = Math.PI * 2): void {
    if (this.level) {
      if (Math.max(...profile.map(([r]) => r)) * 2 < this.least) return;
      if (sides > 4) sides = this.round(sides);
      // Steps too small to see go; both ends stay.
      const kept: P2[] = [profile[0]];
      profile.forEach((q, i) => {
        const [r, y] = kept[kept.length - 1];
        if (i === profile.length - 1 || Math.hypot(q[0] - r, q[1] - y) >= this.least) kept.push(q);
      });
      profile = kept;
    }
    const p = new Vector3();
    const n = new Vector3();
    let run = 0;
    for (let j = 0; j + 1 < profile.length; j++) {
      const [r0, y0] = profile[j];
      const [r1, y1] = profile[j + 1];
      const len = Math.hypot(r1 - r0, y1 - y0);
      if (len < 1e-6) continue;
      const slope = (k: number): P2 => {
        const a = profile[k];
        const b = profile[k + 1];
        if (!a || !b) return [0, 0];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        return l < 1e-6 ? [0, 0] : [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
      };
      const own = slope(j);
      // Smooth across gentle bends only.
      const blend = (o: P2): P2 => (own[0] * o[0] + own[1] * o[1] > 0.75 ? [own[0] + o[0], own[1] + o[1]] : own);
      const n0 = blend(slope(j - 1));
      const n1 = blend(slope(j + 1));
      const wide = Math.max(r0, r1);
      const put = (k: number, end: boolean) => {
        const ang = from + ((to - from) * k) / sides;
        const [nr, ny] = end ? n1 : n0;
        const r = end ? r1 : r0;
        p.set(x + Math.cos(ang) * r, end ? y1 : y0, z + Math.sin(ang) * r);
        n.set(Math.cos(ang) * nr, ny, Math.sin(ang) * nr).normalize();
        const flat = Math.abs(own[1]) > 0.95;
        this.vertex(p, n, flat ? p.x : ang * wide, flat ? p.z : run + (end ? len : 0), m);
      };
      for (let i = 0; i < sides; i++) {
        put(i + 1, false);
        put(i, false);
        put(i, true);
        put(i + 1, false);
        put(i, true);
        put(i + 1, true);
      }
      run += len;
    }
  }

  cylinder(x: number, y: number, z: number, r: number, h: number, m: Surface, sides = 16, topRadius = r): void {
    this.lathe(x, z, [[r, y], [topRadius, y + h], [topRadius, y + h], [0, y + h]], m, sides);
  }

  /** Round pipe along a path with soft elbows. */
  pipe(path: readonly P3[], radius: number, m: Surface, sides = 8): void {
    if (radius * 2 < this.least) return;
    if (this.level) sides = Math.min(sides, this.level > FITTED ? 5 : 6);
    const cut = radius * 2.2;
    const pts: P3[] = [path[0]];
    for (let i = 1; i + 1 < path.length; i++) {
      const c = path[i];
      const toward = (q: P3): P3 => {
        const l = Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]);
        const k = Math.min(0.5, cut / l);
        return [c[0] + (q[0] - c[0]) * k, c[1] + (q[1] - c[1]) * k, c[2] + (q[2] - c[2]) * k];
      };
      pts.push(toward(path[i - 1]), toward(path[i + 1]));
    }
    pts.push(path[path.length - 1]);
    // Rings at the joints are shared by both segments, so bends close.
    const at = pts.map((p) => new Vector3(...p));
    const dir = at.slice(1).map((p, i) => p.clone().sub(at[i]).normalize());
    const u = new Vector3().crossVectors(Math.abs(dir[0].y) > 0.9 ? EAST : UP, dir[0]).normalize();
    let run = 0;
    const rings = at.map((p, i) => {
      const along = (dir[i - 1] ?? dir[i]).clone().add(dir[i] ?? dir[i - 1]).normalize();
      u.addScaledVector(along, -u.dot(along)).normalize();
      const v = new Vector3().crossVectors(along, u);
      if (i) run += p.distanceTo(at[i - 1]);
      return { p, u: u.clone(), v, run };
    });
    const q = new Vector3();
    const n = new Vector3();
    const put = (r: (typeof rings)[number], k: number) => {
      const a = (k / sides) * Math.PI * 2;
      n.copy(r.u).multiplyScalar(Math.cos(a)).addScaledVector(r.v, Math.sin(a));
      this.vertex(q.copy(r.p).addScaledVector(n, radius), n, a * radius, r.run, m);
    };
    for (let i = 0; i + 1 < rings.length; i++) {
      for (let k = 0; k < sides; k++) {
        put(rings[i], k);
        put(rings[i], k + 1);
        put(rings[i + 1], k + 1);
        put(rings[i], k);
        put(rings[i + 1], k + 1);
        put(rings[i + 1], k);
      }
    }
  }

  /** Vertical prism over a counter-clockwise (seen from the +Z side) XY outline, from z0 to z1. */
  extrude(outline: readonly P2[], z0: number, z1: number, sides: Surface, ends: Surface = sides): void {
    this.poly(outline.map(([x, y]): P3 => [x, y, z1]), ends);
    this.poly([...outline].reverse().map(([x, y]): P3 => [x, y, z0]), ends);
    for (let i = 0; i < outline.length; i++) {
      const [ax, ay] = outline[i];
      const [bx, by] = outline[(i + 1) % outline.length];
      if (ay < 1e-3 && by < 1e-3) continue;
      this.poly([[ax, ay, z1], [ax, ay, z0], [bx, by, z0], [bx, by, z1]], sides);
    }
  }

  /** Stuffed bag lying along X: an oval section drawn in at both ends. */
  pillow(x: number, y: number, z: number, w: number, h: number, d: number, m: Surface): void {
    if (this.level > FITTED) return this.box(x, y, z, w, h, d, m);
    // Up close it is round, slack in the middle and gathered at its sewn ends.
    const rings: readonly P2[] = this.level ? [[-0.5, 0.35], [-0.36, 0.95], [0.36, 0.95], [0.5, 0.35]] : [[-0.5, 0.42], [-0.44, 0.78], [-0.3, 0.98], [0.3, 0.98], [0.44, 0.78], [0.5, 0.42]];
    const last = rings.length - 1;
    this.seed = (this.seed * 73 + 41) & 255;
    const n = this.level ? 6 : 8;
    const p = new Vector3();
    const v = new Vector3();
    const put = (j: number, i: number) => {
      const a = ((i + 0.5) / n) * Math.PI * 2;
      const [f, r] = rings[j];
      p.set(x + f * w, y + h / 2 + (Math.sin(a) * r * h) / 1.9, z + (Math.cos(a) * r * d) / 1.9);
      v.set(j === 0 ? -1.1 : j === last ? 1.1 : f * (this.level ? 0.6 : 1.6 * Math.abs(f)), Math.sin(a), Math.cos(a)).normalize();
      this.vertex(p, v, f * w, (a / 6.28) * (h + d) * 1.6, m);
    };
    for (let j = 0; j < last; j++) {
      for (let i = 0; i < n; i++) {
        put(j, i + 1);
        put(j, i);
        put(j + 1, i);
        put(j, i + 1);
        put(j + 1, i);
        put(j + 1, i + 1);
      }
    }
    for (const j of [0, last]) for (let i = 1; i + 1 < n; i++) for (const q of j ? [0, i, i + 1] : [0, i + 1, i]) put(j, q);
  }

  /** `extrude` of a plate `thick` deep, its outline's origin at (x, y, z). */
  extrudeAt(x: number, y: number, z: number, outline: readonly P2[], thick: number, m: Surface): void {
    this.at(x, y, z, 0, () => this.extrude(outline, -thick / 2, thick / 2, m));
  }

  // --- output ----------------------------------------------------------------

  static geometry(b: Buffers): BufferGeometry | null {
    if (!b.position.length) return null;
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(b.position, 3));
    g.setAttribute('normal', new Float32BufferAttribute(b.normal, 3));
    g.setAttribute('uv', new Float32BufferAttribute(b.uv, 2));
    g.setAttribute('aTint', new Uint8BufferAttribute(b.tint, 4, true));
    g.setAttribute('aMat', new Uint8BufferAttribute(b.mat, 4));
    g.setAttribute('aEdge', new Uint8BufferAttribute(b.edge, 4, true));
    return g;
  }

  /** Highest point of the core. */
  get height(): number {
    let h = 0;
    for (let i = 1; i < this.core.position.length; i += 3) h = Math.max(h, this.core.position[i]);
    return h;
  }

  /** Top of whatever stands on each cell of a `size` x `size` grid over the footprint, for contact shade. */
  heightMap(w: number, d: number, size: number, map = new Float32Array(size * size), fit?: Fit): Float32Array {
    const { mat } = this.core;
    const p = fit ? fitted(this.core.position, fit) : this.core.position;
    for (let i = 0; i < p.length; i += 9) {
      const v = i / 3;
      if (mat[v * 4 + 2] !== 0 || mat[v * 4 + 1] === KIND.fence) continue;
      const gx = (k: number) => (p[i + k * 3] / w + 0.5) * size - 0.5;
      const gz = (k: number) => (p[i + k * 3 + 2] / d + 0.5) * size - 0.5;
      const [ax, az, bx, bz, cx, cz] = [gx(0), gz(0), gx(1), gz(1), gx(2), gz(2)];
      const area = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
      if (Math.abs(area) < 0.5) continue;
      const x1 = Math.min(size - 1, Math.floor(Math.max(ax, bx, cx)));
      const z1 = Math.min(size - 1, Math.floor(Math.max(az, bz, cz)));
      for (let z = Math.max(0, Math.ceil(Math.min(az, bz, cz))); z <= z1; z++) {
        for (let x = Math.max(0, Math.ceil(Math.min(ax, bx, cx))); x <= x1; x++) {
          const u = ((x - ax) * (cz - az) - (z - az) * (cx - ax)) / area;
          const t = ((bx - ax) * (z - az) - (bz - az) * (x - ax)) / area;
          if (u < 0 || t < 0 || u + t > 1) continue;
          const y = p[i + 1] + (p[i + 4] - p[i + 1]) * u + (p[i + 7] - p[i + 1]) * t;
          if (y > map[z * size + x]) map[z * size + x] = y;
        }
      }
    }
    return map;
  }
}
