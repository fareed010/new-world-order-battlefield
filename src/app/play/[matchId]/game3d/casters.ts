/**
 * How many of a batch's instances a shadow map needs. A batch is one mesh, so left alone it is drawn into every one of
 * the sun's maps, though each map covers only a part of the view.
 */

import type { BufferGeometry, Camera, Matrix4 } from 'three';

/** Models turn and unfold parts beyond the shape they are stored in. */
const UNFOLDED = 1.5;

/** Tiles a shadow map spans above which the fittings and rounded edges of a finer model are lost between its texels. */
const WIDE = 32;
export const isWide = (sun: Camera): boolean => 2 / sun.projectionMatrix.elements[0] > WIDE;

/** The farthest any corner gets from the model's origin. */
export function reachOf(g: BufferGeometry): number {
  const p = g.getAttribute('position');
  let far = 0;
  for (let i = 0; i < p.count; i++) far = Math.max(far, Math.hypot(p.getX(i), p.getY(i), p.getZ(i)));
  return far * UNFOLDED;
}

/** Whether anything within `r` tiles of a place can throw a shadow into the map seen by `sun`. */
function falls(sun: Camera, x: number, y: number, z: number, r: number): boolean {
  const v = (sun.matrixWorldInverse as Matrix4).elements;
  const p = (sun.projectionMatrix as Matrix4).elements;
  const across = p[0] * (v[0] * x + v[4] * y + v[8] * z + v[12]) + p[12];
  const along = p[5] * (v[1] * x + v[5] * y + v[9] * z + v[13]) + p[13];
  return Math.abs(across) <= 1 + p[0] * r && Math.abs(along) <= 1 + p[5] * r;
}

/** castersIn for copies kept as x, y, z and size; `reach` = of the model at size 1. */
export function copiesIn(sun: Camera, places: ArrayLike<number>, count: number, reach: number): number {
  for (let i = count - 1; i >= 0; i--) {
    const o = i * 4;
    if (falls(sun, places[o], places[o + 1], places[o + 2], reach * places[o + 3])) return i + 1;
  }
  return 0;
}

/** The first `count` instances up to the last that can throw a shadow into the map seen by `sun`; 0 when none can. */
export function castersIn(sun: Camera, matrices: ArrayLike<number>, count: number, reach: (i: number) => number): number {
  for (let i = count - 1; i >= 0; i--) {
    const o = i * 16;
    const scale = Math.max(Math.hypot(matrices[o], matrices[o + 1], matrices[o + 2]), Math.hypot(matrices[o + 4], matrices[o + 5], matrices[o + 6]), Math.hypot(matrices[o + 8], matrices[o + 9], matrices[o + 10]));
    if (falls(sun, matrices[o + 12], matrices[o + 13], matrices[o + 14], reach(i) * scale)) return i + 1;
  }
  return 0;
}
