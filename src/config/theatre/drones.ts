/**
 * The FPV drones of World Crisis (MatchConfig.drones): what makes them fit a map on which ten tiles are a long way. The numbers are the
 * same for both sides, the names are each side's own (../arsenal/drones.ts), and the rules are those of every battle (src/engine/drones.ts).
 * Everything that decides a flight stands here, so that a change of ordinary battles does not change this war.
 */
import type { CountryId, StructureTypeId, UnitTypeId } from '@/shared/types';
import { DRONE_ROWS, DRONE_TEAM, FPV_DRONE, againstDrones, type AgainstDrones } from '../arsenal';
import type { PlayableCountryId, ResolvedUnit } from '../countries';
import type { UnitDefinition, WeaponDefinition } from '../units';
import { CHAIR_GROUND } from './chairs';

export const THEATRE_DRONES = Object.freeze({
  /** The team: its price, how many a side may have, how far it sends a drone, and its pause after each. */
  cost: 450,
  most: 2,
  reachTiles: 10,
  reloadTicks: 180,
  /** One launch, and how many of a side may be in the air. */
  launchCost: 130,
  aloft: 2,
  damage: 260,
  speed: 44,
  /** Ticks without a signal. */
  linkTicks: 11,
  /** Within so many tiles of a point defence hostile drones lose their signal. At 6 one would just get through. */
  jamTiles: 7,
});

/** Capitals and what the world lives on are no targets of a drone; nor is what stands in a neutral state, as nobody there is an enemy. */
const SPARED: readonly StructureTypeId[] = ['command_centre', 'oil_terminal'];

function arm(w: WeaponDefinition | null, rangeTiles: number): WeaponDefinition | null {
  return w && { ...w, damage: THEATRE_DRONES.damage, rangeTiles, spares: SPARED };
}

/** A side's team and its drone. */
export function theatreDrones(countryId: CountryId): { team: ResolvedUnit; drone: ResolvedUnit } {
  const N = THEATRE_DRONES;
  const names = DRONE_ROWS[countryId as PlayableCountryId];
  const resolved = (u: UnitDefinition): ResolvedUnit => ({ ...u, prerequisites: [], duty: CHAIR_GROUND, exclusive: false, replaces: null, appliedModifiers: [], ...(names && { native: { nation: countryId as PlayableCountryId } }) });
  const weapon = arm(DRONE_TEAM.weapon, N.reachTiles)!;
  return {
    team: resolved({
      ...DRONE_TEAM,
      name: names?.team.name ?? DRONE_TEAM.name,
      cost: N.cost,
      weapon: { ...weapon, cooldownTicks: N.reloadTicks, sends: { ...DRONE_TEAM.weapon!.sends!, count: 1, cost: N.launchCost, aloft: N.aloft } },
      mostOwned: { most: N.most },
    }),
    drone: resolved({
      ...FPV_DRONE,
      name: names?.drone.name ?? FPV_DRONE.name,
      cost: N.launchCost,
      speed: N.speed,
      weapon: arm(FPV_DRONE.weapon, 1),
      flight: { ...FPV_DRONE.flight!, linkTicks: N.linkTicks, reachTiles: N.reachTiles },
    }),
  };
}

/** What a unit has against drones: the same for both sides, but for the Safir, which carries a rocket tube and no gun. */
export const theatreGuard = (countryId: CountryId, unitId: UnitTypeId): AgainstDrones => againstDrones(unitId === 'recon_buggy' && countryId === 'iran' ? 'iran' : null, unitId);
