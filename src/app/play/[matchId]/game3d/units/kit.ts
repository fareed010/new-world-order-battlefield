/**
 * Geometry kit: models are written as code in metres (+X forward, +Y up, +Z right, origin on the ground) from
 * bevelled boxes, extrusions, lofts and lathes, and come out as one indexed geometry whose vertices carry their
 * paint and the part of the machine they move with (see shader.ts for how each attribute is used).
 */

import { BufferAttribute, BufferGeometry, Euler, Matrix4, Quaternion, ShapeUtils, Vector2, Vector3 } from 'three';

export type Lod = 0 | 1 | 2;
export type P3 = readonly [number, number, number];
export type P2 = readonly [number, number];
export type Axis = 'x' | 'y' | 'z';

/** What a vertex moves with. */
export const PART = {
  hull: 0,
  turret: 1,
  /** Elevates with the gun but does not recoil (mantlet, launcher). */
  mount: 2,
  barrel: 3,
  wheel: 4,
  steer: 5,
  track: 6,
  rotorMain: 7,
  rotorTail: 8,
  radar: 9,
  /** Stays on the ground plane while the hull sways above it. */
  chassis: 10,
  /** Load that rises with how full the unit is. */
  cargo: 11,
  bone: 12,
  /** Steering wheel in a cab: turns about its tilted column (HELM_TILT), the parameter times the steering. */
  helm: 13,
} as const;
export type Part = keyof typeof PART;
/** Radians a steering wheel leans back from lying flat. */
export const HELM_TILT = 0.9;

/** Special shading of a surface. */
export const FINISH = { paint: 0, team: 1, teamLight: 2, glass: 3, headLamp: 4, tailLamp: 5, plain: 6, cloth: 7, skin: 8, heat: 9, blur: 10, instrument: 11 } as const;

/** Faces of working instruments (instruments.ts draws them). The first six are round dials with a needle, the rest are screens. */
export const INSTRUMENT = { speed: 0, ready: 1, hull: 2, load: 3, altitude: 4, compass: 5, radar: 6, horizon: 7, status: 8 } as const;
export type Instrument = keyof typeof INSTRUMENT;

export interface Paint {
  color: number;
  rough: number;
  metal: number;
  /** 0 = its own colour, 1 = the nation's camouflage. */
  camo: number;
  finish: number;
}
const paint = (color: number, rough: number, metal: number, camo = 0, finish: number = FINISH.plain): Paint => ({ color, rough, metal, camo, finish });

export const PAINTS = {
  camo: paint(0x6b6a4f, 0.72, 0.05, 1, FINISH.paint),
  /** Camouflage in one tone: small parts that crews paint over whole. */
  base: paint(0x5e5d47, 0.7, 0.08, 0.6, FINISH.paint),
  gun: paint(0x34363a, 0.45, 0.55),
  dark: paint(0x1b1c1e, 0.8, 0.1),
  steel: paint(0x77797c, 0.38, 0.6),
  track: paint(0x3b3733, 0.62, 0.45),
  rubber: paint(0x1c1b1a, 0.92, 0),
  glass: paint(0x0b1216, 0.06, 0, 0, FINISH.glass),
  team: paint(0xffffff, 0.5, 0, 0, FINISH.team),
  teamLight: paint(0xffffff, 0.3, 0, 0, FINISH.teamLight),
  headLamp: paint(0xf4f0e2, 0.12, 0.1, 0, FINISH.headLamp),
  tailLamp: paint(0x9c1208, 0.25, 0, 0, FINISH.tailLamp),
  canvas: paint(0x6f6a4e, 0.96, 0, 0.35, FINISH.cloth),
  tan: paint(0x8a7a5a, 0.95, 0, 0, FINISH.cloth),
  cloth: paint(0x6b6a4f, 0.95, 0, 1, FINISH.cloth),
  webbing: paint(0x5a553f, 0.93, 0, 0.45, FINISH.cloth),
  leather: paint(0x3a2b1f, 0.7, 0),
  boot: paint(0x4a3a28, 0.85, 0),
  skin: paint(0xb98465, 0.6, 0, 0, FINISH.skin),
  naval: paint(0x87919a, 0.6, 0.08, 0, FINISH.paint),
  navalDark: paint(0x5a636b, 0.7, 0.08, 0, FINISH.paint),
  deck: paint(0x4b5257, 0.93, 0, 0, FINISH.paint),
  antifoul: paint(0x5c2019, 0.8, 0, 0, FINISH.paint),
  boot2: paint(0x15171a, 0.75, 0),
  air: paint(0x7b858d, 0.55, 0.1, 0, FINISH.paint),
  airDark: paint(0x596269, 0.58, 0.1, 0, FINISH.paint),
  white: paint(0xd8d6cc, 0.6, 0),
  yellow: paint(0xc79a1e, 0.58, 0.05, 0, FINISH.paint),
  industrial: paint(0x9c8f6a, 0.65, 0.08, 0.7, FINISH.paint),
  rust: paint(0x6a4028, 0.9, 0.2),
  ore: paint(0xb9822c, 0.42, 0.5),
  wood: paint(0x7a5c3c, 0.85, 0),
  heat: paint(0x2a1a14, 0.6, 0.3, 0, FINISH.heat),
  blur: paint(0x14161a, 0.7, 0, 0, FINISH.blur),
  brass: paint(0xa07b35, 0.35, 0.7),
  /** What small arms, gloves and straps are made of, whatever the camouflage. */
  polymer: paint(0x26282a, 0.62, 0.02),
  sand: paint(0x8d7a58, 0.66, 0.02),
  olive: paint(0x474b34, 0.68, 0.02),
  walnut: paint(0x54391f, 0.55, 0),
  phosphate: paint(0x2b2d30, 0.5, 0.45),
  glove: paint(0x2f3029, 0.86, 0, 0, FINISH.cloth),
  gloveTan: paint(0x7d6a4a, 0.86, 0, 0, FINISH.cloth),
  scarf: paint(0xb3a17c, 0.96, 0, 0, FINISH.cloth),
  lens: paint(0x3a1a08, 0.08, 0, 0, FINISH.glass),
  /** Painted over with the uniform's camouflage; without the cast grain and panel joints of armour. */
  issue: paint(0x5e5d47, 0.7, 0.05, 0.75),
  stripe: paint(0xb98f1c, 0.6, 0),
  drum: paint(0x5e5d47, 0.6, 0.15, 0.85, FINISH.paint),
  instrument: paint(0x0a0c0d, 0.35, 0, 0, FINISH.instrument),
} satisfies Record<string, Paint>;
export type PaintName = keyof typeof PAINTS;

/** At which damage a part is torn off: never, under half health, under a quarter. */
type Loss = 0 | 1 | 2;

const V = new Vector3();
const CREASE = Math.cos((24 * Math.PI) / 180);
const SMOOTH = Math.cos((75 * Math.PI) / 180);

export class Kit {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly col: number[] = [];
  private readonly surf: number[] = [];
  private readonly info: number[] = [];
  private readonly rigs: number[] = [];
  private readonly index: number[] = [];

  private matrix = new Matrix4();
  private current: Paint = PAINTS.camo;
  private part: number = PART.hull;
  private pivot: P3 = [0, 0, 0];
  private param = 0;
  private upper: number | ((p: Vector3) => number) = 0;
  private torn: Loss = 0;
  /** Building what only the occupant sees, and which vertices that made. */
  private inner = false;
  private readonly innerOf: boolean[] = [];
  private readonly rooms: [P3, P3][] = [];
  /** Overrides the rig attribute per vertex (tracks: the way to the next link; limbs: bone weights). */
  private rigOf: ((p: Vector3) => readonly [number, number, number, number]) | null = null;

  /** `occupant`: the model as whoever looks out of it sees it, with its cab and without what is round their head. */
  constructor(
    readonly lod: Lod,
    readonly occupant = false,
  ) {}

  get triangles(): number {
    return this.index.length / 3;
  }

  // -------------------------------------------------------------------------
  // State
  // -------------------------------------------------------------------------

  paint(name: PaintName): this {
    this.current = PAINTS[name];
    return this;
  }

  /** Run `fn` with this paint, then restore. */
  as(name: PaintName, fn: () => void): this {
    const was = this.current;
    this.current = PAINTS[name];
    fn();
    this.current = was;
    return this;
  }

  /** Everything built in `fn` moves with `part`. The pivot is in the model's own space. */
  on(part: Part, pivot: P3, fn: () => void, param = 0): this {
    const was = [this.part, this.pivot, this.param] as const;
    [this.part, this.pivot, this.param] = [PART[part], pivot, param];
    fn();
    [this.part, this.pivot, this.param] = was;
    return this;
  }

  /** Bone-weighted vertices; `upper` is how much they follow the torso's twist and aim. */
  bones(of: (p: Vector3) => readonly [number, number, number, number], upper: number | ((p: Vector3) => number), fn: () => void): this {
    const was = [this.part, this.rigOf, this.upper] as const;
    [this.part, this.rigOf, this.upper] = [PART.bone, of, upper];
    fn();
    [this.part, this.rigOf, this.upper] = was;
    return this;
  }

  /** Vertices with a computed rig attribute. */
  rigged(part: Part, of: (p: Vector3) => readonly [number, number, number, number], fn: () => void): this {
    const was = [this.part, this.rigOf] as const;
    [this.part, this.rigOf] = [PART[part], of];
    fn();
    [this.part, this.rigOf] = was;
    return this;
  }

  /** A working dial or screen, `w` by `h`, centred on `c` and facing back (-X) at whoever sits behind it. */
  instrument(kind: Instrument, w: number, h: number, c: P3): this {
    const back = this.matrix.clone().invert();
    const [y, z] = [h / 2, w / 2];
    const was = this.rigOf;
    this.rigOf = (p) => {
      const q = p.clone().applyMatrix4(back);
      return [(q.z - c[2]) / z, (q.y - c[1]) / y, INSTRUMENT[kind], w / h];
    };
    this.as('instrument', () => this.mesh([[c[0], c[1] - y, c[2] - z], [c[0], c[1] - y, c[2] + z], [c[0], c[1] + y, c[2] + z], [c[0], c[1] + y, c[2] - z]], [[0, 1, 2, 3]], [], CREASE));
    this.rigOf = was;
    return this;
  }

  /** Parts lost under half (1) or a quarter (2) of full health. */
  loss(at: 1 | 2, fn: () => void): this {
    const was = this.torn;
    this.torn = at;
    fn();
    this.torn = was;
    return this;
  }

  /** Fittings around the occupant's head: left out of the picture for whoever looks out of this unit. */
  outside(fn: () => void): this {
    if (!this.occupant) fn();
    return this;
  }
  /** Room for a cab: whatever of the hull lies between two corners (in the space being built in, unturned) is cut away for the occupant. */
  hollow(lo: P3, hi: P3): this {
    this.rooms.push([this.place(lo), this.place(hi)]);
    return this;
  }
  /** What only the occupant sees, close up: a cab from within. */
  within(fn: () => void): this {
    if (!this.occupant) return this;
    const was = this.inner;
    this.inner = true;
    fn();
    this.inner = was;
    return this;
  }

  /** Move (and turn, radians, XYZ order) the space `fn` builds in. */
  at(p: P3, fn: () => void, rx = 0, ry = 0, rz = 0): this {
    const was = this.matrix;
    this.matrix = was.clone().multiply(new Matrix4().compose(new Vector3(...p), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(1, 1, 1)));
    fn();
    this.matrix = was;
    return this;
  }

  /** Where a point of the space being built in lies on the model: pivots are given there. */
  place(p: P3): P3 {
    const v = new Vector3(...p).applyMatrix4(this.matrix);
    return [v.x, v.y, v.z];
  }

  scaled(s: P3, fn: () => void): this {
    const was = this.matrix;
    this.matrix = was.clone().scale(new Vector3(...s));
    fn();
    this.matrix = was;
    return this;
  }

  /** Once per side: right (+1) then left (-1). */
  both(fn: (side: 1 | -1) => void): this {
    fn(1);
    fn(-1);
    return this;
  }

  /** Only in the close-up model. */
  fine(fn: () => void): this {
    if (this.lod === 0) fn();
    return this;
  }
  /** In all but the farthest model. */
  mid(fn: () => void): this {
    if (this.lod <= 1) fn();
    return this;
  }
  /** Only in the farthest model. */
  far(fn: () => void): this {
    if (this.lod === 2) fn();
    return this;
  }

  segs(n: number): number {
    return this.lod === 0 ? n : Math.max(this.lod === 1 ? 6 : 4, Math.round(n * (this.lod === 1 ? 0.5 : 0.3)));
  }

  // -------------------------------------------------------------------------
  // Primitives
  // -------------------------------------------------------------------------

  /** Box centred on the origin with chamfered edges. x forward, y up, z right. */
  box(x: number, y: number, z: number, bevel = 0.03, c: P3 = [0, 0, 0]): this {
    const [a, b, d] = [x / 2, y / 2, z / 2];
    const e = this.lod === 0 ? Math.min(bevel, a * 0.8, b * 0.8, d * 0.8) : 0;
    const verts: P3[] = [];
    const faces: number[][] = [];
    const edge: boolean[] = [];
    if (e <= 0) {
      for (let i = 0; i < 8; i++) verts.push([c[0] + (i & 1 ? a : -a), c[1] + (i & 2 ? b : -b), c[2] + (i & 4 ? d : -d)]);
      for (const f of [[1, 3, 7, 5], [0, 4, 6, 2], [2, 6, 7, 3], [0, 1, 5, 4], [4, 5, 7, 6], [0, 2, 3, 1]]) faces.push(f);
      return this.mesh(verts, faces, edge, CREASE);
    }
    // Three vertices per corner, one on each face.
    const id = (i: number, axis: number) => i * 3 + axis;
    for (let i = 0; i < 8; i++) {
      const s = [i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1];
      for (let axis = 0; axis < 3; axis++) {
        const h = [a - e, b - e, d - e];
        h[axis] += e;
        verts.push([c[0] + s[0] * h[0], c[1] + s[1] * h[1], c[2] + s[2] * h[2]]);
      }
    }
    const add = (f: number[], isEdge: boolean) => {
      const [p, q, r] = [verts[f[0]], verts[f[1]], verts[f[2]]].map((v) => new Vector3(v[0] - c[0], v[1] - c[1], v[2] - c[2]));
      const outwards = q.clone().sub(p).cross(r.clone().sub(p)).dot(p) > 0;
      faces.push(outwards ? f : f.reverse());
      edge.push(isEdge);
    };
    const quads: [number, number[]][] = [[0, [1, 3, 7, 5]], [0, [0, 4, 6, 2]], [1, [2, 6, 7, 3]], [1, [0, 1, 5, 4]], [2, [4, 5, 7, 6]], [2, [0, 2, 3, 1]]];
    for (const [axis, q] of quads) add(q.map((i) => id(i, axis)), false);
    for (let axis = 0; axis < 3; axis++) {
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3];
      for (let k = 0; k < 4; k++) {
        const i = (k & 1 ? 1 << u : 0) | (k & 2 ? 1 << v : 0);
        const j = i | (1 << axis);
        add([id(i, u), id(j, u), id(j, v), id(i, v)], true);
      }
    }
    for (let i = 0; i < 8; i++) add([id(i, 0), id(i, 1), id(i, 2)], true);
    return this.mesh(verts, faces, edge, CREASE);
  }

  /** A side profile (x, y) extruded across z between -half and +half, with chamfered rims. */
  side(profile: readonly P2[], half: number, bevel = 0.04): this {
    const e = this.lod === 0 ? bevel : 0;
    const ring = (p: readonly P2[], z: number): P3[] => p.map(([x, y]) => [x, y, z]);
    if (e <= 0) return this.loft([ring(profile, -half), ring(profile, half)]);
    const inner = inset(profile, e);
    return this.loft([ring(inner, -half), ring(profile, -half + e), ring(profile, half - e), ring(inner, half)], { edges: [true, false, true] });
  }

  /** Plan outlines (x, z) stacked at heights: turrets and superstructures. The top edge is chamfered. */
  stack(levels: readonly { y: number; ring: readonly P2[] }[], bevel = 0.04): this {
    const ring = (p: readonly P2[], y: number): P3[] => p.map(([x, z]) => [x, y, z]);
    const rings = levels.map((l) => ring(l.ring, l.y));
    const edges: boolean[] = levels.slice(1).map(() => false);
    if (this.lod === 0 && bevel > 0) {
      const top = levels[levels.length - 1];
      rings[rings.length - 1] = ring(top.ring, top.y - bevel);
      rings.push(ring(inset(top.ring, bevel), top.y));
      edges.push(true);
    }
    return this.loft(rings, { edges });
  }

  /** Skin over rings of equal length. */
  loft(rings: readonly (readonly P3[])[], o: { caps?: boolean; open?: boolean; smooth?: boolean; edges?: readonly boolean[] } = {}): this {
    const n = rings[0].length;
    const verts = rings.flat();
    const faces: number[][] = [];
    const edge: boolean[] = [];
    for (let r = 0; r + 1 < rings.length; r++)
      for (let i = 0; i < (o.open ? n - 1 : n); i++) {
        const j = (i + 1) % n;
        faces.push([r * n + i, r * n + j, (r + 1) * n + j, (r + 1) * n + i]);
        edge.push(o.edges?.[r] ?? false);
      }
    if (o.caps !== false && !o.open) {
      const last = (rings.length - 1) * n;
      for (const [a, b, c] of triangulate(rings[0])) {
        faces.push([c, b, a]);
        edge.push(false);
      }
      for (const [a, b, c] of triangulate(rings[rings.length - 1])) {
        faces.push([last + a, last + b, last + c]);
        edge.push(false);
      }
    }
    return this.mesh(verts, faces, edge, o.smooth ? SMOOTH : CREASE);
  }

  /** Turn a profile of (radius, position along the axis) about that axis. `hollow` leaves the ends open. */
  lathe(profile: readonly P2[], axis: Axis = 'y', segments = 16, c: P3 = [0, 0, 0], hollow = false): this {
    const n = this.segs(segments);
    const rings: P3[][] = profile.map(([r, t]) => {
      const ring: P3[] = [];
      for (let i = 0; i < n; i++) {
        const a = ((i + 0.5) / n) * Math.PI * 2;
        const [u, v] = [Math.cos(a) * r, Math.sin(a) * r];
        ring.push(axis === 'x' ? [c[0] + t, c[1] + u, c[2] + v] : axis === 'y' ? [c[0] + v, c[1] + t, c[2] + u] : [c[0] + u, c[1] + v, c[2] + t]);
      }
      return ring;
    });
    return this.loft(rings, { smooth: n > 8, caps: !hollow });
  }

  /** Cylinder or cone centred on `c` with chamfered rims. */
  cyl(r: number, length: number, axis: Axis = 'y', segments = 16, c: P3 = [0, 0, 0], r2 = r, bevel = 0.015): this {
    const h = length / 2;
    const e = this.lod === 0 ? Math.min(bevel, h * 0.5, r * 0.5, r2 * 0.5) : 0;
    if (e <= 0) return this.lathe([[r, -h], [r2, h]], axis, segments, c);
    return this.lathe([[r - e, -h], [r, -h + e], [r2, h - e], [r2 - e, h]], axis, segments, c);
  }

  /** Hollow tube end: a barrel or launcher tube whose bore is visible. */
  pipe(r: number, bore: number, length: number, axis: Axis, segments: number, c: P3): this {
    if (this.lod > 0) return this.cyl(r, length, axis, segments, c);
    const h = length / 2;
    const deep = Math.min(length * 0.5, bore * 3);
    this.lathe([[r, -h], [r, h - 0.008], [r - 0.008, h], [bore, h], [bore, h - deep]], axis, segments, c);
    const end: P3 = axis === 'x' ? [c[0] + h - deep, c[1], c[2]] : axis === 'y' ? [c[0], c[1] + h - deep, c[2]] : [c[0], c[1], c[2] + h - deep];
    return this.as('dark', () => this.cyl(bore, 0.01, axis, segments, end, bore, 0));
  }

  ellipsoid(rx: number, ry: number, rz: number, c: P3 = [0, 0, 0], segments = 14, from = 0, to = 1): this {
    const n = this.segs(segments);
    const m = Math.max(3, Math.round(n * 0.6));
    const rings: P3[][] = [];
    for (let j = 0; j <= m; j++) {
      const t = (from + (to - from) * (j / m)) * Math.PI;
      const [s, y] = [Math.max(Math.sin(t), 0.02), -Math.cos(t)];
      rings.push(Array.from({ length: n }, (_, i): P3 => {
        const a = (i / n) * Math.PI * 2;
        return [c[0] + Math.sin(a) * s * rx, c[1] + y * ry, c[2] + Math.cos(a) * s * rz];
      }));
    }
    return this.loft(rings, { smooth: true });
  }

  /** Round bar through the points: rails, cables, pipes, aerials. */
  bar(points: readonly P3[], r: number, segments = 6, r2 = r): this {
    const n = this.lod === 0 ? segments : 3;
    const pts = points.map((p) => new Vector3(...p));
    const rings: P3[][] = [];
    const side = new Vector3();
    for (let i = 0; i < pts.length; i++) {
      const dir = new Vector3().subVectors(pts[Math.min(i + 1, pts.length - 1)], pts[Math.max(i - 1, 0)]).normalize();
      if (i === 0) side.set(0, 1, 0).cross(dir);
      if (side.lengthSq() < 1e-4) side.set(0, 0, 1);
      side.addScaledVector(dir, -side.dot(dir)).normalize();
      const up = new Vector3().crossVectors(dir, side);
      const rad = r + ((r2 - r) * i) / (pts.length - 1);
      rings.push(Array.from({ length: n }, (_, k): P3 => {
        const a = (k / n) * Math.PI * 2;
        const [s, u] = [Math.cos(a) * rad, Math.sin(a) * rad];
        return [pts[i].x + side.x * s + up.x * u, pts[i].y + side.y * s + up.y * u, pts[i].z + side.z * s + up.z * u];
      }));
    }
    return this.loft(rings, { smooth: true });
  }

  /** Ring in a plane across `axis`: hatches, guards, coamings. */
  torus(radius: number, r: number, axis: Axis, c: P3 = [0, 0, 0], segments = 18): this {
    const n = this.segs(segments);
    const m = this.lod === 0 ? 6 : 3;
    const verts: P3[] = [];
    const faces: number[][] = [];
    for (let i = 0; i < n; i++)
      for (let j = 0; j < m; j++) {
        const [a, b] = [(i / n) * Math.PI * 2, (j / m) * Math.PI * 2];
        const d = radius + Math.cos(b) * r;
        const [u, v, t] = [Math.cos(a) * d, Math.sin(a) * d, Math.sin(b) * r];
        verts.push(axis === 'x' ? [c[0] + t, c[1] + u, c[2] + v] : axis === 'y' ? [c[0] + v, c[1] + t, c[2] + u] : [c[0] + u, c[1] + v, c[2] + t]);
        const [i2, j2] = [((i + 1) % n) * m, (j + 1) % m];
        faces.push([i * m + j, i2 + j, i2 + j2, i * m + j2]);
      }
    return this.mesh(verts, faces, [], SMOOTH);
  }

  /** Curved sheet over a wheel: an arc of radius `r` about (x, y) between two angles (degrees from +X), from z0 to z1. */
  arch(x: number, y: number, r: number, z0: number, z1: number, from: number, to: number, thickness = 0.03): this {
    const n = this.lod === 0 ? 10 : 4;
    const rings = Array.from({ length: n + 1 }, (_, i): P3[] => {
      const a = ((from + ((to - from) * i) / n) * Math.PI) / 180;
      const at = (d: number, z: number): P3 => [x + Math.cos(a) * d, y + Math.sin(a) * d, z];
      return [at(r, z0), at(r + thickness, z0), at(r + thickness, z1), at(r, z1)];
    });
    return this.loft(rings);
  }

  /** Flat plate seen from both sides, from an outline in space. */
  plate(outline: readonly P3[], thickness: number): this {
    const n = newell(outline).multiplyScalar(thickness / 2);
    return this.loft([outline.map(([x, y, z]): P3 => [x - n.x, y - n.y, z - n.z]), outline.map(([x, y, z]): P3 => [x + n.x, y + n.y, z + n.z])]);
  }

  /**
   * Any closed polygon mesh. Faces are turned outwards whatever their winding (by the enclosed volume), and
   * normals are shared across edges flatter than `crease`, weighted by area so big plates stay flat.
   */
  mesh(points: readonly P3[], faces: readonly (readonly number[])[], edge: readonly boolean[], crease: number): this {
    const pts = points.map((p) => new Vector3(...p).applyMatrix4(this.matrix));
    const mid = new Vector3();
    for (const p of pts) mid.addScaledVector(p, 1 / pts.length);
    const normals: Vector3[] = [];
    let volume = 0;
    for (const f of faces) {
      // Twice the area, as a vector: half for the plane, the rest as its weight.
      const n = new Vector3();
      for (let i = 1; i + 1 < f.length; i++) {
        const [a, b, c] = [pts[f[0]], pts[f[i]], pts[f[i + 1]]];
        const t = new Vector3().subVectors(b, a).cross(V.subVectors(c, a));
        n.add(t);
        volume += t.dot(V.subVectors(a, mid));
      }
      normals.push(n);
    }
    // A flat face encloses nothing: it keeps the winding it was given.
    const flip = volume < -1e-9;
    const around: number[][] = pts.map(() => []);
    faces.forEach((f, i) => {
      if (flip) normals[i].negate();
      for (const v of f) around[v].push(i);
    });
    const unit = normals.map((n) => n.clone().normalize());
    const { color, rough, metal, camo, finish } = this.current;
    const made = new Map<string, number>();
    const corner = (v: number, face: number): number => {
      const n = new Vector3();
      for (const o of around[v]) if (unit[o].dot(unit[face]) >= crease) n.add(normals[o]);
      if (n.lengthSq() < 1e-14) n.copy(unit[face]);
      n.normalize();
      const worn = edge[face] ? 255 : 0;
      const key = `${v},${Math.round(n.x * 50)},${Math.round(n.y * 50)},${Math.round(n.z * 50)},${worn}`;
      const known = made.get(key);
      if (known !== undefined) return known;
      const p = pts[v];
      const id = this.pos.length / 3;
      this.pos.push(p.x, p.y, p.z);
      this.nor.push(n.x, n.y, n.z);
      this.col.push((color >> 16) & 255, (color >> 8) & 255, color & 255, worn);
      this.surf.push(Math.round(rough * 255), Math.round(metal * 255), Math.round(camo * 255), 255);
      this.info.push(this.part, finish, this.torn, Math.round((typeof this.upper === 'number' ? this.upper : this.upper(p)) * 255));
      if (this.rigOf) this.rigs.push(...this.rigOf(p));
      else this.rigs.push(this.pivot[0], this.pivot[1], this.pivot[2], this.param);
      this.innerOf.push(this.inner);
      made.set(key, id);
      return id;
    };
    faces.forEach((f, i) => {
      if (normals[i].lengthSq() < 1e-14) return;
      const ids = f.map((v) => corner(v, i));
      for (let k = 1; k + 1 < ids.length; k++) this.index.push(ids[0], flip ? ids[k + 1] : ids[k], flip ? ids[k] : ids[k + 1]);
    });
    return this;
  }

  /** Take a box out of the still parts of the hull, cutting the triangles that reach into it. */
  private carve(lo: P3, hi: P3): void {
    const { pos, info, innerOf } = this;
    const kept: number[] = [];
    const cut = (a: number, b: number, t: number): number => {
      const id = pos.length / 3;
      for (const [list, size] of [[pos, 3], [this.nor, 3], [this.col, 4], [this.surf, 4], [this.rigs, 4]] as const)
        for (let i = 0; i < size; i++) list.push(list[a * size + i] + (list[b * size + i] - list[a * size + i]) * t);
      for (let i = 0; i < 4; i++) info.push(info[a * 4 + i]);
      innerOf.push(false);
      return id;
    };
    const keep = (poly: readonly number[]) => {
      for (let k = 1; k + 1 < poly.length; k++) kept.push(poly[0], poly[k], poly[k + 1]);
    };
    for (let t = 0; t < this.index.length; t += 3) {
      let rest = this.index.slice(t, t + 3);
      const part = info[rest[0] * 4];
      const misses = [0, 1, 2].some((axis) => rest.every((v) => pos[v * 3 + axis] <= lo[axis]) || rest.every((v) => pos[v * 3 + axis] >= hi[axis]));
      if (misses || innerOf[rest[0]] || (part !== PART.hull && part !== PART.turret)) {
        keep(rest);
        continue;
      }
      // Peel off what lies beyond each side in turn; what is left at the end is inside.
      for (let side = 0; side < 6 && rest.length > 2; side++) {
        const axis = side % 3;
        const out = (v: number) => (side < 3 ? lo[axis] - pos[v * 3 + axis] : pos[v * 3 + axis] - hi[axis]);
        const [beyond, within]: [number[], number[]] = [[], []];
        rest.forEach((v, i) => {
          const w = rest[(i + 1) % rest.length];
          const [dv, dw] = [out(v), out(w)];
          (dv > 0 ? beyond : within).push(v);
          if (dv > 0 === dw > 0) return;
          const c = cut(v, w, dv / (dv - dw));
          beyond.push(c);
          within.push(c);
        });
        keep(beyond);
        rest = within;
      }
    }
    this.index.length = 0;
    for (const i of kept) this.index.push(i);
  }

  /**
   * The finished geometry, with ambient occlusion baked into its vertices. The occupant's model takes it from the
   * close-up model seen from `outside`, because baking takes a third of a second and this one is built in play.
   */
  build(outside?: BufferGeometry): BufferGeometry {
    if (this.occupant) for (const [lo, hi] of this.rooms) this.carve(lo, hi);
    const g = new BufferGeometry();
    const pos = new Float32Array(this.pos);
    const nor = new Float32Array(this.nor);
    const surf = new Uint8Array(this.surf);
    // A cab under a roof gets no sun of its own: it is drawn without shadows (batch.ts), a little dimmed.
    const roofed = this.occupant && this.rooms.length > 0;
    g.userData.roofed = roofed;
    if (roofed) for (let v = 0; v < this.innerOf.length; v++) if (this.innerOf[v]) surf[v * 4 + 3] = 190;
    if (outside) copyOcclusion(outside, pos, this.innerOf, surf);
    else bakeOcclusion(pos, nor, this.index, this.info, this.innerOf, surf);
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('normal', new BufferAttribute(new Int8Array(nor.map((v) => Math.round(v * 127))), 3, true));
    g.setAttribute('aColor', new BufferAttribute(new Uint8Array(this.col), 4, true));
    g.setAttribute('aSurf', new BufferAttribute(surf, 4, true));
    g.setAttribute('aInfo', new BufferAttribute(new Uint8Array(this.info), 4));
    g.setAttribute('aRig', new BufferAttribute(new Float32Array(this.rigs), 4));
    g.setIndex(pos.length / 3 > 65535 ? new BufferAttribute(new Uint32Array(this.index), 1) : new BufferAttribute(new Uint16Array(this.index), 1));
    return g;
  }
}

/** Move a closed outline inwards by `d`. */
export function inset(poly: readonly P2[], d: number): P2[] {
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const [a, b] = [poly[i], poly[(i + 1) % poly.length]];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const s = area > 0 ? 1 : -1;
  return poly.map((p, i) => {
    const [a, b] = [poly[(i + poly.length - 1) % poly.length], poly[(i + 1) % poly.length]];
    const n1 = norm2(-(p[1] - a[1]) * s, (p[0] - a[0]) * s);
    const n2 = norm2(-(b[1] - p[1]) * s, (b[0] - p[0]) * s);
    const k = Math.min(3, 1 / Math.max(0.2, (1 + n1[0] * n2[0] + n1[1] * n2[1]) / 2));
    return [p[0] + ((n1[0] + n2[0]) / 2) * d * k, p[1] + ((n1[1] + n2[1]) / 2) * d * k];
  });
}
function norm2(x: number, y: number): P2 {
  const l = Math.hypot(x, y) || 1;
  return [x / l, y / l];
}

function newell(ring: readonly P3[]): Vector3 {
  const n = new Vector3();
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = [ring[i], ring[(i + 1) % ring.length]];
    n.x += (a[1] - b[1]) * (a[2] + b[2]);
    n.y += (a[2] - b[2]) * (a[0] + b[0]);
    n.z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return n.normalize();
}

/** Triangles of a flat ring, wound with it. */
function triangulate(ring: readonly P3[]): number[][] {
  if (ring.length === 3) return [[0, 1, 2]];
  const n = newell(ring);
  const a = Math.abs(n.x) > 0.8 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
  const u = a.addScaledVector(n, -a.dot(n)).normalize();
  const v = new Vector3().crossVectors(n, u);
  return ShapeUtils.triangulateShape(ring.map((p) => new Vector2(u.x * p[0] + u.y * p[1] + u.z * p[2], v.x * p[0] + v.y * p[1] + v.z * p[2])), []);
}

// ---------------------------------------------------------------------------
// Ambient occlusion
// ---------------------------------------------------------------------------

/** Shade every vertex as the same place on `from` is shaded; places it does not have (cut edges, a cab) keep what they were given. */
function copyOcclusion(from: BufferGeometry, pos: Float32Array, inner: readonly boolean[], surf: Uint8Array): void {
  const [p, s] = [from.getAttribute('position').array, from.getAttribute('aSurf').array];
  const key = (a: ArrayLike<number>, v: number) => Math.round(a[v * 3] * 200) * 4e10 + Math.round(a[v * 3 + 1] * 200) * 2e5 + Math.round(a[v * 3 + 2] * 200);
  const shade = new Map<number, number>();
  for (let v = 0; v * 3 < p.length; v++) shade.set(key(p, v), s[v * 4 + 3]);
  for (let v = 0; v * 3 < pos.length; v++) if (!inner[v]) surf[v * 4 + 3] = shade.get(key(pos, v)) ?? 200;
}

const RAYS: readonly P3[] = Array.from({ length: 22 }, (_, i): P3 => {
  const y = 1 - (2 * (i + 0.5)) / 22;
  const r = Math.sqrt(1 - y * y);
  return [Math.cos(i * 2.39996) * r, y, Math.sin(i * 2.39996) * r];
});
const GRID = 80;
const REACH = 13;

/** Darken crevices: march short rays from every vertex through a voxel copy of the model and the ground under it. */
function bakeOcclusion(pos: Float32Array, nor: Float32Array, index: readonly number[], info: readonly number[], inner: readonly boolean[], surf: Uint8Array): void {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], pos[i]);
    hi[i % 3] = Math.max(hi[i % 3], pos[i]);
  }
  const cell = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / GRID;
  const [nx, ny, nz] = [0, 1, 2].map((a) => Math.ceil((hi[a] - lo[a]) / cell) + 2);
  const solid = new Uint8Array(nx * ny * nz);
  const at = (x: number, y: number, z: number) => {
    const [i, j, k] = [Math.floor((x - lo[0]) / cell) + 1, Math.floor((y - lo[1]) / cell) + 1, Math.floor((z - lo[2]) / cell) + 1];
    return i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? -1 : (k * ny + j) * nx + i;
  };
  const spins = (v: number) => info[v * 4] === PART.rotorMain || info[v * 4] === PART.rotorTail || inner[v];
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t], index[t + 1], index[t + 2]];
    if (spins(a)) continue;
    const ab = Math.hypot(pos[b * 3] - pos[a * 3], pos[b * 3 + 1] - pos[a * 3 + 1], pos[b * 3 + 2] - pos[a * 3 + 2]);
    const ac = Math.hypot(pos[c * 3] - pos[a * 3], pos[c * 3 + 1] - pos[a * 3 + 1], pos[c * 3 + 2] - pos[a * 3 + 2]);
    const n = Math.max(1, Math.ceil(ab / cell));
    const m = Math.max(1, Math.ceil(ac / cell));
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= m; j++) {
        const [u, v] = [i / n, j / m];
        if (u + v > 1.001) break;
        const w = 1 - u - v;
        const id = at(pos[a * 3] * w + pos[b * 3] * u + pos[c * 3] * v, pos[a * 3 + 1] * w + pos[b * 3 + 1] * u + pos[c * 3 + 1] * v, pos[a * 3 + 2] * w + pos[b * 3 + 2] * u + pos[c * 3 + 2] * v);
        if (id >= 0) solid[id] = 1;
      }
  }
  for (let v = 0; v * 3 < pos.length; v++) {
    if (spins(v)) continue;
    const [nX, nY, nZ] = [nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]];
    const [px, py, pz] = [pos[v * 3] + nX * cell * 1.7, pos[v * 3 + 1] + nY * cell * 1.7, pos[v * 3 + 2] + nZ * cell * 1.7];
    let open = 0;
    let total = 0;
    for (const [dx, dy, dz] of RAYS) {
      const facing = dx * nX + dy * nY + dz * nZ;
      if (facing < 0.12) continue;
      total += facing;
      let clear = 1;
      for (let s = 1; s <= REACH; s++) {
        const y = py + dy * cell * s;
        const id = at(px + dx * cell * s, y, pz + dz * cell * s);
        if (y < 0 || (id >= 0 && solid[id])) {
          clear = (s - 1) / REACH;
          break;
        }
      }
      open += facing * clear;
    }
    surf[v * 4 + 3] = Math.round(255 * Math.min(1, 0.12 + (open / Math.max(total, 1e-4)) * 0.98));
  }
}
