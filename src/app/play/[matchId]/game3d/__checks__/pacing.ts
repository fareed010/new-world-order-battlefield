/** The picture gives way on slow machines, never because of loading, and comes back when it can: `npx tsx` this file. */

import assert from 'node:assert/strict';
import { EFFORTS, Pacer } from '../pacing';

function run(p: Pacer, from: number, seconds: number, gapAt: (t: number) => number, settled = true): number {
  let t = from;
  while (t < from + seconds * 1000) p.frame((t += gapAt(t)), settled);
  return t;
}

// A frame is paid by the pixel: a step that only leaves out extras saves too little, and help comes two windows later.
for (let i = 1; i < EFFORTS.length; i++) {
  assert.ok(EFFORTS[i].resolution < EFFORTS[i - 1].resolution, `step ${i} draws as many pixels as the one before`);
  assert.ok(EFFORTS[i].lighten >= EFFORTS[i - 1].lighten, `step ${i} brings back what an earlier one left out`);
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

// A 60 Hz screen shows a late frame one beat later: 43 frames a second are more prompt frames than late ones.
const beats = new Pacer(48);
let beat = 0;
run(beats, 0, 6, () => (beat++ % 5 < 3 ? 16.7 : 33.4));
assert.ok(beats.step > 0, '43 frames a second passed for 60');
const rareBeats = new Pacer(48);
run(rareBeats, 0, 60, () => (beat++ % 8 ? 16.7 : 33.4));
assert.equal(rareBeats.step, 0, 'one late frame in eight lowered the picture');

// A step up that proves too much is tried again ever more rarely: no flicker between two steps.
const torn = new Pacer(42);
let changes = 0;
t = 0;
while (t < 300_000) if (torn.frame((t += torn.step === 0 ? 30 : 16.7), true)) changes++;
assert.ok(changes >= 3 && changes <= 7, `${changes} changes in five minutes`);
assert.ok(torn.step > 0, 'it stayed where it is slow');

// A short heavy spell (another program, one great battle) leaves no mark on the picture nor on the next match.
const spell = new Pacer(42);
t = run(spell, 0, 20, () => 16.7);
t = run(spell, t, 10, () => 33);
assert.ok(spell.step >= 3, 'ten slow seconds were not met');
run(spell, t, 120, () => 16.7);
assert.equal(spell.step, 0, 'the picture did not come back after a ten second load');
assert.equal(spell.struggled, false, 'one bad spell would start the next match on Low');
assert.equal(slow.struggled, false, 'half a minute is no match to judge by');
run(slow, 40_000, 120, () => 33);
assert.equal(slow.struggled, true, 'a machine that is always too slow should start on Low');

console.log('pacing check passed');
