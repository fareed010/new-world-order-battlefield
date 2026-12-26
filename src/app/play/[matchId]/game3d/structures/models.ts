/** Which model stands for which structure type. A type added to the config fails to compile until it has one. */

import { defOf, type StructureTypeId } from './kinds';
import type { ModelSpec } from './batch';
import type { Kit } from './kit';
import { airfield, barracks, constructionYard, navalYard, powerPlant, refinery, techCenter, warFactory } from './modelsBase';
import { borderCheckpoint, gunTurret, hospital, missileEmplacement, oilDerrick, radar, radarTower, superweaponSite } from './modelsField';
import { airBase, armyBase, commandCentre, earlyRadar, fleetAnchorage, forwardBase, missileGarrison, navalBase, oilTerminal, samLong, samMedium, samPoint, seaPost } from './modelsTheatre';

export interface StructureModel extends ModelSpec {
  /** Height of the main roof, for bars, labels, hits and scaffolding. */
  readonly roof: number;
}

const MODELS: Readonly<Record<StructureTypeId, { build: (k: Kit) => void; roof: number }>> = {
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
  command_centre: { build: commandCentre, roof: 1.2 },
  air_base: { build: airBase, roof: 0.7 },
  naval_base: { build: navalBase, roof: 0.75 },
  fleet_anchorage: { build: fleetAnchorage, roof: 0.7 },
  army_base: { build: armyBase, roof: 0.75 },
  missile_garrison: { build: missileGarrison, roof: 0.6 },
  early_radar: { build: earlyRadar, roof: 1.15 },
  oil_terminal: { build: oilTerminal, roof: 0.6 },
  sea_post: { build: seaPost, roof: 0.6 },
  sam_point: { build: samPoint, roof: 0.32 },
  sam_medium: { build: samMedium, roof: 0.6 },
  sam_long: { build: samLong, roof: 0.95 },
  forward_base: { build: forwardBase, roof: 0.5 },
};

export const MODEL_IDS = Object.keys(MODELS) as StructureTypeId[];

export function modelOf(id: StructureTypeId): StructureModel {
  const { w, h } = defOf(id).footprint;
  return { ...MODELS[id], w, d: h };
}
