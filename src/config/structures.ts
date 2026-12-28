/**
 * Base structure blueprints. Same determinism rules as units.ts: integers only,
 * footprints in whole tiles, times in ticks at 20 Hz.
 */

import type { StructureTypeId, UnitTypeId } from '@/shared/types';
import type { BatteryId, FlightKind } from './theatre/types';
import type { DamageClass, DroneGun, ProductionStructureId, WeaponDefinition } from './units';
import { ROLE_MINING, ROLE_PREMIER, ROLE_PRESIDENT, type RoleMask } from '@/shared/roles';

export type StructureRole = 'construction' | 'power' | 'production' | 'refinery' | 'support' | 'superweapon' | 'tech' | 'defense';

/**
 * Neutral tech building effects, applied while a player owns the building (captured by an engineer).
 * Integers only; intervals in ticks at 20 Hz.
 */
export type TechEffect =
  /** Passive cash drip to the owner. */
  | { kind: 'income'; credits: number; intervalTicks: number }
  /** Heals the owner's units of `category` within radius by permille of max hp (min 1). */
  | { kind: 'heal'; category: 'infantry'; radiusTiles: number; permille: number; intervalTicks: number }
  /** Vision only: the building's sightTiles (and providesRadar) do the work. */
  | { kind: 'vision' }
  /**
   * Border checkpoint: held by standing ground units within captureRadiusTiles (uncontested) for
   * captureTicks; the holder's territory then extends radiusTiles around it.
   */
  | { kind: 'territory'; radiusTiles: number; captureRadiusTiles: number; captureTicks: number };

export interface StructureDefinition {
  id: StructureTypeId;
  name: string;
  description: string;
  role: StructureRole;
  /** false = cannot be placed from the build menu (e.g. construction yard comes from an MCV). */
  buildable: boolean;
  prerequisites: readonly StructureTypeId[];
  cost: number;
  buildTimeTicks: number;
  hp: number;
  /** Percent damage reduction. */
  armor: number;
  /** Footprint in tiles; anchor is the top-left tile. */
  footprint: { readonly w: number; readonly h: number };
  /** Positive = produces power, negative = consumes. */
  power: number;
  sightTiles: number;
  /** Which unit production queue this structure enables (barracks -> 'barracks'). */
  productionQueue: ProductionStructureId | null;
  /** Unit granted for free when the structure finishes (refinery -> harvester). */
  freeUnit: UnitTypeId | null;
  /** Powers the minimap/radar while complete and the base is not on low power. */
  providesRadar?: boolean;
  /** 'water' = every footprint tile must be open water (Naval Yard). Default: buildable land. */
  placement?: 'water';
  /** Neutral tech building (role 'tech'): pre-placed on maps, captured by engineers, cannot be destroyed. */
  tech?: TechEffect;
  /**
   * Roles allowed to place this structure (src/shared/roles.ts bits; design (a), (c)).
   * Absent = Premier only. Read through structureDuty() in src/config/roles.ts.
   */
  duty?: RoleMask;
  /**
   * Base defences (role 'defense', backlog F1): a fixed weapon that auto-targets hostile units in
   * range (Simulation.updateDefences). Same integer stats as a unit weapon; range is measured from
   * the footprint centre. Defences fire at half rate on low power and are not build-zone anchors.
   */
  weapon?: WeaponDefinition;
  /** MatchConfig.drones only: as of a unit (./arsenal/drones). A jammer needs power, like the radar. */
  droneGun?: DroneGun;
  jamsTiles?: number;
  /**
   * Class incoming warheads are scaled against (config WARHEAD_VS). Absent = 'structure'.
   * Hardened defences use 'heavy' (shrugs off rifles and shells, weak to anti-tank rockets).
   */
  armorClass?: DamageClass;
  /**
   * Home repair (SIM_VERSION 64): an idle, damaged own unit within this many tiles of the complete
   * structure's footprint is repaired like a structure (REPAIR_HP_PERMILLE every REPAIR_INTERVAL_TICKS,
   * paid REPAIR_COST_PCT of its cost pro rata). Absent = no repairs.
   */
  repairsUnitsTiles?: number;
  // World Crisis only (src/config/theatre/forces.ts):
  /** What it holds to launch when fully loaded. */
  launches?: Readonly<Partial<Record<FlightKind, number>>>;
  airDefence?: BatteryId;
}

const def = (s: StructureDefinition): StructureDefinition => s;

export const BASE_STRUCTURES = {
  construction_yard: def({
    id: 'construction_yard',
    name: 'Construction Yard',
    description: 'Builds all other structures. Deployed from an MCV.',
    role: 'construction',
    buildable: false,
    prerequisites: [],
    cost: 3000,
    buildTimeTicks: 0,
    hp: 2000,
    armor: 30,
    footprint: { w: 3, h: 3 },
    power: 0,
    sightTiles: 6,
    productionQueue: null,
    freeUnit: null,
    repairsUnitsTiles: 6,
  }),
  power_plant: def({
    id: 'power_plant',
    name: 'Power Plant',
    description: 'Generates power for the base.',
    role: 'power',
    buildable: true,
    prerequisites: ['construction_yard'],
    cost: 800,
    buildTimeTicks: 200,
    hp: 750,
    armor: 20,
    footprint: { w: 2, h: 2 },
    power: 100,
    sightTiles: 4,
    productionQueue: null,
    freeUnit: null,
  }),
  barracks: def({
    id: 'barracks',
    name: 'Barracks',
    description: 'Trains infantry.',
    role: 'production',
    buildable: true,
    prerequisites: ['power_plant'],
    cost: 500,
    buildTimeTicks: 200,
    hp: 800,
    armor: 20,
    footprint: { w: 2, h: 2 },
    power: -20,
    sightTiles: 4,
    productionQueue: 'barracks',
    freeUnit: null,
  }),
  refinery: def({
    id: 'refinery',
    name: 'Ore Refinery',
    description: 'Processes ore into credits. Comes with a free harvester.',
    role: 'refinery',
    buildable: true,
    prerequisites: ['power_plant'],
    cost: 2000,
    buildTimeTicks: 400,
    hp: 1200,
    armor: 25,
    footprint: { w: 3, h: 2 },
    power: -30,
    sightTiles: 4,
    productionQueue: null,
    freeUnit: 'harvester',
    duty: ROLE_MINING | ROLE_PREMIER,
  }),
  war_factory: def({
    id: 'war_factory',
    name: 'War Factory',
    description: 'Builds vehicles.',
    role: 'production',
    buildable: true,
    prerequisites: ['refinery', 'barracks'],
    cost: 2000,
    buildTimeTicks: 400,
    hp: 1500,
    armor: 25,
    footprint: { w: 3, h: 3 },
    power: -30,
    sightTiles: 4,
    productionQueue: 'war_factory',
    freeUnit: null,
    repairsUnitsTiles: 6,
  }),
  radar: def({
    id: 'radar',
    name: 'Radar Dome',
    description: 'Enables the minimap and advanced units.',
    role: 'support',
    buildable: true,
    prerequisites: ['refinery'],
    cost: 1000,
    buildTimeTicks: 300,
    hp: 1000,
    armor: 20,
    footprint: { w: 2, h: 2 },
    power: -40,
    sightTiles: 10,
    productionQueue: null,
    freeUnit: null,
    providesRadar: true,
  }),
  airfield: def({
    id: 'airfield',
    name: 'Airfield',
    description: 'Builds and rearms aircraft.',
    role: 'production',
    buildable: true,
    prerequisites: ['radar'],
    cost: 1500,
    buildTimeTicks: 360,
    hp: 1000,
    armor: 20,
    footprint: { w: 3, h: 2 },
    power: -30,
    sightTiles: 5,
    productionQueue: 'airfield',
    freeUnit: null,
  }),
  naval_yard: def({
    id: 'naval_yard',
    name: 'Naval Yard',
    description: 'Builds warships and transports. Must be placed on open water.',
    role: 'production',
    buildable: true,
    prerequisites: ['power_plant'],
    cost: 1200,
    buildTimeTicks: 320,
    hp: 1100,
    armor: 20,
    footprint: { w: 3, h: 3 },
    power: -30,
    sightTiles: 6,
    productionQueue: 'naval_yard',
    freeUnit: null,
    placement: 'water',
    duty: ROLE_MINING | ROLE_PREMIER,
  }),
  tech_center: def({
    id: 'tech_center',
    name: 'Tech Center',
    description: 'Unlocks top-tier units and the superweapon.',
    role: 'support',
    buildable: true,
    prerequisites: ['war_factory', 'radar'],
    cost: 2500,
    buildTimeTicks: 500,
    hp: 1200,
    armor: 25,
    footprint: { w: 2, h: 2 },
    power: -100,
    sightTiles: 4,
    productionQueue: null,
    freeUnit: null,
  }),
  superweapon_site: def({
    id: 'superweapon_site',
    name: 'Superweapon Site',
    description: "Charges your country's superweapon.",
    role: 'superweapon',
    buildable: true,
    prerequisites: ['tech_center'],
    cost: 5000,
    buildTimeTicks: 900,
    hp: 2000,
    armor: 30,
    footprint: { w: 3, h: 3 },
    power: -200,
    sightTiles: 5,
    productionQueue: null,
    freeUnit: null,
    duty: ROLE_PRESIDENT | ROLE_PREMIER,
  }),
  // -------------------------------------------------------------------------
  // Base defences (backlog F1): fixed weapons that guard the base on their own.
  // -------------------------------------------------------------------------
  gun_turret: def({
    id: 'gun_turret',
    name: 'Gun Turret',
    description:
      'Sandbagged heavy machine-gun post. Fires on its own at enemy infantry and light vehicles within 6 tiles. Weak against tanks and artillery.',
    role: 'defense',
    buildable: true,
    prerequisites: ['barracks'],
    cost: 600,
    buildTimeTicks: 240,
    hp: 800,
    armor: 30,
    armorClass: 'structure',
    footprint: { w: 1, h: 1 },
    power: -15,
    sightTiles: 7,
    productionQueue: null,
    freeUnit: null,
    weapon: { warhead: 'small_arms', damage: 20, rangeTiles: 6, cooldownTicks: 10, targets: ['ground'], splashTiles: 0 },
  }),
  missile_emplacement: def({
    id: 'missile_emplacement',
    name: 'Missile Emplacement',
    description:
      'Hardened concrete launcher. Fires guided missiles on its own at enemy armour and aircraft within 8 tiles. Weak against infantry.',
    role: 'defense',
    buildable: true,
    prerequisites: ['radar'],
    cost: 1200,
    buildTimeTicks: 360,
    hp: 1100,
    armor: 35,
    armorClass: 'heavy',
    footprint: { w: 2, h: 2 },
    power: -40,
    sightTiles: 9,
    productionQueue: null,
    freeUnit: null,
    weapon: { warhead: 'ap_rocket', damage: 50, rangeTiles: 8, cooldownTicks: 36, targets: ['ground', 'air'], splashTiles: 0 },
  }),
  // -------------------------------------------------------------------------
  // Neutral tech buildings: placed by the map, never built. Captured by engineers.
  // -------------------------------------------------------------------------
  oil_derrick: def({
    id: 'oil_derrick',
    name: 'Oil Derrick',
    description: 'Neutral. Capture with an Engineer for a steady cash drip ($15 every 2 s).',
    role: 'tech',
    buildable: false,
    prerequisites: [],
    cost: 1000,
    buildTimeTicks: 0,
    hp: 1000,
    armor: 40,
    footprint: { w: 2, h: 2 },
    power: 0,
    sightTiles: 3,
    productionQueue: null,
    freeUnit: null,
    tech: { kind: 'income', credits: 15, intervalTicks: 40 },
  }),
  hospital: def({
    id: 'hospital',
    name: 'Field Hospital',
    description: 'Neutral. Capture with an Engineer to heal your infantry within 7 tiles.',
    role: 'tech',
    buildable: false,
    prerequisites: [],
    cost: 1500,
    buildTimeTicks: 0,
    hp: 1200,
    armor: 40,
    footprint: { w: 3, h: 2 },
    power: 0,
    sightTiles: 4,
    productionQueue: null,
    freeUnit: null,
    tech: { kind: 'heal', category: 'infantry', radiusTiles: 7, permille: 40, intervalTicks: 20 },
  }),
  radar_tower: def({
    id: 'radar_tower',
    name: 'Radar Tower',
    description: 'Neutral. Capture with an Engineer for wide vision (14 tiles) and a radar minimap.',
    role: 'tech',
    buildable: false,
    prerequisites: [],
    cost: 1500,
    buildTimeTicks: 0,
    hp: 1200,
    armor: 40,
    footprint: { w: 2, h: 2 },
    power: 0,
    sightTiles: 14,
    productionQueue: null,
    freeUnit: null,
    providesRadar: true,
    tech: { kind: 'vision' },
  }),
  border_checkpoint: def({
    id: 'border_checkpoint',
    name: 'Border Checkpoint',
    description:
      'Neutral. Hold it with ground units (within 3 tiles, uncontested, 5 s) to push your territory 10 tiles around it. You can build anywhere inside your territory.',
    role: 'tech',
    buildable: false,
    prerequisites: [],
    cost: 500,
    buildTimeTicks: 0,
    hp: 800,
    armor: 40,
    footprint: { w: 2, h: 2 },
    power: 0,
    sightTiles: 5,
    productionQueue: null,
    freeUnit: null,
    tech: { kind: 'territory', radiusTiles: 10, captureRadiusTiles: 3, captureTicks: 100 },
  }),
} as const satisfies Record<string, StructureDefinition>;

/** Neutral tech buildings every map gets, by structure id (data, not engine logic). */
export const MAP_TECH_BUILDINGS = Object.freeze({
  /** One per spawn on the map, on contested ground between bases. */
  derrickId: 'oil_derrick',
  /** Border checkpoints on the frontier between bases: one per player plus one. */
  checkpointId: 'border_checkpoint',
  /** Single central sites, in placement order. */
  central: ['hospital', 'radar_tower'] as const,
});

export type BaseStructureId = keyof typeof BASE_STRUCTURES;

export function isBaseStructureId(id: string): id is BaseStructureId {
  return Object.prototype.hasOwnProperty.call(BASE_STRUCTURES, id);
}
