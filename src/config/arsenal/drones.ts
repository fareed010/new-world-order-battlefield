/**
 * FPV drones (MatchConfig.drones; docs/loops/263-native-weapons-and-fpv.md, section 2): every number of them. The rules are in
 * src/engine/drones.ts. A nation with weapons of its own has a row in DRONE_ROWS, everybody else COMMON. Nothing here gets a
 * national bonus, longer guns or bigger fights: buildTechTree adds it last, as written.
 */

import type { StructureTypeId, UnitTypeId } from '@/shared/types';
import type { PlayableCountryId } from '../countries';
import type { DroneGun, UnitDefinition, WeaponDefinition } from '../units';

interface Named {
  name: string;
  description: string;
}
/** Trait and plural: as in NationalUnit (./types). */
type Own = Named & { trait: string; plural?: string };

/** One nation's drone and the team that sends it. */
export interface DroneRow<N extends Named = Own> {
  drone: N;
  team: N & { cost: number; reachTiles: number; reloadTicks: number; mostWithTechCenter: number };
  /** What one launch costs, how many it sends for that, and how many the nation may have in the air. */
  launch: { cost: number; count: number; aloft: number };
  /** Of each drone. */
  damage: number;
  speed: number;
  boostSpeed: number | null;
  turn: number;
  /** null = on a cable. */
  linkTicks: number | null;
}

const COMMON: DroneRow<Named> = {
  drone: { name: 'FPV Drone', description: 'Flies into what its team was sent at. It needs a signal until it commits to its target.' },
  team: {
    name: 'Drone Team', description: 'Sends a drone at what you order it to attack, three at most, then waits for your word. Somebody has to see the target. Weak up close.',
    cost: 160, reachTiles: 28, reloadTicks: 160, mostWithTechCenter: 3,
  },
  launch: { cost: 85, count: 1, aloft: 3 },
  damage: 340, speed: 44, boostSpeed: 60, turn: 4, linkTicks: 11,
};

/** Launches at one target before a team waits for a new order. */
const MOST_LAUNCHES = 3;

function unitsOf({ drone, team, launch, damage, speed, boostSpeed, turn, linkTicks }: DroneRow<Named>): { team: UnitDefinition; drone: UnitDefinition } {
  /** What a hit does, before the side of a vehicle it meets (BIG_FIGHTS). A team's card shows the same as its drone does. */
  const charge: Pick<WeaponDefinition, 'warhead' | 'damage' | 'vs' | 'targets' | 'splashTiles'> = {
    warhead: 'ap_rocket', damage, vs: { none: 40, light: 125, heavy: 200, structure: 30 }, targets: ['ground'], splashTiles: 0,
  };
  return {
    drone: {
      id: 'fpv_drone',
      name: drone.name,
      description: drone.description,
      category: 'aircraft',
      producedBy: 'barracks',
      prerequisites: [],
      cost: Math.floor(launch.cost / launch.count),
      buildTimeTicks: 1,
      hp: 60,
      armor: 0,
      armorClass: 'air',
      speed,
      sightTiles: 5,
      weapon: { ...charge, rangeTiles: 1, cooldownTicks: 1 },
      flight: { ticks: 400, linkTicks, reachTiles: team.reachTiles, turn, committedTurn: 2, boostSpeed },
    },
    team: {
      id: 'drone_team',
      name: team.name,
      description: team.description,
      category: 'infantry',
      producedBy: 'barracks',
      prerequisites: ['barracks', 'radar'],
      cost: team.cost,
      buildTimeTicks: 160,
      hp: 100,
      armor: 0,
      armorClass: 'none',
      speed: 16,
      sightTiles: 5,
      weapon: { ...charge, rangeTiles: team.reachTiles, cooldownTicks: team.reloadTicks, sends: { unit: 'fpv_drone', count: launch.count, cost: launch.cost, most: MOST_LAUNCHES, aloft: launch.aloft } },
      mostOwned: { most: 1, with: { structure: 'tech_center', most: team.mostWithTechCenter } },
    },
  };
}

export const { team: DRONE_TEAM, drone: FPV_DRONE } = unitsOf(COMMON);

/** No source confirms one type for China or Britain: their names say what it is. */
export const DRONE_ROWS: Readonly<Partial<Record<PlayableCountryId, DroneRow>>> = {
  usa: {
    drone: { name: 'Archer FPV', trait: 'Deep into jamming', description: 'Holds on without a signal for longer than other radio drones. Flown by hand, it gets through the jammer of a vehicle.' },
    team: {
      name: 'Archer FPV Team', trait: 'Deep into jamming', description: 'Its drone holds on without a signal for longer than other radio drones. Three launches at what you order it to attack, then it waits. Somebody has to see the target.',
      cost: 160, reachTiles: 32, reloadTicks: 160, mostWithTechCenter: 3,
    },
    launch: { cost: 85, count: 1, aloft: 3 },
    damage: 340, speed: 44, boostSpeed: 60, turn: 4, linkTicks: 14,
  },
  china: {
    drone: { name: 'Flight FPV', trait: 'Comes in threes', description: 'One of three that fly together. Each is weak: what they do is wear out the guns.' },
    team: {
      name: 'FPV Flight Team', trait: 'Sends three', description: 'Every launch sends three small drones, for one price: they wear out the guns at the target. Three launches, then it waits. Somebody has to see the target.',
      cost: 160, reachTiles: 28, reloadTicks: 200, mostWithTechCenter: 2,
    },
    launch: { cost: 85, count: 3, aloft: 6 },
    damage: 130, speed: 44, boostSpeed: 60, turn: 4, linkTicks: 9,
  },
  united_kingdom: {
    drone: { name: 'Strike FPV', trait: 'Fastest drone', description: 'Quick from the crew to the hit: less time for guns to stop it.' },
    team: {
      name: 'Strike FPV Team', trait: 'Fastest drones', description: 'Its drones are quick: guns have little time to stop them. Three launches, then it waits. Somebody has to see the target.',
      cost: 160, reachTiles: 30, reloadTicks: 160, mostWithTechCenter: 3,
    },
    launch: { cost: 85, count: 1, aloft: 3 },
    damage: 300, speed: 48, boostSpeed: 64, turn: 4, linkTicks: 11,
  },
  russia: {
    drone: { name: 'KVN "Prince Vandal"', plural: 'KVN "Prince Vandal" Drones', trait: 'Nothing jams it', description: 'Flies on a thread of glass: no jammer stops it. Slow, without a boost, and it falls when its crew is gone.' },
    team: {
      name: 'KVN Drone Team', trait: 'Nothing jams it', description: 'Its drone flies on a thread of glass that no jammer stops, but slowly. Three launches at what you order it to attack, then it waits. Somebody has to see the target.',
      cost: 160, reachTiles: 28, reloadTicks: 180, mostWithTechCenter: 3,
    },
    launch: { cost: 85, count: 1, aloft: 3 },
    damage: 360, speed: 38, boostSpeed: null, turn: 3, linkTicks: null,
  },
  iran: {
    drone: { name: 'Army FPV', trait: 'Cheap to lose', description: 'Simple and cheap, made for many tries. A jammer stops it almost at once.' },
    team: {
      name: 'Army FPV Team', trait: 'Cheapest to send', description: 'Cheap drones and a short reload, for many tries. Any jammer stops them. Three launches, then it waits. Somebody has to see the target.',
      cost: 140, reachTiles: 28, reloadTicks: 120, mostWithTechCenter: 3,
    },
    launch: { cost: 60, count: 1, aloft: 3 },
    damage: 210, speed: 44, boostSpeed: 60, turn: 4, linkTicks: 6,
  },
};

/** The team and the drone this nation has; `row` = its own one, for what a definition does not hold: trait and plural. */
export function dronesOf(nation: PlayableCountryId | null): { team: UnitDefinition; drone: UnitDefinition; row: DroneRow | null } {
  const row = (nation && DRONE_ROWS[nation]) ?? null;
  return row ? { ...unitsOf(row), row } : { team: DRONE_TEAM, drone: FPV_DRONE, row };
}

/** The same for every drone. Ticks before contact are reckoned at its plain speed, so a boost changes no distance. */
export const DRONE_RULES = {
  /** Drones of one launch fly in file, so far apart: all on the course that was reckoned before, and none hidden in another. In subtiles. */
  fileGap: 192,
  /** Contact: so near to the middle of a unit, or to the wall of a building, in subtiles. */
  contact: 128,
  wallContact: 58,
  /** The box locks this long before contact, on what lies within `cone` (256 = full circle) of the nose. */
  lockTicks: 50,
  cone: 18,
  /** From here a pilot may commit, and a press this much too early still counts. */
  commitTicks: 30,
  earlyTicks: 8,
  /** Without a pilot it commits by itself. */
  ownCommitTicks: 24,
  /** Committed, it has slipped past once it is this much further away than it was, in subtiles. */
  slip: 90,
  /** Right after the launch a press does nothing: a double tap is no decision. */
  deafTicks: 10,
  /** Further from its team than its reach and this, there is no signal. */
  spareTiles: 4,
  /** Its target's nation sees it from so long before contact: 4 s, and the wait for the next look at the fog. */
  lightTicks: 84,
  /** An order that cannot go on (nobody sees the target, or no money) is given up after this long. */
  waitTicks: 200,
  /** Damage of a drone gun that a player aims himself, percent. */
  handGunPct: 200,
} as const;

// How many drones arrive beside which escort: src/engine/__checks__/droneArrival.ts.
const ROOF_GUN: DroneGun = { damage: 20, ticks: 72, reachTiles: 5 };
const SCOUT_GUN: DroneGun = { damage: 20, ticks: 36, reachTiles: 5 };
const SHIP_GUN: DroneGun = { damage: 30, ticks: 24, reachTiles: 6 };

/** What a unit has against drones; `says` stands after its description. */
export interface AgainstDrones {
  gun?: DroneGun;
  /** The circle, in tiles, in which hostile radio drones lose their signal. */
  jamsTiles?: number;
  says?: string;
}

/** Who shoots at drones. Missile troops, artillery, harvesters and the rest have nothing: they need company. */
const COMMON_GUNS: Readonly<Record<UnitTypeId, AgainstDrones>> = {
  rifleman: { gun: ROOF_GUN },
  light_tank: { gun: ROOF_GUN },
  heavy_tank: { gun: ROOF_GUN },
  bastion_tank: { gun: ROOF_GUN },
  recon_buggy: { gun: SCOUT_GUN },
  gunboat: { gun: SHIP_GUN },
  river_monitor: { gun: SHIP_GUN },
  destroyer: { gun: SHIP_GUN },
  air_guard: { gun: { damage: 30, ticks: 20, reachTiles: 8 }, jamsTiles: 7, says: 'It also shoots down drones, and jams radio drones close by.' },
};
/** What a nation's own weapon has instead; the Safir carries a missile and no gun. */
const OWN_GUNS: Readonly<Partial<Record<PlayableCountryId, Readonly<Record<UnitTypeId, AgainstDrones>>>>> = {
  usa: { heavy_tank: { gun: ROOF_GUN, says: 'The same charges stop drones.' } },
  china: { air_guard: { gun: { damage: 30, ticks: 20, reachTiles: 7, splashTiles: 2 }, jamsTiles: 7, says: 'Its shells burst among drones and hit all that fly close together. It jams radio drones close by.' } },
  united_kingdom: {
    air_guard: { gun: { damage: 60, ticks: 56, reachTiles: 9 }, says: 'It also shoots down drones from far away, one at a time. It has no jammer.' },
    attack_helicopter: { gun: SCOUT_GUN, says: 'It also shoots at drones.' },
  },
  russia: { air_guard: { gun: { damage: 30, ticks: 18, reachTiles: 8 }, jamsTiles: 7, says: 'It also shoots down drones, and jams radio drones close by.' } },
  iran: {
    recon_buggy: {},
    air_guard: { gun: { damage: 60, ticks: 80, reachTiles: 7 }, says: 'It also shoots down drones, with a long pause after every shot. It has no jammer.' },
  },
};
/** `nation`: null = the common arms. */
export const againstDrones = (nation: PlayableCountryId | null, unitId: UnitTypeId): AgainstDrones => (nation && OWN_GUNS[nation]?.[unitId]) ?? COMMON_GUNS[unitId] ?? {};
export const POSTS_AGAINST_DRONES: Readonly<Record<StructureTypeId, AgainstDrones>> = { gun_turret: { gun: { damage: 20, ticks: 40, reachTiles: 7 } }, radar: { jamsTiles: 10 } };
