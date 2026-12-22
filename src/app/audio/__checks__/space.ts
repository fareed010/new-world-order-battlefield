/**
 * `npm run test:relay` (tail): sounds in the 3D world. Placement (nearer = louder, sooner and brighter, on the
 * right side) and the recipes made in code (finite, not clipped, loops that join without a click).
 */
import { BASE_UNITS } from '@/config/units';
import { COUNTRIES } from '@/config/countries';
import { RECIPES, type Recipe } from '../recipes';
import { footfallOf, runningOf } from '../running';
import { doppler, hear, type Ear, type Heard } from '../space';

const failures: string[] = [];
const check = (ok: boolean, what: string) => void (ok || failures.push(what));

// Looking east: north (z -) is on the left, south (z +) on the right.
const ear: Ear = { x: 10, y: 1, z: 10, rightX: 0, rightZ: 1, lookX: 1, lookY: 0, lookZ: 0, near: 1, back: 1 };
const at = (x: number, z: number, e = ear): Heard & { audible: boolean } => {
  const out: Heard = { gain: 0, pan: 0, cutoffHz: 0, delayS: 0 };
  const audible = hear(e, x, 1, z, 5, out);
  return { ...out, audible };
};
const [near, mid, far] = [at(12, 10), at(20, 10), at(45, 10)];
check(near.gain > mid.gain && mid.gain > far.gain, 'nearer is louder');
check(near.cutoffHz > mid.cutoffHz && mid.cutoffHz > far.cutoffHz, 'nearer is brighter');
check(near.delayS < mid.delayS && mid.delayS < far.delayS && far.delayS > 0.5, 'far sounds arrive late');
check(at(10, 15).pan > 0.6 && at(10, 5).pan < -0.6 && Math.abs(mid.pan) < 0.01, 'left and right are the right way round');
check(at(0, 10).cutoffHz < mid.cutoffHz * 0.7 && at(0, 10, { ...ear, back: 0 }).cutoffHz > mid.cutoffHz * 0.99, 'behind is duller, for a rider only');
check(at(10, 10).gain === 1 && Math.abs(at(10, 10.1).pan) < 0.2, 'what is at the ear itself is in the middle');
check(!at(500, 10).audible && at(500, 10).delayS < 2, 'too far to hear');
check(at(40, 10, { ...ear, near: 30 }).gain === 1, 'the general hears the field he looks at');
check(doppler(3) > 1.05 && doppler(-3) < 0.95 && doppler(0) === 1 && doppler(1e9) < 1.3, 'Doppler bends the right way and stays bounded');

let ms = 0;
for (const [id, r] of Object.entries(RECIPES) as [string, Recipe][]) {
  const t0 = performance.now();
  const s = r.make(r.rate);
  ms += performance.now() - t0;
  let peak = 0;
  let step = 0;
  let sum = 0;
  for (let i = 0; i < s.length; i++) {
    peak = Math.max(peak, Math.abs(s[i]));
    if (i > 0) step = Math.max(step, Math.abs(s[i] - s[i - 1]));
    sum += s[i];
  }
  check(s.every(Number.isFinite), `${id}: not a number`);
  check(peak > 0.4 && peak <= 0.9, `${id}: peak ${peak.toFixed(2)}`);
  check(Math.abs(sum / s.length) < 0.08, `${id}: offset ${(sum / s.length).toFixed(3)}`);
  if (r.loop) check(Math.abs(s[0] - s[s.length - 1]) <= step, `${id}: a click where it loops`);
  else check(Math.abs(s[s.length - 1]) < 0.01, `${id}: cut off at the end`);
}

const units = [...Object.values(BASE_UNITS), ...Object.values(COUNTRIES).flatMap((c) => [...c.exclusiveUnits])];
for (const u of units) check(runningOf(u.id, u) !== null || footfallOf(u.id, u) !== null, `${u.id}: moves without a sound`);

if (failures.length) {
  console.error(`space check FAILED:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log(`sound in the world OK (${Object.keys(RECIPES).length} recipes in ${ms.toFixed(0)} ms, ${units.length} unit types)`);
