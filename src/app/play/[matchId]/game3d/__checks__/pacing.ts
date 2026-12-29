/** The picture gives way on slow machines, never because of loading, and comes back when it can: `npx tsx` this file. */

import assert from 'node:assert/strict';
import { EFFORTS, Pacer } from '../pacing';
import { shadowTurns } from '../sky/shadow';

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

// 57 frames a second with one late frame in twenty: the rate is good, the stutter is not. One step, and no swinging back.
const beatsOf = (every: number) => () => (++beat % every ? 16.7 : 33.4);
const stutter = new Pacer(48);
let steps = 0;
t = 0;
const every20 = beatsOf(20);
while (t < 240_000) if (stutter.frame((t += stutter.step === 0 ? every20() : 16.7), true)) steps++;
assert.equal(steps, 1, `${steps} changes in four minutes of a stutter that one step cures`);
const incurable = new Pacer(48);
run(incurable, 0, 240, every20);
assert.equal(incurable.step, 1, 'a stutter that no step cures cost more than one');
const rare = new Pacer(48);
run(rare, 0, 240, beatsOf(60));
assert.equal(rare.step, 0, 'one late frame a second lowered the picture');

// A slow processor is spared work before the picture loses a pixel; a slow graphics card gets fewer pixels at once.
const worked = (p: Pacer, seconds: number, gap: number, workMs: number) => {
  for (let at = 0; at < seconds * 1000; at += gap) p.frame(at + 1, true, null, workMs);
};
const processor = new Pacer(48);
worked(processor, 6, 30, 20);
assert.deepEqual(processor.effort, { ...EFFORTS[0], spare: 2 }, 'a slow processor got a blurred picture');
const card = new Pacer(48);
worked(card, 3, 30, 8);
assert.deepEqual(card.effort, EFFORTS[1], 'a slow graphics card got no fewer pixels');
worked(processor, 30, 30, 20);
assert.equal(processor.effort.resolution, EFFORTS[EFFORTS.length - 1].resolution, 'with nothing left to spare, fewer pixels were not tried');
worked(processor, 1200, 16.7, 4);
assert.deepEqual(processor.effort, EFFORTS[0], 'the whole picture did not come back');
// Low spares the processor from the start, and never takes that back.
const low = new Pacer(48, 2);
assert.equal(low.effort.spare, 2);
worked(low, 3, 30, 20);
assert.deepEqual(low.effort, { ...EFFORTS[1], spare: 2 });

// What the processor is spared is felt: at every height more shadows are left out, but a rider's own is never two frames behind.
for (const height of [1, 6, 20]) {
  assert.ok(shadowTurns(height, false, 1) > shadowTurns(height, false, 0), `${height} tiles up: the first step spares no shadows`);
  assert.ok(shadowTurns(height, true, 2) >= shadowTurns(height, true, 0), `${height} tiles up: fewer pixels bring shadows back`);
}
assert.equal(shadowTurns(1, false, 0), 1);
assert.equal(shadowTurns(1, true, 2), 2);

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
