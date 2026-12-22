/**
 * Structure models against the config: every type stays inside its footprint, has a foundation, keeps to the
 * triangle budget, every armed type can say where its shots leave from, damage opens holes on the side that was
 * hit and closes them again, and what is left of a building is low enough to walk over.
 */
import { BASE_STRUCTURES, type StructureDefinition } from '@/config/structures';
import { MAX_WOUNDS, heightOn, suffer, type Blow, type Relief, type Wound } from '../damage';
import { Kit, SHADE_SIZE } from '../kit';
import { MODEL_IDS, modelOf } from '../models';
import { FORK } from '../modelsLife';
import { wreckage } from '../modelsRuin';
import { SETTLED } from '../ruins';
import { EXITS, ROUTES, Track, deckOf } from '../routes';

const MAX_CORE = 6500;
const MAX_DETAIL = 8000;
/** Moving and hanging parts (crane jibs, turret barrels) may swing this far over the edge, in tiles. */
const OVERHANG = 0.12;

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

const failures: string[] = [];
const check = (ok: boolean, what: string) => {
  if (!ok) failures.push(what);
};

for (const id of MODEL_IDS) {
  const def: StructureDefinition = BASE_STRUCTURES[id];
  const model = modelOf(id);
  const k = new Kit();
  model.build(k);
  let lowest = 0;
  let out = 0;
  for (const { position, normal, mat } of [k.core, k.fine]) {
    check(position.every(Number.isFinite) && normal.every(Number.isFinite), `${id}: a vertex is not a number`);
    for (let i = 0; i < position.length; i += 3) {
      if (mat[(i / 3) * 4 + 2] !== 0) continue;
      lowest = Math.min(lowest, position[i + 1]);
      out = Math.max(out, Math.abs(position[i]) - model.w / 2, Math.abs(position[i + 2]) - model.d / 2);
    }
  }
  check(out <= OVERHANG, `${id}: reaches ${out.toFixed(2)} tiles outside its ${model.w}x${model.d} footprint`);
  check(lowest <= -1, `${id}: no foundation below the ground, it would float on a slope`);
  check(k.core.position.length / 9 <= MAX_CORE, `${id}: ${k.core.position.length / 9} core triangles (at most ${MAX_CORE})`);
  check(k.fine.position.length / 9 <= MAX_DETAIL, `${id}: ${k.fine.position.length / 9} detail triangles (at most ${MAX_DETAIL})`);
  check(!!def.weapon === k.muzzles.length > 0, `${id}: ${def.weapon ? 'armed but has no muzzle' : 'has a muzzle but no weapon'}`);
  check(!def.weapon || k.parts[k.gunPart].kind === 'gun', `${id}: armed but nothing aims (Kit.gunPart)`);
  check(model.roof > 0 && model.roof <= k.height, `${id}: roof ${model.roof} is above the model (${k.height.toFixed(2)})`);
  (ROUTES[id] ?? []).forEach((r, i) => {
    const hit = obstacle(k, new Track(r.path), BODY[r.who], deckOf(id));
    check(!hit, `${id}: round ${i} (${r.who}) runs into something at ${hit}`);
    if (r.who === 'forklift') {
      const track = new Track(r.path);
      const at = track.distanceTo(r.stop);
      const yaw = track.forkYaw(at, at);
      const spot: [number, number] = [track.x(at) + Math.cos(yaw) * FORK.reach, track.z(at) + Math.sin(yaw) * FORK.reach];
      check(!blocked(k, spot, 0.055, deckOf(id)), `${id}: round ${i} sets its load down on something at ${blocked(k, spot, 0.055, deckOf(id))}`);
    }
    check(r.stop > 0 && r.stop < r.path.length - 1, `${id}: round ${i} stops at a doorway`);
  });
  const exit = EXITS[id];
  if (exit && exit.path.length > 1) {
    const hit = obstacle(k, new Track(exit.path), id === 'barracks' ? 0.06 : 0.27, deckOf(id));
    check(!hit, `${id}: new units run into something at ${hit}`);
  }
  check(!!def.productionQueue === !!exit, `${id}: ${exit ? 'has an exit but builds no units' : 'builds units but has no exit (EXITS)'}`);
  const relief: Relief = { w: model.w, d: model.d, map: k.heightMap(model.w, model.d, SHADE_SIZE) };
  for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    const blow: Blow = { dx, dz, above: false };
    const wounds: Wound[] = [];
    suffer(relief, wounds, 0.37, 0.2, blow, 0);
    const first = wounds[0];
    check(wounds.length === 1 && first.r > 0.03, `${id}: a fifth of its strength gone and no hole to show for it`);
    if (first && !first.roof) check(heightOn(relief, first.x + dx * 0.06, first.z + dz * 0.06) < first.y, `${id}: hit from (${dx}, ${dz}), but the hole is not in a wall facing that way`);
    suffer(relief, wounds, 0.37, 0.99, blow, 0);
    check(wounds.length === MAX_WOUNDS, `${id}: ${wounds.length} holes when nearly destroyed (${MAX_WOUNDS} wanted)`);
    for (const w of wounds) check(Math.abs(w.x) <= model.w / 2 && Math.abs(w.z) <= model.d / 2, `${id}: a hole outside the building`);
    suffer(relief, wounds, 0.37, 0, null, 0);
    check(wounds.length === 0, `${id}: ${wounds.length} holes left after a full repair`);
  }
  check(k.fires.length > 0, `${id}: nowhere to burn (Kit.fire)`);
}

const heap = new Kit();
wreckage(heap);
check(heap.height * SETTLED <= SHIN, `wreckage settles ${(heap.height * SETTLED).toFixed(3)} tiles high (at most ${SHIN}): it can be walked on, so it must not look like a wall`);

if (failures.length) {
  console.error(failures.map((f) => `FAIL ${f}`).join('\n'));
  process.exit(1);
}
console.log(`structure models OK: ${MODEL_IDS.length} types`);
