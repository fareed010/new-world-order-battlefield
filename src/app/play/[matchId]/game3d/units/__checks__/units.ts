/** Every unit type has a sound model: npx tsx 'src/app/play/[matchId]/game3d/units/__checks__/units.ts' */

import assert from 'node:assert/strict';
import { Ray, Vector3, type BufferGeometry } from 'three';
import { COUNTRIES, type CountrySpec } from '@/config/countries';
import { AIR_GUARD, DRONE_TEAM, FPV_DRONE } from '@/config/arsenal';
import { BASE_UNITS, type UnitDefinition } from '@/config/units';
import { THEATRE_UNITS } from '@/config/theatre/forces';
import type { UnitPose } from '../../contract';
import { Kit, PART, type Lod, type P3 } from '../kit';
import { buildModel, measured } from '../batch';
import { MODELS, modelOf, shapesOf } from '../models';
import type { UnitModel } from '../models/model';
import { standUp } from '../../unitPoint';
import { adrift, describe, type Piece } from './adrift';
import { checkCasters } from './casters';
import { checkColumn } from './column';
import { checkCrowd } from './crowd';
import { checkFleet } from './fleet';
import { checkFlight } from './flight';
import { checkFormation } from './formation';
import { kindsOf } from './kinds';
import { checkFooting, checkMotion } from './motion';
import { checkOutlines } from './outlines';
import { checkRider } from './rider';
import { checkSightline } from './sightline';
import { checkStance } from './stance';
import { checkWayClear } from './wayClear';
import { checkWreck } from './wrecks';

/** Most triangles a model may use close up, at middle distance and far away. */
const BUDGET: readonly number[] = [50_000, 6_000, 1_300];
/** Of an FPV drone at any distance: nations have nine of them in the air at once. */
const DRONE_BUDGET = 800;

/** Share of the middle of the first-person picture (60% of its width and height, 58 degree lens, 16:9) that a machine may cover itself. */
const MAX_COVERED = 0.04;

/** How much of that the model covers, looking straight ahead from its eye with its cab round it. */
function covered(m: UnitModel, g: BufferGeometry): number {
  const [pos, info, index] = [g.getAttribute('position'), g.getAttribute('aInfo'), g.getIndex()!];
  const eye = new Vector3(...m.eye);
  const [ray, hit] = [new Ray(eye), new Vector3()];
  const faces: [Vector3, Vector3, Vector3][] = [];
  for (let i = 0; i < index.count; i += 3) {
    const v = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    if (info.getX(v[0]) === PART.rotorMain) continue;
    const t = v.map((j) => new Vector3().fromBufferAttribute(pos, j)) as [Vector3, Vector3, Vector3];
    if (t.some((p) => p.x > eye.x)) faces.push(t);
  }
  const half = Math.tan((29 * Math.PI) / 180) * 0.6;
  let blocked = 0;
  for (let i = 0; i < 24; i++)
    for (let j = 0; j < 14; j++) {
      ray.direction.set(1, half * (((j + 0.5) / 14) * 2 - 1), half * (16 / 9) * (((i + 0.5) / 24) * 2 - 1)).normalize();
      if (faces.some(([a, b, c]) => ray.intersectTriangle(a, b, c, true, hit))) blocked++;
    }
  return blocked / (24 * 14);
}

/**
 * From a hatch, looking any way over a hull on a slope of up to 20 degrees and a little down: does the machine's own roof
 * or an instrument lie under the crosshair? Turret and eye turn together, so only the lean of the roof against the look counts.
 */
function underCrosshair(m: UnitModel, g: BufferGeometry): string | null {
  const [pos, info, index] = [g.getAttribute('position'), g.getAttribute('aInfo'), g.getIndex()!];
  const faces: [Vector3, Vector3, Vector3][] = [];
  for (let i = 0; i < index.count; i += 3) {
    // The gun nods with the look.
    const part = info.getX(index.getX(i));
    if (part !== PART.mount && part !== PART.barrel) faces.push([0, 1, 2].map((k) => new Vector3().fromBufferAttribute(pos, index.getX(i + k))) as [Vector3, Vector3, Vector3]);
  }
  const [ray, hit, look] = [new Ray(), new Vector3(), new Vector3()];
  for (const lean of [0, 10, 20])
    for (const pitch of [0, -5, -10]) {
      const down = ((lean - pitch) * Math.PI) / 180;
      // Turned until the hull is level, the look goes down by both.
      look.set(Math.cos(down), -Math.sin(down), 0);
      const rise = standUp(look, LEVEL) / m.scale;
      // It rises straight up, which on the leaning hull is also a little back.
      const slope = (lean * Math.PI) / 180;
      ray.origin.set(m.eye[0] - rise * Math.sin(slope), m.eye[1] + rise * Math.cos(slope), m.eye[2]);
      for (const side of [-0.05, 0, 0.05])
        for (const up of [-0.05, 0, 0.05]) {
          ray.direction.set(Math.cos(down - up), -Math.sin(down - up), side).normalize();
          for (const [a, b, c] of faces) if (ray.intersectTriangle(a, b, c, true, hit) && hit.distanceTo(ray.origin) < 1.6 / (m.scale * 10)) return `looking ${-pitch} degrees down from a hull leaning ${lean} degrees (at ${hit.x.toFixed(2)}, ${hit.y.toFixed(2)}, ${hit.z.toFixed(2)})`;
        }
    }
  return null;
}
/** How far an army's build may reach past the hull that others keep clear of, in metres: the depth of a bolt or a lamp. */
const PROUD = 0.06;

/** Fittings farther than this from everything else, in metres, hang in the air. */
const AIR = 0.03;
/** What the ground carries. */
const RUNNING: ReadonlySet<number> = new Set([PART.wheel, PART.steer, PART.track]);

const LEVEL: UnitPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };

/** The geometry of one shape: a type, as one army has it. */
function checkShape(shape: string, m: UnitModel): void {
  for (const lod of [0, 1, 2] as const satisfies readonly Lod[]) {
    const kit = new Kit(lod);
    m.build(kit);
    const g = kit.build();
    const budget = shape.startsWith(FPV_DRONE.id) ? DRONE_BUDGET : BUDGET[lod];
    assert.ok(kit.triangles <= budget, `${shape} LOD${lod}: ${kit.triangles} triangles, budget ${budget}`);
    const [pos, index] = [g.getAttribute('position'), g.getIndex()];
    const at = (i: number): P3 => {
      const v = index ? index.getX(i) : i;
      return [pos.getX(v), pos.getY(v), pos.getZ(v)];
    };
    // A closed shape wound the right way round has a positive volume.
    let volume = 0;
    for (let i = 0, n = index ? index.count : pos.count; i < n; i += 3) {
      const [a, b, c] = [at(i), at(i + 1), at(i + 2)];
      volume += a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    }
    assert.ok(volume > 0, `${shape} LOD${lod}: faces point inwards (volume ${volume / 6})`);
    // Shots must leave from the end of a barrel, not from the air. Soldiers' weapons move with their bones.
    if (lod === 0 && !(m.skeleton && !m.turret))
      for (const p of m.muzzles) {
        let near = Infinity;
        for (let v = 0; v < pos.count; v++) near = Math.min(near, Math.hypot(pos.getX(v) - p[0], pos.getY(v) - p[1], pos.getZ(v) - p[2]));
        assert.ok(near < 0.45, `${shape}: muzzle ${p.join(', ')} is ${near.toFixed(2)} m from the model`);
      }
    if (lod === 0 && !(m.skeleton && !m.turret)) {
      const own = buildModel(m, 0, true);
      const share = covered(m, own);
      const faces = own.getIndex()!.count / 3;
      const blocked = m.turret && !m.eyeOn ? underCrosshair(m, own) : null;
      own.dispose();
      if (process.env.VERBOSE) console.log(`${shape}: covers ${(share * 100).toFixed(1)}% of its own view, ${faces} triangles from within`);
      assert.ok(faces <= BUDGET[0], `${shape} from within: ${faces} triangles, budget ${BUDGET[0]}`);
      assert.ok(share <= MAX_COVERED, `${shape}: its own parts cover ${(share * 100).toFixed(0)}% of the first-person view: move the eye clear of them or build them with kit.outside()`);
      assert.equal(blocked, null, `${shape}: its own roof or instruments lie under the crosshair ${blocked}: see standUp in unitPoint.ts`);
    }
    // A soldier's weapon is built where it is held, away from his hanging hands.
    if (lod === 0 && m.motion !== 'foot') {
      const info = g.getAttribute('aInfo');
      const size = (p: Piece) => p.hi.reduce((v, h, i) => v * (h - p.lo[i]), 1);
      let hull = 0;
      const find = (carries: (p: Piece) => boolean) => adrift(pos.array, index!.array, AIR, carries);
      find((p) => (hull = Math.max(hull, size(p))) > 0);
      const loose = find((p) => size(p) >= hull || RUNNING.has(info.getX(p.vertex)));
      assert.equal(loose.length, 0, `${shape}: ${loose.length} pieces hang in the air: ${loose.slice(0, 4).map(describe).join('; ')}: join them to what carries them`);
    }
    if (m.hull) {
      const [back, front, wide] = measured(m.motion, g);
      const over = Math.max(m.hull[0] - back, front - m.hull[1], wide - m.hull[2]);
      assert.ok(lod === 0 || over <= PROUD, `${shape} LOD${lod}: reaches ${over.toFixed(2)} m past its hull [${m.hull.join(', ')}]: units would drive through each other`);
      assert.ok(wide > m.hull[2] - 0.12 && front - back > (m.hull[1] - m.hull[0]) * 0.92, `${shape} LOD${lod}: smaller than its hull [${m.hull.join(', ')}] (${back.toFixed(2)}, ${front.toFixed(2)}, ${wide.toFixed(2)})`);
    }
    g.dispose();
  }
}

const types = new Map<string, UnitDefinition>([...Object.entries(BASE_UNITS), ...[AIR_GUARD, DRONE_TEAM, FPV_DRONE].map((u) => [u.id, u] as const), ...Object.entries(THEATRE_UNITS)]);
for (const c of Object.values(COUNTRIES) as readonly CountrySpec[]) for (const u of c.exclusiveUnits) types.set(u.id, u);

const missing = [...types.keys()].filter((id) => !MODELS[id]);
assert.deepEqual(missing, [], `no 3D model for ${missing.join(', ')}: add it to game3d/units/models/index.ts`);
const stale = Object.keys(MODELS).filter((id) => !types.has(id));
assert.deepEqual(stale, [], `models for units that do not exist: ${stale.join(', ')}`);

for (const [id, unit] of types) {
  for (const [first] of kindsOf(id)) {
    const m = modelOf(first);
    checkMotion(first, unit, m);
    checkFooting(first, unit, m);
    checkStance(first, m);
    checkWreck(first, m);
    if (unit.weapon) assert.ok(m.muzzles.length > 0, `${first} has a weapon but no muzzle`);
    const inside = (p: P3) => Math.hypot(...p) <= m.radius * 1.6;
    for (const p of [...m.muzzles, m.eye, ...(m.wake ?? [])]) assert.ok(inside(p), `${first}: anchor ${p.join(', ')} is far outside the model`);
    assert.ok(m.eye[1] > 0 && m.boom[0] > 0 && m.boom[1] > 0, `${first}: eye and camera boom must be above the ground`);
    if (unit.category === 'naval') assert.ok(m.wake && m.wake.length >= 2, `${first}: a vessel needs bow and stern wake points`);
  }
  for (const shape of shapesOf(id)) checkShape(shape, modelOf(shape));
}
checkOutlines();
checkFlight();
checkCrowd();
checkFleet();
checkCasters();
checkColumn();
checkFormation();
checkRider();
checkSightline();
checkWayClear();
console.log(`units: ${types.size} models sound, ${[...types.keys()].filter((id) => shapesOf(id).length > 1).length} of them in national builds`);
// The units module opens a message port of its own (offthread.ts), which would keep this process waiting.
process.exit(0);
