/**
 * Models of houses, walls, fences, poles and wrecks, written straight into shared buffers in world directions.
 * Every vertex knows the thing it belongs to, so one mesh holds many things that can fall one by one
 * (furniture.ts). Lengths are in tiles, about 8 m each; a thing's own axes are x along its front and z out of it.
 */

import { BufferAttribute, BufferGeometry } from 'three';
import type { Rgb } from './climate';
import type { Solids } from './solids';

/** Surfaces the shader knows how to draw. */
export const FINISH = { plain: 0, plaster: 1, brick: 2, planks: 3, tiles: 4, sheet: 5, stone: 6, straw: 7, wire: 8, rust: 9, door: 10 } as const;
export type Finish = keyof typeof FINISH;
/** How a thing goes down: it topples whole, is pressed flat, or caves in. */
export const FALL = { topple: 0, flatten: 1, collapse: 2 } as const;
type V3 = readonly [number, number, number];

export interface Coat {
  readonly color: Rgb;
  readonly finish: Finish;
  /** Windows along a wall and floors above each other; a door in the lowest floor. */
  readonly windows?: number;
  readonly floors?: number;
  readonly door?: boolean;
  /** The wall goes on above its top edge, as a gable: no eaves shade it. */
  readonly gable?: boolean;
}

export class Mason {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly base: number[] = [];
  private readonly tint: number[] = [];
  private readonly face: number[] = [];
  private readonly look: number[] = [];
  private readonly rim: number[] = [];
  /** Shapes that count from afar, and those worth drawing only close by. */
  private readonly large: number[] = [];
  private readonly small: number[] = [];
  private at: { x: number; z: number; id: number; fall: number; cos: number; sin: number; random: number } = { x: 0, z: 0, id: 0, fall: 0, cos: 1, sin: 0, random: 0 };
  /** Whether what follows is fine detail. */
  fine = false;
  /** Rise of the ground along a thing's front: walls and fences follow it. */
  climb = 0;
  /** Whether snow lies on it all year. */
  snowy = false;

  /** Shapes are entered in `solids` too, for things that take up room there. */
  constructor(private readonly solids?: Solids) {}

  /** All that follows belongs to thing `id`, standing at x, z and turned by `yaw`. */
  begin(id: number, x: number, z: number, yaw: number, fall: keyof typeof FALL, random: number): void {
    this.at = { x, z, id, fall: FALL[fall], cos: Math.cos(yaw), sin: Math.sin(yaw), random };
    this.fine = false;
    this.climb = 0;
    this.snowy = false;
  }

  get triangles(): number {
    return (this.large.length + this.small.length) / 3;
  }

  /** A flat face with its corners in order round it. `uv` is the pattern's place on it; `whole` = the pattern ends at its edges. */
  polygon(points: readonly V3[], coat: Coat, uv?: readonly (readonly [number, number])[], extra: readonly [number, number] = [0, 0], whole = true): void {
    const { x, z, id, fall, cos, sin, random } = this.at;
    const [a, b, c] = points;
    const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    const first = this.position.length / 3;
    const span = (axis: 0 | 1): readonly [number, number] => {
      if (!uv || !whole) return [0, 9];
      const at = uv.map((p) => p[axis]);
      const [low, high] = [Math.min(...at), Math.max(...at)];
      return [(low + high) / 2, (high - low) / 2];
    };
    const [[midU, halfU], [midV, halfV]] = [span(0), span(1)];
    const above = coat.gable ? 0.5 : 0;
    points.forEach((p, k) => {
      this.position.push(cos * p[0] - sin * p[2], p[1] + p[0] * this.climb, sin * p[0] + cos * p[2]);
      this.normal.push((cos * n[0] - sin * n[2]) / l, n[1] / l, (sin * n[0] + cos * n[2]) / l);
      this.base.push(x, z, id, fall);
      this.tint.push(...coat.color);
      const [u, v] = uv?.[k] ?? [0, 0];
      this.face.push(u, v, extra[0], extra[1]);
      this.look.push(FINISH[coat.finish] + (coat.door ? 0.5 : 0) + (this.snowy ? 0.25 : 0), random);
      this.rim.push(u - midU, v - midV - above, halfU, halfV + above);
    });
    this.solids?.cover(id, points, this.climb);
    const index = this.fine ? this.small : this.large;
    for (let k = 2; k < points.length; k++) index.push(first, first + k - 1, first + k);
  }

  /** An upright wall from one foot to another, seen from its right-hand side, with its windows. */
  wall(from: readonly [number, number], to: readonly [number, number], low: number, high: number, coat: Coat): void {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    this.polygon(
      [[from[0], low, from[1]], [from[0], high, from[1]], [to[0], high, to[1]], [to[0], low, to[1]]],
      coat,
      [[0, low], [0, high], [length, high], [length, low]],
      [(coat.windows ?? 0) / length, (coat.floors ?? 1) / Math.max(0.01, high)],
    );
  }

  /** A block standing on `y`; its top may be smaller, and it has no underside. */
  block(cx: number, y: number, cz: number, w: number, h: number, d: number, coat: Coat, taper = 1): void {
    const [x, z] = [w / 2, d / 2];
    const [X, Z] = [x * taper, z * taper];
    const ring: readonly (readonly [number, number])[] = [[-1, 1], [1, 1], [1, -1], [-1, -1]];
    ring.forEach(([sx, sz], k) => {
      const [nx, nz] = ring[(k + 1) % 4];
      const length = k % 2 ? d : w;
      this.polygon(
        [[cx + sx * x, y, cz + sz * z], [cx + nx * x, y, cz + nz * z], [cx + nx * X, y + h, cz + nz * Z], [cx + sx * X, y + h, cz + sz * Z]],
        coat,
        [[0, y], [length, y], [length, y + h], [0, y + h]],
        [(coat.windows ?? 0) / length, (coat.floors ?? 1) / Math.max(0.01, y + h)],
      );
    });
    if (taper > 0.02) this.polygon([[cx - X, y + h, cz + Z], [cx + X, y + h, cz + Z], [cx + X, y + h, cz - Z], [cx - X, y + h, cz - Z]], { ...coat, windows: 0 }, [[0, 0], [w, 0], [w, d], [0, d]]);
  }

  /** A slab along a sloping plane: its four upper corners in order, and its thickness downwards. */
  slab(points: readonly [V3, V3, V3, V3], thick: number, coat: Coat, edge: Coat): void {
    const [a, b, c, d] = points;
    const length = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const rise = Math.hypot(d[0] - a[0], d[1] - a[1], d[2] - a[2]);
    const skew = c[0] === b[0] && c[2] === b[2] ? 0 : (length - Math.hypot(c[0] - d[0], c[2] - d[2])) / 2;
    this.polygon([a, b, c, d], coat, [[0, 0], [length, 0], [length - skew, rise], [skew, rise]]);
    const under = (p: V3): V3 => [p[0], p[1] - thick, p[2]];
    this.polygon([a, under(a), under(b), b], edge);
    this.polygon([b, under(b), under(c), c], edge);
    this.polygon([d, under(d), under(a), a], edge);
    this.polygon([under(d), under(c), under(b), under(a)], edge);
  }

  /** A round body: radii at heights, from the bottom up. */
  turned(cx: number, cz: number, rings: readonly (readonly [number, number])[], sides: number, coat: Coat): void {
    for (let k = 0; k < sides; k++) {
      const [a, b] = [(k / sides) * Math.PI * 2, ((k + 1) / sides) * Math.PI * 2];
      for (let r = 0; r + 1 < rings.length; r++) {
        const [[r0, y0], [r1, y1]] = [rings[r], rings[r + 1]];
        const at = (angle: number, radius: number, y: number): V3 => [cx + Math.cos(angle) * radius, y, cz - Math.sin(angle) * radius];
        const [u0, u1] = [a * 0.3, b * 0.3];
        if (r1 < 0.002) this.polygon([at(a, r0, y0), at(b, r0, y0), at(a, 0, y1)], coat, [[u0, y0], [u1, y0], [u0, y1]], undefined, false);
        else this.polygon([at(a, r0, y0), at(b, r0, y0), at(b, r1, y1), at(a, r1, y1)], coat, [[u0, y0], [u1, y0], [u1, y1], [u0, y1]], undefined, false);
      }
    }
  }

  /** A wire from this thing's top to that of thing `mate`, `dx, dz` away in world directions. */
  wire(x: number, y: number, z: number, dx: number, dz: number, mate: number, color: Rgb): void {
    const { at } = this;
    const steps = 5;
    const first = this.position.length / 3;
    const l = Math.hypot(dx, dz) || 1;
    for (let k = 0; k <= steps; k++)
      for (const side of [-1, 1]) {
        const t = k / steps;
        this.position.push(at.cos * x - at.sin * z + dx * t, y - 0.32 * t * (1 - t), at.sin * x + at.cos * z + dz * t);
        this.normal.push(0, 1, 0);
        this.base.push(at.x, at.z, at.id, FALL.topple);
        this.tint.push(...color);
        this.face.push((-dz / l) * side, (dx / l) * side, t, mate);
        this.look.push(FINISH.wire, at.random);
        this.rim.push(0, 0, 9, 9);
        if (k && side > 0) this.small.push(first + k * 2 - 2, first + k * 2 - 1, first + k * 2, first + k * 2, first + k * 2 - 1, first + k * 2 + 1);
      }
  }

  /** The buffers, and how many indices the large shapes take: they come first. */
  build(): { geometry: BufferGeometry; large: number } | null {
    if (!this.position.length) return null;
    const geometry = new BufferGeometry();
    const put = (name: string, values: number[], size: number) => geometry.setAttribute(name, new BufferAttribute(new Float32Array(values), size));
    put('position', this.position, 3);
    put('normal', this.normal, 3);
    put('base', this.base, 4);
    put('tint', this.tint, 3);
    put('face', this.face, 4);
    put('look', this.look, 2);
    put('rim', this.rim, 4);
    geometry.setIndex([...this.large, ...this.small]);
    return { geometry, large: this.large.length };
  }
}
