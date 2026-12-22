/** Plant models: bark tubes and leaf cards over one foliage atlas, one tile tall at scale 1. */

import { BufferGeometry, MathUtils } from 'three';
import type { Plant } from './climate';
import { randomFrom } from './noise';
import { floats } from './shading';

/** Atlas cells, 4 columns by 2 rows. */
const CELL = { fir: 0, leaves: 1, frond: 2, twigs: 3, grass: 4, canopy: 5, bark: 6, dryGrass: 7 } as const;
type V3 = [number, number, number];

const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

class Builder {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  /** x = sway in the wind, y = light reaching this leaf. */
  private readonly leaf: number[] = [];
  private readonly index: number[] = [];

  private vertex(p: V3, n: V3, cell: number, u: number, v: number, sway: number, light: number): number {
    this.position.push(...p);
    this.normal.push(...n);
    const inset = 0.004;
    this.uv.push(((cell % 4) + inset + u * (1 - inset * 2)) / 4, (Math.floor(cell / 4) + inset + v * (1 - inset * 2)) / 2);
    this.leaf.push(sway, light);
    return this.position.length / 3 - 1;
  }

  /** Tapered tube through points. */
  tube(points: V3[], radii: number[], sides: number, light = 0.8): this {
    if (sides > 5) {
      // Bark cannot repeat inside its atlas cell: it runs up one ring and back down the next, so long trunks need more rings.
      const mid = (a: V3, b: V3): V3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      radii = radii.flatMap((r, k) => (k ? [(radii[k - 1] + r) / 2, r] : [r]));
      points = points.flatMap((p, k) => (k ? [mid(points[k - 1], p), p] : [p]));
    }
    const rows = points.map((p, k) => {
      const along = unit(add(points[Math.min(points.length - 1, k + 1)], points[Math.max(0, k - 1)], -1));
      const a = unit(cross(along, Math.abs(along[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
      const b = cross(along, a);
      return Array.from({ length: sides + 1 }, (_, s) => {
        const t = (s / sides) * Math.PI * 2;
        const n = add([a[0] * Math.cos(t), a[1] * Math.cos(t), a[2] * Math.cos(t)], b, Math.sin(t));
        return this.vertex(add(p, n, radii[k]), n, CELL.bark, s / sides, k % 2, p[1] * 0.25, light * (0.7 + 0.3 * Math.min(1, p[1] * 4)));
      });
    });
    for (let k = 0; k + 1 < rows.length; k++) {
      for (let s = 0; s < sides; s++) this.index.push(rows[k][s], rows[k][s + 1], rows[k + 1][s], rows[k][s + 1], rows[k + 1][s + 1], rows[k + 1][s]);
    }
    return this;
  }

  /**
   * A card growing from `root` along `dir`, bending down by `droop` over its length. `face` is its flat side;
   * `shade(p)` gives each corner's normal and light.
   */
  card(cell: number, root: V3, dir: V3, face: V3, w: number, l: number, droop: number, parts: number, shade: (p: V3) => { n: V3; light: number }, sway: number, taper = 0): this {
    const side = unit(cross(dir, face));
    let before: [number, number] | null = null;
    for (let k = 0; k <= parts; k++) {
      const t = k / parts;
      const mid = add(root, dir, l * t);
      mid[1] -= droop * l * t * t;
      const row = [-0.5, 0.5].map((e) => {
        const p = add(mid, side, e * w * (1 - taper * t));
        const s = shade(p);
        return this.vertex(p, s.n, cell, e + 0.5, 1 - t, sway * (0.3 + 0.7 * t), s.light);
      }) as [number, number];
      if (before) this.index.push(before[0], before[1], row[0], before[1], row[1], row[0]);
      before = row;
    }
    return this;
  }

  build(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', floats(this.position, 3));
    g.setAttribute('normal', floats(this.normal, 3));
    g.setAttribute('uv', floats(this.uv, 2));
    g.setAttribute('leaf', floats(this.leaf, 2));
    g.setIndex(this.index);
    return g;
  }
}

const { lerp } = MathUtils;

function conifer(detail: number): BufferGeometry {
  const rnd = randomFrom(11);
  // Upright cards carry the outline: a bough's shape is the tree's own. Up close, whorls of real boughs fill it.
  const b = new Builder().tube([[0, -0.08, 0], [0, 0.35, 0], [0.01, 0.95, 0]], [0.034, 0.017, 0.003], detail ? 6 : 4);
  const cards = detail ? 3 : 4;
  for (let k = 0; k < cards; k++) {
    const a = (k / cards) * Math.PI + 0.2;
    const s = detail ? 0.86 : 1;
    b.card(CELL.fir, [0, 0.06, 0], [0, 1, 0], [Math.cos(a), 0, Math.sin(a)], 0.92 * s, 0.97, 0, 2, (p) => ({ n: unit([p[0] * 1.6, 0.25, p[2] * 1.6]), light: 0.42 + 0.58 * Math.min(1, Math.hypot(p[0], p[2]) * 3 + p[1] * 0.35) }), 0.5, 0.5);
  }
  if (!detail) return b.build();
  const whorls = 9;
  const each = 6;
  for (let k = 0; k < whorls; k++) {
    const f = k / (whorls - 1);
    const y = lerp(0.14, 0.86, f);
    const reach = lerp(0.33, 0.09, Math.pow(f, 0.85));
    for (let s = 0; s < each; s++) {
      const a = ((s + (k % 2) * 0.5 + (rnd() - 0.5) * 0.35) / each) * Math.PI * 2;
      const l = reach * (0.85 + rnd() * 0.3);
      const dir = unit([Math.cos(a), lerp(-0.12, 0.45, f), Math.sin(a)]);
      const shade = (p: V3) => {
        const r = Math.hypot(p[0], p[2]);
        return { n: unit([p[0] * 1.4, 0.32, p[2] * 1.4]), light: 0.34 + 0.44 * Math.min(1, r / (reach + 0.02)) };
      };
      b.card(CELL.fir, [Math.cos(a) * 0.01, y, Math.sin(a) * 0.01], dir, unit([-Math.cos(a) * 0.3, 1, -Math.sin(a) * 0.3]), l * 0.85, l * 1.12, 0.32, 2, shade, 0.35 + f * 0.4);
    }
  }
  return b.build();
}

/** Trunk, limbs and a crown of leaf clumps gathered in uneven lobes. */
function crowned(o: { seed: number; cell: number; trunk: number; crownY: number; rx: number; ry: number; clumps: number; size: number; limbs: number; sides: number }): BufferGeometry {
  const rnd = randomFrom(o.seed);
  const b = new Builder();
  const fork: V3 = [(rnd() - 0.5) * 0.05, o.crownY - o.ry * 0.75, (rnd() - 0.5) * 0.05];
  b.tube([[0, -0.08, 0], [fork[0] * 0.4, fork[1] * 0.5, fork[2] * 0.4], fork], [o.trunk, o.trunk * 0.72, o.trunk * 0.6], o.sides);
  for (let k = 0; k < o.limbs; k++) {
    const a = ((k + rnd() * 0.5) / o.limbs) * Math.PI * 2;
    b.tube([fork, [Math.cos(a) * o.rx * 0.6, o.crownY + o.ry * (rnd() * 0.5), Math.sin(a) * o.rx * 0.6]], [o.trunk * 0.5, o.trunk * 0.12], 4, 0.6);
  }
  // Each clump faces a little its own way, so light breaks up over the crown.
  let tilt: V3 = [0, 0, 0];
  const shade = (p: V3) => {
    const q: V3 = [p[0] / o.rx, (p[1] - o.crownY) / o.ry, p[2] / o.rx];
    const r = Math.hypot(...q);
    return { n: unit([q[0] + tilt[0], q[1] + 0.25 + tilt[1], q[2] + tilt[2]]), light: Math.min(1, 0.18 + 0.62 * r * r + 0.3 * Math.max(-0.7, q[1])) };
  };
  const lobes: { at: V3; r: number }[] = [{ at: [0, 0.16, 0], r: 0.72 }];
  for (let k = 0; k < 5; k++) {
    const a = k * 1.2566 + rnd() * 0.9;
    const out = 0.42 + rnd() * 0.2;
    lobes.push({ at: [Math.cos(a) * out, (rnd() - 0.55) * 0.75, Math.sin(a) * out], r: 0.36 + rnd() * 0.2 });
  }
  for (let k = 0; k < o.clumps; k++) {
    const lobe = lobes[k % 7 < 2 ? 0 : 1 + (k % 5)];
    // Even spread over the sphere, pulled in at random so the crown has depth.
    const y = 1 - (2 * (k + 0.5)) / o.clumps;
    const a = k * 2.399963 + rnd() * 0.5;
    const r = lobe.r * (0.7 + 0.3 * Math.sqrt(rnd()));
    const ring = Math.sqrt(1 - y * y);
    const c: V3 = [(lobe.at[0] + Math.cos(a) * ring * r) * o.rx, o.crownY + Math.max(-0.8, lobe.at[1] + y * r) * o.ry, (lobe.at[2] + Math.sin(a) * ring * r) * o.rx];
    const out = unit([Math.cos(a) * ring + (rnd() - 0.5) * 1.1, y + (rnd() - 0.5) * 1.1, Math.sin(a) * ring + (rnd() - 0.5) * 1.1]);
    const spin = unit(cross(out, [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]));
    tilt = [(rnd() - 0.5) * 1.1, (rnd() - 0.5) * 1.1, (rnd() - 0.5) * 1.1];
    const size = o.size * (0.8 + rnd() * 0.45);
    b.card(o.cell, add(c, spin, -size / 2), spin, out, size, size, 0, 1, shade, 0.5 + 0.3 * rnd());
  }
  return b.build();
}

function palm(detail: number): BufferGeometry {
  const rnd = randomFrom(23);
  const bend = (t: number): V3 => [0.13 * t * t, t * 0.78, 0.05 * t * t];
  const steps = detail ? 6 : 3;
  const b = new Builder().tube(
    [[0, -0.08, 0], ...Array.from({ length: steps }, (_, k) => bend((k + 1) / steps))],
    [0.032, ...Array.from({ length: steps }, (_, k) => lerp(0.026, 0.017, (k + 1) / steps))],
    detail ? 7 : 4,
    0.95,
  );
  const top = bend(1);
  const fronds = detail ? 15 : 8;
  for (let k = 0; k < fronds; k++) {
    const a = k * 2.399963;
    const lift = lerp(0.95, -0.1, k / fronds);
    const dir = unit([Math.cos(a), lift, Math.sin(a)]);
    const l = 0.38 + rnd() * 0.08;
    const shade = (p: V3) => ({ n: unit([(p[0] - top[0]) * 0.9, 0.5, (p[2] - top[2]) * 0.9]), light: 0.6 + 0.4 * lerp(0.4, 1, (lift + 0.1) / 1.05) });
    b.card(CELL.frond, top, dir, unit(cross(dir, [-Math.sin(a), 0, Math.cos(a)])), detail ? 0.2 : 0.3, l, 0.62, detail ? 5 : 3, shade, 0.7);
  }
  return b.build();
}

function clumpOfCards(cell: number, count: number, w: number, l: number, lean: number, seed: number): BufferGeometry {
  const rnd = randomFrom(seed);
  const b = new Builder();
  for (let k = 0; k < count; k++) {
    const a = ((k + rnd() * 0.4) / count) * Math.PI * 2;
    const dir = unit([Math.cos(a) * lean, 1, Math.sin(a) * lean]);
    const s = 0.85 + rnd() * 0.3;
    const root: V3 = [Math.cos(a) * w * 0.08, -0.05 * l, Math.sin(a) * w * 0.08];
    b.card(cell, root, dir, [Math.cos(a), 0, Math.sin(a)], w * s, l * s, 0, 1, (p) => ({ n: unit([p[0] * 0.8, l * 0.7, p[2] * 0.8]), light: 0.5 + 0.5 * Math.min(1, p[1] / l) }), 0.5);
  }
  return b.build();
}

/** Near model and far model of each plant. */
export function plantGeometry(plant: Plant): [BufferGeometry, BufferGeometry] {
  switch (plant) {
    case 'conifer':
      return [conifer(1), conifer(0)];
    case 'broadleaf': {
      const o = { seed: 5, cell: CELL.leaves, trunk: 0.034, crownY: 0.6, rx: 0.42, ry: 0.38, sides: 7, limbs: 4 };
      return [crowned({ ...o, clumps: 72, size: 0.25 }), crowned({ ...o, clumps: 30, size: 0.36, limbs: 0, sides: 4 })];
    }
    case 'tropical': {
      const o = { seed: 9, cell: CELL.canopy, trunk: 0.03, crownY: 0.76, rx: 0.46, ry: 0.24, sides: 7, limbs: 5 };
      return [crowned({ ...o, clumps: 62, size: 0.29 }), crowned({ ...o, clumps: 28, size: 0.4, limbs: 0, sides: 4 })];
    }
    case 'palm':
      return [palm(1), palm(0)];
    case 'shrub':
      return [clumpOfCards(CELL.twigs, 5, 0.95, 0.9, 0.35, 3), clumpOfCards(CELL.twigs, 3, 1.05, 0.9, 0.2, 3)];
    case 'reed':
      return [clumpOfCards(CELL.grass, 6, 0.62, 1, 0.16, 17), clumpOfCards(CELL.grass, 3, 0.8, 1, 0.1, 17)];
    case 'bush': {
      const o = { seed: 14, cell: CELL.leaves, trunk: 0.02, crownY: 0.36, rx: 0.5, ry: 0.4, sides: 4, limbs: 0 };
      return [crowned({ ...o, clumps: 40, size: 0.36 }), crowned({ ...o, clumps: 16, size: 0.5 })];
    }
  }
}

/** One tuft; `dry` picks the straw-coloured cell in the shader. */
export function grassGeometry(): BufferGeometry {
  return clumpOfCards(CELL.grass, 4, 1, 1, 0.42, 8);
}
/** Columns to add to a grass uv for the dry tuft. */
export const DRY_GRASS_SHIFT = (CELL.dryGrass - CELL.grass) / 4;
