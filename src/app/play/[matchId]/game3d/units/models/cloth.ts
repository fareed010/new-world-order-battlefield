/** What bodies and their gear are shaped with. */

import type { Vector3 } from 'three';
import type { Kit, P3 } from '../kit';

export type Weights = (p: Vector3) => readonly [number, number, number, number];
export const rigid = (b: number): Weights => () => [b, 0, 0, 0];
/** Bone `a` above height y, `b` below it, blended over 2w. */
export const joint = (a: number, b: number, y: number, w: number): Weights => (p) => [a, b, Math.min(1, Math.max(0, (y + w - p.y) / (2 * w))), 0];
/** A chain down a limb: three bones with two joints. */
export const chain = (a: number, b: number, y1: number, w1: number, c: number, y2: number, w2: number): Weights => (p) => (p.y > (y1 + y2) / 2 ? joint(a, b, y1, w1)(p) : joint(b, c, y2, w2)(p));

export const oval = (k: Kit, x: number, y: number, z: number, rx: number, rz: number, n: number, wrinkle = 0): P3[] =>
  Array.from({ length: k.lod === 0 ? n : k.lod === 1 ? 7 : 4 }, (_, i, ): P3 => {
    const a = (i / (k.lod === 0 ? n : k.lod === 1 ? 7 : 4)) * Math.PI * 2;
    const w = 1 + wrinkle * Math.sin(a * 3 + y * 90) * (k.lod === 0 ? 1 : 0);
    return [x + Math.sin(a) * rx * w, y, z + Math.cos(a) * rz * w];
  });

/**
 * A curved sheet round an upright axis at (x, z): radii `rx` ahead and `rz` to the side at its foot, times `top` at its
 * head, between two angles in degrees (0 = ahead, 90 = right). Lenses, plates, pads and patches that hug what they sit on.
 */
export function wrap(k: Kit, x: number, z: number, y0: number, y1: number, rx: number, rz: number, from: number, to: number, thick: number, top = 1): void {
  const n = Math.max(2, Math.ceil((to - from) / (k.lod === 0 ? 16 : 45)));
  k.loft(Array.from({ length: n + 1 }, (_, i): P3[] => {
    const a = ((from + ((to - from) * i) / n) * Math.PI) / 180;
    const at = (out: number, y: number, s: number): P3 => [x + Math.cos(a) * (rx * s + out), y, z + Math.sin(a) * (rz * s + out)];
    const rim = k.lod === 0 ? Math.min(0.012, (y1 - y0) * 0.2) : 0;
    return k.lod === 0 ? [at(0, y1, top), at(thick, y1 - rim, top), at(thick, y0 + rim, 1), at(0, y0, 1)] : [at(thick, y1, top), at(thick, y0, 1), at(0, (y0 + y1) / 2, (1 + top) / 2 - 0.05)];
  }), { smooth: true });
}

