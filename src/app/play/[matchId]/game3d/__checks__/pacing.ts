/** The picture gives way on slow machines, never because of loading, and comes back once: `npx tsx` this file. */

import assert from 'node:assert/strict';
import { EFFORTS, Pacer } from '../pacing';

function run(p: Pacer, from: number, seconds: number, gapAt: (t: number) => number, settled = true): number {
  let t = from;
  while (t < from + seconds * 1000) p.frame((t += gapAt(t)), settled);
  return t;
}

// A quick machine whose first seconds are full of loading stalls keeps the whole picture.
const loading = new Pacer(42);
let t = run(loading, 0, 4, (at) => (Math.floor(at / 80) % 2 ? 90 : 30), false);
t = run(loading, t, 6, (at) => (at % 700 < 40 ? 140 : 16.7));
t = run(loading, t, 1.2, () => 40);
run(loading, t, 20, () => 16.7);
assert.equal(loading.step, 0, 'loading stalls lowered the picture');

// A slow one gives way within seconds, one step at a time, down to the last.
const slow = new Pacer(42);
t = run(slow, 0, 3, () => 33);
assert.equal(slow.step, 1, 'a slow machine was not helped within three seconds');
run(slow, t, 30, () => 33);
assert.equal(slow.step, EFFORTS.length - 1);

// Quick again after a fight: back up after about ten seconds, but no endless flicker between two steps.
const torn = new Pacer(42);
let changes = 0;
t = 0;
while (t < 300_000) if (torn.frame((t += torn.step === 0 ? 30 : 16.7), true)) changes++;
assert.ok(changes >= 3 && changes <= 5, `${changes} changes in five minutes`);
assert.ok(torn.step > 0, 'it stayed where it is slow');

console.log('pacing check passed');
