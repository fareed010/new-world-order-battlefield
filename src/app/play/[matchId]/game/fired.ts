/** One shot as the picture and the sound have it: what this gun fires at this target. */

import { firedAt } from '@/app/arsenal';
import type { Heard } from '@/app/arsenal/arms';
import type { DamageClass } from '@/config/units';
import { wasStopped, type Entity, type Simulation } from '@/engine';
import type { ShotFx } from './renderer';

type Defs = Pick<Simulation, 'getUnitDef' | 'getStructureDef'>;

/** The class a shot at this one is scaled against (vsPct), as in the simulation. */
export function damageClassOf(sim: Defs, e: Entity): DamageClass {
  return e.kind === 'structure' ? (sim.getStructureDef(e)?.armorClass ?? 'structure') : (sim.getUnitDef(e)?.armorClass ?? 'none');
}

/** Null = unarmed. `at`: the class of what it fired at (damageClassOf), or null for the ground. */
export function firedOf(sim: Defs, shooter: Entity, at: DamageClass | null): (Pick<ShotFx, 'warhead' | 'splashTiles' | 'damage' | 'at'> & { heard: Heard | null }) | null {
  const def = shooter.kind === 'unit' ? sim.getUnitDef(shooter) : undefined;
  const w = def?.weapon ?? (shooter.kind === 'structure' ? sim.getStructureDef(shooter)?.weapon : null);
  // A team lets a drone go, and that flies by itself: no shot crosses the map. What a drone does at its end is told by its flight.
  if (!w || w.sends || shooter.flight) return null;
  // Whatever active protection met was a missile, whichever weapon had its turn.
  const turn = wasStopped(shooter, shooter.lastFireTargetId) ? 0 : Math.floor(shooter.lastFireTick / w.cooldownTicks);
  const fired = def ? firedAt(def, w, at, turn) : null;
  return { warhead: fired?.warhead ?? w.warhead, splashTiles: w.splashTiles, damage: w.damage, at, heard: fired };
}
