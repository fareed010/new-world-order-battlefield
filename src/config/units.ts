/**
 * Base unit blueprints shared by every country.
 *
 * Determinism rules (see CLAUDE.md):
 * - Every numeric stat is an integer. No fractional values anywhere.
 * - Distances are in whole tiles; movement speed is in fixed-point subtiles per tick.
 * - Times are in simulation ticks (MatchConfig.tickRateHz, currently 20 Hz).
 */

import type { UnitTypeId } from '@/shared/types';
import type { BatteryId, FlightKind } from './theatre/types';
import { ROLE_MILITARY, ROLE_MINING, ROLE_PREMIER, type RoleMask } from '@/shared/roles';

/** Fixed-point resolution: one tile = 256 subtiles. Engine positions use subtiles. */
export const SUBTILES_PER_TILE = 256;

export type UnitCategory = 'infantry' | 'vehicle' | 'aircraft' | 'naval';

/** Structures that produce units. Full structure blueprints will live in /src/config/structures.ts. */
export type ProductionStructureId = 'barracks' | 'war_factory' | 'airfield' | 'naval_yard';

export type ArmorClass = 'none' | 'light' | 'heavy' | 'air';

/** What a weapon is allowed to shoot at. */
export type TargetLayer = 'ground' | 'air';

/**
 * Warheads: what a weapon is good against. A shot's damage is scaled by WARHEAD_VS (integer
 * percent) for the target's armour class (structures: 'structure') before armour reduces it.
 */
export type WarheadId = 'small_arms' | 'ap_rocket' | 'cannon' | 'he_shell';
/** The class a warhead is scaled against: a unit's armorClass, or 'structure'. */
export type DamageClass = ArmorClass | 'structure';

export const WARHEAD_VS: Readonly<Record<WarheadId, Readonly<Record<DamageClass, number>>>> = {
  // Rifles, machine guns: shred infantry, scratch armour.
  small_arms: { none: 100, light: 50, heavy: 20, air: 100, structure: 40 },
  // Anti-tank / anti-air rockets: weak against infantry.
  ap_rocket: { none: 40, light: 125, heavy: 200, air: 150, structure: 75 },
  // Tank guns: good all-round, best against armour and infantry in the open.
  cannon: { none: 125, light: 100, heavy: 100, air: 100, structure: 80 },
  // Artillery / naval shells: siege, soft targets.
  he_shell: { none: 100, light: 80, heavy: 50, air: 100, structure: 125 },
};

/** Percent of its damage that a weapon does to this class, before armour. */
export const vsPct = (w: Pick<WeaponDefinition, 'warhead' | 'vs'>, cls: DamageClass): number => w.vs?.[cls] ?? WARHEAD_VS[w.warhead][cls];

/** What a shot of this weapon at this class is to active protection; null = bullets and shells, which nothing stops. */
export const incomingOf = (w: Pick<WeaponDefinition, 'warhead' | 'missileAt'>, cls: DamageClass): Incoming | null => (w.warhead === 'ap_rocket' || w.missileAt?.includes(cls) ? 'rocket' : null);

/** Player-facing matchup line per warhead (HUD tooltips). */
export const WARHEAD_MATCHUP: Readonly<Record<WarheadId, string>> = {
  small_arms: 'Strong vs infantry, weak vs vehicles',
  ap_rocket: 'Strong vs vehicles and aircraft, weak vs infantry',
  cannon: 'Strong vs vehicles and infantry',
  he_shell: 'Strong vs structures and infantry, weak vs heavy armor',
};

/** What active protection can stop: a rocket or missile, or a drone. */
export type Incoming = 'rocket' | 'drone';
export interface Protection {
  against: readonly Incoming[];
  /** So many of them, one each. */
  charges: number;
  /** All of them are back after so many ticks without a hit. */
  refillTicks: number;
}

export interface WeaponDefinition {
  /** Damage per shot (integer), before the warhead's percent for the target's class. */
  damage: number;
  /** What it is good against (WARHEAD_VS). */
  warhead: WarheadId;
  /** Percent by the target's class instead of its warhead's, for the classes named here. Read through vsPct. */
  vs?: Readonly<Partial<Record<DamageClass, number>>>;
  /** Buildings it is never sent at (World Crisis: ./theatre/drones). Read through mayHit. */
  spares?: readonly string[];
  /** It fires a missile at targets of these classes, whatever its warhead: active protection stops that. Read through incomingOf. */
  missileAt?: readonly DamageClass[];
  /** It comes down on the roof: the same damage whatever side of a vehicle it meets. */
  topAttack?: true;
  /** Range in whole tiles. Read through reachTo and its neighbours (./reach). */
  rangeTiles: number;
  /** Another range against aircraft or buildings, in whole tiles. */
  rangeVs?: Readonly<{ air?: number; structure?: number }>;
  /** How far a player's own aim carries it, in whole tiles, weaker with distance (MatchConfig.longGuns). Absent = DRIVEN_BONUS.rangePct. */
  aimedRangeTiles?: number;
  /** Ticks between shots. */
  cooldownTicks: number;
  targets: readonly TargetLayer[];
  /** Splash radius in tiles; 0 = single target. */
  splashTiles: number;
  /** A shot launches these instead of doing damage, and only at what somebody ordered it to attack (src/engine/drones.ts). */
  sends?: Launch;
}

export interface Launch {
  unit: UnitTypeId;
  /** So many at once, for one price. */
  count: number;
  /** Credits. */
  cost: number;
  /** After so many launches at one target it waits for a new order. */
  most: number;
  /** A nation has at most so many of them in the air. */
  aloft: number;
}

/** It always flies forward and ends in its target (src/engine/drones.ts). Turns are in steps of 256 to a full circle, a tick. */
export interface Flight {
  /** In the air at most. */
  ticks: number;
  /** So long it can do without a signal; null = on a cable, which nothing jams. */
  linkTicks: number | null;
  reachTiles: number;
  turn: number;
  /** Once committed it only corrects its course. */
  committedTurn: number;
  /** Subtiles per tick with the ability `boost`; null = it has none. */
  boostSpeed: number | null;
}

/** A small second weapon that fires at drones on a rhythm of its own, whatever the unit does; no other weapon can hit one. */
export interface DroneGun {
  damage: number;
  ticks: number;
  reachTiles: number;
  /** Every drone within so many tiles of the one it hits. */
  splashTiles?: number;
}

export interface UnitDefinition {
  id: UnitTypeId;
  name: string;
  description: string;
  category: UnitCategory;
  producedBy: ProductionStructureId;
  /** Structures (by id) that must exist before this unit can be queued. */
  prerequisites: readonly string[];
  /** Credits. */
  cost: number;
  buildTimeTicks: number;
  hp: number;
  /** Percent damage reduction, 0..MAX_ARMOR. */
  armor: number;
  armorClass: ArmorClass;
  /** Subtiles moved per tick (see SUBTILES_PER_TILE). */
  speed: number;
  /** Vision radius in tiles. */
  sightTiles: number;
  /** null = unarmed (engineers, harvesters, MCV). */
  weapon: WeaponDefinition | null;
  /** Active protection: what is aimed at it and stopped (src/engine/protection.ts). */
  guards?: Protection;
  // MatchConfig.drones only (./arsenal/drones):
  flight?: Flight;
  droneGun?: DroneGun;
  /** Hostile radio drones have no signal within so many tiles. */
  jamsTiles?: number;
  /** A nation may own so many, those in training counted; more with this structure. */
  mostOwned?: { readonly most: number; readonly with?: { readonly structure: string; readonly most: number } };
  /** Can capture neutral tech buildings (consumed on capture). */
  canCapture?: boolean;
  /** 'naval' = moves on open water and rivers only (default: ground or air by category). */
  movement?: 'naval';
  /** Transports: how many infantry/vehicles fit inside (each takes one slot). */
  transportCapacity?: number;
  /**
   * Roles allowed to command / queue this unit (src/shared/roles.ts bits; design (a), (c)).
   * Absent = Chief of Defence only. Read through unitDuty() in src/config/roles.ts.
   */
  duty?: RoleMask;
  // World Crisis only (src/config/theatre/forces.ts):
  /** What it carries to launch when fully loaded. */
  launches?: Readonly<Partial<Record<FlightKind, number>>>;
  airDefence?: BatteryId;
  /** Seen only from nearby, or for a while after it launched. */
  stealth?: true;
  /** What is aboard when it is produced. */
  carries?: readonly { readonly unitTypeId: UnitTypeId; readonly count: number }[];
  /** Its weapon hits only ships. */
  naturalPrey?: 'ships';
  /** What its weapon is made to hunt: percent of its damage against a type. */
  hunts?: Readonly<Record<UnitTypeId, number>>;
}

/** Hard cap on armor after all modifiers so no unit becomes invulnerable. */
export const MAX_ARMOR = 80;

/** Numeric stats that country passives / overrides may modify. */
export const MODIFIABLE_UNIT_STATS = ['cost', 'buildTimeTicks', 'hp', 'armor', 'speed', 'sightTiles'] as const;
export type ModifiableUnitStat = (typeof MODIFIABLE_UNIT_STATS)[number];

export const MODIFIABLE_WEAPON_STATS = ['damage', 'rangeTiles', 'cooldownTicks', 'splashTiles'] as const;
export type ModifiableWeaponStat = (typeof MODIFIABLE_WEAPON_STATS)[number];

const def = (u: UnitDefinition): UnitDefinition => u;

export const BASE_UNITS = {
  rifleman: def({
    id: 'rifleman',
    name: 'Rifleman',
    description: 'Cheap general-purpose infantry.',
    category: 'infantry',
    producedBy: 'barracks',
    prerequisites: ['barracks'],
    cost: 100,
    buildTimeTicks: 100,
    hp: 125,
    armor: 0,
    armorClass: 'none',
    speed: 15,
    sightTiles: 5,
    weapon: { warhead: 'small_arms', damage: 15, rangeTiles: 4, cooldownTicks: 20, targets: ['ground'], splashTiles: 0 },
  }),
  rocket_trooper: def({
    id: 'rocket_trooper',
    name: 'Rocket Trooper',
    description: 'Anti-armor and anti-air infantry.',
    category: 'infantry',
    producedBy: 'barracks',
    prerequisites: ['barracks'],
    cost: 300,
    buildTimeTicks: 160,
    hp: 100,
    armor: 0,
    armorClass: 'none',
    speed: 14,
    sightTiles: 6,
    weapon: { warhead: 'ap_rocket', damage: 45, rangeTiles: 6, cooldownTicks: 40, targets: ['ground', 'air'], splashTiles: 0 },
  }),
  engineer: def({
    id: 'engineer',
    name: 'Engineer',
    description: 'Captures neutral tech buildings (Oil Derricks, Hospitals, Radar Towers). Consumed on capture.',
    category: 'infantry',
    producedBy: 'barracks',
    prerequisites: ['barracks'],
    cost: 500,
    buildTimeTicks: 200,
    hp: 75,
    armor: 0,
    armorClass: 'none',
    speed: 14,
    sightTiles: 4,
    weapon: null,
    canCapture: true,
    duty: ROLE_MINING | ROLE_MILITARY,
  }),
  recon_buggy: def({
    id: 'recon_buggy',
    name: 'Recon Buggy',
    description: 'Fast, lightly armed scout.',
    category: 'vehicle',
    producedBy: 'war_factory',
    prerequisites: ['war_factory'],
    cost: 400,
    buildTimeTicks: 160,
    hp: 220,
    armor: 10,
    armorClass: 'light',
    speed: 45,
    sightTiles: 8,
    weapon: { warhead: 'small_arms', damage: 12, rangeTiles: 4, cooldownTicks: 11, targets: ['ground'], splashTiles: 0 },
    duty: ROLE_MINING | ROLE_MILITARY,
  }),
  light_tank: def({
    id: 'light_tank',
    name: 'Light Tank',
    description: 'Mobile main-line armor.',
    category: 'vehicle',
    producedBy: 'war_factory',
    prerequisites: ['war_factory'],
    cost: 700,
    buildTimeTicks: 240,
    hp: 400,
    armor: 25,
    armorClass: 'heavy',
    speed: 29,
    sightTiles: 6,
    weapon: { warhead: 'cannon', damage: 40, rangeTiles: 5, cooldownTicks: 27, targets: ['ground'], splashTiles: 0 },
  }),
  heavy_tank: def({
    id: 'heavy_tank',
    name: 'Heavy Tank',
    description: 'Slow, durable breakthrough tank.',
    category: 'vehicle',
    producedBy: 'war_factory',
    prerequisites: ['war_factory', 'tech_center'],
    cost: 1200,
    buildTimeTicks: 360,
    hp: 700,
    armor: 35,
    armorClass: 'heavy',
    speed: 20,
    sightTiles: 6,
    weapon: { warhead: 'cannon', damage: 70, rangeTiles: 5, cooldownTicks: 40, targets: ['ground'], splashTiles: 0 },
  }),
  artillery: def({
    id: 'artillery',
    name: 'Artillery',
    description: 'Long-range siege gun; weak up close.',
    category: 'vehicle',
    producedBy: 'war_factory',
    prerequisites: ['war_factory', 'radar'],
    cost: 900,
    buildTimeTicks: 300,
    hp: 250,
    armor: 10,
    armorClass: 'light',
    speed: 18,
    sightTiles: 5,
    weapon: { warhead: 'he_shell', damage: 90, rangeTiles: 11, cooldownTicks: 80, targets: ['ground'], splashTiles: 1 },
  }),
  harvester: def({
    id: 'harvester',
    name: 'Harvester',
    description: 'Collects ore and returns it to a refinery.',
    category: 'vehicle',
    producedBy: 'war_factory',
    prerequisites: ['war_factory', 'refinery'],
    cost: 1400,
    buildTimeTicks: 320,
    hp: 900,
    armor: 30,
    armorClass: 'heavy',
    speed: 18,
    sightTiles: 4,
    weapon: null,
    duty: ROLE_MINING,
  }),
  mcv: def({
    id: 'mcv',
    name: 'Mobile Construction Vehicle',
    description: 'Deploys into a construction yard.',
    category: 'vehicle',
    producedBy: 'war_factory',
    prerequisites: ['war_factory', 'tech_center'],
    cost: 3000,
    buildTimeTicks: 600,
    hp: 1000,
    // A soft-skinned truck (playtest 4): with heavy armour a lone MCV soaked a Gun Turret plus the
    // starting squad for over a minute and kept a beaten nation alive.
    armor: 15,
    armorClass: 'light',
    speed: 15,
    sightTiles: 4,
    weapon: null,
    duty: ROLE_PREMIER,
  }),
  attack_helicopter: def({
    id: 'attack_helicopter',
    name: 'Attack Helicopter',
    description: 'Fast air support against ground targets.',
    category: 'aircraft',
    producedBy: 'airfield',
    prerequisites: ['airfield', 'radar'],
    cost: 1200,
    buildTimeTicks: 320,
    hp: 350,
    armor: 15,
    armorClass: 'air',
    speed: 41,
    sightTiles: 7,
    weapon: { warhead: 'ap_rocket', damage: 35, rangeTiles: 5, cooldownTicks: 16, targets: ['ground'], splashTiles: 0 },
  }),
  // -------------------------------------------------------------------------
  // Naval: built at a Naval Yard, restricted to water tiles.
  // -------------------------------------------------------------------------
  gunboat: def({
    id: 'gunboat',
    name: 'Gunboat',
    description: 'Fast patrol boat. Light guns hit ground and air near the coast.',
    category: 'naval',
    producedBy: 'naval_yard',
    prerequisites: ['naval_yard'],
    cost: 600,
    buildTimeTicks: 240,
    hp: 400,
    armor: 20,
    armorClass: 'light',
    speed: 30,
    sightTiles: 7,
    weapon: { warhead: 'small_arms', damage: 25, rangeTiles: 5, cooldownTicks: 20, targets: ['ground', 'air'], splashTiles: 0 },
    movement: 'naval',
  }),
  destroyer: def({
    id: 'destroyer',
    name: 'Destroyer',
    description: 'Heavy warship. Long-range deck guns shell coastal targets.',
    category: 'naval',
    producedBy: 'naval_yard',
    prerequisites: ['naval_yard', 'radar'],
    cost: 1600,
    buildTimeTicks: 520,
    hp: 1100,
    armor: 45,
    armorClass: 'heavy',
    speed: 16,
    sightTiles: 8,
    weapon: { warhead: 'he_shell', damage: 90, rangeTiles: 8, cooldownTicks: 55, targets: ['ground'], splashTiles: 1 },
    movement: 'naval',
  }),
  hover_transport: def({
    id: 'hover_transport',
    name: 'Transport Hovercraft',
    description: 'Unarmed. Carries 5 infantry or vehicles across water; load and unload at the shore.',
    category: 'naval',
    producedBy: 'naval_yard',
    prerequisites: ['naval_yard'],
    cost: 800,
    buildTimeTicks: 300,
    hp: 550,
    armor: 25,
    armorClass: 'light',
    speed: 32,
    sightTiles: 6,
    weapon: null,
    movement: 'naval',
    transportCapacity: 5,
    duty: ROLE_MINING | ROLE_MILITARY,
  }),
} as const satisfies Record<string, UnitDefinition>;

export type BaseUnitId = keyof typeof BASE_UNITS;

export function isBaseUnitId(id: string): id is BaseUnitId {
  return Object.prototype.hasOwnProperty.call(BASE_UNITS, id);
}
