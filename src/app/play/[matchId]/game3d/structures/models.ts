/** Which model stands for which structure type. A type added to the config fails to compile until it has one. */

import { BASE_STRUCTURES, type BaseStructureId } from '@/config/structures';
import type { ModelSpec } from './batch';
import type { Kit } from './kit';
import { airfield, barracks, constructionYard, navalYard, powerPlant, refinery, techCenter, warFactory } from './modelsBase';
import { borderCheckpoint, gunTurret, hospital, missileEmplacement, oilDerrick, radar, radarTower, superweaponSite } from './modelsField';

export interface StructureModel extends ModelSpec {
  /** Height of the main roof, for bars, labels, hits and scaffolding. */
  readonly roof: number;
}

const MODELS: Readonly<Record<BaseStructureId, { build: (k: Kit) => void; roof: number }>> = {
  construction_yard: { build: constructionYard, roof: 1.05 },
  power_plant: { build: powerPlant, roof: 1.2 },
  barracks: { build: barracks, roof: 0.7 },
  refinery: { build: refinery, roof: 1.1 },
  war_factory: { build: warFactory, roof: 1.1 },
  radar: { build: radar, roof: 1.1 },
  airfield: { build: airfield, roof: 0.65 },
  naval_yard: { build: navalYard, roof: 0.95 },
  tech_center: { build: techCenter, roof: 1.3 },
  superweapon_site: { build: superweaponSite, roof: 1.1 },
  gun_turret: { build: gunTurret, roof: 0.42 },
  missile_emplacement: { build: missileEmplacement, roof: 0.62 },
  oil_derrick: { build: oilDerrick, roof: 0.85 },
  hospital: { build: hospital, roof: 1.0 },
  radar_tower: { build: radarTower, roof: 2.0 },
  border_checkpoint: { build: borderCheckpoint, roof: 0.75 },
};

export const MODEL_IDS = Object.keys(MODELS) as BaseStructureId[];

export function modelOf(id: BaseStructureId): StructureModel {
  const { w, h } = BASE_STRUCTURES[id].footprint;
  return { ...MODELS[id], w, d: h };
}
