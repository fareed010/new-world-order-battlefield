/**
 * Structure models against the config: every type stays inside its footprint, has a foundation, keeps to the
 * triangle budget, and every armed type can say where its shots leave from.
 */
import { BASE_STRUCTURES, type StructureDefinition } from '@/config/structures';
import { Kit } from '../kit';
import { MODEL_IDS, modelOf } from '../models';

const MAX_CORE = 6500;
const MAX_DETAIL = 8000;
/** Moving and hanging parts (crane jibs, turret barrels) may swing this far over the edge, in tiles. */
const OVERHANG = 0.12;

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
  check(k.fires.length > 0, `${id}: nowhere to burn (Kit.fire)`);
}

if (failures.length) {
  console.error(failures.map((f) => `FAIL ${f}`).join('\n'));
  process.exit(1);
}
console.log(`structure models OK: ${MODEL_IDS.length} types`);
