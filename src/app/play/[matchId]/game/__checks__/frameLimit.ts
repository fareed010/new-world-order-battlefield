/** Phones draw no more than they need, evenly, on every kind of screen: `npx tsx` this file. */

import assert from 'node:assert/strict';
import { Pacer } from '../../game3d/pacing';
import { ACTIVE_FPS, FrameLimit, LINGER_MS, REST_FPS, STILL_FPS, WAVING_FPS, frameRate } from '../frameLimit';

const scene = { phone: false, moving: false, riding: false, still: null, sinceInputMs: Infinity } as const;
assert.equal(frameRate(scene), null, 'a computer is never held back in a running battle');
assert.equal(frameRate({ ...scene, phone: true, riding: true }), ACTIVE_FPS, 'riding is smooth');
assert.equal(frameRate({ ...scene, phone: true, moving: true }), ACTIVE_FPS, 'a finger on the map moves it smoothly');
assert.equal(frameRate({ ...scene, phone: true, sinceInputMs: LINGER_MS - 1 }), ACTIVE_FPS, 'the map glides out smoothly');
assert.equal(frameRate({ ...scene, phone: true }), REST_FPS);
for (const phone of [false, true]) {
  // A battle that stands still, also from the seat of a unit: under a quarter of the pictures, until somebody touches anything.
  const paused = { ...scene, phone, riding: true, still: 'paused' } as const;
  assert.equal(frameRate(paused), STILL_FPS, 'a paused battle is drawn at full pace');
  assert.ok(STILL_FPS < 60 / 4);
  assert.equal(frameRate({ ...paused, still: 'waving' }), WAVING_FPS, 'the flag behind the results does not wave smoothly');
  for (const awake of [{ moving: true }, { sinceInputMs: 0 }]) assert.equal(frameRate({ ...paused, ...awake }), phone ? ACTIVE_FPS : null, 'a paused battle does not answer smoothly');
}

/** The times drawn in `seconds` on a screen of `hz`, whose refreshes come up to a millisecond off. */
function drawn(limit: FrameLimit, hz: number, fps: number | null, seconds = 10, from = 0): number[] {
  const times: number[] = [];
  for (let i = 0; i < hz * seconds; i++) {
    const at = from + (i * 1000) / hz + Math.sin(i * 7.3) * 0.9;
    if (limit.due(at, fps)) times.push(at);
  }
  return times;
}
for (const [hz, fps, want] of [[60, 60, 60], [120, 60, 60], [90, 60, 60], [144, 60, 60], [50, 60, 50], [60, 30, 30], [120, 30, 30], [90, 30, 30], [20, 30, 20]] as const) {
  const times = drawn(new FrameLimit(), hz, fps);
  assert.ok(Math.abs(times.length / 10 - want) <= want * 0.04, `${hz} Hz at ${fps}: ${times.length / 10} pictures a second`);
  const widest = Math.max(...times.slice(1).map((t, i) => t - times[i]));
  assert.ok(widest <= 1000 / Math.min(fps, hz) + 1000 / hz + 2, `${hz} Hz at ${fps}: a gap of ${widest.toFixed(1)} ms`);
}

// A touch after a rest, and a minute in another app, are answered at the next refresh.
const limit = new FrameLimit();
const rest = drawn(limit, 60, REST_FPS, 2);
assert.ok(drawn(limit, 60, ACTIVE_FPS, 1, 2000)[0] - rest[rest.length - 1] < 35);
assert.ok(limit.due(63_000, REST_FPS));
// A key in a paused battle: the very next refresh is drawn.
const pause = new FrameLimit();
const last = drawn(pause, 60, STILL_FPS, 2).at(-1)!;
for (const fps of [ACTIVE_FPS, null]) assert.ok(pause.due(last + 1000 / 60, fps), 'a key in a paused battle waits for the slow beat');

// Drawing less on purpose is not a slow phone, nor proof of a quick one.
const run = (p: Pacer, from: number, seconds: number, gap: number, cap: number | null) => {
  let t = from;
  while (t < from + seconds * 1000) p.frame((t += gap), true, cap);
  return t;
};
const calm = new Pacer(42);
run(calm, 0, 60, 1000 / 30, REST_FPS);
assert.equal(calm.step, 0, 'the held back picture was taken for a slow one');
const pausing = new Pacer(42);
for (let at = 0, i = 0; i < 40; i++) at = run(pausing, run(pausing, at, 6, 1000 / STILL_FPS, STILL_FPS), 3, 1000 / 60, null);
assert.equal(pausing.step, 0, 'a pause was taken for a slow computer');
const weak = new Pacer(42);
let t = run(weak, 0, 5, 50, REST_FPS);
assert.ok(weak.step >= 1, 'a phone that cannot even draw 30 was not helped');
const { step } = weak;
t = run(weak, t, 60, 1000 / 30, REST_FPS);
assert.equal(weak.step, step, 'resting raised the picture');
run(weak, t, 60, 1000 / 60, ACTIVE_FPS);
assert.equal(weak.step, 0, 'a quick phone did not get its picture back');

console.log('frame limit check passed');
