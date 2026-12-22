/** Weather and start hour, run by test:relay: the same for every player, smooth, varied, and never in the way of an enemy. */

import assert from 'node:assert/strict';
import { BASE_UNITS } from '@/config/units';
import { Color } from 'three';
import { luminance, meter, unseenGain } from '../grade';
import './farLand';
import './order';
import { WEATHERS, hazeOf, settled, spell, startHour, weatherAt, type Weather } from '../weather';

const blank = (): Weather => ({ cloud: 0, rain: 0, snow: 0, dust: 0, wet: 0, lying: 0 });
const MAPS = ['aus', 'jpn', 'deu', 'usa', 'gbr', 'bra', 'rus', 'chn', 'irn', 'world', 'random'];

const starts = new Set<number>();
let night = 0;
for (let seed = 0; seed < 2000; seed++) {
  const h = startHour(seed);
  starts.add(h);
  if (h > 19 || h < 5) night++;
}
assert(starts.size >= 8 && night > 200 && night < 700, `start hours vary, some at night (${starts.size} hours, ${night} of 2000 at night)`);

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

// An enemy at the far end of the best sight on the field keeps nearly all of its contrast in any weather.
const sight = Math.max(...Object.values(BASE_UNITS).map((u) => u.sightTiles));
for (const kind of WEATHERS) {
  const lost = 1 - Math.exp(-((hazeOf(settled(kind, blank())) * sight) ** 2));
  assert(lost < 0.08, `${kind} hides ${(lost * 100).toFixed(1)}% of an enemy ${sight} tiles away`);
}
console.log(`weather check passed (${MAPS.length} maps, sight ${sight} tiles)`);

// The grade: a white sheet in the open as measured in the running sky, [light, daylight, how closed the sky is].
const HOURS = { noon: [1.5, 1, 0], morning: [0.6, 1, 0], sunset: [0.43, 0.6, 0], twilight: [0.055, 0.15, 0], night: [0.41, 0, 0], wetNoon: [0.65, 1, 1], wetNight: [0.5, 0, 1] } as const;
const shown = (hour: keyof typeof HOURS, above: number) => {
  const [light, daylight, shut] = HOURS[hour];
  const { exposure, sky } = meter(new Color(light, light, light), daylight, shut, above, 0, { exposure: 1, sky: 1 });
  assert(exposure < 5, `${hour}: fires and lamps would blind (exposure ${exposure.toFixed(1)})`);
  return light * sky * exposure;
};
for (const night of ['night', 'wetNight'] as const) {
  for (const day of ['noon', 'morning', 'sunset', 'wetNoon'] as const) assert(shown(night, 1) < 0.85 * shown(day, 1), `from above ${night} is as bright as ${day}`);
}
const all = (Object.keys(HOURS) as (keyof typeof HOURS)[]).map((h) => shown(h, 1));
assert(Math.max(...all) < 2.6 * Math.min(...all), `from above no hour is a black hole or a glare (${all.map((v) => v.toFixed(2)).join(', ')})`);
assert.equal(shown('noon', 0), 1.5 * 0.95, 'at eye level daylight is left as it falls');
assert(shown('twilight', 0) > 0.18, 'twilight at eye level is dark but not black');
const gain = (light: number, daylight: number) => luminance(unseenGain(new Color(light, light, light), daylight, new Color()));
assert(gain(1.5, 1) > gain(0.65, 1) && gain(0.65, 1) > gain(0.4, 0.85), 'unexplored country follows the light of the hour and the weather');
