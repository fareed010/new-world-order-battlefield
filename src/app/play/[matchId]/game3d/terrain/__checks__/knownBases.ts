/**
 * The bases of World Crisis are levelled before the match: its first frame has no ground left to move. Only what both sides know of
 * from the start may be: level ground, or rock cut back, would give anything else away.
 */

import assert from 'node:assert/strict';
import { matchConfigFor, getTheatre, ALL_CHAIRS } from '@/config/theatre';
import { EARTH_MAP_IDS, THEATRE_MAP_IDS } from '@/config/maps/catalog';
import { Simulation } from '@/engine';
import { FogMemory } from '../../../game/fogMemory';
import { basesOf, surveyJob } from '../job';
import { revive, survey } from '../survey';

const sides = ['usa', 'iran'];
const sim = new Simulation(
  matchConfigFor({
    def: getTheatre('gulf'),
    matchId: 'BASES',
    matchSeed: 7,
    tickRateHz: 20,
    inputDelayTicks: 4,
    people: sides.map((c) => ({ id: c, name: c, countryId: c, chairs: ALL_CHAIRS })),
    vacantIds: [['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8'], ['b1', 'b2', 'b3', 'b4', 'b5', 'b6', 'b7', 'b8']],
  }),
);
const { state } = sim;
const place = (x: number, z: number, w: number, d: number) => [x, z, w, d].join();
const bases = basesOf('gulf').map((b) => place(b.x, b.z, b.w, b.d));
// Real pictures need a browser: the same job over made-up relief.
const job = { ...surveyJob('gulf', state), real: false };

async function main(): Promise<void> {
  assert(bases.length > 20, `only ${bases.length} bases`);
  sim.step([]);
  const { field } = revive(job, await survey(job));
  for (const p of state.players) {
    const memory = new FogMemory(p.id);
    memory.update(sim, sim.getVisibility(p.id));
    const known = [...memory.values(), ...state.entities.filter((e) => e.kind === 'structure' && e.ownerId === p.id)].map((e) => ({ x: e.x >> 8, z: e.y >> 8, w: e.tileW, d: e.tileH }));
    const places = new Set(known.map((k) => place(k.x, k.z, k.w, k.d)));
    assert.deepEqual(bases.filter((b) => !places.has(b)), [], `${p.id} does not know of these places, and the ground gives them away`);
    const moved = known.filter((k) => field.level(k.x, k.z, k.w, k.d) !== null);
    assert.equal(moved.length, 0, `the first frame has to level the ground under ${moved.length} of ${known.length} buildings, and everything that stands on it`);
    console.log(`${p.id}: knows ${known.length} buildings, all of them on level ground`);
  }
  const plain = EARTH_MAP_IDS.filter((id) => !(THEATRE_MAP_IDS as readonly string[]).includes(id) && basesOf(id).length > 0);
  assert.deepEqual(plain, [], 'the ground of an ordinary battle is levelled for bases of a theatre');
}

void main().then(
  () => {
    console.log('known bases: ok');
    process.exit(0);
  },
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
