/** Weather and start hour, run by test:relay: the same for every player, smooth, varied, and never in the way of an enemy. */

import assert from 'node:assert/strict';
import { BASE_UNITS } from '@/config/units';
import { Color } from 'three';
import { luminance, meter, unseenGain } from '../grade';
import './farLand';
import './order';
import { hourAt } from '../sun';
import { WEATHERS } from '@/config/conditions';
import { STORM, hazeOf, settled, spell, startHour, wallOf, weatherAt, type Weather } from '../weather';

const blank = (): Weather => ({ cloud: 0, rain: 0, snow: 0, dust: 0, wet: 0, lying: 0 });
const MAPS = ['aus', 'jpn', 'deu', 'usa', 'gbr', 'bra', 'rus', 'chn', 'irn', 'gulf', 'world', 'random'];

const starts = new Set<number>();
let night = 0;
for (let seed = 0; seed < 2000; seed++) {
  const h = startHour(seed);
  starts.add(h);
  if (h > 19 || h < 5) night++;
}
assert(starts.size >= 8 && night > 200 && night < 700, `start hours vary, some at night (${starts.size} hours, ${night} of 2000 at night)`);

// A battle by night, by day or at sunset stays one, however long it lasts, and its clock never jumps.
const part = (h: number) => (h >= 19 || h < 5 ? 'night' : h >= 17 ? 'evening' : 'day');
for (const start of starts) {
  let was = start;
  for (let s = 0; s <= 3 * 3600; s += 5) {
    const h = hourAt(s, start);
    assert.equal(part(h), part(start), `a match from ${start}:00 has ${h.toFixed(1)}:00 after ${s} s`);
    const step = (h - was + 24) % 24;
    assert(step < 0.05, `from ${start}:00 the clock jumps by ${step.toFixed(2)} hours at ${s} s`);
    was = h;
  }
}

for (const map of MAPS) {
  const seen = new Set<string>();
  for (let seed = 1; seed <= 400; seed++) seen.add(spell(map, seed * 7919, 0));
  assert(seen.has('clear') && seen.size >= 3, `${map} has only ${[...seen].join(', ')}`);
  if (map === 'bra' || map === 'world' || map === 'aus') assert(!seen.has('snow'), `snow on ${map}`);
  if (map === 'gbr' || map === 'jpn' || map === 'deu') assert(!seen.has('dust'), `dust on ${map}`);
  for (const seed of [1, 77, 0xffffffff]) {
    let was = weatherAt(map, seed, 0, blank());
    for (let s = 0.5; s < 1900; s += 0.5) {
      const now = weatherAt(map, seed, s, blank());
      for (const k of Object.keys(now) as (keyof Weather)[]) {
        assert(now[k] >= 0 && now[k] <= 1, `${map} ${seed} ${s}: ${k} = ${now[k]}`);
        assert(Math.abs(now[k] - was[k]) < 0.03, `${map} ${seed} ${s}: ${k} jumps`);
      }
      was = now;
    }
    assert.deepEqual(weatherAt(map, seed, 733, blank()), weatherAt(map, seed, 733, blank()), 'the same tick gives the same weather');
  }
}

// In a World Crisis a dust storm passes: it is over in a minute and a half, and it does come.
let storms = 0;
let longest = 0;
for (let seed = 1; seed <= 60; seed++) {
  let since = -1;
  for (let s = 0; s <= 1900; s++) {
    const dusty = weatherAt('gulf', seed * 7919, s, blank()).dust > 0.02;
    if (dusty && since < 0) {
      since = s;
      storms++;
    }
    if (!dusty) since = -1;
    else longest = Math.max(longest, s - since);
  }
}
assert(storms >= 20 && longest >= 60 && longest <= 90, `${storms} storms in 60 wars, the longest ${longest} s`);

// An enemy at the far end of the best sight on the field keeps nearly all of its contrast in any weather.
const sight = Math.max(...Object.values(BASE_UNITS).map((u) => u.sightTiles));
for (const kind of WEATHERS) {
  const w = settled(kind, blank());
  const lost = 1 - Math.exp(-((hazeOf(w) * sight) ** 2)) * (1 - w.dust * wallOf(sight));
  assert(lost < 0.08, `${kind} hides ${(lost * 100).toFixed(1)}% of an enemy ${sight} tiles away`);
}
assert(wallOf(STORM.wall * 1.5) > 0.98, 'a dust storm closes the view');
console.log(`weather check passed (${storms} storms in 60 wars, the longest ${longest} s; ${MAPS.length} maps, sight ${sight} tiles)`);

// The grade: a white sheet in the open as measured in the running sky, [light, daylight, how closed the sky is].
const HOURS = { noon: [1.65, 1, 0], morning: [0.66, 1, 0], sunset: [0.47, 0.6, 0], twilight: [0.055, 0.15, 0], night: [0.3, 0, 0], wetNoon: [0.65, 1, 1], wetNight: [0.27, 0, 1] } as const;
const shown = (hour: keyof typeof HOURS, above: number) => {
  const [light, daylight, shut] = HOURS[hour];
  const { exposure, sky } = meter(new Color(light, light, light), daylight, shut, above, 0, { exposure: 1, sky: 1 });
  assert(exposure < 5, `${hour}: fires and lamps would blind (exposure ${exposure.toFixed(1)})`);
  return light * sky * exposure;
};
const DARK = ['twilight', 'night', 'wetNight'] as const;
const LIGHT = ['noon', 'morning', 'sunset', 'wetNoon'] as const;
// From above, night is at a glance not day, and still no black hole: a third to a half of the light of any day.
for (const dark of DARK) {
  for (const day of LIGHT) {
    const share = shown(dark, 1) / shown(day, 1);
    assert(share < 0.5, `from above ${dark} looks like a dull ${day} (${share.toFixed(2)} of its light)`);
    assert(share > 0.33, `from above ${dark} is a black hole next to ${day} (${share.toFixed(2)} of its light)`);
  }
}
const lights = LIGHT.map((h) => shown(h, 1));
assert(Math.max(...lights) < 1.5 * Math.min(...lights), `from above no hour of the day glares or is gloomy (${lights.map((v) => v.toFixed(2)).join(', ')})`);
assert.equal(shown('noon', 0), 1.65 * 1.06, 'at eye level daylight is left as it falls');
assert(shown('twilight', 0) > 0.18, 'twilight at eye level is dark but not black');
const gain = (light: number, daylight: number) => luminance(unseenGain(new Color(light, light, light), daylight, new Color()));
assert(gain(1.5, 1) > gain(0.65, 1) && gain(0.65, 1) > gain(0.4, 0.85), 'unexplored country follows the light of the hour and the weather');
