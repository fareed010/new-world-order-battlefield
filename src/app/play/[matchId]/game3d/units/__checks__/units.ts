/** Every unit type has a sound model: npx tsx 'src/app/play/[matchId]/game3d/units/__checks__/units.ts' */

import assert from 'node:assert/strict';
import { COUNTRIES, type CountrySpec } from '@/config/countries';
import { BASE_UNITS, type UnitDefinition } from '@/config/units';
import { Kit, type Lod, type P3 } from '../kit';
import { MODELS } from '../models';

/** Most triangles a model may use close up, at middle distance and far away. */
const BUDGET: readonly number[] = [50_000, 6_000, 1_300];

const types = new Map<string, UnitDefinition>(Object.entries(BASE_UNITS));
for (const c of Object.values(COUNTRIES) as readonly CountrySpec[]) for (const u of c.exclusiveUnits) types.set(u.id, u);

const missing = [...types.keys()].filter((id) => !MODELS[id]);
assert.deepEqual(missing, [], `no 3D model for ${missing.join(', ')}: add it to game3d/units/models/index.ts`);
const stale = Object.keys(MODELS).filter((id) => !types.has(id));
assert.deepEqual(stale, [], `models for units that do not exist: ${stale.join(', ')}`);

for (const [id, unit] of types) {
  const m = MODELS[id];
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
    g.dispose();
  }
}
console.log(`units: ${types.size} models sound`);
