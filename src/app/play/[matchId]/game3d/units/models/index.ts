/** Every unit type's model. A new unit in `src/config` needs an entry here; __checks__/units.ts says which is missing. */

import type { Army } from '../armies';
import { attackHelicopter, talonVtol } from './aircraft';
import { engineer, highlandRanger, jadeGuard, rifleman, rocketTrooper } from './infantry';
import { destroyer, gunboat, hoverTransport, riverMonitor } from './naval';
import type { UnitModel } from './model';
import { raijinWalker } from './walker';
import { dingoRaider, harvester, mcv, reconBuggy, volnaBattery, zagrosBattery } from './wheeled';
import { lightTank } from './lightTanks';
import { heavyTank } from './mainTanks';
import { BUGGY, HAULER, HOWITZER, fitted } from './national';
import { artillery, bastionTank } from './tanks';
import { carrier, missileBoat, submarine } from './fleet';
import { ballisticLauncher, cruiseLauncher, droneLauncher } from './launchers';

export const MODELS: Readonly<Record<string, UnitModel>> = {
  rifleman,
  rocket_trooper: rocketTrooper,
  engineer,
  jade_guard: jadeGuard,
  highland_ranger: highlandRanger,
  light_tank: lightTank,
  heavy_tank: heavyTank,
  bastion_tank: bastionTank,
  artillery: fitted(artillery, HOWITZER),
  recon_buggy: fitted(reconBuggy, BUGGY),
  dingo_raider: dingoRaider,
  volna_battery: volnaBattery,
  zagros_battery: zagrosBattery,
  attack_helicopter: attackHelicopter,
  talon_vtol: talonVtol,
  raijin_walker: raijinWalker,
  harvester: fitted(harvester, HAULER),
  mcv,
  gunboat,
  river_monitor: riverMonitor,
  destroyer,
  hover_transport: hoverTransport,
  // The forces of World Crisis (src/config/theatre/forces.ts). A landing group sails as the transport it is.
  ballistic_launcher: ballisticLauncher,
  cruise_launcher: cruiseLauncher,
  drone_launcher: droneLauncher,
  missile_boat: missileBoat,
  submarine,
  carrier,
  landing_group: hoverTransport,
};

/** Stands in for a type without a model, so a unit is never invisible. */
export const FALLBACK_MODEL = lightTank;

const NATIONAL = '@';
/** What one drawn shape goes by: the type, and the army that builds it where armies differ (`light_tank@russia`). */
export const shapeOf = (typeId: string, army: Army): string => ((MODELS[typeId] ?? FALLBACK_MODEL).armies ? `${typeId}${NATIONAL}${army}` : typeId);

const national = new Map<string, UnitModel>();
/** The model of a shape: its type's, with that army's build. */
export function modelOf(shape: string): UnitModel {
  let m = national.get(shape);
  if (!m) {
    const [typeId, army] = shape.split(NATIONAL) as [string, Army | undefined];
    const base = MODELS[typeId] ?? FALLBACK_MODEL;
    m = army && base.armies ? { ...base, build: base.armies[army] } : base;
    national.set(shape, m);
  }
  return m;
}
