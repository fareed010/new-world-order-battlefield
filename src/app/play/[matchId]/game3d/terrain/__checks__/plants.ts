/**
 * Conifers and palms keep their boughs at eye level: seen from the side, all the way round, a crown has leaf at every height.
 * Level cards alone vanish there (edge on), and leave a bare pole.
 */

import assert from 'node:assert/strict';
import { MathUtils, Vector3, type BufferGeometry } from 'three';
import { plantGeometry } from '../plantModels';

const BANDS = 8;
const VIEWS = 12;
const SPLIT = 8;

/** Leaf area turned to a level eye, per tile of height, in the thinnest band between `from` and `to`; cards drawn back as in flora.ts. */
function thinnest(g: BufferGeometry, from: number, to: number): number {
  const [position, pivot, facing, leaf] = ['position', 'pivot', 'facing', 'uv'].map((n) => g.attributes[n]);
  const at = (a: typeof position, i: number) => new Vector3().fromBufferAttribute(a, i);
  // Bark is the atlas's third cell of the lower row.
  const wood = (i: number) => leaf.getY(i) > 0.5 && leaf.getX(i) > 0.5 && leaf.getX(i) < 0.75;
  let least = Infinity;
  for (let v = 0; v < VIEWS; v++) {
    const eye = new Vector3(Math.cos((v / VIEWS) * Math.PI * 2), 0, Math.sin((v / VIEWS) * Math.PI * 2));
    const bands = new Float64Array(BANDS);
    for (let t = 0; t < g.index!.count; t += 3) {
      const corners = [0, 1, 2].map((c) => g.index!.getX(t + c));
      if (wood(corners[0])) continue;
      const [a, b, c] = corners.map((i) => {
        const flat = at(facing, i);
        const p = at(position, i);
        return flat.lengthSq() < 0.5 ? p : at(pivot, i).lerp(p, MathUtils.smoothstep(Math.abs(flat.dot(eye)), 0.06, 0.26));
      });
      const area = Math.abs(b.clone().sub(a).cross(c.clone().sub(a)).dot(eye)) / 2;
      // The area goes to the bands it lies in, by points spread evenly over the triangle.
      const share = area / ((SPLIT * (SPLIT + 1)) / 2);
      for (let i = 0; i < SPLIT; i++)
        for (let j = 0; j < SPLIT - i; j++) {
          const [u, w] = [(i + 1 / 3) / SPLIT, (j + 1 / 3) / SPLIT];
          const y = a.y + (b.y - a.y) * u + (c.y - a.y) * w;
          const band = Math.floor(((y - from) / (to - from)) * BANDS);
          if (band >= 0 && band < BANDS) bands[band] += share;
        }
    }
    least = Math.min(least, ...bands);
  }
  return least / ((to - from) / BANDS);
}

for (const [plant, from, to, needed] of [['conifer', 0.05, 0.85, 0.2], ['palm', 0.66, 0.86, 0.2]] as const) {
  plantGeometry(plant).forEach((g, level) => {
    const area = thinnest(g, from, to);
    console.log(`${plant}, ${level ? 'far' : 'near'}: at least ${area.toFixed(2)} tiles of leaf across at every height`);
    assert(area >= needed, `${plant}, ${level ? 'far' : 'near'} model: a height with only ${area.toFixed(3)} of leaf across from the side (needs ${needed}): fold its boughs (Builder.bough), do not lay flat cards`);
  });
}
console.log('plants: ok');
