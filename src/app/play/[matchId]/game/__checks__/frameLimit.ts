/** Phones draw no more than they need, evenly, on every kind of screen: `npx tsx` this file. */

import assert from 'node:assert/strict';
import { Pacer } from '../../game3d/pacing';
import { ACTIVE_FPS, FrameLimit, LINGER_MS, REST_FPS, frameRate } from '../frameLimit';

assert.equal(frameRate(false, false, Infinity), null, 'a computer is never held back');
assert.equal(frameRate(true, true, Infinity), ACTIVE_FPS, 'riding is smooth');
assert.equal(frameRate(true, false, LINGER_MS - 1), ACTIVE_FPS, 'the map glides out smoothly');
assert.equal(frameRate(true, false, Infinity), REST_FPS);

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

// Drawing less on purpose is not a slow phone, nor proof of a quick one.
const run = (p: Pacer, from: number, seconds: number, gap: number, cap: number | null) => {
  let t = from;
  while (t < from + seconds * 1000) p.frame((t += gap), true, cap);
  return t;
};
const calm = new Pacer(42);
run(calm, 0, 60, 1000 / 30, REST_FPS);
assert.equal(calm.step, 0, 'the held back picture was taken for a slow one');
const weak = new Pacer(42);
let t = run(weak, 0, 5, 50, REST_FPS);
assert.ok(weak.step >= 1, 'a phone that cannot even draw 30 was not helped');
const { step } = weak;
t = run(weak, t, 60, 1000 / 30, REST_FPS);
assert.equal(weak.step, step, 'resting raised the picture');
run(weak, t, 60, 1000 / 60, ACTIVE_FPS);
assert.equal(weak.step, 0, 'a quick phone did not get its picture back');

console.log('frame limit check passed');
