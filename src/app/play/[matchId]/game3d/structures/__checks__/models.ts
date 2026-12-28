/**
 * Structure models against the config: every type stays inside its footprint, has a foundation, keeps to the
 * triangle budget, every armed type can say where its shots leave from, damage opens holes on the side that was
 * hit and closes them again, and what is left of a building is low enough to walk over. Coarser models are really
 * lighter, and every nation's roofs and tower fit on every type without standing in anybody's way. Earthworks keep
 * clear of level yards and of neighbours, and never reach so far that units would wade through them.
 */
import { COUNTRIES } from '@/config/countries';
import { BASE_STRUCTURES, type StructureDefinition } from '@/config/structures';
import { defOf } from '../kinds';
import { Vector3, type Mesh } from 'three';
import type { Frame, ModuleContext } from '../../contract';
import { adrift, describe } from '../../units/__checks__/adrift';
import { Earthworks, SUNK } from '../earthworks';
import type { Yard } from '../life';
import { MAX_WOUNDS, heightOn, suffer, type Blow, type Relief, type Wound } from '../damage';
import { FITTED, Kit, SHADE_SIZE, fitted } from '../kit';
import { MODEL_IDS, modelOf } from '../models';
import { BATTERY_MODELS, BATTERY_NATIONS } from '../modelsBattery';
import { LANDMARKS, REACH, ROOFS } from '../modelsNation';
import { STANDS, STYLES, roofFits, standFit, styleAt } from '../nations';
import { FORK, worker, workerClose } from '../modelsLife';
import { scrap, wreckage } from '../modelsRuin';
import { Ruins, SETTLED, type Fallen, type RuinParts } from '../ruins';
import { gap } from '../sight';
import { Smoke } from '../smoke';
import { EXITS, ROUTES, Track, deckOf } from '../routes';
import { SHAFT, siloWorks } from '../modelsSilo';
import { FLIGHT_S, MECHANISMS, OWN_MECHANISMS, PLAIN, RISE, SEAT, flownFar, fly, type Mechanism } from '../silo';
import { LAUNCHER_LIGHT, PYLON, RAISED_S, TURRET_LIGHT, Threat, siloOpen, type Post } from '../threat';

const MAX_CORE = 6500;
const MAX_DETAIL = 8000;
/** Moving and hanging parts (crane jibs, turret barrels) may swing this far over the edge, in tiles. */
const OVERHANG = 0.12;

/** Pieces farther than this from everything else, in tiles, hang in the air; the slab with its painted lines ends at `SLAB`. */
const AIR = 0.008;
const SLAB = 0.07;

/** Room somebody on a round needs to each side, how tall they are, and how near a doorway walls do not count. */
const BODY = { worker: 0.03, forklift: 0.07 } as const;
const BODY_HEIGHT = 0.215;
const DOORWAY = 0.14;

/** Units cross wreckage freely, so settled it stays this low, in tiles: half a soldier. */
const SHIN = 0.13;

const extent = (p: readonly number[], i: number, axis: number) => {
  const v = [p[i + axis], p[i + 3 + axis], p[i + 6 + axis]];
  return `${Math.min(...v).toFixed(2)}..${Math.max(...v).toFixed(2)}`;
};

/** The first standing thing within `room` of a spot, or null. Parts that move are not looked at. */
function blocked(k: Kit, [x, z]: readonly [number, number], room: number, deck: number): string | null {
  const { position: p, mat } = k.core;
  for (let i = 0; i < p.length; i += 9) {
    if (mat[(i / 3) * 4 + 2] !== 0) continue;
    const apart = (axis: number, lo: number, hi: number) => Math.max(p[i + axis], p[i + 3 + axis], p[i + 6 + axis]) < lo || Math.min(p[i + axis], p[i + 3 + axis], p[i + 6 + axis]) > hi;
    if (apart(0, x - room, x + room) || apart(2, z - room, z + room) || apart(1, deck + 0.03, deck + BODY_HEIGHT)) continue;
    return `(${x.toFixed(2)}, ${z.toFixed(2)}): x ${extent(p, i, 0)}, y ${extent(p, i, 1)}, z ${extent(p, i, 2)}`;
  }
  return null;
}

/** The same along a track, its doorways left out. */
function obstacle(k: Kit, track: Track, room: number, deck: number): string | null {
  for (let s = DOORWAY + room; s < track.length - DOORWAY - room; s += 0.03) {
    const hit = blocked(k, [track.x(s), track.z(s)], room, deck);
    if (hit) return hit;
  }
  return null;
}

/** Share of the full model's triangles a coarser one may keep, or this many if that is more. */
const COARSE = [{ level: 1, share: 0.86, least: 800 }, { level: 2, share: 0.6, least: 800 }, { level: 3, share: 0.26, least: 500 }] as const;
/** A nation's roofs and tower together on one building. */
const MAX_NATION = 2800;

const failures: string[] = [];
const check = (ok: boolean, what: string) => {
  if (!ok) failures.push(what);
};

/** Every type, and in the place of the Missile Emplacement every nation's own battery. */
const STANDING = [
  ...MODEL_IDS.map((id) => ({ id, name: id as string, model: modelOf(id) })),
  ...BATTERY_NATIONS.map((nation) => ({ id: 'missile_emplacement' as const, name: `battery of ${nation}`, model: { ...modelOf('missile_emplacement'), build: BATTERY_MODELS[nation].build } })),
];
for (const { id, name, model } of STANDING) {
  const def: StructureDefinition = defOf(id);
  const k = new Kit();
  model.build(k);
  let lowest = 0;
  let out = 0;
  for (const { position, normal, mat } of [k.core, k.fine]) {
    check(position.every(Number.isFinite) && normal.every(Number.isFinite), `${name}: a vertex is not a number`);
    for (let i = 0; i < position.length; i += 3) {
      if (mat[(i / 3) * 4 + 2] !== 0) continue;
      lowest = Math.min(lowest, position[i + 1]);
      out = Math.max(out, Math.abs(position[i]) - model.w / 2, Math.abs(position[i + 2]) - model.d / 2);
    }
  }
  const loose = adrift([...k.core.position, ...k.fine.position], null, AIR, (p) => p.lo[1] < SLAB);
  check(loose.length === 0, `${name}: ${loose.length} pieces hang in the air: ${loose.slice(0, 4).map(describe).join('; ')}`);
  check(out <= OVERHANG, `${name}: reaches ${out.toFixed(2)} tiles outside its ${model.w}x${model.d} footprint`);
  check(lowest <= -1, `${name}: no foundation below the ground, it would float on a slope`);
  check(k.core.position.length / 9 <= MAX_CORE, `${name}: ${k.core.position.length / 9} core triangles (at most ${MAX_CORE})`);
  check(k.fine.position.length / 9 <= MAX_DETAIL, `${name}: ${k.fine.position.length / 9} detail triangles (at most ${MAX_DETAIL})`);
  const armed = !!def.weapon || !!def.airDefence;
  check(armed === k.muzzles.length > 0, `${name}: ${armed ? 'armed but has no muzzle' : 'has a muzzle but no weapon'}`);
  check(!armed || k.parts[k.gunPart].kind === 'gun', `${name}: armed but nothing aims (Kit.gunPart)`);
  check(model.roof > 0 && model.roof <= k.height, `${name}: roof ${model.roof} is above the model (${k.height.toFixed(2)})`);
  (ROUTES[id] ?? []).forEach((r, i) => {
    const hit = obstacle(k, new Track(r.path), BODY[r.who], deckOf(id));
    check(!hit, `${name}: round ${i} (${r.who}) runs into something at ${hit}`);
    if (r.who === 'forklift') {
      const track = new Track(r.path);
      const at = track.distanceTo(r.stop);
      const yaw = track.forkYaw(at, at);
      const spot: [number, number] = [track.x(at) + Math.cos(yaw) * FORK.reach, track.z(at) + Math.sin(yaw) * FORK.reach];
      check(!blocked(k, spot, 0.055, deckOf(id)), `${name}: round ${i} sets its load down on something at ${blocked(k, spot, 0.055, deckOf(id))}`);
    }
    check(r.stop > 0 && r.stop < r.path.length - 1, `${name}: round ${i} stops at a doorway`);
  });
  const exit = EXITS[id];
  if (exit && exit.path.length > 1) {
    const hit = obstacle(k, new Track(exit.path), id === 'barracks' ? 0.06 : 0.27, deckOf(id));
    check(!hit, `${name}: new units run into something at ${hit}`);
  }
  check(!!def.productionQueue === !!exit, `${name}: ${exit ? 'has an exit but builds no units' : 'builds units but has no exit (EXITS)'}`);
  const relief: Relief = { w: model.w, d: model.d, map: k.heightMap(model.w, model.d, SHADE_SIZE) };
  for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const blow: Blow = { dx, dz, above: false };
    const wounds: Wound[] = [];
    suffer(relief, wounds, 0.37, 0.2, blow, 0);
    const first = wounds[0];
    check(wounds.length === 1 && first.r > 0.03, `${name}: a fifth of its strength gone and no hole to show for it`);
    if (first && !first.roof) check(heightOn(relief, first.x + dx * 0.06, first.z + dz * 0.06) < first.y, `${name}: hit from (${dx}, ${dz}), but the hole is not in a wall facing that way`);
    suffer(relief, wounds, 0.37, 0.99, blow, 0);
    check(wounds.length === MAX_WOUNDS, `${name}: ${wounds.length} holes when nearly destroyed (${MAX_WOUNDS} wanted)`);
    for (const w of wounds) check(Math.abs(w.x) <= model.w / 2 && Math.abs(w.z) <= model.d / 2, `${name}: a hole outside the building`);
    suffer(relief, wounds, 0.37, 0, null, 0);
    check(wounds.length === 0, `${name}: ${wounds.length} holes left after a full repair`);
  }
  for (const { level, share, least } of COARSE) {
    const coarse = new Kit(level);
    model.build(coarse);
    const [n, most] = [coarse.core.position.length / 9, Math.max(least, (k.core.position.length / 9) * share)];
    check(n > 20 && n <= most, `${name}: ${n} triangles at level ${level} (at most ${Math.round(most)})`);
    check(level <= FITTED ? coarse.fine.position.length <= k.fine.position.length : coarse.fine.position.length === 0, `${name}: ${coarse.fine.position.length / 9} triangles of small fittings at level ${level}`);
    check(coarse.height >= model.roof, `${name}: ${coarse.height.toFixed(2)} high at level ${level}, below its own roof (${model.roof})`);
  }
  const stand = STANDS[id];
  if (stand) {
    const room = REACH * stand.scale;
    const hit = blocked(k, [stand.x, stand.z], room * 0.8, stand.y);
    check(!hit, `${name}: the nation's tower stands in something at ${hit}`);
    const ways = [...(ROUTES[id] ?? []).map((r) => ({ track: new Track(r.path), half: BODY[r.who] })), ...(exit && exit.path.length > 1 ? [{ track: new Track(exit.path), half: id === 'barracks' ? 0.06 : 0.27 }] : [])];
    for (const { track, half } of ways) {
      for (let s = 0; s < track.length; s += 0.03) {
        const gap = Math.hypot(track.x(s) - stand.x, track.z(s) - stand.z) - room - half;
        if (gap >= 0) continue;
        check(false, `${name}: the nation's tower blocks a way through the yard at (${track.x(s).toFixed(2)}, ${track.z(s).toFixed(2)}) by ${(-gap).toFixed(2)}`);
        break;
      }
    }
  }
  for (let style = 1; style < STYLES; style++) {
    const { roofForm, landmark } = styleAt(style)!;
    const onIt = { w: model.w, d: model.d, map: relief.map.slice() };
    let triangles = 0;
    const tower = standFit(id);
    for (const [build, fit] of [...roofFits(id, roofForm).map((f) => [ROOFS[roofForm].build, f] as const), ...(tower ? [[LANDMARKS[landmark], tower] as const] : [])]) {
      const part = new Kit();
      build(part);
      const at = fitted(part.core.position, fit);
      triangles += at.length / 9;
      for (let i = 0; i < at.length; i += 3) check(Math.abs(at[i]) <= model.w / 2 + OVERHANG && Math.abs(at[i + 2]) <= model.d / 2 + OVERHANG, `${name}: ${roofForm} or ${landmark} reaches out of the footprint`);
      part.heightMap(model.w, model.d, SHADE_SIZE, onIt.map, fit);
    }
    check(triangles <= MAX_NATION, `${name}: ${triangles} triangles for ${roofForm} and ${landmark} (at most ${MAX_NATION})`);
    const wounds: Wound[] = [];
    suffer(onIt, wounds, 0.37, 0.99, { dx: 1, dz: 0, above: false }, 0);
    check(wounds.length === MAX_WOUNDS, `${name} under ${roofForm}: ${wounds.length} holes when nearly destroyed (${MAX_WOUNDS} wanted)`);
  }
  check(k.fires.length > 0, `${name}: nowhere to burn (Kit.fire)`);
}

for (const [name, build] of Object.entries(LANDMARKS)) {
  const k = new Kit();
  build(k);
  let reach = 0;
  for (let i = 0; i < k.core.position.length; i += 3) reach = Math.max(reach, Math.hypot(k.core.position[i], k.core.position[i + 2]));
  // Corners may lean out a little; people pass a tower at its sides.
  check(reach <= REACH * 1.5, `${name}: reaches ${reach.toFixed(2)} tiles from its middle (at most ${(REACH * 1.5).toFixed(2)})`);
}

// The worker seen close up is the one seen from afar: as tall, and walking with the same limbs.
const [near, plain] = [workerClose, worker].map((build) => {
  const k = new Kit();
  build(k);
  return k;
});
check(Math.abs(near.height - plain.height) < 0.015, `a worker is ${near.height.toFixed(3)} tall close up and ${plain.height.toFixed(3)} from afar`);
check(JSON.stringify(near.parts.map((p) => [p.kind, p.args])) === JSON.stringify(plain.parts.map((p) => [p.kind, p.args])), 'a worker walks differently close up');
check(near.core.position.length / 9 <= 1500, `a worker close up has ${near.core.position.length / 9} triangles (at most 1500)`);

const heaps = [wreckage, scrap].map((build) => {
  const k = new Kit();
  build(k);
  check(k.height * SETTLED <= SHIN, `${build.name} settles ${(k.height * SETTLED).toFixed(3)} tiles high (at most ${SHIN}): it can be walked on, so it must not look like a wall`);
  return k.height;
});

// A tank drives through what is left of a war factory: by the time it reaches a heap or a wall, that is down. What it
// has not come near still stands, and what slid out of the yard keeps clear of the building next door.
{
  const SIDE = 40;
  const structureGrid = new Array<number>(SIDE * SIDE).fill(0);
  for (let z = 0; z < SIDE; z++) structureGrid[z * SIDE + 22] = 7;
  const unit = { layer: 'ground', transportId: null, x: 0, y: 20.2 * 256 };
  const fallen = { id: 1, type: 'war_factory', w: 3, d: 3, x: 20.5, z: 20.5, y: 0, look: { r: 1, g: 1, b: 1, seed: 0.37, style: 0, damage: 1 }, wounds: [] } as unknown as Fallen;
  const drawn: { x: number; z: number; reach: number; high: number }[] = [];
  let cut: { gaps: Wound[]; top: number } = { gaps: [], top: 0 };
  const shape = (height: number) => ({
    add: ({ elements: e }: { elements: number[] }) => drawn.push({ x: e[12], z: e[14], reach: Math.hypot(e[0], e[2]) / 2, high: Math.hypot(e[4], e[5], e[6]) * height }),
  });
  const model = new Kit();
  modelOf('war_factory').build(model);
  const relief: Relief = { w: 3, d: 3, map: model.heightMap(3, 3, SHADE_SIZE) };
  const parts = {
    house: () => ({ relief: () => relief, height: () => 1.2, add: () => {}, remains: () => {}, full: { fires: [] } }),
    wreckage: shape(heaps[0]),
    scrap: shape(heaps[1]),
    eye: { level: () => 0 },
    inView: () => true,
    chunk: { add: () => {} },
    smoke: { flames: () => {}, column: () => {} },
    scars: { row: (gaps: Wound[], piece: { y1: number }, _glow: number, ...[, ruin = 0]: number[]) => (ruin > 0 && (cut = { gaps, top: piece.y1 }), 1) },
    earthworks: () => {},
    done: () => {},
  } as unknown as RuinParts;
  const ruins = new Ruins({ terrain: { heightAt: () => 0, waterLevel: -9 }, env: { windX: 0, windZ: 0 } } as unknown as ModuleContext, parts);
  const frame = { nowMs: 0, dt: 0.05, units: [] as object[], seesPoint: () => true, state: { structureGrid, width: SIDE, height: SIDE }, camera: { position: new Vector3(20, 5, 26) }, fx: { strikes: [], deaths: [{ size: 'large', bornMs: 0, x: 20.5 * 256, y: 20.5 * 256 }] } };
  const at = (ms: number) => {
    drawn.length = 0;
    frame.nowMs = ms;
    ruins.update(frame as unknown as Frame, ms / 1000);
  };
  ruins.add(fallen, frame as unknown as Frame);
  at(50);
  at(9000);
  check(drawn.some((h) => h.high > 0.25) && cut.top > 0.4, 'a fallen war factory leaves no heaps or no walls');
  check(drawn.some((h) => h.x - h.reach < 18.8 || h.z - h.reach < 18.8 || h.z + h.reach > 22.2), 'nothing of a fallen building spills out of its yard');
  check(!drawn.some((h) => h.x > 22), 'wreckage slides into the building next door');
  frame.units.push(unit);
  // The fastest thing on the ground covers three and a half tiles a second.
  const SPEED = 3.5;
  let ms = 9000;
  for (let x = 17.5; x < 23.5; x += SPEED * frame.dt) {
    unit.x = Math.round(x * 256);
    at((ms += 50));
    for (const h of drawn) if (Math.hypot(h.x - x, h.z - 20.2) < h.reach * 0.6) check(h.high <= SHIN, `a tank at ${x.toFixed(2)} wades through a heap ${h.high.toFixed(2)} high`);
    // The torn edge of a gap may stand this far inside it (material.ts).
    for (const [i, j] of [[0, 0], [0.15, 0], [0, 0.15], [0, -0.15]]) {
      const [wx, wz] = [x + i - 20.5, 20.2 + j - 20.5];
      if (Math.min(cut.top, heightOn(relief, wx, wz)) > SHIN) check(cut.gaps.some((g) => Math.hypot(g.x - wx, g.z - wz) < g.r * 0.6), `a tank at ${x.toFixed(2)} drives through a wall that still stands`);
    }
  }
  check(cut.top > 0.4 && drawn.some((h) => h.high > SHIN), 'one tank flattens the whole ruin');
}

// Yards on made-up ground: how far the earthworks round them reach, and on which sides.
const LAND = 24;
/** Units keep to the middle of the next tile, so this much of it may be bank. */
const MAX_BANK = 0.55;
function earthworks(yards: readonly { x: number; z: number }[], ground: (x: number, z: number) => number): number[][] {
  const structureGrid = new Array<number>(LAND * LAND).fill(0);
  for (const { x, z } of yards) for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) structureGrid[(z - 1 + j) * LAND + x - 1 + i] = 1;
  const ctx = { width: LAND, height: LAND, env: { snow: 0, wet: 0 }, terrain: { heightAt: ground, moved: [] } } as unknown as ModuleContext;
  const works = new Earthworks(ctx, { value: null as never });
  works.begin();
  yards.forEach((at, id) => works.keep({ id, type: 'power_plant', w: 2, d: 2, ...at, y: ground(at.x, at.z) - SUNK, look: { dim: 0, seed: 0.3 } } as unknown as Yard, { state: { structureGrid, width: LAND, height: LAND } } as unknown as Frame));
  works.end();
  const points: number[][] = [];
  for (const mesh of works.object.children as Mesh[]) {
    // Units walk on the worn ground.
    if (!mesh.visible || (mesh.material as { transparent?: boolean }).transparent) continue;
    const p = mesh.geometry.getAttribute('position');
    for (let i = 0; i < p.count; i++) points.push([p.getX(i), p.getY(i), p.getZ(i)]);
  }
  works.dispose();
  return points;
}
check(earthworks([{ x: 12, z: 12 }], () => 1).length === 0, 'earthworks round a yard on level ground');
const hill = (x: number, z: number) => (Math.abs(x - 12) <= 1 && Math.abs(z - 12) <= 1 ? 1.6 : 1);
const alone = earthworks([{ x: 12, z: 12 }], hill);
check(alone.length > 0 && alone.every((p) => p.every(Number.isFinite)), 'no earthworks round a yard above its ground');
for (const [x, , z] of alone) check(Math.max(Math.abs(x - 12), Math.abs(z - 12)) - 1 <= MAX_BANK, `earthworks reach (${x.toFixed(2)}, ${z.toFixed(2)}), too far from the yard for units to pass`);
// The yard next door stands lower.
const beside = earthworks([{ x: 12, z: 12 }, { x: 14, z: 12 }], hill);
check(beside.length > 0 && !beside.some(([x, , z]) => x > 13.05 && x < 15 && Math.abs(z - 12) < 0.95), 'earthworks run into the yard next door');

// The silo is open before the weapon may be fired (AI fires within a tick or two), and shut for most of the charge.
check(siloOpen(RAISED_S) === 1 && siloOpen(0) === 1 && siloOpen(30) === 0, 'the silo is not open by the time the weapon is ready');

// Every nation's superweapon has works of its own: they fit in the shaft under the door, come up through it, and
// what is fired leaves for good.
const MAX_WORKS = 2600;
const WORKS = [...Object.entries(MECHANISMS), ...Object.entries(OWN_MECHANISMS).map(([id, m]): [string, Mechanism] => [`${id} (own)`, m])];
check(new Set(WORKS.map(([, m]) => m.drill)).size === WORKS.length, 'two superweapons are fired the same way');
for (const c of Object.values(COUNTRIES)) check(Object.hasOwn(MECHANISMS, c.superweapon.id), `${c.id}: no works for ${c.superweapon.id}`);
for (const [id, m] of WORKS) {
  const k = new Kit();
  siloWorks(k, m);
  const { position, mat, normal } = k.core;
  check(position.every(Number.isFinite) && normal.every(Number.isFinite), `${id}: a vertex is not a number`);
  check(position.length / 9 <= MAX_WORKS, `${id}: ${position.length / 9} triangles in the silo (at most ${MAX_WORKS})`);
  let [wide, high, top] = [0, -9, -9];
  for (let i = 0; i < position.length; i += 3) {
    const part = k.parts[mat[(i / 3) * 4 + 2]];
    if (part.args[3] <= 0) continue; // a leaf of the door
    wide = Math.max(wide, Math.hypot(position[i], position[i + 2]));
    high = Math.max(high, position[i + 1]);
  }
  top = high + RISE;
  check(wide <= SHAFT.r, `${id}: the works are ${wide.toFixed(3)} wide, more than the shaft (${SHAFT.r})`);
  check(high <= SHAFT.top, `${id}: the works stick out through the shut door (${high.toFixed(2)})`);
  check(top > 0.9, `${id}: nothing to see above the silo (${top.toFixed(2)})`);
  const flying = k.parts.filter((p) => p.kind === 'leave' || p.kind === 'hop' || (p.kind === 'kick' && p.args[2] > 0));
  const armed = m.drill === 'flares' || m.drill === 'canisters' ? 0 : m.shots.length;
  check(flying.length === armed, `${id}: ${armed} shots but ${flying.length} rockets or barrels`);
  flying.forEach((p, i) => check(Math.abs(p.args[0] - m.shots[i].at) < 1e-6, `${id}: rocket ${i} and its fire leave at different times`));
  check(m.vent >= m.fires && m.lasts >= m.fires, `${id}: the door shuts while it still fires`);
  // The door takes 1 / 0.3 s to shut, and the smoke is no longer drawn after that.
  check(m.lasts <= m.vent + 1 / 0.3, `${id}: its smoke outlives the launch`);
  for (const s of m.shots) check(s.at <= m.fires && (flownFar(m, s.at + 1) === 0 || s.at + FLIGHT_S <= m.vent + 0.01), `${id}: the door shuts on a rocket in flight`);
}
const flown = fly('rocket', FLIGHT_S, { along: 0, up: 0, lean: 0 });
check(flown.up > 40 && flown.along < 1e-6, 'the heavy rocket does not climb straight up');
check(flownFar(PLAIN, FLIGHT_S - 0.01) > 40 && flownFar(PLAIN, 99) === 0, 'a site is not drawn while its rocket can be seen');
check(SEAT.battery.every > 0.6, 'barrels fire before they have run out again');
// Lamps sit on the model they belong to.
for (const [id, build, spots] of [
  ['gun_turret', modelOf('gun_turret').build, [TURRET_LIGHT]],
  ['missile_emplacement', modelOf('missile_emplacement').build, [LAUNCHER_LIGHT]],
  ...BATTERY_NATIONS.map((nation) => [`battery of ${nation}`, BATTERY_MODELS[nation].build, [BATTERY_MODELS[nation].light]] as const),
  ['superweapon_site', modelOf('superweapon_site').build, [{ x: PYLON.x - PYLON.beaconIn * Math.SQRT1_2, y: PYLON.beacon, z: PYLON.x - PYLON.beaconIn * Math.SQRT1_2 }]],
] as const) {
  const k = new Kit();
  build(k);
  const p = k.core.position;
  for (const at of spots) {
    let gap = Infinity;
    for (let i = 0; i < p.length; i += 3) gap = Math.min(gap, Math.hypot(p[i] - at.x, p[i + 1] - at.y, p[i + 2] - at.z));
    check(gap < 0.08, `${id}: a lamp hangs ${gap.toFixed(2)} tiles away from the model`);
  }
}
// A defence watches the nearest enemy its weapon can hit, near its range, and nobody else.
{
  const foe = (id: number, x: number, more: object = {}) => ({ id, ownerId: 'b', hp: 1, transportId: null, layer: 'ground', x: x * 256, y: 0, ...more });
  const watch = (units: object[]): number | null => {
    const threat = new Threat({} as ModuleContext);
    const post = { x: 0, y: 0, z: 0, look: { seed: 0.5 }, watch: null, alert: 0, lookIn: 0 } as unknown as Post;
    const sim = { getStructureDef: () => BASE_STRUCTURES.gun_turret, isHostile: (_: string, o: string) => o === 'b' };
    threat.guard(post, { ownerId: 'a', complete: true } as never, { dt: 0.05, units, sim } as unknown as Frame, Infinity);
    threat.dispose();
    check(post.alert > 0 === (post.watch !== null), 'alarm without an enemy, or an enemy without alarm');
    return post.watch;
  };
  check(watch([foe(1, 8), foe(2, 5), foe(3, 2, { ownerId: 'c' }), foe(4, 3, { layer: 'air' })]) === 2, 'a gun turret does not watch the nearest enemy it can hit');
  check(watch([foe(1, 12)]) === null, 'a gun turret is alarmed by an enemy far out of range');
}

// A base in ruins and tanks in its streets: what smokes there leaves every tank in plain sight, from above and from the
// side, and one burning building still has a column to be found by.
{
  const smoke = new Smoke('high');
  const eyes = [new Vector3(8, 14, 24), new Vector3(8, 0.6, -3)];
  const tanks = Array.from({ length: 25 }, (_, i) => [1.5 + (i % 5) * 3, 1.5 + Math.floor(i / 5) * 3]);
  /** Share of the light from a point that the smoke lets through to the eye. */
  const clear = (eye: Vector3, x: number, y: number, z: number): number => {
    const { iPlace, iLook } = smoke.mesh.geometry.attributes;
    let left = 1;
    for (let i = 0; i < smoke.count; i++) {
      const [px, py, pz, size] = [iPlace.getX(i), iPlace.getY(i), iPlace.getZ(i), iPlace.getW(i)];
      const off = gap(eye.x, eye.y, eye.z, x, y, z, px, py, pz, px, py, pz);
      if (off < size && iLook.getZ(i) <= 0) left *= 1 - iLook.getX(i) * (1 - off / size);
    }
    return left;
  };
  const burn = (eye: Vector3, buildings: number, watched: boolean, time: number) => {
    smoke.begin(eye);
    if (watched) for (const [x, z] of tanks) smoke.sight.watch(x, 0.2, z);
    for (let i = 0; i < buildings; i++) smoke.mark((i % 5) * 3, 0.9, Math.floor(i / 5) * 3, 0.4, 1, time, 0.5, 0.3, i * 0.17);
  };
  for (const eye of eyes) {
    burn(eye, 25, true, 0);
    let worst = 1;
    for (let t = 1; t < 7; t += 0.7) {
      burn(eye, 25, true, t);
      for (const [x, z] of tanks) worst = Math.min(worst, clear(eye, x, 0.2, z));
    }
    check(worst > 0.7, `smoke of a burning base hides a tank: only ${(worst * 100).toFixed(0)} % of it comes through`);
  }
  burn(eyes[0], 1, false, 0);
  burn(eyes[0], 1, false, 5);
  const column = Math.min(...[1.2, 1.5, 1.8, 2.1].map((y) => clear(eyes[0], 0.15, y, 0.1)));
  check(column < 0.7, `a burning building has no column to be found by: ${(column * 100).toFixed(0)} % of the light behind it comes through`);
  smoke.dispose();
}

if (failures.length) {
  console.error([...new Set(failures)].map((f) => `FAIL ${f}`).join('\n'));
  process.exit(1);
}
console.log(`structure models OK: ${MODEL_IDS.length} types, ${BATTERY_NATIONS.length} batteries of nations`);
