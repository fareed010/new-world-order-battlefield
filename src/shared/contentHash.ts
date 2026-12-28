/**
 * SIM_CONTENT_HASH: a 32-bit FNV-1a fingerprint of everything that defines the simulation's
 * content (SIM_VERSION plus the config tables). Peers whose hashes differ would desync even
 * with identical commands, so the relay and clients compare it before a match (backlog M2.1).
 *
 * Pure TS, no Node/DOM APIs. The JSON is canonical (object keys sorted), so the hash only
 * depends on the data, never on property insertion order.
 *
 * The partner grants (M2.9: PARTNER_GRANTS, DOMESTIC_GRANT and the value class) are hashed as their own table.
 * BLOCS (M2.4) is hashed because the relay derives starting groups (MatchConfig blocIds) from it.
 * The per-blueprint duties (M1.8) are hashed with BASE_UNITS / BASE_STRUCTURES.
 * Country map data is hashed through its per-map digests (MAP_CONTENT_DIGESTS, kept in sync with
 * the JSON by test:determinism), and every exported engine constant (src/engine/constants.ts) as is.
 * Every export of the AI tuning module (src/config/ai.ts) is hashed as `aiTables`: online AI nations run inside the
 * lockstep sim on every client (M2.5), so AI tuning is simulation content too.
 */

import { SIM_VERSION } from './types';
import { BIG_COUNTRIES, COUNTRIES, EARLIER_COUNTRIES, FLEET_MODIFIERS, LONG_GUNS, PARTNER_GRANTS, PARTNER_GRANT_VALUE_CLASS } from '@/config/countries';
import { BASE_UNITS, MAX_ARMOR, SUBTILES_PER_TILE, WARHEAD_VS } from '@/config/units';
import { BASE_STRUCTURES, MAP_TECH_BUILDINGS } from '@/config/structures';
import { SUPPORT_POWERS } from '@/config/supportPowers';
import { VETERANCY_RANKS } from '@/config/veterancy';
import { ABILITIES, DRIVEN_BONUS } from '@/config/driving';
import * as ARSENAL_CONFIG from '@/config/arsenal';
import * as BIG_FIGHT_CONFIG from '@/config/bigFights';
import * as FINAL_CONFIG from '@/config/finalRules';
import * as MAP_EVENT_CONFIG from '@/config/mapEvents';
import { ALL_ROLES, CABINET_ROLES, COMMAND_ROLE_MASK, DEFAULT_ROLE_SPLITS, MAX_SEATS_PER_NATION, ROLE_ORDER, VACANT_ROLE_IDLE } from './roles';
import { DUTY_TABLES } from '@/config/roles';
import { BLOCS, DOMESTIC_GRANT, NONALIGNED_PARTNERS } from '@/config/blocs';
import { MAP_CONTENT_DIGESTS } from '@/config/maps/catalog';
import * as ENGINE_CONSTANTS from '@/engine/constants';
import * as AI_CONFIG from '@/config/ai';
import * as THEATRE_CONFIG from '@/config/theatre';

/** Inputs of the content hash, by name (the names are part of the hashed text). */
export interface ContentTables {
  simVersion: number;
  countries: unknown;
  /** Nations of matches without MatchConfig.finalRules or bigFights, where they differed. */
  earlierCountries: unknown;
  baseUnits: unknown;
  /** Global unit constants the stat resolution / movement depend on. */
  unitLimits: unknown;
  baseStructures: unknown;
  supportPowers: unknown;
  veterancyRanks: unknown;
  /** What driving a unit by hand adds (src/config/driving.ts). */
  drivenBonus: unknown;
  /** What each class of unit can do in a driver's hands (src/config/driving.ts). */
  abilities: unknown;
  /** Events on the map (src/config/mapEvents.ts). */
  mapEvents: unknown;
  mapTechBuildings: unknown;
  /** Role tables the sim reads (src/shared/roles.ts, src/config/roles.ts): seats, command masks, duties. */
  roleTables: unknown;
  /** Starting blocs (src/config/blocs.ts): which nations start grouped in 'blocs' / 'locked' play. */
  blocs: unknown;
  /** Partner grants (M2.9): what each partner value merges into a nation's tech tree. */
  partnerGrants: unknown;
  /** What MatchConfig.navies does to every nation's ships. */
  fleetModifiers: unknown;
  /** What MatchConfig.longGuns does to every weapon. */
  longGuns: unknown;
  /** What MatchConfig.bigFights does (src/config/bigFights.ts). */
  bigFights: unknown;
  /** What MatchConfig.finalRules does (src/config/finalRules.ts). */
  finalRules: unknown;
  /** What MatchConfig.nativeArms gives each nation: every export of src/config/arsenal. */
  arsenal: unknown;
  /** World Crisis (src/config/theatre): every export but tile data. */
  theatre: unknown;
  /** Country map data, one digest per map (src/config/maps/catalog.ts MAP_CONTENT_DIGESTS). */
  mapDigests: unknown;
  /** Every exported engine constant (economy, radii, intervals, diplomacy timers...). */
  engineConstants: unknown;
  /** Every exported AI tuning value (src/config/ai.ts): difficulty profiles, radii, intervals, ally surplus. */
  aiTables: unknown;
}

/** The live tables the current build simulates with. */
export function currentContentTables(): ContentTables {
  return {
    simVersion: SIM_VERSION,
    countries: COUNTRIES,
    earlierCountries: { big: BIG_COUNTRIES, before: EARLIER_COUNTRIES },
    baseUnits: BASE_UNITS,
    unitLimits: { maxArmor: MAX_ARMOR, subtilesPerTile: SUBTILES_PER_TILE, warheadVs: WARHEAD_VS },
    baseStructures: BASE_STRUCTURES,
    supportPowers: SUPPORT_POWERS,
    veterancyRanks: VETERANCY_RANKS,
    drivenBonus: DRIVEN_BONUS,
    abilities: ABILITIES,
    mapEvents: { ...MAP_EVENT_CONFIG },
    mapTechBuildings: MAP_TECH_BUILDINGS,
    roleTables: {
      allRoles: ALL_ROLES,
      roleOrder: ROLE_ORDER,
      defaultSplits: DEFAULT_ROLE_SPLITS,
      maxSeatsPerNation: MAX_SEATS_PER_NATION,
      commandRoleMask: COMMAND_ROLE_MASK,
      vacantRoleIdle: VACANT_ROLE_IDLE,
      duties: DUTY_TABLES,
    },
    blocs: { blocs: BLOCS, nonalignedPartners: NONALIGNED_PARTNERS },
    partnerGrants: { grants: PARTNER_GRANTS, domestic: DOMESTIC_GRANT, valueClass: PARTNER_GRANT_VALUE_CLASS },
    fleetModifiers: FLEET_MODIFIERS,
    longGuns: LONG_GUNS,
    bigFights: { ...BIG_FIGHT_CONFIG },
    finalRules: { ...FINAL_CONFIG },
    arsenal: { ...ARSENAL_CONFIG },
    theatre: { ...THEATRE_CONFIG, commands: CABINET_ROLES.commands },
    mapDigests: MAP_CONTENT_DIGESTS,
    engineConstants: { ...ENGINE_CONSTANTS },
    // The whole module, like the engine constants: a newly added export cannot be left out.
    aiTables: { ...AI_CONFIG },
  };
}

/** JSON with object keys sorted at every level (arrays keep their order). */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    const s = JSON.stringify(value);
    // undefined / functions have no JSON form; encode them as null like JSON does inside arrays.
    return s === undefined ? 'null' : s;
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined && typeof obj[k] !== 'function')
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

/** 32-bit FNV-1a over the UTF-8 bytes of `text`, as 8 lowercase hex digits. */
export function fnv1a32(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let h = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function computeContentHash(tables: ContentTables): string {
  return fnv1a32(canonicalJson(tables));
}

/** Content fingerprint of this build; computed once at module load. */
export const SIM_CONTENT_HASH: string = computeContentHash(currentContentTables());

/**
 * Content gate (backlog M2.1): true when a peer's / match's content hash equals this build's.
 * The relay applies it to CREATE_ROOM / JOIN_ROOM; a client applies it to START_MATCH configs.
 */
export function matchesContentHash(hash: unknown): boolean {
  return hash === SIM_CONTENT_HASH;
}
