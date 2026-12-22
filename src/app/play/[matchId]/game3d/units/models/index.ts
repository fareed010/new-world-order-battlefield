/** Every unit type's model. A new unit in `src/config` needs an entry here; __checks__/units.ts says which is missing. */

import { attackHelicopter, talonVtol } from './aircraft';
import { engineer, highlandRanger, jadeGuard, rifleman, rocketTrooper } from './infantry';
import { destroyer, gunboat, hoverTransport, riverMonitor } from './naval';
import type { UnitModel } from './model';
import { raijinWalker } from './walker';
import { dingoRaider, harvester, mcv, reconBuggy, volnaBattery, zagrosBattery } from './wheeled';
import { artillery, bastionTank, heavyTank, lightTank } from './tanks';

export const MODELS: Readonly<Record<string, UnitModel>> = {
  rifleman,
  rocket_trooper: rocketTrooper,
  engineer,
  jade_guard: jadeGuard,
  highland_ranger: highlandRanger,
  light_tank: lightTank,
  heavy_tank: heavyTank,
  bastion_tank: bastionTank,
  artillery,
  recon_buggy: reconBuggy,
  dingo_raider: dingoRaider,
  volna_battery: volnaBattery,
  zagros_battery: zagrosBattery,
  attack_helicopter: attackHelicopter,
  talon_vtol: talonVtol,
  raijin_walker: raijinWalker,
  harvester,
  mcv,
  gunboat,
  river_monitor: riverMonitor,
  destroyer,
  hover_transport: hoverTransport,
};

/** Stands in for a type without a model, so a unit is never invisible. */
export const FALLBACK_MODEL = lightTank;
