/** Every unit type has a sound model: npx tsx 'src/app/play/[matchId]/game3d/units/__checks__/units.ts' */

import assert from 'node:assert/strict';
import { Ray, Vector3, type BufferGeometry } from 'three';
import { COUNTRIES, type CountrySpec } from '@/config/countries';
import { BASE_UNITS, type UnitDefinition } from '@/config/units';
import { Kit, PART, type Lod, type P3 } from '../kit';
import { buildModel } from '../batch';
import { MODELS } from '../models';
import type { UnitModel } from '../models/model';
import { checkFooting, checkMotion } from './motion';
import { checkWreck } from './wrecks';

/** Most triangles a model may use close up, at middle distance and far away. */
const BUDGET: readonly number[] = [50_000, 6_000, 1_300];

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

const types = new Map<string, UnitDefinition>(Object.entries(BASE_UNITS));
for (const c of Object.values(COUNTRIES) as readonly CountrySpec[]) for (const u of c.exclusiveUnits) types.set(u.id, u);

const missing = [...types.keys()].filter((id) => !MODELS[id]);
assert.deepEqual(missing, [], `no 3D model for ${missing.join(', ')}: add it to game3d/units/models/index.ts`);
const stale = Object.keys(MODELS).filter((id) => !types.has(id));
assert.deepEqual(stale, [], `models for units that do not exist: ${stale.join(', ')}`);

for (const [id, unit] of types) {
  const m = MODELS[id];
  checkMotion(id, unit, m);
  checkFooting(id, unit, m);
  checkWreck(id, m);
  if (unit.weapon) assert.ok(m.muzzles.length > 0, `${id} has a weapon but no muzzle`);
  const inside = (p: P3) => Math.hypot(...p) <= m.radius * 1.6;
  for (const p of [...m.muzzles, m.eye, ...(m.wake ?? [])]) assert.ok(inside(p), `${id}: anchor ${p.join(', ')} is far outside the model`);
  assert.ok(m.eye[1] > 0 && m.boom[0] > 0 && m.boom[1] > 0, `${id}: eye and camera boom must be above the ground`);
  if (unit.category === 'naval') assert.ok(m.wake && m.wake.length >= 2, `${id}: a vessel needs bow and stern wake points`);

  for (const lod of [0, 1, 2] as const satisfies readonly Lod[]) {
    const kit = new Kit(lod);
    m.build(kit);
    const g = kit.build();
    assert.ok(kit.triangles <= BUDGET[lod], `${id} LOD${lod}: ${kit.triangles} triangles, budget ${BUDGET[lod]}`);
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
    assert.ok(volume > 0, `${id} LOD${lod}: faces point inwards (volume ${volume / 6})`);
    // Shots must leave from the end of a barrel, not from the air. Soldiers' weapons move with their bones.
    if (lod === 0 && !(m.skeleton && !m.turret))
      for (const p of m.muzzles) {
        let near = Infinity;
        for (let v = 0; v < pos.count; v++) near = Math.min(near, Math.hypot(pos.getX(v) - p[0], pos.getY(v) - p[1], pos.getZ(v) - p[2]));
        assert.ok(near < 0.45, `${id}: muzzle ${p.join(', ')} is ${near.toFixed(2)} m from the model`);
      }
    if (lod === 0 && !(m.skeleton && !m.turret)) {
      const own = buildModel(m, 0, true);
      const share = covered(m, own);
      const faces = own.getIndex()!.count / 3;
      own.dispose();
      if (process.env.VERBOSE) console.log(`${id}: covers ${(share * 100).toFixed(1)}% of its own view, ${faces} triangles from within`);
      assert.ok(faces <= BUDGET[0], `${id} from within: ${faces} triangles, budget ${BUDGET[0]}`);
      assert.ok(share <= MAX_COVERED, `${id}: its own parts cover ${(share * 100).toFixed(0)}% of the first-person view: move the eye clear of them or build them with kit.outside()`);
    }
    g.dispose();
  }
}
console.log(`units: ${types.size} models sound`);
