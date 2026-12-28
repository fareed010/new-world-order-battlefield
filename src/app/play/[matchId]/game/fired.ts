/** One shot as the picture and the sound have it: what this gun fires at this target. */

import { firedAt } from '@/app/arsenal';
import type { SfxId } from '@/app/audio/catalog';
import type { DamageClass } from '@/config/units';
import type { Entity, Simulation } from '@/engine';
import type { ShotFx } from './renderer';

type Defs = Pick<Simulation, 'getUnitDef' | 'getStructureDef'>;

/** The class a shot at this one is scaled against (vsPct), as in the simulation. */
export function damageClassOf(sim: Defs, e: Entity): DamageClass {
  return e.kind === 'structure' ? (sim.getStructureDef(e)?.armorClass ?? 'structure') : (sim.getUnitDef(e)?.armorClass ?? 'none');
}

/** Null = unarmed. `at`: the class of what it fired at (damageClassOf), or null for the ground. */
export function firedOf(sim: Defs, shooter: Entity, at: DamageClass | null): (Pick<ShotFx, 'warhead' | 'splashTiles' | 'damage' | 'at'> & { report: SfxId | null }) | null {
  const def = shooter.kind === 'unit' ? sim.getUnitDef(shooter) : undefined;
  const w = def?.weapon ?? (shooter.kind === 'structure' ? sim.getStructureDef(shooter)?.weapon : null);
  if (!w) return null;
  const fired = def ? firedAt(def, w, at) : null;
  return { warhead: fired?.warhead ?? w.warhead, splashTiles: w.splashTiles, damage: w.damage, at, report: fired?.report ?? null };
}
