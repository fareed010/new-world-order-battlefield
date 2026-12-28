/**
 * Every unit type's model, army by army. A new unit in `src/config` needs an entry here; __checks__/units.ts says which is
 * missing. This table alone says what a nation's machine is like: `{ ...alike(attackHelicopter), russia: ka52 }` gives Russia
 * one of its own, and size, muzzle, eye and motion follow everywhere.
 */

import { ARMIES, type Army } from '../armies';
import { airGuard } from './airGuard';
import { talonVtol } from './aircraft';
import { apache, ka52, toufan, wildcat, z10 } from './helicopters';
import { fpvDrone } from './drone';
import { droneTeam, engineer, highlandRanger, jadeGuard, rifleman, rocketTrooper } from './infantry';
import { hoverTransport, riverMonitor } from './naval';
import { burke, gorshkov, markVI, missileMarkVI, moudge, raptor, river, seraj, type022, type055, type45 } from './warships';
import { alike, type ByArmy, type UnitModel } from './model';
import { raijinWalker } from './walker';
import { jackal2, jltv, mengshi, safir, tigrM } from './scouts';
import { dingoRaider, harvester, mcv } from './wheeled';
import { archer, fajr5, himars, phl16, prsmLauncher, tornadoS } from './rocketTrucks';
import { lightTank } from './lightTanks';
import { heavyTank } from './mainTanks';
import { HAULER, fitted } from './national';
import { bastionTank } from './tanks';
import { carrier, missileBoat, submarine } from './fleet';
import { ballisticLauncher, cruiseLauncher, droneLauncher, lucasLauncher, typhonLauncher } from './launchers';

export const MODELS: Readonly<Record<string, ByArmy>> = {
  rifleman,
  rocket_trooper: rocketTrooper,
  engineer,
  jade_guard: alike(jadeGuard),
  highland_ranger: alike(highlandRanger),
  light_tank: lightTank,
  heavy_tank: heavyTank,
  bastion_tank: alike(bastionTank),
  artillery: { usa: himars, united_kingdom: archer, russia: tornadoS, china: phl16, iran: fajr5 },
  recon_buggy: { usa: jltv, united_kingdom: jackal2, russia: tigrM, china: mengshi, iran: safir },
  dingo_raider: alike(dingoRaider),
  volna_battery: alike(tornadoS),
  zagros_battery: alike(fajr5),
  air_guard: airGuard,
  // MatchConfig.drones, off in every battle so far.
  drone_team: droneTeam,
  fpv_drone: alike(fpvDrone),
  attack_helicopter: { usa: apache, united_kingdom: wildcat, russia: ka52, china: z10, iran: toufan },
  talon_vtol: alike(talonVtol),
  raijin_walker: alike(raijinWalker),
  harvester: fitted(harvester, HAULER),
  mcv: alike(mcv),
  gunboat: { usa: markVI, united_kingdom: river, russia: raptor, china: type022, iran: seraj },
  river_monitor: alike(riverMonitor),
  destroyer: { usa: burke, united_kingdom: type45, russia: gorshkov, china: type055, iran: moudge },
  hover_transport: alike(hoverTransport),
  // The forces of World Crisis (src/config/theatre/forces.ts). A landing group sails as the transport it is.
  ballistic_launcher: { ...alike(ballisticLauncher), usa: prsmLauncher },
  cruise_launcher: { ...alike(cruiseLauncher), usa: typhonLauncher },
  drone_launcher: { ...alike(droneLauncher), usa: lucasLauncher },
  missile_boat: { ...alike(missileBoat), usa: missileMarkVI },
  submarine: alike(submarine),
  carrier: alike(carrier),
  landing_group: alike(hoverTransport),
};

/** Stands in for a type without a model, so a unit is never invisible. */
const FALLBACK_MODEL = lightTank;

/** One drawn shape: the type, and the first army that has just this model of it (`light_tank@russia`; `mcv@usa` where all have the same). */
export type ShapeId = `${string}@${Army}`;
export function shapeOf(typeId: string, army: Army): ShapeId {
  const models = MODELS[typeId] ?? FALLBACK_MODEL;
  return `${typeId}@${ARMIES.find((a) => models[a] === models[army])!}`;
}
/** The shapes a type is drawn in, one per different model. */
export const shapesOf = (typeId: string): ShapeId[] => [...new Set(ARMIES.map((army) => shapeOf(typeId, army)))];

export function modelOf(shape: ShapeId): UnitModel {
  const [typeId, army] = shape.split('@') as [string, Army];
  return (MODELS[typeId] ?? FALLBACK_MODEL)[army];
}

/** An army's model of a type; undefined for a type without one. */
export const modelFor = (typeId: string, army: Army): UnitModel | undefined => (MODELS as Partial<typeof MODELS>)[typeId]?.[army];
