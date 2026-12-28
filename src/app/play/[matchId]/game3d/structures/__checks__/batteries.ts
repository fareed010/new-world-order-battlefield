/**
 * A nation whose own weapons are switched on has a missile battery and a launch site of its own (modelsBattery.ts, silo.ts); with
 * them switched off everything stands as it always did. The five batteries are told apart from above by their shape alone, every
 * tube of one has its own mouth, and the shots of one battery leave from one tube after another.
 */

import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import './headless';
import { NEW_MATCH_RULES, PLAYABLE_COUNTRY_IDS, getCountryTechTree, type PlayableCountryId } from '@/config/countries';
import { ARSENALS } from '@/config/arsenal';
import { BASE_STRUCTURES } from '@/config/structures';
import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import { BATTERIES, CALLS, fallsOf } from '@/app/arsenal/calls';
import type { ModuleContext } from '../../contract';
import { Kit } from '../kit';
import { modelOf } from '../models';
import { BATTERY_MODELS, BATTERY_NATIONS, ownModel, type BatteryNation } from '../modelsBattery';
import { THEATRE_ARMS } from '@/config/theatre/arms';
import { theatreTechTree } from '@/config/theatre/forces';
import { MECHANISMS, OWN_MECHANISMS, mechanismOf } from '../silo';

/** Tubes or rails of the real launcher. */
const TUBES = { usa: 4, china: 4, united_kingdom: 8, russia: 4, iran: 3 } as const satisfies Record<BatteryNation, number>;
/** Cells of a height map over the plot, two roofs within STEP of each other look like one, and the most two batteries may share. */
const CELLS = 64;
const STEP = 0.07;
const MOST = 0.55;
/** Bare ground: the slab. */
const GROUND = 0.07;
/** New model data for the five and their sites, in megabytes (docs/loops/263-native-weapons-and-fpv.md, section 4). */
const MOST_MB = 7;

const kitOf = (build: (k: Kit) => void, level: 0 | 1 | 2 | 3 = 0) => {
  const k = new Kit(level);
  build(k);
  return k;
};

assert.deepEqual([...BATTERY_NATIONS].sort(), Object.keys(BATTERIES).sort(), 'a nation has the sound of its own battery but not its shape, or the other way round');
assert.deepEqual([...BATTERY_NATIONS].sort(), Object.keys(ARSENALS).sort(), 'a nation with its own weapons has the battery of everybody');

// Shape: what stands on the plot, seen from straight above, without the cabin and store that all have.
const seen = BATTERY_NATIONS.map((nation) => ({ nation, map: kitOf(BATTERY_MODELS[nation].build, 1).heightMap(2, 2, CELLS) }));
seen.push({ nation: 'everybody' as BatteryNation, map: kitOf(modelOf('missile_emplacement').build, 1).heightMap(2, 2, CELLS) });
let nearest = { share: 0, pair: '' };
for (let a = 1; a < seen.length; a++)
  for (let b = 0; b < a; b++) {
    let [both, either] = [0, 0];
    seen[a].map.forEach((v, i) => {
      const w = seen[b].map[i];
      if (v < GROUND && w < GROUND) return;
      either++;
      if (Math.abs(v - w) < STEP) both++;
    });
    const share = both / either;
    const pair = `${seen[b].nation} and ${seen[a].nation}`;
    if (process.env.VERBOSE) console.log(`batteries: ${pair} share ${(share * 100).toFixed(0)}%`);
    assert.ok(share <= MOST, `seen from above, the batteries of ${pair} have ${(share * 100).toFixed(0)}% of their shape in common (most ${MOST * 100}%): change the shape of one, not its colour`);
    if (share > nearest.share) nearest = { share, pair };
  }

for (const nation of BATTERY_NATIONS) {
  const k = kitOf(BATTERY_MODELS[nation].build);
  const { position } = k.core;
  assert.equal(new Set(k.muzzles.map((m) => m.toArray().map((v) => v.toFixed(2)).join(' '))).size, TUBES[nation], `${nation}: not a muzzle for each of its ${TUBES[nation]} tubes`);
  for (const m of k.muzzles) {
    let gap = Infinity;
    for (let i = 0; i < position.length; i += 3) gap = Math.min(gap, Math.hypot(position[i] - m.x, position[i + 1] - m.y, position[i + 2] - m.z));
    assert.ok(gap < 0.15, `${nation}: a missile leaves ${gap.toFixed(2)} tiles away from its tube`);
  }
  assert.equal(!!BATTERY_MODELS[nation].aim.still, 'climb' in BATTERIES[nation]!.shot, `${nation}: missiles that are thrown up leave tubes that stand upright, the others tubes that aim`);
}

// The site: as many leave as fall, and what does not leave from here is not seen to.
for (const id of Object.keys(OWN_MECHANISMS)) assert.notEqual(mechanismOf(id, true), mechanismOf(id), `${id}: the own site is that of everybody`);
for (const id of Object.keys(MECHANISMS)) assert.equal(mechanismOf(id), MECHANISMS[id as keyof typeof MECHANISMS], `${id}: with the own weapons off, the site has changed`);
const NATIVE = { ...NEW_MATCH_RULES, nativeArms: true };
for (const nation of BATTERY_NATIONS) {
  const { id } = getCountryTechTree(nation, null, NATIVE).superweapon;
  const look = CALLS[nation]?.[id]?.look;
  const { drill, shots, fires } = mechanismOf(id, true);
  assert.ok(look, `${nation}: nothing comes down for ${id}`);
  const flies = shots.length && !['flares', 'canisters'].includes(drill) ? shots.length : 0;
  if (look.kind === 'missiles') {
    assert.equal(flies, look.blows.count, `${nation}: ${flies} leave the site and ${look.blows.count} fall`);
    assert.equal(new Set(shots.map((s) => s.at)).size, new Set(fallsOf(look.blows)).size, `${nation}: they leave in another rhythm than they fall`);
  } else if (look.kind === 'wave') assert.ok(flies > 1 && fires > 10, `${nation}: a wave of drones needs drones that leave for as long as it lasts`);
  else assert.equal(flies, 0, `${nation}: rockets leave the site, but aircraft come`);
}

interface Inside {
  frame: object;
  frameNo: number;
  track(e: object, frame: object): { type: string; look: { yaw: number }; live: boolean; drawn: number };
  houseOf(b: object): object;
  houses: Record<string, object>;
  muzzle(id: number, out: Vector3): boolean;
}

/** The module as a match makes it, with every nation in it. */
async function built(rules: typeof NEW_MATCH_RULES, crisisTree: (id: PlayableCountryId) => ReturnType<typeof theatreTechTree> | null = () => null) {
  const { create } = await import('../index');
  const players = PLAYABLE_COUNTRY_IDS.map((id) => ({ id, countryId: id, techTree: crisisTree(id) ?? getCountryTechTree(id, null, rules) }));
  const ctx = { quality: 'high', width: 32, height: 32, env: {}, terrain: { heightAt: () => 0, waterLevel: -9 }, modules: {}, state: { players } } as unknown as ModuleContext;
  const structures = (await create(ctx)) as unknown as Inside;
  const entity = (n: number, ownerId: string, typeId: string) => ({ id: n, typeId, ownerId, x: 0, y: 0, tileW: 2, tileH: 2, complete: true, lastFireTick: 0 }) as Entity & { lastFireTick: number };
  let shown = entity(0, '', '');
  const frame = {
    colorOf: () => '#ffffff',
    sim: { findPlayer: (id: string) => players.find((p) => p.id === id), getEntity: () => shown, getStructureDef: () => BASE_STRUCTURES.missile_emplacement },
  };
  structures.frame = frame;
  /** With `theatre` it stands on the tile 9, 9. */
  const stand = (n: number, nation: PlayableCountryId, typeId: string, theatre: object | null = null) => structures.track((shown = { ...entity(n, nation, typeId), ...(theatre && { x: 9 * SUBTILES_PER_TILE, y: 9 * SUBTILES_PER_TILE }) }), { ...frame, theatre });
  const shotsOf = (n: number, count: number): string[] =>
    Array.from({ length: count }, (_, i) => {
      shown.lastFireTick = 1000 + i * BASE_STRUCTURES.missile_emplacement.weapon!.cooldownTicks;
      const at = new Vector3();
      assert.ok(structures.muzzle(n, at), 'a battery in sight has no muzzle');
      return at.toArray().map((v) => v.toFixed(3)).join(' ');
    });
  return { structures, stand, shotsOf };
}

async function main() {
  const { structures, stand, shotsOf } = await built(NATIVE);
  const own = new Set<object>();
  PLAYABLE_COUNTRY_IDS.forEach((nation, i) => {
    const battery = stand(i * 2 + 1, nation, 'missile_emplacement');
    Object.assign(battery, { live: true });
    const tubes = nation in TUBES ? TUBES[nation as BatteryNation] : 4;
    assert.equal(new Set(shotsOf(i * 2 + 1, tubes)).size, tubes, `${nation}: ${tubes} shots in a row do not leave ${tubes} tubes`);
    const site = stand(i * 2 + 2, nation, 'superweapon_site');
    const has = nation in TUBES;
    assert.equal(structures.houseOf(battery) !== structures.houses.missile_emplacement, has, `${nation}: ${has ? 'its battery is that of everybody' : 'has a battery it does not own'}`);
    assert.equal(structures.houseOf(site) !== structures.houses.superweapon_site, has, `${nation}: ${has ? 'its site is that of everybody' : 'has a site it does not own'}`);
    if (has) own.add(structures.houseOf(battery));
    if (has && BATTERY_MODELS[nation as BatteryNation].aim.still) assert.equal(battery.look.yaw, 0, `${nation}: its lorry stands askew`);
  });
  assert.equal(own.size, BATTERY_NATIONS.length, 'two nations share a battery');

  const plain = await built({ ...NEW_MATCH_RULES, nativeArms: false });
  PLAYABLE_COUNTRY_IDS.forEach((nation, i) => {
    for (const [j, type] of ['missile_emplacement', 'superweapon_site'].entries()) assert.equal(plain.structures.houseOf(plain.stand(i * 2 + j + 1, nation, type)), plain.structures.houses[type], `${nation}: ${type} has changed although its own weapons are off`);
  });

  // World Crisis: each side has its own three sizes, and what a neighbour lends stays what everybody has.
  const SIZES = { sam_long: 0, sam_medium: 0, sam_point: 0 };
  const TYPES = Object.keys(SIZES) as (keyof typeof SIZES)[];
  const crisis = await built(NATIVE, (id) => (THEATRE_ARMS[id] ? theatreTechTree(id) : null));
  const lent = { def: { sites: [{ x: 9, y: 9, stateId: 'kuwait', owner: null }] } };
  for (const [i, type] of TYPES.entries()) {
    const [usa, iran, common] = [crisis.structures.houseOf(crisis.stand(i * 3 + 1, 'usa', type)), crisis.structures.houseOf(crisis.stand(i * 3 + 2, 'iran', type)), crisis.structures.houses[type]];
    assert.notEqual(iran, common, `iran: its ${type} is that of everybody`);
    assert.notEqual(iran, usa, `${type}: both sides have the same`);
    // Six slanted boxes on a turntable: that is the NASAMS.
    assert.equal(usa !== common, type !== 'sam_medium', `usa: ${type}`);
    assert.equal(crisis.structures.houseOf(crisis.stand(i * 3 + 3, 'iran', type, lent)), common, `${type}: a neighbour's battery turns into one of Iran's`);
    for (const nation of ['usa', 'iran'] as const) {
      const own = ownModel(type, nation);
      if (own) SIZES[type] = Math.max(SIZES[type], new Set(kitOf(own.build).muzzles.map((m) => m.toArray().join(' '))).size);
    }
  }
  assert.ok(crisis.structures.houseOf(crisis.stand(99, 'iran', 'missile_emplacement')) === crisis.structures.houses.missile_emplacement, 'World Crisis makes models that nobody can build there');
  assert.deepEqual(SIZES, { sam_long: 4, sam_medium: 3, sam_point: 8 }, 'a missile leaves from where there is no tube');

  const { siloWorks, BUILDS } = await import('../modelsSilo');
  /** Position, normal, uv, tint, material and edge of a vertex. */
  const BYTES = 44;
  const mb = (build: (k: Kit) => void) => ([0, 1, 2, 3] as const).reduce<number>((n, level) => { const k = kitOf(build, level); return n + ((k.core.position.length + k.fine.position.length) / 3) * BYTES; }, 0) / 2 ** 20;
  const costs = [
    ...BATTERY_NATIONS.map((n) => [n, mb(BATTERY_MODELS[n].build)] as const),
    ...Object.entries(OWN_MECHANISMS).filter(([, m]) => !Object.values(MECHANISMS).some((c) => BUILDS[c.drill] === BUILDS[m.drill])).map(([id, m]) => [id, mb((k) => siloWorks(k, m))] as const),
  ];
  const all = costs.reduce((n, [, c]) => n + c, 0);
  assert.ok(all <= MOST_MB, `the batteries and sites of nations take ${all.toFixed(1)} MB (at most ${MOST_MB})`);
  console.log(`batteries: ok, the most alike from above are ${nearest.pair}, ${(nearest.share * 100).toFixed(0)}% the same; ${all.toFixed(2)} MB with all five in one match (${costs.map(([n, c]) => `${n} ${c.toFixed(2)}`).join(', ')})`);
  // The pauses of offthread.ts keep a line open.
  process.exit(0);
}
void main();
