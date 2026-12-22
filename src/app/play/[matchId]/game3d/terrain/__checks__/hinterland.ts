/** The country beyond the map meets the sea and the battlefield's own ground in slopes, not in walls. */

import assert from 'node:assert/strict';
import { ease } from '../hinterland';

const line = Array.from({ length: 41 }, (_, i) => i * 0.8);
const n = line.length;
const at = (i: number, j: number) => j * n + i;
const heights = new Float32Array(n * n).fill(9);
const firm = new Uint8Array(n * n);
const wet = new Uint8Array(n * n);
for (let j = 0; j < n; j++)
  for (let i = 0; i < n; i++) {
    if (i < 4) [firm[at(i, j)], heights[at(i, j)]] = [1, 2 + Math.sin(j * 0.4)];
    if (i > 30 && j > 20) [wet[at(i, j)], heights[at(i, j)]] = [1, -1.7];
  }
const before = heights.slice();
ease(heights, line, line, firm, wet);

let steepest = 0;
for (let j = 0; j < n; j++)
  for (let i = 0; i < n; i++) {
    const p = at(i, j);
    if (firm[p] || wet[p]) assert.equal(heights[p], before[p], 'the battlefield or the sea was moved');
    else assert(heights[p] > 0, `land under water at ${i},${j}`);
    for (const q of [i + 1 < n ? p + 1 : p, j + 1 < n ? p + n : p]) {
      const rise = Math.abs(Math.max(0, heights[q]) - Math.max(0, heights[p])) / 0.8;
      if (!(firm[p] && firm[q])) steepest = Math.max(steepest, rise);
    }
  }
assert(steepest < 1.2, `a wall of ${steepest.toFixed(2)} tiles per tile beyond the map`);
assert(Math.max(...heights) > 5, 'the hills were flattened altogether');
console.log(`hinterland: ok, steepest slope ${steepest.toFixed(2)}`);
