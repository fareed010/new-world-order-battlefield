/**
 * FPV drones (MatchConfig.drones; docs/loops/263-native-weapons-and-fpv.md, section 2): every number of them. The rules are in
 * src/engine/drones.ts. One common radio drone and one set of drone guns for all nations; a nation's own are to come. Nothing
 * here gets a national bonus, longer guns or bigger fights: buildTechTree adds it last, as written.
 */

import type { StructureTypeId, UnitTypeId } from '@/shared/types';
import type { DroneGun, UnitDefinition, WeaponDefinition } from '../units';

/** What a launch costs, which is also what the drone is worth. */
const LAUNCH_COST = 130;
/** What a hit does, before the side of a vehicle it meets (BIG_FIGHTS). A team's card shows the same as its drone does. */
const CHARGE: Pick<WeaponDefinition, 'warhead' | 'damage' | 'vs' | 'targets' | 'splashTiles'> = {
  warhead: 'ap_rocket', damage: 190, vs: { none: 40, light: 125, heavy: 200, structure: 30 }, targets: ['ground'], splashTiles: 0,
};

export const FPV_DRONE: UnitDefinition = {
  id: 'fpv_drone',
  name: 'FPV Drone',
  description: 'Flies into what its team was sent at. It needs a signal until it commits to its target.',
  category: 'aircraft',
  producedBy: 'barracks',
  prerequisites: [],
  cost: LAUNCH_COST,
  buildTimeTicks: 1,
  hp: 60,
  armor: 0,
  armorClass: 'air',
  speed: 44,
  sightTiles: 5,
  weapon: { ...CHARGE, rangeTiles: 1, cooldownTicks: 1 },
  hunts: { harvester: 60 },
  flight: { ticks: 400, linkTicks: 11, reachTiles: 28, turn: 4, committedTurn: 2, boostSpeed: 60 },
};

export const DRONE_TEAM: UnitDefinition = {
  id: 'drone_team',
  name: 'Drone Team',
  description: 'Sends a drone at what you order it to attack, three at most, then waits for your word. Somebody has to see the target. Weak up close.',
  category: 'infantry',
  producedBy: 'barracks',
  prerequisites: ['barracks', 'radar'],
  cost: 450,
  buildTimeTicks: 160,
  hp: 100,
  armor: 0,
  armorClass: 'none',
  speed: 12,
  sightTiles: 5,
  weapon: { ...CHARGE, rangeTiles: 28, cooldownTicks: 180, sends: { unit: FPV_DRONE.id, count: 1, cost: LAUNCH_COST, most: 3, aloft: 3 } },
  mostOwned: { most: 1, with: { structure: 'tech_center', most: 3 } },
};

/** The same for every drone. Ticks before contact are reckoned at its plain speed, so a boost changes no distance. */
export const DRONE_RULES = {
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

/** Who shoots at drones. Missile troops, artillery, harvesters and the rest have nothing: they need company. */
export const DRONE_GUNS: Readonly<Record<UnitTypeId, DroneGun>> = {
  rifleman: ROOF_GUN,
  light_tank: ROOF_GUN,
  heavy_tank: ROOF_GUN,
  bastion_tank: ROOF_GUN,
  recon_buggy: SCOUT_GUN,
  dingo_raider: SCOUT_GUN,
  gunboat: SHIP_GUN,
  river_monitor: SHIP_GUN,
  destroyer: SHIP_GUN,
  air_guard: { damage: 30, ticks: 20, reachTiles: 8 },
};
/** A scout with a missile instead of a gun has none. */
export const droneGunOf = (u: Pick<UnitDefinition, 'id' | 'category' | 'weapon'>): DroneGun | undefined =>
  DRONE_GUNS[u.id] === SCOUT_GUN && u.weapon?.warhead !== 'small_arms' ? undefined : DRONE_GUNS[u.id];
export const DRONE_POSTS: Readonly<Record<StructureTypeId, DroneGun>> = { gun_turret: { damage: 20, ticks: 40, reachTiles: 7 } };

/** The circle, in tiles, in which hostile radio drones lose their signal. */
export const DRONE_JAMMERS: Readonly<Record<UnitTypeId | StructureTypeId, number>> = { air_guard: 7, radar: 10 };
