/**
 * Playable countries. All country-specific behaviour is data here; the simulation
 * must only ever consume the output of getCountryTechTree() and never branch on
 * a country id (CLAUDE.md rule 4).
 *
 * Modifier semantics (integer-only, deterministic):
 * - `pct` multiplies the stat: 100 = unchanged, 115 = +15 %, 85 = -15 %.
 *   e.g. { stat: 'buildTimeTicks', pct: 80 } makes units build 20 % faster.
 * - `flat` is added after `pct`.
 * - Results are rounded to the nearest integer and clamped (see clampStat).
 */

import { DOMESTIC_PARTNER, type CountryId, type MatchConfig, type PartnerId, type StructureTypeId, type UnitTypeId } from '@/shared/types';
import { DOMESTIC_GRANT } from './blocs';
import {
  BASE_STRUCTURES,
  type StructureDefinition,
} from './structures';
import { AIR_GUARD, ARSENALS, POSTS_AGAINST_DRONES, againstDrones, dronesOf, type AgainstDrones, type NationalArms, type NationalUnit } from './arsenal';
import { ARMY_MODIFIERS, BIG_FIGHTS } from './bigFights';
import { arcs } from './driving';
import { reaches, withReach } from './reach';
import { SUPPORT_POWERS, type SupportPowerDefinition, type SupportPowerId } from './supportPowers';
import {
  BASE_UNITS,
  MAX_ARMOR,
  type ModifiableUnitStat,
  type ModifiableWeaponStat,
  type UnitCategory,
  type UnitDefinition,
  type WeaponDefinition,
} from './units';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Which units a modifier applies to. Empty scope = every unit. Fields are OR'ed. */
export interface UnitScope {
  categories?: readonly UnitCategory[];
  unitIds?: readonly UnitTypeId[];
}

export type UnitStatKey = ModifiableUnitStat | `weapon.${ModifiableWeaponStat}`;

export interface UnitStatModifier {
  /** Short player-facing text shown on the country card. */
  label: string;
  scope: UnitScope;
  stat: UnitStatKey;
  pct?: number;
  flat?: number;
}

export interface EconomyModifiers {
  startingCredits: number;
  /** Credits per ore unit delivered, as a percent of the base rate. */
  harvestYieldPct: number;
  structureCostPct: number;
  structureBuildTimePct: number;
  /** Multiplies positive structure power output only. */
  powerOutputPct: number;
}

/** Partial stat replacement for an existing base unit. Applied before passives. */
export type UnitOverride = Partial<Omit<UnitDefinition, 'id' | 'weapon'>> & {
  weapon?: Partial<WeaponDefinition> | null;
};

interface SuperweaponBase {
  id: string;
  name: string;
  description: string;
  /** Ticks to fully charge after the superweapon site is built. */
  chargeTicks: number;
  requiresStructure: StructureTypeId;
  /**
   * Damage is applied in full, not cut by the target's armour (SIM_VERSION 57: after a 5-minute charge a
   * centred hit must be able to destroy a Construction Yard; support powers keep armour).
   */
  ignoresArmor?: boolean;
}

export type SuperweaponDefinition =
  | (SuperweaponBase & { kind: 'strike'; radiusTiles: number; damage: number })
  | (SuperweaponBase & {
      kind: 'damage_over_time';
      radiusTiles: number;
      damagePerTick: number;
      durationTicks: number;
      /** Look of the damage field (render only): wind-driven dust, fire, a lightning storm or a shell barrage. */
      fieldStyle?: 'dust' | 'fire' | 'storm' | 'barrage';
    })
  | (SuperweaponBase & { kind: 'spawn'; radiusTiles: number; units: readonly StartingUnit[] });

export interface StartingUnit {
  unitTypeId: UnitTypeId;
  count: number;
}

/**
 * One named passive bonus. Its effect is pure data: economy changes, unit stat modifiers and
 * base-unit stat overrides. A country has exactly two (see CountryDefinition.passives).
 */
export interface CountryPassive {
  name: string;
  /** One-line flavour text for the lobby card. */
  description: string;
  /** startingCredits replaces the default; *Pct fields multiply (100 = unchanged). */
  economy?: Partial<EconomyModifiers>;
  unitModifiers?: readonly UnitStatModifier[];
  unitOverrides?: Readonly<Record<UnitTypeId, UnitOverride>>;
}

/**
 * A partner grant (design (e) "Role 1", backlog M2.9): a passive merged into a nation's tech tree as a
 * third passive. Every grant is in one value class (PARTNER_GRANT_VALUE_CLASS): percentage changes
 * only, so no starting credits, flat bonuses or stat overrides.
 */
export type PartnerGrant = Omit<CountryPassive, 'economy' | 'unitOverrides'> & {
  economy?: Partial<Omit<EconomyModifiers, 'startingCredits'>>;
};

/**
 * The value class every grant (PARTNER_GRANTS and DOMESTIC_GRANT) must be in, asserted by
 * src/engine/__checks__/partners.ts: 1..maxEffects effects, each a percentage (no flat part) within
 * maxPctDelta of 100, summing to totalPctDelta (min..max) of absolute change.
 */
export const PARTNER_GRANT_VALUE_CLASS = { maxEffects: 2, maxPctDelta: 10, totalPctDelta: { min: 5, max: 20 } } as const;

/** Authoring shape: two passives, one exclusive unit, one superweapon / support power. */
export interface CountrySpec {
  id: CountryId;
  name: string;
  tagline: string;
  /** Hex color used in lobby UI (team colors are separate). */
  color: string;
  passives: readonly [CountryPassive, CountryPassive];
  /**
   * Country-only units. If `replaces` is set, the base unit is removed from
   * this country's tech tree and the exclusive unit takes its slot.
   */
  exclusiveUnits: readonly (UnitDefinition & { replaces?: UnitTypeId })[];
  superweapon: SuperweaponDefinition;
  /** Exactly two support powers from SUPPORT_POWERS (left HUD, cooldown based). */
  supportPowers: readonly [SupportPowerId, SupportPowerId];
  startingUnits: readonly StartingUnit[];
  /**
   * Whether humans may pick this country (online SELECT_COUNTRY, the lobby board, the skirmish
   * picker). Unplayable countries stay fully defined (facts, maps, sprites, partner grants, AI
   * nations and old configs keep working); design (e), backlog M4.1.
   */
  playable: boolean;
}

/** CountrySpec plus the merged effect of both passives (what getCountryTechTree consumes). */
export interface CountryDefinition extends CountrySpec {
  /** Both passive names, e.g. "Air Dominance · Rapid Construction". */
  passiveName: string;
  economy: EconomyModifiers;
  unitModifiers: readonly UnitStatModifier[];
  unitOverrides: Readonly<Record<UnitTypeId, UnitOverride>>;
}

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

const DEFAULT_ECONOMY: EconomyModifiers = {
  startingCredits: 10000,
  harvestYieldPct: 100,
  structureCostPct: 100,
  structureBuildTimePct: 100,
  powerOutputPct: 100,
};

const SUPERWEAPON_CHARGE_TICKS = 20 * 60 * 5; // 5 minutes at 20 Hz (6 left a long idle mid-game)

const PCT_KEYS = ['harvestYieldPct', 'structureCostPct', 'structureBuildTimePct', 'powerOutputPct'] as const;

/** Merge both passives into the flat modifier fields (integer math only). */
function country(spec: CountrySpec): CountryDefinition {
  const economy: EconomyModifiers = { ...DEFAULT_ECONOMY };
  const unitModifiers: UnitStatModifier[] = [];
  const unitOverrides: Record<UnitTypeId, UnitOverride> = {};
  for (const p of spec.passives) {
    if (p.economy?.startingCredits !== undefined) economy.startingCredits = p.economy.startingCredits;
    for (const k of PCT_KEYS) {
      const v = p.economy?.[k];
      if (v !== undefined) economy[k] = applyPct(economy[k], v);
    }
    if (p.unitModifiers) unitModifiers.push(...p.unitModifiers);
    for (const [id, o] of Object.entries(p.unitOverrides ?? {})) {
      const prev = unitOverrides[id];
      unitOverrides[id] = prev
        ? {
            ...prev,
            ...o,
            weapon: o.weapon === null || prev.weapon === null ? (o.weapon ?? prev.weapon) : { ...prev.weapon, ...o.weapon },
          }
        : o;
    }
  }
  return {
    ...spec,
    passiveName: spec.passives.map((p) => p.name).join(' · '),
    economy,
    unitModifiers,
    unitOverrides,
  };
}

export const COUNTRIES = {
  usa: country({
    id: 'usa',
    playable: true,
    name: 'United States',
    tagline: 'Rule the skies, strike once and hard.',
    color: '#3b82f6',
    passives: [
      {
        name: 'Air Dominance',
        description: 'Cheaper, deadlier aircraft.',
        unitModifiers: [
          { label: 'Aircraft cost -25%', scope: { categories: ['aircraft'] }, stat: 'cost', pct: 75 },
          { label: 'Aircraft damage +30%', scope: { categories: ['aircraft'] }, stat: 'weapon.damage', pct: 130 },
        ],
      },
      {
        name: 'Rapid Construction',
        description: 'Prefab bases go up fast and for less.',
        economy: { structureBuildTimePct: 85, structureCostPct: 88 },
      },
    ],
    exclusiveUnits: [
      {
        id: 'talon_vtol',
        name: 'Talon VTOL',
        description: 'Multirole jet that engages both ground and air targets.',
        category: 'aircraft',
        producedBy: 'airfield',
        prerequisites: ['airfield', 'tech_center'],
        cost: 1600,
        buildTimeTicks: 360,
        hp: 300,
        armor: 15,
        armorClass: 'air',
        speed: 60,
        sightTiles: 8,
        weapon: { warhead: 'ap_rocket', damage: 50, rangeTiles: 6, cooldownTicks: 30, targets: ['ground', 'air'], splashTiles: 0 },
      },
    ],
    superweapon: {
      id: 'orbital_lance',
      kind: 'strike',
      name: 'Orbital Lance',
      description: 'A focused beam from orbit that strikes a small area with heavy damage.',
      chargeTicks: SUPERWEAPON_CHARGE_TICKS,
      requiresStructure: 'superweapon_site',
      radiusTiles: 2,
      damage: 2200,
      ignoresArmor: true,
    },
    supportPowers: ['airstrike', 'recon_drone'],
    startingUnits: [
      { unitTypeId: 'mcv', count: 1 },
      { unitTypeId: 'rifleman', count: 3 },
      { unitTypeId: 'recon_buggy', count: 1 },
    ],
  }),

  germany: country({
    id: 'germany',
    playable: false,
    name: 'Germany',
    tagline: 'Engineered armor that refuses to fall.',
    color: '#a3a3a3',
    passives: [
      {
        name: 'Precision Engineering',
        description: 'Tougher, better-armored vehicles that take longer to build.',
        unitModifiers: [
          { label: 'Vehicle HP +15%', scope: { categories: ['vehicle'] }, stat: 'hp', pct: 115 },
          { label: 'Vehicle armor +10', scope: { categories: ['vehicle'] }, stat: 'armor', flat: 10 },
          { label: 'Vehicles build 10% slower', scope: { categories: ['vehicle'] }, stat: 'buildTimeTicks', pct: 110 },
        ],
      },
      {
        name: 'Long Guns',
        description: 'Artillery out-ranges everything on the field.',
        unitOverrides: {
          artillery: { weapon: { rangeTiles: 12 } },
        },
      },
    ],
    exclusiveUnits: [
      {
        id: 'bastion_tank',
        name: 'Bastion Tank',
        description: 'Replaces the Heavy Tank. Twin-barrel siege tank with extreme frontal armor.',
        category: 'vehicle',
        producedBy: 'war_factory',
        prerequisites: ['war_factory', 'tech_center'],
        cost: 1500,
        buildTimeTicks: 420,
        hp: 850,
        armor: 40,
        armorClass: 'heavy',
        speed: 17,
        sightTiles: 6,
        weapon: { warhead: 'cannon', damage: 95, rangeTiles: 6, cooldownTicks: 47, targets: ['ground'], splashTiles: 0 },
        replaces: 'heavy_tank',
      },
    ],
    superweapon: {
      id: 'hammerfall_barrage',
      kind: 'damage_over_time',
      name: 'Hammerfall Barrage',
      description: 'A sustained artillery barrage that damages everything in a wide area.',
      chargeTicks: SUPERWEAPON_CHARGE_TICKS,
      requiresStructure: 'superweapon_site',
      radiusTiles: 4,
      damagePerTick: 14,
      durationTicks: 160,
      ignoresArmor: true,
      fieldStyle: 'barrage',
    },
    supportPowers: ['emergency_repair', 'airstrike'],
    startingUnits: [
      { unitTypeId: 'mcv', count: 1 },
      { unitTypeId: 'rifleman', count: 2 },
      { unitTypeId: 'light_tank', count: 1 },
    ],
  }),

  china: country({
    id: 'china',
    playable: true,
    name: 'China',
    tagline: 'Manufacturing scale and standard-issue gear.',
    color: '#ef4444',
    passives: [
      {
        name: 'Manufacturing Scale',
        description: 'High-volume production makes infantry cheap and quick to field.',
        unitModifiers: [
          { label: 'Infantry cost -12%', scope: { categories: ['infantry'] }, stat: 'cost', pct: 88 },
          { label: 'Infantry train 20% faster', scope: { categories: ['infantry'] }, stat: 'buildTimeTicks', pct: 80 },
        ],
      },
      {
        name: 'Standardised Kit',
        description: 'Standard-issue protective gear toughens riflemen; standard parts trim building costs.',
        economy: { structureCostPct: 97 },
        unitOverrides: {
          rifleman: { hp: 140 },
        },
      },
    ],
    exclusiveUnits: [
      {
        id: 'jade_guard',
        name: 'Jade Guard',
        description: 'Armored shock infantry with a heavy repeating cannon.',
        category: 'infantry',
        producedBy: 'barracks',
        prerequisites: ['barracks', 'radar'],
        cost: 540,
        buildTimeTicks: 200,
        hp: 265,
        armor: 20,
        armorClass: 'light',
        speed: 13,
        sightTiles: 6,
        weapon: { warhead: 'cannon', damage: 30, rangeTiles: 5, cooldownTicks: 16, targets: ['ground'], splashTiles: 0 },
      },
    ],
    superweapon: {
      id: 'rally_call',
      kind: 'spawn',
      name: 'Rally Call',
      description: 'Airdrops a full infantry company anywhere you can see.',
      chargeTicks: SUPERWEAPON_CHARGE_TICKS,
      requiresStructure: 'superweapon_site',
      radiusTiles: 2,
      units: [
        { unitTypeId: 'rifleman', count: 8 },
        { unitTypeId: 'rocket_trooper', count: 7 },
      ],
    },
    supportPowers: ['paratrooper_drop', 'recon_drone'],
    startingUnits: [
      { unitTypeId: 'mcv', count: 1 },
      { unitTypeId: 'rifleman', count: 6 },
    ],
  }),

  australia: country({
    id: 'australia',
    playable: false,
    name: 'Australia',
    tagline: 'Rich land, fast raiders.',
    color: '#f59e0b',
    passives: [
      {
        name: 'Resource Boom',
        description: 'More money up front and from every load of ore.',
        economy: { startingCredits: 12000, harvestYieldPct: 125 },
      },
      {
        name: 'Outback Haulers',
        description: 'Harvesters are sturdier and quicker.',
        unitModifiers: [
          { label: 'Harvester HP +25%', scope: { unitIds: ['harvester'] }, stat: 'hp', pct: 125 },
          { label: 'Harvester speed +15%', scope: { unitIds: ['harvester'] }, stat: 'speed', pct: 115 },
        ],
      },
    ],
    exclusiveUnits: [
      {
        id: 'dingo_raider',
        name: 'Dingo Raider',
        description: 'Replaces the Recon Buggy. Armed off-road raider with a rocket pod.',
        category: 'vehicle',
        producedBy: 'war_factory',
        prerequisites: ['war_factory'],
        cost: 500,
        buildTimeTicks: 180,
        hp: 260,
        armor: 10,
        armorClass: 'light',
        speed: 50,
        sightTiles: 9,
        weapon: { warhead: 'ap_rocket', damage: 25, rangeTiles: 5, cooldownTicks: 20, targets: ['ground', 'air'], splashTiles: 0 },
        replaces: 'recon_buggy',
      },
    ],
    superweapon: {
      id: 'bushfire_front',
      kind: 'damage_over_time',
      name: 'Bushfire Front',
      description: 'Ignites a wide area, burning anything that stays inside it.',
      chargeTicks: SUPERWEAPON_CHARGE_TICKS,
      requiresStructure: 'superweapon_site',
      radiusTiles: 3,
      damagePerTick: 8,
      durationTicks: 300,
      ignoresArmor: true,
      fieldStyle: 'fire',
    },
    supportPowers: ['recon_drone', 'emergency_repair'],
    startingUnits: [
      { unitTypeId: 'mcv', count: 1 },
      { unitTypeId: 'rifleman', count: 2 },
      { unitTypeId: 'dingo_raider', count: 1 },
    ],
  }),

  united_kingdom: country({
    id: 'united_kingdom',
    playable: true,
    name: 'United Kingdom',
    tagline: 'Rule the waves, see everything first.',
    color: '#a855f7',
    passives: [
      {
        name: 'Naval Tradition',
        description: 'Stronger warships out of the yard sooner.',
        unitModifiers: [
          { label: 'Naval HP +20%', scope: { categories: ['naval'] }, stat: 'hp', pct: 120 },
          { label: 'Naval units build 15% faster', scope: { categories: ['naval'] }, stat: 'buildTimeTicks', pct: 85 },
        ],
      },
      {
        name: 'Intelligence Network',
        description: 'Every unit spots a little further and aims at the weak points.',
        unitModifiers: [
          { label: 'All units sight +1', scope: {}, stat: 'sightTiles', flat: 1 },
          { label: 'All units damage +13%', scope: {}, stat: 'weapon.damage', pct: 113 },
        ],
      },
    ],
    exclusiveUnits: [
      {
        id: 'highland_ranger',
        name: 'Highland Ranger',
        description: 'Long-range marksman with an anti-materiel rifle. Hits soldiers and vehicles from beyond their sight.',
        category: 'infantry',
        producedBy: 'barracks',
        prerequisites: ['barracks', 'radar'],
        cost: 600,
        buildTimeTicks: 200,
        hp: 200,
        armor: 5,
        armorClass: 'none',
        speed: 14,
        sightTiles: 9,
        weapon: { warhead: 'cannon', damage: 44, rangeTiles: 8, cooldownTicks: 28, targets: ['ground'], splashTiles: 0 },
      },
    ],
    superweapon: {
      id: 'tempest_salvo',
      kind: 'strike',
      name: 'Tempest Salvo',
      description: 'A ripple of cruise missiles strikes a wide target zone.',
      chargeTicks: SUPERWEAPON_CHARGE_TICKS,
      requiresStructure: 'superweapon_site',
      radiusTiles: 3,
      damage: 2200,
      ignoresArmor: true,
    },
    supportPowers: ['airstrike', 'paratrooper_drop'],
    startingUnits: [
      { unitTypeId: 'mcv', count: 1 },
      { unitTypeId: 'rifleman', count: 3 },
      { unitTypeId: 'engineer', count: 1 },
    ],
  }),

  japan: country({
    id: 'japan',
    playable: false,
    name: 'Japan',
    tagline: 'Advanced robotics and earthquake-ready engineering.',
    color: '#ec4899',
    passives: [
      {
        name: 'Precision Robotics',
        description: 'Faster vehicles at a small premium.',
        unitModifiers: [
          { label: 'Vehicle speed +15%', scope: { categories: ['vehicle'] }, stat: 'speed', pct: 115 },
          { label: 'Vehicle cost +5%', scope: { categories: ['vehicle'] }, stat: 'cost', pct: 105 },
        ],
      },
      {
        name: 'Seismic Engineering',
        description: 'Quake-resistant building methods speed construction; protective gear shields infantry.',
        economy: { structureBuildTimePct: 95 },
        unitModifiers: [{ label: 'Infantry armor +10', scope: { categories: ['infantry'] }, stat: 'armor', flat: 10 }],
      },
    ],
    exclusiveUnits: [
      {
        id: 'raijin_walker',
        name: 'Raijin Walker',
        description: 'Agile bipedal mech with twin arc cannons that hit ground and air.',
        category: 'vehicle',
        producedBy: 'war_factory',
        prerequisites: ['war_factory', 'radar'],
        cost: 1200,
        buildTimeTicks: 320,
        hp: 520,
        armor: 25,
        armorClass: 'heavy',
        speed: 30,
        sightTiles: 7,
        weapon: { warhead: 'cannon', damage: 45, rangeTiles: 6, cooldownTicks: 24, targets: ['ground', 'air'], splashTiles: 0 },
      },
    ],
    superweapon: {
      id: 'raijin_storm',
      kind: 'damage_over_time',
      name: 'Raijin Storm',
      description: 'An induced lightning storm that arcs through everything below it.',
      chargeTicks: SUPERWEAPON_CHARGE_TICKS,
      requiresStructure: 'superweapon_site',
      radiusTiles: 3,
      damagePerTick: 19,
      durationTicks: 120,
      ignoresArmor: true,
      fieldStyle: 'storm',
    },
    supportPowers: ['emergency_repair', 'recon_drone'],
    startingUnits: [
      { unitTypeId: 'mcv', count: 1 },
      { unitTypeId: 'rifleman', count: 2 },
      { unitTypeId: 'light_tank', count: 1 },
    ],
  }),

  brazil: country({
    id: 'brazil',
    playable: false,
    name: 'Brazil',
    tagline: 'Rivers, jungle and an economy that never sleeps.',
    color: '#22c55e',
    passives: [
      {
        name: 'Amazon Harvest',
        description: 'A richer start and better ore returns.',
        economy: { startingCredits: 11000, harvestYieldPct: 115 },
      },
      {
        name: 'Riverine Forces',
        description: 'Cheap, fast boats for river and coast.',
        unitModifiers: [
          { label: 'Naval cost -15%', scope: { categories: ['naval'] }, stat: 'cost', pct: 85 },
          { label: 'Naval speed +20%', scope: { categories: ['naval'] }, stat: 'speed', pct: 120 },
        ],
      },
    ],
    exclusiveUnits: [
      {
        id: 'river_monitor',
        name: 'River Monitor',
        description: 'Replaces the Gunboat. Armored river gunship with a heavy turret.',
        category: 'naval',
        producedBy: 'naval_yard',
        prerequisites: ['naval_yard'],
        cost: 800,
        buildTimeTicks: 280,
        hp: 650,
        armor: 30,
        armorClass: 'heavy',
        speed: 24,
        sightTiles: 7,
        weapon: { warhead: 'cannon', damage: 45, rangeTiles: 6, cooldownTicks: 26, targets: ['ground', 'air'], splashTiles: 0 },
        movement: 'naval',
        replaces: 'gunboat',
      },
    ],
    superweapon: {
      id: 'jungle_ambush',
      kind: 'spawn',
      name: 'Jungle Ambush',
      description: 'Infantry squads emerge from jungle cover anywhere you can see.',
      chargeTicks: SUPERWEAPON_CHARGE_TICKS,
      requiresStructure: 'superweapon_site',
      radiusTiles: 2,
      units: [
        { unitTypeId: 'rifleman', count: 6 },
        { unitTypeId: 'rocket_trooper', count: 3 },
        { unitTypeId: 'engineer', count: 1 },
      ],
    },
    supportPowers: ['paratrooper_drop', 'emergency_repair'],
    startingUnits: [
      { unitTypeId: 'mcv', count: 1 },
      { unitTypeId: 'rifleman', count: 3 },
      { unitTypeId: 'recon_buggy', count: 1 },
    ],
  }),

  russia: country({
    id: 'russia',
    playable: true,
    name: 'Russia',
    tagline: 'Heavy industry and endless winters.',
    color: '#eab308',
    passives: [
      {
        name: 'Winter Hardened',
        description: 'Everything on the ground takes more punishment.',
        unitModifiers: [
          { label: 'Infantry HP +6%', scope: { categories: ['infantry'] }, stat: 'hp', pct: 106 },
          { label: 'Vehicle armor +5', scope: { categories: ['vehicle'] }, stat: 'armor', flat: 5 },
        ],
      },
      {
        name: 'Heavy Industry',
        description: 'Cheap, power-rich bases that take longer to build.',
        economy: { powerOutputPct: 125, structureCostPct: 89, structureBuildTimePct: 110 },
      },
    ],
    exclusiveUnits: [
      {
        id: 'volna_battery',
        name: 'Volna Rocket Battery',
        description: 'Replaces Artillery. Saturation rocket launcher with wide splash.',
        category: 'vehicle',
        producedBy: 'war_factory',
        prerequisites: ['war_factory', 'radar'],
        cost: 1100,
        buildTimeTicks: 340,
        hp: 300,
        armor: 10,
        armorClass: 'light',
        speed: 18,
        sightTiles: 6,
        weapon: { warhead: 'he_shell', damage: 70, rangeTiles: 10, cooldownTicks: 90, targets: ['ground'], splashTiles: 2 },
        replaces: 'artillery',
      },
    ],
    superweapon: {
      id: 'tsar_bombardment',
      kind: 'strike',
      name: 'Northern Bombardment',
      description: 'The heaviest strike on the field, at the cost of a long charge.',
      chargeTicks: Math.floor((SUPERWEAPON_CHARGE_TICKS * 5) / 4),
      requiresStructure: 'superweapon_site',
      radiusTiles: 4,
      damage: 2200,
      ignoresArmor: true,
    },
    supportPowers: ['airstrike', 'paratrooper_drop'],
    startingUnits: [
      { unitTypeId: 'mcv', count: 1 },
      { unitTypeId: 'rifleman', count: 4 },
    ],
  }),

  // Design (e): traits rest on energy reserves (EIA: 3rd-largest proved oil, 2nd-largest gas
  // reserves) and the steel and vehicle industry (worldsteel 2024: 31.0 Mt, 10th worldwide).
  iran: country({
    id: 'iran',
    playable: true,
    name: 'Iran',
    tagline: 'High plateau between two seas; energy and heavy industry.',
    color: '#84cc16',
    passives: [
      {
        name: 'Energy Reserves',
        description: 'Plentiful energy powers the base, fuels the air force and pays for every load of ore.',
        unitModifiers: [{ label: 'Aircraft cost -10%', scope: { categories: ['aircraft'] }, stat: 'cost', pct: 90 }],
        economy: { powerOutputPct: 115, harvestYieldPct: 101 },
      },
      {
        name: 'Steel and Vehicle Industry',
        description: 'Domestic steel mills and car plants keep vehicles cheap.',
        unitModifiers: [{ label: 'Vehicle cost -9%', scope: { categories: ['vehicle'] }, stat: 'cost', pct: 91 }],
      },
    ],
    exclusiveUnits: [
      {
        // Derived from Artillery (hp 280, range 11 per design); priced like the other replacing uniques.
        id: 'zagros_battery',
        name: 'Zagros Rocket Battery',
        description: 'Replaces Artillery. Mobile rocket launcher that fires quicker and relocates faster.',
        category: 'vehicle',
        producedBy: 'war_factory',
        prerequisites: ['war_factory', 'radar'],
        cost: 1050,
        buildTimeTicks: 320,
        hp: 280,
        armor: 10,
        armorClass: 'light',
        speed: 20,
        sightTiles: 6,
        weapon: { warhead: 'he_shell', damage: 85, rangeTiles: 11, cooldownTicks: 70, targets: ['ground'], splashTiles: 1 },
        replaces: 'artillery',
      },
    ],
    superweapon: {
      id: 'plateau_dust_front',
      kind: 'damage_over_time',
      name: 'Plateau Dust Front',
      description: 'A wall of wind-driven plateau dust grinds down everything caught in the open.',
      chargeTicks: SUPERWEAPON_CHARGE_TICKS,
      requiresStructure: 'superweapon_site',
      radiusTiles: 4,
      damagePerTick: 10,
      durationTicks: 240,
      ignoresArmor: true,
      fieldStyle: 'dust',
    },
    supportPowers: ['airstrike', 'emergency_repair'],
    startingUnits: [
      { unitTypeId: 'mcv', count: 1 },
      { unitTypeId: 'rifleman', count: 3 },
      { unitTypeId: 'engineer', count: 1 },
    ],
  }),
} as const satisfies Record<string, CountryDefinition>;

export type PlayableCountryId = keyof typeof COUNTRIES;

const RANGER_RIFLE = COUNTRIES.united_kingdom.exclusiveUnits[0].weapon as WeaponDefinition;
const RALLY_CALL = COUNTRIES.china.superweapon as Extract<SuperweaponDefinition, { kind: 'spawn' }>;

/** Nations as they were with MatchConfig.bigFights and before MatchConfig.finalRules. */
export const BIG_COUNTRIES = {
  usa: country({
    ...COUNTRIES.usa,
    passives: [
      {
        ...COUNTRIES.usa.passives[0],
        unitModifiers: [
          { label: 'Aircraft cost -15%', scope: { categories: ['aircraft'] }, stat: 'cost', pct: 85 },
          { label: 'Aircraft damage +20%', scope: { categories: ['aircraft'] }, stat: 'weapon.damage', pct: 120 },
        ],
      },
      { ...COUNTRIES.usa.passives[1], economy: { structureBuildTimePct: 85, structureCostPct: 84 } },
    ],
  }),
  china: country({
    ...COUNTRIES.china,
    passives: [
      {
        ...COUNTRIES.china.passives[0],
        unitModifiers: [
          { label: 'Infantry cost -18%', scope: { categories: ['infantry'] }, stat: 'cost', pct: 82 },
          { label: 'Infantry train 20% faster', scope: { categories: ['infantry'] }, stat: 'buildTimeTicks', pct: 80 },
        ],
      },
      { ...COUNTRIES.china.passives[1], economy: { structureCostPct: 96 } },
    ],
    exclusiveUnits: [{ ...COUNTRIES.china.exclusiveUnits[0], cost: 600, hp: 220 }],
    superweapon: {
      ...RALLY_CALL,
      units: [
        { unitTypeId: 'rifleman', count: 8 },
        { unitTypeId: 'rocket_trooper', count: 4 },
      ],
    },
  }),
  united_kingdom: country({
    ...COUNTRIES.united_kingdom,
    supportPowers: ['recon_drone', 'paratrooper_drop'],
    passives: [
      COUNTRIES.united_kingdom.passives[0],
      {
        ...COUNTRIES.united_kingdom.passives[1],
        unitModifiers: [
          { label: 'All units sight +1', scope: {}, stat: 'sightTiles', flat: 1 },
          { label: 'All units damage +17%', scope: {}, stat: 'weapon.damage', pct: 117 },
        ],
      },
    ],
    exclusiveUnits: [{ ...COUNTRIES.united_kingdom.exclusiveUnits[0], hp: 150, weapon: { ...RANGER_RIFLE, damage: 38 } }],
  }),
  russia: country({
    ...COUNTRIES.russia,
    passives: [
      {
        ...COUNTRIES.russia.passives[0],
        unitModifiers: [
          { label: 'Infantry HP +10%', scope: { categories: ['infantry'] }, stat: 'hp', pct: 110 },
          { label: 'Vehicle armor +5', scope: { categories: ['vehicle'] }, stat: 'armor', flat: 5 },
        ],
      },
      { ...COUNTRIES.russia.passives[1], economy: { powerOutputPct: 125, structureCostPct: 95, structureBuildTimePct: 110 } },
    ],
  }),
  iran: country({
    ...COUNTRIES.iran,
    passives: [
      { name: COUNTRIES.iran.passives[0].name, description: 'Plentiful energy powers the base and pays for every load of ore.', economy: { powerOutputPct: 115, harvestYieldPct: 104 } },
      { ...COUNTRIES.iran.passives[1], unitModifiers: [{ label: 'Vehicle cost -6%', scope: { categories: ['vehicle'] }, stat: 'cost', pct: 94 }] },
    ],
    supportPowers: ['recon_drone', 'emergency_repair'],
  }),
} as const satisfies Partial<Record<PlayableCountryId, CountryDefinition>>;

/** Nations as they were before MatchConfig.bigFights, for matches without it (older configs replay exactly). */
export const EARLIER_COUNTRIES: Readonly<Partial<Record<PlayableCountryId, CountryDefinition>>> = {
  usa: country({
    ...BIG_COUNTRIES.usa,
    passives: [
      {
        ...BIG_COUNTRIES.usa.passives[0],
        unitModifiers: [
          { label: 'Aircraft cost -10%', scope: { categories: ['aircraft'] }, stat: 'cost', pct: 90 },
          { label: 'Aircraft damage +15%', scope: { categories: ['aircraft'] }, stat: 'weapon.damage', pct: 115 },
        ],
      },
      { ...BIG_COUNTRIES.usa.passives[1], economy: { structureBuildTimePct: 85, structureCostPct: 92 } },
    ],
  }),
  china: country({
    ...BIG_COUNTRIES.china,
    passives: [
      {
        ...BIG_COUNTRIES.china.passives[0],
        unitModifiers: [
          { label: 'Infantry cost -15%', scope: { categories: ['infantry'] }, stat: 'cost', pct: 85 },
          { label: 'Infantry train 20% faster', scope: { categories: ['infantry'] }, stat: 'buildTimeTicks', pct: 80 },
        ],
      },
      BIG_COUNTRIES.china.passives[1],
    ],
  }),
  iran: country({
    ...BIG_COUNTRIES.iran,
    passives: [
      { ...BIG_COUNTRIES.iran.passives[0], economy: { powerOutputPct: 115, harvestYieldPct: 105 } },
      { ...BIG_COUNTRIES.iran.passives[1], unitModifiers: [{ label: 'Vehicle cost -8%', scope: { categories: ['vehicle'] }, stat: 'cost', pct: 92 }] },
    ],
  }),
  united_kingdom: country({
    ...BIG_COUNTRIES.united_kingdom,
    passives: [
      BIG_COUNTRIES.united_kingdom.passives[0],
      {
        ...BIG_COUNTRIES.united_kingdom.passives[1],
        unitModifiers: [
          { label: 'All units sight +1', scope: {}, stat: 'sightTiles', flat: 1 },
          { label: 'All units damage +15%', scope: {}, stat: 'weapon.damage', pct: 115 },
        ],
      },
    ],
  }),
};

/**
 * Partner grants by partner country (design (e) table). Kept beside COUNTRIES rather than in the
 * country specs so a country's own definition (and its partner-less tech tree) is unchanged; hashed
 * into SIM_CONTENT_HASH as its own table. Eligibility is in src/config/blocs.ts (eligiblePartners).
 */
export const PARTNER_GRANTS: Readonly<Partial<Record<PlayableCountryId, PartnerGrant>>> = {
  germany: {
    name: 'Engineering Partnership',
    description: 'German engineering toughens every vehicle.',
    unitModifiers: [{ label: 'Vehicle HP +8% (Engineering Partnership)', scope: { categories: ['vehicle'] }, stat: 'hp', pct: 108 }],
  },
  japan: {
    name: 'Robotics Partnership',
    description: 'Japanese drive systems speed up every vehicle.',
    unitModifiers: [{ label: 'Vehicle speed +8% (Robotics Partnership)', scope: { categories: ['vehicle'] }, stat: 'speed', pct: 108 }],
  },
  australia: {
    name: 'Resource Partnership',
    description: 'Australian mining know-how raises ore yield.',
    economy: { harvestYieldPct: 108 },
  },
  brazil: {
    name: 'Riverine Logistics',
    description: 'Brazilian river fleets make naval units cheaper and faster.',
    unitModifiers: [
      { label: 'Naval cost -10% (Riverine Logistics)', scope: { categories: ['naval'] }, stat: 'cost', pct: 90 },
      { label: 'Naval speed +10% (Riverine Logistics)', scope: { categories: ['naval'] }, stat: 'speed', pct: 110 },
    ],
  },
};

/** Stable, sorted list for UI and validation. */
export const COUNTRY_IDS = (Object.keys(COUNTRIES) as PlayableCountryId[]).sort();

export function isCountryId(id: unknown): id is PlayableCountryId {
  return typeof id === 'string' && Object.prototype.hasOwnProperty.call(COUNTRIES, id);
}

/** A defined country whose nation players may join (see CountrySpec.playable). */
export function isPlayableCountryId(id: unknown): id is PlayableCountryId {
  return isCountryId(id) && (COUNTRIES[id] as CountryDefinition).playable;
}

/**
 * The countries humans may pick (CountrySpec.playable), sorted like COUNTRY_IDS. COUNTRY_IDS still
 * lists every defined country. [0] is the sim's fallback for an unknown country id (backlog M4.1).
 */
export const PLAYABLE_COUNTRY_IDS: readonly PlayableCountryId[] = COUNTRY_IDS.filter((id) => COUNTRIES[id].playable);
if (PLAYABLE_COUNTRY_IDS.length === 0) throw new Error('countries.ts: no playable country');

/** A partner value the tech tree can merge: a country with a grant, or DOMESTIC_PARTNER. */
export function isPartnerId(id: unknown): id is PartnerId {
  return id === DOMESTIC_PARTNER || (isCountryId(id) && PARTNER_GRANTS[id] !== undefined);
}

/** The grant of a partner value (see isPartnerId). */
export function getPartnerGrant(partnerId: PartnerId): PartnerGrant {
  if (partnerId === DOMESTIC_PARTNER) return DOMESTIC_GRANT;
  const grant = isCountryId(partnerId) ? PARTNER_GRANTS[partnerId] : undefined;
  if (!grant) throw new Error(`Unknown partner: ${partnerId}`);
  return grant;
}

export function getCountry(countryId: CountryId): CountryDefinition {
  if (!isCountryId(countryId)) throw new Error(`Unknown country: ${countryId}`);
  return COUNTRIES[countryId];
}

/** Effect lines for one passive (economy, unit modifiers, base-unit overrides), for lobby cards / tooltips, with the names of this nation's tree. */
export function describePassive(p: CountryPassive, tree: Pick<CountryTechTree, 'units'>): string[] {
  const out: string[] = [];
  const e = p.economy ?? {};
  const pctText = (pct: number) => `${pct > 100 ? '+' : ''}${pct - 100}%`;
  if (e.startingCredits !== undefined) out.push(`Starting credits ${e.startingCredits}`);
  if (e.harvestYieldPct !== undefined) out.push(`Ore yield ${pctText(e.harvestYieldPct)}`);
  if (e.structureCostPct !== undefined) out.push(`Structure cost ${pctText(e.structureCostPct)}`);
  if (e.structureBuildTimePct !== undefined) out.push(`Structure build time ${pctText(e.structureBuildTimePct)}`);
  if (e.powerOutputPct !== undefined) out.push(`Power output ${pctText(e.powerOutputPct)}`);
  for (const m of p.unitModifiers ?? []) out.push(m.label);
  out.push(...describeUnitOverrides(p.unitOverrides ?? {}, tree));
  return out;
}

const STAT_LABELS: Record<string, string> = {
  hp: 'HP',
  armor: 'armor',
  speed: 'speed',
  sightTiles: 'sight',
  cost: 'cost',
  buildTimeTicks: 'build time',
  rangeTiles: 'range',
  damage: 'damage',
  cooldownTicks: 'reload',
  splashTiles: 'splash',
};

/** Human-readable "Unit stat base -> new" lines for unit overrides (diffed against BASE_UNITS); "Unit stat +n" for a nation's own weapon (overrideOwn). */
function describeUnitOverrides(overrides: Readonly<Record<UnitTypeId, UnitOverride>>, { units }: Pick<CountryTechTree, 'units'>): string[] {
  const out: string[] = [];
  const fmt = (v: unknown) => (Array.isArray(v) ? v.join('/') : String(v));
  const line = (id: UnitTypeId, key: string, prev: unknown, next: unknown) => {
    const what = `${units[id]?.name ?? id} ${STAT_LABELS[key] ?? key}`;
    if (prev === undefined) return `${what} ${fmt(next)}`;
    if (!units[id]?.native) return `${what} ${fmt(prev)} → ${fmt(next)}`;
    const more = Number(next) - Number(prev);
    return `${what} ${more > 0 ? '+' : ''}${more}`;
  };
  for (const id of Object.keys(overrides).sort()) {
    const o = overrides[id];
    const base = Object.prototype.hasOwnProperty.call(BASE_UNITS, id)
      ? (BASE_UNITS as Record<string, UnitDefinition>)[id]
      : undefined;
    const { weapon, ...rest } = o;
    for (const key of Object.keys(rest).sort()) {
      const next = (rest as Record<string, unknown>)[key];
      const prev = base ? (base as unknown as Record<string, unknown>)[key] : undefined;
      if (prev === next) continue;
      out.push(line(id, key, prev, next));
    }
    if (weapon === null) out.push(`${units[id]?.name ?? id} unarmed`);
    else if (weapon) {
      for (const key of Object.keys(weapon).sort()) {
        const next = (weapon as Record<string, unknown>)[key];
        const prev = base?.weapon ? (base.weapon as unknown as Record<string, unknown>)[key] : undefined;
        if (prev === next) continue;
        out.push(line(id, key, prev, next));
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Tech tree resolution
// ---------------------------------------------------------------------------

export interface ResolvedUnit extends UnitDefinition {
  /** Only this country can build it. */
  exclusive: boolean;
  /** Base unit this one replaced, if any. */
  replaces: UnitTypeId | null;
  /** Labels of passives that changed this unit (for tooltips). */
  appliedModifiers: readonly string[];
  /**
   * Set where the nation has a weapon of its own in this slot (ARSENALS, `nativeArms`; THEATRE_ARMS in World Crisis): its looks and
   * sounds are in src/app/arsenal, in the row of the slot `as` where that is not its own id. No `trait`: nothing tells it from the
   * others' but its name.
   */
  native?: { nation: PlayableCountryId; trait?: string; as?: UnitTypeId };
}

export type ResolvedStructure = StructureDefinition;

export interface CountryTechTree {
  countryId: PlayableCountryId;
  country: CountryDefinition;
  /**
   * The partner whose grant was merged (backlog M2.9) and that grant. Both absent without a partner,
   * so a partner-less tree is byte-identical to the trees before partners existed.
   */
  partnerId?: PartnerId;
  partnerGrant?: PartnerGrant;
  economy: Readonly<EconomyModifiers>;
  /** Final unit stats, keyed by id. */
  units: Readonly<Record<UnitTypeId, Readonly<ResolvedUnit>>>;
  /** Unit ids in deterministic (sorted) order. Iterate this, not Object.keys. */
  unitIds: readonly UnitTypeId[];
  structures: Readonly<Record<StructureTypeId, Readonly<ResolvedStructure>>>;
  structureIds: readonly StructureTypeId[];
  superweapon: Readonly<SuperweaponDefinition>;
  /** Resolved support powers in the country's order (index = PlayerState.powerCooldowns index). */
  supportPowers: readonly Readonly<SupportPowerDefinition>[];
  startingUnits: readonly StartingUnit[];
  /** World Crisis: what each kind of base produces, instead of UnitDefinition.producedBy (theatreTechTree). */
  builds?: Readonly<Record<StructureTypeId, readonly UnitTypeId[]>>;
  /** The same where such a base stands in a state that opened it. */
  buildsAbroad?: Readonly<Record<StructureTypeId, readonly UnitTypeId[]>>;
}

/** The settings of a match (MatchConfig) that change what a nation builds. */
export const TECH_RULES = ['navies', 'longGuns', 'bigFights', 'finalRules', 'nativeArms', 'drones'] as const satisfies readonly (keyof MatchConfig)[];
export type TechRule = (typeof TECH_RULES)[number];
/** Each of them, on or off: whoever asks for a tree has to say. */
export type TechRules = Readonly<Record<TechRule, boolean>>;

/** A rule named on a command line. */
export function techRule(name: string): TechRule {
  const rule = TECH_RULES.find((r) => r === name);
  if (!rule) throw new Error(`Unknown rule ${name}: use one of ${TECH_RULES.join(', ')}`);
  return rule;
}

export const techRulesOf = (config: Pick<MatchConfig, TechRule>): TechRules =>
  Object.fromEntries(TECH_RULES.map((rule) => [rule, config[rule] === true])) as Record<TechRule, boolean>;

/** A match without any of them. */
export const OLD_MATCH_RULES: TechRules = Object.freeze(techRulesOf({}));
/** The settings of a match that are only on or off. */
type Setting = { [K in keyof MatchConfig]-?: NonNullable<MatchConfig[K]> extends boolean ? K : never }[keyof MatchConfig];
/**
 * The rules of every new battle, alone, in the campaign and online: whoever makes a MatchConfig spreads this (ESLint
 * `frontline/new-battle`). A new setting has to be decided here. The host chooses `mapEvents` himself, and World Crisis has rules
 * and forces of its own (src/config/theatre/match.ts). A battle that has begun keeps the config it began with.
 */
export const NEW_BATTLE = Object.freeze({
  airlift: true,
  raids: true,
  navies: true,
  steadyWar: true,
  longGuns: true,
  spacing: true,
  lastingOre: true,
  bigFights: true,
  finalRules: true,
  nativeArms: true,
  // Not before they are fair, and the computer has learnt to use and to fear them.
  drones: false,
} satisfies Record<Exclude<Setting, 'mapEvents'>, boolean>);
/** What a nation builds in one; menus show playedTree. */
export const NEW_MATCH_RULES: TechRules = Object.freeze(techRulesOf(NEW_BATTLE));

/** Integer percent scaling with round-half-up. Exact for all realistic stat ranges. */
export function applyPct(value: number, pct: number): number {
  return Math.floor((value * pct + 50) / 100);
}

function clampStat(stat: UnitStatKey, value: number): number {
  switch (stat) {
    case 'armor':
      return Math.min(MAX_ARMOR, Math.max(0, value));
    case 'cost':
    case 'weapon.splashTiles':
    case 'weapon.damage':
      return Math.max(0, value);
    default:
      // hp, speed, sight, build time, range, cooldown: must stay >= 1
      return Math.max(1, value);
  }
}

function inScope(unit: UnitDefinition, scope: UnitScope): boolean {
  const hasCat = !!scope.categories?.length;
  const hasIds = !!scope.unitIds?.length;
  if (!hasCat && !hasIds) return true;
  return (hasCat && scope.categories!.includes(unit.category)) || (hasIds && scope.unitIds!.includes(unit.id));
}

function applyModifier(unit: ResolvedUnit, mod: UnitStatModifier): ResolvedUnit {
  const scale = (v: number) => clampStat(mod.stat, applyPct(v, mod.pct ?? 100) + (mod.flat ?? 0));
  const labels = [...unit.appliedModifiers, mod.label];

  if (mod.stat.startsWith('weapon.')) {
    if (!unit.weapon) return unit; // unarmed units ignore weapon modifiers
    const key = mod.stat.slice('weapon.'.length) as ModifiableWeaponStat;
    const weapon = key === 'rangeTiles' ? withReach(unit.weapon, scale) : { ...unit.weapon, [key]: scale(unit.weapon[key]) };
    return { ...unit, weapon, appliedModifiers: labels };
  }
  const key = mod.stat as ModifiableUnitStat;
  return { ...unit, [key]: scale(unit[key]), appliedModifiers: labels };
}

function applyOverride(unit: ResolvedUnit, o: UnitOverride): ResolvedUnit {
  const { weapon, ...rest } = o;
  let nextWeapon = unit.weapon;
  if (weapon === null) nextWeapon = null;
  else if (weapon) {
    if (!unit.weapon) throw new Error(`Override sets weapon fields on unarmed unit ${unit.id}`);
    nextWeapon = { ...unit.weapon, ...weapon };
  }
  return { ...unit, ...rest, weapon: nextWeapon };
}

/** `o` as it reads on a nation's own weapon: what it adds to the common unit's number, it adds to the own one's. */
function overrideOwn(own: ResolvedUnit, o: UnitOverride): UnitOverride {
  const common = (BASE_UNITS as Readonly<Record<string, UnitDefinition>>)[own.id];
  const add = (to: object, over: object, from: object): object =>
    Object.fromEntries(
      Object.entries(over).map(([key, next]) => {
        const [now, was] = [to, from].map((u) => (u as Record<string, unknown>)[key]);
        if (typeof now !== 'number' || typeof was !== 'number' || typeof next !== 'number') throw new Error(`${own.id}: a passive sets ${key}, which is no number to add to a nation's own weapon`);
        return [key, now + next - was];
      }),
    );
  const { weapon, ...rest } = o;
  if (weapon === null) throw new Error(`${own.id}: a passive disarms a nation's own weapon`);
  return { ...add(own, rest, common), ...(weapon && { weapon: add(own.weapon!, weapon, common.weapon!) }) };
}

/** A unit with the nation's row of ARSENALS. How the name reads in the plural is the pages' business (pluralUnit). */
function applyArms(unit: ResolvedUnit, arms: NationalUnit, nation: PlayableCountryId): ResolvedUnit {
  const own: Partial<NationalUnit> = { ...arms };
  delete own.trait;
  delete own.plural;
  return { ...applyOverride(unit, own), native: { nation, trait: arms.trait } };
}

function deepFreeze<T>(obj: T): T {
  if (obj && typeof obj === 'object' && !Object.isFrozen(obj)) {
    Object.freeze(obj);
    for (const v of Object.values(obj)) deepFreeze(v);
  }
  return obj;
}

// Freeze the shared blueprints up front. Resolved tech trees share nested objects with them
// (weapon, prerequisites, footprint, the country itself), so without this the first
// getCountryTechTree() call would freeze global config as a hidden, call-order-dependent side effect.
deepFreeze(BASE_UNITS);
deepFreeze(BASE_STRUCTURES);
deepFreeze(COUNTRIES);
deepFreeze(EARLIER_COUNTRIES);
deepFreeze(ARSENALS);
deepFreeze(AIR_GUARD);
deepFreeze(PARTNER_GRANTS);
deepFreeze(DOMESTIC_GRANT);

/**
 * Every nation's ships in a match with MatchConfig.navies (SIM_VERSION 86). At their base prices a fleet lost the
 * match for whoever built it: an AI with a navy won 12 of 60 duels against the same AI without one.
 */
export const FLEET_MODIFIERS: readonly UnitStatModifier[] = deepFreeze([
  { label: 'War at sea: ships cost 40% less', scope: { categories: ['naval'] }, stat: 'cost', pct: 60 },
  { label: 'War at sea: ships build 30% faster', scope: { categories: ['naval'] }, stat: 'buildTimeTicks', pct: 70 },
  { label: 'War at sea: ship HP +40%', scope: { categories: ['naval'] }, stat: 'hp', pct: 140 },
  { label: 'War at sea: ship damage +30%', scope: { categories: ['naval'] }, stat: 'weapon.damage', pct: 130 },
  { label: 'War at sea: Destroyer range +2', scope: { unitIds: ['destroyer'] }, stat: 'weapon.rangeTiles', flat: 2 },
]);

/** Every nation's guns in a match with MatchConfig.longGuns (SIM_VERSION 89): all alike, so what outranged what still does. */
export const LONG_GUNS = deepFreeze({
  /** More range for every unit and every armed structure. */
  rangeTiles: 1,
  /** A gun that fires straight reaches this much further yet in a player's own hands (drivenWeapon, aimedPct). */
  aimedTiles: 4,
  /** The same for a soldier's: with four, picking off other soldiers from afar won 87% of equal duels. */
  soldierAimedTiles: 2,
});

/** A weapon under LONG_GUNS. */
function longGun(w: WeaponDefinition, aimedTiles: number = LONG_GUNS.aimedTiles): WeaponDefinition {
  const long = withReach(w, (tiles) => tiles + LONG_GUNS.rangeTiles);
  return { ...long, ...(arcs(w) ? {} : { aimedRangeTiles: long.rangeTiles + aimedTiles }) };
}

/** An armed unit under LONG_GUNS: where it saw as far as it shot, it still does, for each of its ranges. */
function longUnit(u: ResolvedUnit, w: WeaponDefinition): ResolvedUnit {
  const weapon = longGun(w, u.category === 'infantry' ? LONG_GUNS.soldierAimedTiles : LONG_GUNS.aimedTiles);
  return { ...u, weapon, sightTiles: Math.max(u.sightTiles, ...reaches(w).filter((tiles) => u.sightTiles >= tiles).map((tiles) => tiles + LONG_GUNS.rangeTiles)) };
}

/** An armed structure under LONG_GUNS; its description names the range. */
function longDefence({ description }: StructureDefinition, w: WeaponDefinition): Pick<StructureDefinition, 'weapon' | 'description'> {
  const weapon = longGun(w);
  return { weapon, description: description.replace(`within ${w.rangeTiles} tiles`, `within ${weapon.rangeTiles} tiles`) };
}

/** Base units as every nation has them in World Crisis: LONG_GUNS and ARMY_MODIFIERS, no national bonus (src/config/theatre/forces.ts). */
export function commonUnits(ids: readonly UnitTypeId[]): Record<UnitTypeId, ResolvedUnit> {
  const base: Readonly<Record<string, UnitDefinition>> = BASE_UNITS;
  return Object.fromEntries(
    ids.map((id) => {
      let u: ResolvedUnit = { ...base[id], exclusive: false, replaces: null, appliedModifiers: [] };
      if (u.weapon) {
        u = longUnit(u, u.weapon);
        for (const mod of ARMY_MODIFIERS) if (inScope(u, mod.scope)) u = applyModifier(u, mod);
      }
      return [id, u];
    }),
  );
}

export const armedAgainstDrones = <U extends { description: string }>(u: U, { gun, jamsTiles, says }: AgainstDrones = {}): U => ({
  ...u, ...(gun && { droneGun: gun }), ...(jamsTiles !== undefined && { jamsTiles }), ...(says !== undefined && { description: `${u.description} ${says}` }),
});

/** Keyed by country, partner and every one of TECH_RULES (design (e)). */
const techTreeCache = new Map<string, CountryTechTree>();

/**
 * Merge base units/structures with a country's overrides, exclusive units and passives.
 *
 * Order (each step sees the previous step's output):
 *   1. Copy every base unit.
 *   2. Drop base units replaced by an exclusive unit.
 *   3. Apply the nation's row of ARSENALS (`nativeArms`), then `unitOverrides` (stat replacement, weapon fields shallow-merged;
 *      on a unit of that row the difference from the common unit is added instead: overrideOwn).
 *   4. Add exclusive units, each with its own entry of that row.
 *   5. Apply passive `unitModifiers` in declaration order to every in-scope unit
 *      (exclusive units included).
 *   6. Apply economy modifiers to structures (cost, build time, power output).
 *
 * A partner grant (backlog M2.9) acts as a third passive: its unit modifiers run after the country's
 * in step 5 and its economy percentages multiply the country's (integer applyPct). With partnerId
 * null / undefined the result is byte-identical to the tree before partners existed.
 *
 * `navies` (MatchConfig.navies) runs FLEET_MODIFIERS after those; `longGuns` (MatchConfig.longGuns) then lengthens
 * every weapon (LONG_GUNS), and a unit sees at least as far as it shoots if it did before.
 * `bigFights` (MatchConfig.bigFights) reads COUNTRIES as it is now (without: EARLIER_COUNTRIES first), runs ARMY_MODIFIERS on armed units last and strengthens armed structures.
 *
 * Result is deep-frozen and cached; callers must not mutate it.
 * Throws on unknown country or partner, or on overrides/starting units that reference unknown units.
 */
export function getCountryTechTree(countryId: CountryId, partnerId: PartnerId | null, rules: TechRules): CountryTechTree {
  if (!isCountryId(countryId)) throw new Error(`Unknown country: ${countryId}`);
  if (partnerId !== null && !isPartnerId(partnerId)) throw new Error(`Unknown partner: ${partnerId}`);
  const key = [countryId, partnerId ?? '', ...TECH_RULES.map((rule) => rules[rule])].join('|');
  const cached = techTreeCache.get(key);
  if (cached) return cached;
  const tree = buildTechTree(countryId, partnerId, rules, rules.nativeArms ? ARSENALS[countryId] : undefined);
  techTreeCache.set(key, tree);
  return tree;
}

/** The tree a nation has in a new match: what every menu shows. */
export const playedTree = (countryId: CountryId, partnerId: PartnerId | null = null): CountryTechTree => getCountryTechTree(countryId, partnerId, NEW_MATCH_RULES);

/** getCountryTechTree without its cache, with this row of ARSENALS. */
export function buildTechTree(countryId: PlayableCountryId, partnerId: PartnerId | null, { navies, longGuns, bigFights, finalRules, nativeArms, drones }: TechRules, arms: NationalArms | undefined): CountryTechTree {
  const big: Readonly<Partial<Record<PlayableCountryId, CountryDefinition>>> = BIG_COUNTRIES;
  const c: CountryDefinition = (finalRules ? undefined : ((bigFights ? undefined : EARLIER_COUNTRIES[countryId]) ?? big[countryId])) ?? COUNTRIES[countryId];
  const grant = partnerId === null ? null : getPartnerGrant(partnerId);
  const economy: EconomyModifiers = { ...c.economy };
  if (grant) {
    for (const k of PCT_KEYS) {
      const v = grant.economy?.[k];
      if (v !== undefined) economy[k] = applyPct(economy[k], v);
    }
  }
  const unitModifiers = [...c.unitModifiers, ...(grant?.unitModifiers ?? []), ...(navies ? FLEET_MODIFIERS : [])];
  const units = new Map<UnitTypeId, ResolvedUnit>();

  // 1. base units
  for (const base of Object.values(BASE_UNITS) as UnitDefinition[]) {
    units.set(base.id, { ...base, exclusive: false, replaces: null, appliedModifiers: [] });
  }

  // 2. replacements
  for (const ex of c.exclusiveUnits) {
    if (ex.replaces) {
      if (!units.has(ex.replaces)) throw new Error(`${c.id}: ${ex.id} replaces unknown unit ${ex.replaces}`);
      units.delete(ex.replaces);
    }
  }

  // 3. the nation's own weapons, then overrides
  for (const id of Object.keys(arms?.units ?? {}).sort()) {
    if (id === AIR_GUARD.id) continue;
    const u = units.get(id);
    if (u) units.set(id, applyArms(u, arms!.units[id], countryId));
    else if (!c.exclusiveUnits.some((ex) => ex.id === id)) throw new Error(`${c.id}: arsenal names unknown or replaced unit ${id}`);
  }
  for (const id of Object.keys(c.unitOverrides).sort()) {
    const u = units.get(id);
    if (!u) throw new Error(`${c.id}: override targets unknown or replaced unit ${id}`);
    units.set(id, applyOverride(u, u.native ? overrideOwn(u, c.unitOverrides[id]) : c.unitOverrides[id]));
  }

  // 4. exclusive units
  for (const { replaces, ...ex } of c.exclusiveUnits) {
    if (units.has(ex.id)) throw new Error(`${c.id}: exclusive unit id ${ex.id} collides with an existing unit`);
    const own: ResolvedUnit = { ...ex, exclusive: true, replaces: replaces ?? null, appliedModifiers: [] };
    const row = arms?.units[ex.id];
    units.set(ex.id, row ? applyArms(own, row, countryId) : own);
  }

  // 5. passives
  for (const mod of unitModifiers) {
    for (const [id, u] of units) {
      if (inScope(u, mod.scope)) units.set(id, applyModifier(u, mod));
    }
  }

  if (longGuns) {
    for (const [id, u] of units) {
      if (u.weapon) units.set(id, longUnit(u, u.weapon));
    }
  }

  if (bigFights) {
    for (const mod of ARMY_MODIFIERS) for (const [id, u] of units) if (u.weapon && inScope(u, mod.scope)) units.set(id, applyModifier(u, mod));
  }

  // Last, so that its numbers stay exactly as written.
  if (nativeArms) {
    const common: ResolvedUnit = { ...AIR_GUARD, exclusive: false, replaces: null, appliedModifiers: [] };
    const row = arms?.units[AIR_GUARD.id];
    units.set(AIR_GUARD.id, row ? applyArms(common, row, countryId) : common);
  }
  if (drones) {
    const nation = arms ? countryId : null;
    const { row, ...own } = dronesOf(nation);
    for (const [id, u] of units) units.set(id, armedAgainstDrones(u, againstDrones(nation, id)));
    for (const which of ['team', 'drone'] as const) {
      const u = own[which];
      units.set(u.id, { ...u, exclusive: false, replaces: null, appliedModifiers: [], ...(row && { native: { nation: countryId, trait: row[which].trait } }) });
    }
  }

  // 6. structures
  const structures: Record<StructureTypeId, ResolvedStructure> = {};
  for (const id of Object.keys(arms?.structures ?? {})) if (!(id in BASE_STRUCTURES)) throw new Error(`${c.id}: arsenal names unknown structure ${id}`);
  for (const common of Object.values(BASE_STRUCTURES) as StructureDefinition[]) {
    const base = { ...common, ...arms?.structures?.[common.id] };
    const s = bigFights && base.weapon ? { ...base, weapon: { ...base.weapon, damage: applyPct(base.weapon.damage, BIG_FIGHTS.defenceDamagePct) } } : base;
    const built: ResolvedStructure = {
      ...s,
      cost: Math.max(0, applyPct(s.cost, economy.structureCostPct)),
      buildTimeTicks: s.buildTimeTicks === 0 ? 0 : Math.max(1, applyPct(s.buildTimeTicks, economy.structureBuildTimePct)),
      power: s.power > 0 ? applyPct(s.power, economy.powerOutputPct) : s.power,
      ...(longGuns && s.weapon ? longDefence(s, s.weapon) : {}),
    };
    structures[s.id] = drones ? armedAgainstDrones(built, POSTS_AGAINST_DRONES[s.id]) : built;
  }

  const startingUnits = arms?.startingUnits ?? c.startingUnits;
  for (const su of startingUnits) {
    if (!units.has(su.unitTypeId)) throw new Error(`${c.id}: starting unit ${su.unitTypeId} not in tech tree`);
  }
  if (c.superweapon.kind === 'spawn') {
    for (const su of c.superweapon.units) {
      if (!units.has(su.unitTypeId)) throw new Error(`${c.id}: superweapon spawns unknown unit ${su.unitTypeId}`);
    }
  }
  if (!structures[c.superweapon.requiresStructure]) {
    throw new Error(`${c.id}: superweapon requires unknown structure ${c.superweapon.requiresStructure}`);
  }

  const unitIds = [...units.keys()].sort();
  const tree: CountryTechTree = {
    countryId,
    country: c,
    ...(grant ? { partnerId: partnerId!, partnerGrant: grant } : {}),
    economy,
    units: Object.fromEntries(unitIds.map((id) => [id, units.get(id)!])),
    unitIds,
    structures,
    structureIds: Object.keys(structures).sort(),
    superweapon: { ...c.superweapon, ...arms?.superweapon },
    supportPowers: c.supportPowers.map((id) => SUPPORT_POWERS[id]),
    startingUnits,
  };

  return deepFreeze(tree);
}
