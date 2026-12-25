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
  /** The point a leaf shrinks to (wood: its own place), and the flat side of a card that also does when seen along its edge. */
  private readonly pivot: number[] = [];
  private readonly flat: number[] = [];
  private readonly index: number[] = [];

  private vertex(p: V3, n: V3, cell: number, u: number, v: number, sway: number, light: number, pivot: V3 = p, flat: V3 = [0, 0, 0]): number {
    this.pivot.push(...pivot);
    this.flat.push(...flat);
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
        return this.vertex(add(p, n, radii[k]), n, CELL.bark, s / sides, 0.2 + 0.65 * (k % 2), p[1] * 0.25, light * (0.7 + 0.3 * Math.min(1, p[1] * 4)));
      });
    });
    for (let k = 0; k + 1 < rows.length; k++) {
      for (let s = 0; s < sides; s++) this.index.push(rows[k][s], rows[k][s + 1], rows[k + 1][s], rows[k][s + 1], rows[k + 1][s + 1], rows[k + 1][s]);
    }
    return this;
  }

  /**
   * A card growing from `root` along `dir`, bending down by `droop` over its length. `face` is its flat side;
   * `shade(p)` gives each corner's normal and light. `hold` is where along it the card is held: 0 = its root.
   */
  card(cell: number, root: V3, dir: V3, face: V3, w: number, l: number, droop: number, parts: number, shade: (p: V3) => { n: V3; light: number }, sway: number, taper = 0, hold = 0): this {
    const side = unit(cross(dir, face));
    const chord = unit([dir[0], dir[1] - droop, dir[2]]);
    const flat = unit(cross(side, chord));
    const pivot = add(root, dir, l * hold);
    pivot[1] -= droop * l * hold * hold;
    let before: [number, number] | null = null;
    for (let k = 0; k <= parts; k++) {
      const t = k / parts;
      const mid = add(root, dir, l * t);
      mid[1] -= droop * l * t * t;
      const row = [-0.5, 0.5].map((e) => {
        const p = add(mid, side, e * w * (1 - taper * t));
        const s = shade(p);
        return this.vertex(p, s.n, cell, e + 0.5, 1 - t, sway * (0.3 + 0.7 * t), s.light, pivot, flat);
      }) as [number, number];
      if (before) this.index.push(before[0], before[1], row[0], before[1], row[1], row[0]);
      before = row;
    }
    return this;
  }

  /**
   * A bough: a card folded along its middle, its two sides hanging by `fold` (their slope). Boughs lie level, so at eye level a
   * flat one is seen along its edge and is not there; a folded one shows a side from everywhere.
   */
  bough(cell: number, root: V3, dir: V3, face: V3, w: number, l: number, droop: number, fold: number, parts: number, shade: (p: V3) => { n: V3; light: number }, sway: number): this {
    const side = unit(cross(dir, face));
    const half = w / 2 / Math.hypot(1, fold);
    let before: number[] | null = null;
    for (let k = 0; k <= parts; k++) {
      const t = k / parts;
      const mid = add(root, dir, l * t);
      mid[1] -= droop * l * t * t;
      const row = [-1, 0, 1].map((e) => {
        const p = add(add(mid, side, e * half), face, -Math.abs(e) * half * fold);
        const s = shade(p);
        // Each side takes some of its own slope, or the fold would not show in the light.
        return this.vertex(p, unit(add(s.n, side, e * 0.35)), cell, e / 2 + 0.5, 1 - t, sway * (0.3 + 0.7 * t), s.light * (e ? 1 : 0.82), root);
      });
      if (before) for (const c of [0, 1]) this.index.push(before[c], before[c + 1], row[c], before[c + 1], row[c + 1], row[c]);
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
    g.setAttribute('pivot', floats(this.pivot, 3));
    g.setAttribute('facing', floats(this.flat, 3));
    g.setIndex(this.index);
    return g;
  }
}

const { lerp } = MathUtils;

/** A spruce: whorls of hanging boughs, longest at the foot, whose sides droop, so that the tree is as full at eye level as from above. */
function conifer(detail: number): BufferGeometry {
  const rnd = randomFrom(11);
  const b = new Builder().tube([[0, -0.08, 0], [0.004, 0.35, 0], [0.012, 0.96, 0]], [0.026, 0.015, 0.002], detail ? 6 : 3, 0.6);
  const whorls = detail ? 16 : 4;
  // The boughs of a whorl start at different heights, up to the next one, or the tree would be a comb.
  const gap = 0.8 / whorls;
  for (let k = 0; k < whorls; k++) {
    // From afar the leader is all there is to see of the top.
    const f = k / (detail ? whorls - 1 : whorls);
    const y = lerp(0.1, 0.9, Math.pow(f, 0.92));
    const reach = lerp(0.31, 0.055, Math.pow(f, 0.9)) * (0.9 + rnd() * 0.2);
    const each = detail ? (f < 0.6 ? 6 : 5) : f < 0.3 ? 4 : 3;
    const from = rnd() * 6.283;
    for (let s = 0; s < each; s++) {
      const a = from + ((s + (rnd() - 0.5) * 0.5) / each) * Math.PI * 2;
      const l = reach * (0.72 + rnd() * 0.42);
      const lift = lerp(-0.05, 0.75, f * f) + (rnd() - 0.5) * 0.16;
      const dir = unit([Math.cos(a), lift, Math.sin(a)]);
      // Dark by the trunk, light at the tips and on the upper side.
      const shade = (p: V3) => {
        const r = Math.hypot(p[0], p[2]);
        return { n: unit([p[0] * 2.2, 0.24, p[2] * 2.2]), light: 0.16 + 0.72 * Math.min(1, r / (reach + 0.01)) * (0.75 + 0.25 * f) };
      };
      const w = l * (detail ? 0.78 : 1.3);
      const face = unit([-Math.cos(a) * lift, 1, -Math.sin(a) * lift]);
      b.bough(CELL.fir, [Math.cos(a) * 0.006, y + (((s * 2) % each) / each - 0.5) * gap + (rnd() - 0.5) * 0.02, Math.sin(a) * 0.006], dir, face, w, l * 1.1, 0.34 * (1 - f * 0.6), detail ? 0.75 : 0.95, detail ? 2 : 1, shade, 0.3 + f * 0.4);
      // Twigs hang below the lower boughs, so they have body from the side.
      if (detail && f < 0.7) b.card(CELL.fir, [Math.cos(a) * 0.01, y - 0.012, Math.sin(a) * 0.01], dir, [-Math.sin(a), 0, Math.cos(a)], l * 0.5, l, 0.3, 1, shade, 0.3 + f * 0.4);
    }
  }
  // The leader, and a thin core that keeps the tree from falling apart at a distance.
  for (let k = 0; k < 2; k++) {
    const a = k * 1.571 + 0.3;
    const shade = (p: V3) => ({ n: unit([p[0] * 3, 0.3, p[2] * 3]), light: 0.3 + 0.4 * p[1] });
    b.card(CELL.fir, [0.01, detail ? 0.66 : 0.12, 0], [0, 1, 0], [Math.cos(a), 0, Math.sin(a)], detail ? 0.2 : 0.46, detail ? 0.34 : 0.87, 0, 1, shade, 0.6, 0.3);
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
    b.tube([fork, [Math.cos(a) * o.rx * 0.62, o.crownY + o.ry * (rnd() * 0.7 - 0.15), Math.sin(a) * o.rx * 0.62]], [o.trunk * 0.46, o.trunk * 0.12], 4, 0.6);
  }
  // Each clump faces a little its own way, so light breaks up over the crown.
  let tilt: V3 = [0, 0, 0];
  const shade = (p: V3) => {
    const q: V3 = [p[0] / o.rx, (p[1] - o.crownY) / o.ry, p[2] / o.rx];
    const r = Math.hypot(...q);
    return { n: unit([q[0] + tilt[0], q[1] + 0.25 + tilt[1], q[2] + tilt[2]]), light: Math.min(1, Math.max(0.2, 0.32 + 0.5 * r * r + 0.34 * Math.max(-0.8, q[1]))) };
  };
  // Boughs of leaves at the ends of the limbs, in tiers, with gaps between them.
  const lobes: { at: V3; r: number }[] = [{ at: [0.05, 0.5, -0.04], r: 0.46 }];
  for (let k = 0; k < 9; k++) {
    const a = k * 2.399963 + rnd() * 0.7;
    const tier = 1 - k / 8;
    const out = lerp(0.68, 0.36, tier) * (0.8 + rnd() * 0.35);
    lobes.push({ at: [Math.cos(a) * out, lerp(-0.62, 0.5, tier) + (rnd() - 0.5) * 0.2, Math.sin(a) * out], r: 0.26 + rnd() * 0.17 });
  }
  for (let k = 0; k < o.clumps; k++) {
    const lobe = lobes[k % lobes.length];
    // Even spread over the sphere, pulled in at random so the crown has depth.
    const y = 1 - (2 * (Math.floor(k / lobes.length) + rnd())) / Math.ceil(o.clumps / lobes.length);
    const a = k * 2.399963 + rnd() * 0.5;
    const r = lobe.r * (0.7 + 0.3 * Math.sqrt(rnd()));
    const ring = Math.sqrt(1 - y * y);
    const c: V3 = [(lobe.at[0] + Math.cos(a) * ring * r) * o.rx, o.crownY + Math.max(-0.95, lobe.at[1] + y * r) * o.ry, (lobe.at[2] + Math.sin(a) * ring * r) * o.rx];
    const out = unit([Math.cos(a) * ring + (rnd() - 0.5) * 1.1, y + (rnd() - 0.5) * 1.1, Math.sin(a) * ring + (rnd() - 0.5) * 1.1]);
    const spin = unit(cross(out, [rnd() - 0.5, rnd() - 0.5, rnd() - 0.5]));
    tilt = [(rnd() - 0.5) * 0.6, (rnd() - 0.5) * 0.5, (rnd() - 0.5) * 0.6];
    const size = o.size * (0.7 + rnd() * 0.55);
    b.card(o.cell, add(c, spin, -size / 2), spin, out, size, size, 0, 1, shade, 0.5 + 0.3 * rnd(), 0, 0.5);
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
  const fronds = detail ? 22 : 8;
  for (let k = 0; k < fronds; k++) {
    const a = k * 2.399963;
    const lift = lerp(1.3, -0.35, k / fronds) + (rnd() - 0.5) * 0.2;
    const dir = unit([Math.cos(a), lift, Math.sin(a)]);
    const l = 0.36 + rnd() * 0.1;
    const shade = (p: V3) => ({ n: unit([(p[0] - top[0]) * 0.9, 0.5, (p[2] - top[2]) * 0.9]), light: 0.6 + 0.4 * lerp(0.4, 1, (lift + 0.1) / 1.05) });
    b.bough(CELL.frond, top, dir, unit(cross([-Math.sin(a), 0, Math.cos(a)], dir)), detail ? 0.19 : 0.3, l, 0.45 + rnd() * 0.4, 0.55, detail ? 5 : 2, shade, 0.7);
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
      const o = { seed: 5, cell: CELL.leaves, trunk: 0.03, crownY: 0.62, rx: 0.43, ry: 0.38, sides: 7, limbs: 7 };
      return [crowned({ ...o, clumps: 130, size: 0.21 }), crowned({ ...o, clumps: 40, size: 0.31, limbs: 0, sides: 4 })];
    }
    case 'tropical': {
      const o = { seed: 9, cell: CELL.canopy, trunk: 0.026, crownY: 0.76, rx: 0.46, ry: 0.24, sides: 7, limbs: 7 };
      return [crowned({ ...o, clumps: 110, size: 0.25 }), crowned({ ...o, clumps: 30, size: 0.38, limbs: 0, sides: 4 })];
    }
    case 'palm':
      return [palm(1), palm(0)];
    case 'shrub':
      return [clumpOfCards(CELL.twigs, 5, 0.95, 0.9, 0.35, 3), clumpOfCards(CELL.twigs, 3, 1.05, 0.9, 0.2, 3)];
    case 'reed':
      return [clumpOfCards(CELL.grass, 6, 0.62, 1, 0.16, 17), clumpOfCards(CELL.grass, 3, 0.8, 1, 0.1, 17)];
    case 'bush': {
      const o = { seed: 14, cell: CELL.leaves, trunk: 0.02, crownY: 0.36, rx: 0.5, ry: 0.4, sides: 4, limbs: 0 };
      return [crowned({ ...o, clumps: 60, size: 0.34 }), crowned({ ...o, clumps: 14, size: 0.54 })];
    }
  }
}

/** Single cards of grass, each numbered in `sprig`: the shader sows every one on a spot of its own. */
export function grassGeometry(): BufferGeometry {
  const cards = 4;
  const geometry = clumpOfCards(CELL.grass, cards, 1, 1, 0.3, 8);
  const { count } = geometry.attributes.position;
  geometry.setAttribute('sprig', floats(Array.from({ length: count }, (_, v) => Math.floor((v * cards) / count)), 1));
  return geometry;
}
/** Columns to add to a grass uv for the dry tuft. */
export const DRY_GRASS_SHIFT = (CELL.dryGrass - CELL.grass) / 4;
