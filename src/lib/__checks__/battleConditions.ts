/** Every weather and hour a player may wish for on a map is what the match opens with. Run: tsx src/lib/__checks__/battleConditions.ts */
import assert from 'node:assert/strict';
import { spell } from '@/app/play/[matchId]/game3d/sky/weather';
import { MAP_CATALOG } from '@/config/maps/catalog';
import { DAY_TIMES } from '@/config/conditions';
import { seedFor, timeOf, weathersOn } from '../battleConditions';
import { parseSkirmishQuery, skirmishSetupQuery } from '../skirmish';

let state = 7;
const roll = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0);

let wishes = 0;
for (const { id } of MAP_CATALOG) {
  for (const weather of weathersOn(id)) {
    for (const time of [undefined, ...DAY_TIMES]) {
      const seed = seedFor(id, { weather, time }, roll);
      assert.equal(spell(id, seed, 0), weather, `${id}: ${weather} by ${time ?? 'any hour'}`);
      if (time) assert.equal(timeOf(seed), time, `${id}: ${weather} by ${time}`);
      wishes++;
    }
  }
}
assert.ok(!weathersOn('bra').includes('snow') && weathersOn('gbr').includes('snow'), 'each map offers its own climate');
assert.equal(timeOf(seedFor('bra', { weather: 'snow', time: 'night' }, roll)), 'night', 'weather a climate has not is dropped, the hour kept');

const setup = { countryId: 'iran' as const, mapId: 'irn', opponents: [{ countryId: 'usa' as const, difficulty: 'easy' as const }] };
const read = (q: string) => parseSkirmishQuery((k) => new URLSearchParams(q).get(k));
const wished = read(skirmishSetupQuery({ ...setup, mapEvents: false, drones: false, weather: 'dust', time: 'night' }));
assert.deepEqual([wished.mapEvents, wished.drones, wished.weather, wished.time], [false, false, 'dust', 'night'], 'a link carries the conditions');
assert.ok(!/events|drones|weather|time/.test(skirmishSetupQuery(setup)), 'a plain setup has a plain link');
assert.deepEqual([read('weather=frogs&time=noon').weather, read('weather=frogs&time=noon').time], [undefined, undefined], 'junk is ignored');

console.log(`battle conditions: ${wishes} wishes granted`);
