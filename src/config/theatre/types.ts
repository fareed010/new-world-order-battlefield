/**
 * Ids and data types of World Crisis (docs/theatre-design.md). Every id of the whole design is here, also of rules that
 * later loops build, so that map, engine, screens and sound share one list. All values are integers.
 */
import type { CountryId, StructureTypeId, TheatreId, TilePos, UnitTypeId } from '@/shared/types';
import type { MapId } from '../maps/catalog';

/** What flies (section 9). The place in this list is the index of Entity.load. */
export const FLIGHT_KINDS = ['drone', 'cruise', 'ballistic', 'hypersonic', 'recon_drone', 'strike_jet', 'fighter', 'raid_helo'] as const;
export type FlightKind = (typeof FLIGHT_KINDS)[number];

/** What a side buys into its store (section 7). */
export const STOCK_IDS = ['drone', 'cruise', 'ballistic', 'strike_jet', 'fighter', 'recon_drone'] as const satisfies readonly FlightKind[];
export type StockId = (typeof STOCK_IDS)[number];

/** `point_far`: a point defence of its own (SIDE_NUMBERS). */
export const BATTERY_IDS = ['point', 'point_far', 'medium', 'long'] as const;
export type BatteryId = (typeof BATTERY_IDS)[number];

export const FIRE_POLICIES = ['all', 'save', 'hold'] as const;
export type FirePolicy = (typeof FIRE_POLICIES)[number];

export const AIM_IDS = ['strait', 'disarm', 'blockade', 'coalition', 'foothold', 'expel'] as const;
export type AimId = (typeof AIM_IDS)[number];

export const PEACE_TERMS = ['truce', 'demand'] as const;
export type PeaceTerms = (typeof PEACE_TERMS)[number];

/** Why a side lost will, in the order of SideState.willLost. */
export const WILL_CAUSES = ['forces', 'bases', 'aim', 'politics', 'crews', 'weariness'] as const;
export type WillCause = (typeof WILL_CAUSES)[number];

/** What the President may ask a neutral state for (section 12). */
export const STATE_ACTS = ['envoy', 'overflight', 'base', 'supply', 'warn'] as const;
export type StateAct = (typeof STATE_ACTS)[number];

/** What a neutral state lets a side do: nothing, fly over, use its bases, live off it. */
export type GrantLevel = 0 | 1 | 2 | 3;

export const OP_IDS = ['sabotage', 'spot', 'rescue', 'satellite', 'trace', 'influence', 'decoy', 'counter_spy', 'confirm', 'guide', 'alert', 'call', 'convoy', 'dig_in', 'muster', 'resupply', 'listen', 'engineers', 'sonar'] as const;
export type OpId = (typeof OP_IDS)[number];

/** What neighbours come with (section 12): each is a question to one chair, open for a short while. */
export const DEAL_IDS = ['upkeep', 'distance', 'mediate', 'loan', 'supplies', 'quarrel'] as const;
export type DealId = (typeof DEAL_IDS)[number];

/** Requests to a chair of the own side (section 5). */
export const ASK_IDS = ['strike', 'cover', 'scout', 'land', 'hold', 'raid', 'money', 'court'] as const;
export type AskId = (typeof ASK_IDS)[number];

export const NEWS_KINDS = [
  'launch_seen', 'siren', 'launched', 'impact', 'intercepted', 'leaked', 'base_down', 'base_up', 'carrier_hit', 'ship_lost',
  'aircraft_lost', 'crew_down', 'crew_home', 'out_of_stock', 'sky_full', 'lane_closed', 'lane_open', 'mines_laid', 'mine_hit',
  'standing_down', 'grant_given', 'grant_ending', 'grant_lost', 'pact', 'aid', 'op_done', 'op_failed', 'aim_set', 'aim_known',
  'aim_done', 'peace_offer', 'peace_no', 'chair_taken', 'chair_bot', 'request', 'request_done', 'low_will', 'enemy_hosted', 'envoy_back',
  'spy_caught', 'decoy_hit', 'rebuilt', 'reserves', 'fleet', 'quarrel',
] as const;
export type NewsKind = (typeof NEWS_KINDS)[number];

/** Unit and structure types that exist only in a theatre (section 8). The other units come from BASE_UNITS. */
export const THEATRE_UNIT_IDS = ['ballistic_launcher', 'cruise_launcher', 'drone_launcher', 'missile_boat', 'submarine', 'carrier', 'landing_group'] as const;
export type TheatreUnitId = (typeof THEATRE_UNIT_IDS)[number];
export const THEATRE_STRUCTURE_IDS = [
  'command_centre', 'air_base', 'naval_base', 'fleet_anchorage', 'army_base', 'missile_garrison', 'early_radar', 'oil_terminal', 'sea_post',
  'sam_point', 'sam_medium', 'sam_long', 'forward_base',
] as const;
export type TheatreStructureId = (typeof THEATRE_STRUCTURE_IDS)[number];

export interface TheatreDefinition {
  id: TheatreId;
  name: string;
  blurb: string;
  mapId: MapId;
  sides: readonly [SideSpec, SideSpec];
  /** At most 14. */
  states: readonly StateSpec[];
  sites: readonly SiteSpec[];
  lanes: readonly LaneSpec[];
  /** Every standing starts this much higher or lower at most, by the seed of the match. */
  standingSpread?: number;
}

export interface SideSpec {
  countryId: CountryId;
  home: TilePos;
  /** The homeland is a panel, not a place on this map. */
  offMap: boolean;
  aims: readonly AimId[];
  exports: readonly ExportSpec[];
  units: readonly { typeId: UnitTypeId; x: number; y: number; count: number }[];
  stock: Partial<Record<StockId, number>>;
  /** What its bases, ships and launchers have loaded at the start, percent; what is not listed is full. */
  startLoads?: Partial<Record<StockId, number>>;
  /** What one costs this side, where that is not the usual price (STOCK). */
  prices?: Partial<Record<StockId, number>>;
  /** What its bots buy: the weapons this side fights with. */
  arms: readonly StockId[];
  /** Weapons and ships that arrive from the depots of the homeland in the course of the war, by tick. */
  reserves: readonly { tick: number; stock: Partial<Record<StockId, number>>; ships?: readonly { typeId: UnitTypeId; x: number; y: number; count: number }[]; launchers?: readonly { typeId: UnitTypeId; x: number; y: number; count: number }[] }[];
  /** Neighbours that must open their bases for 'coalition', where that is not COALITION_STATES. */
  coalition?: number;
  /** What an aim is called where the usual words do not fit this side. */
  aimWords?: Partial<Record<AimId, { name: string; short: string; how: string; done: string; not: string }>>;
  /** Money at the start by chair index; the Finance Minister's entry is the treasury. */
  purses: readonly number[];
  startGrants: readonly { stateId: string; level: GrantLevel }[];
  /** What a reached aim of the enemy takes from its will, where that is not WILL.aimTaken. */
  aimTaken?: number;
}

export interface StateSpec {
  id: string;
  name: string;
  /** Standing towards each side at the start, -100..100. */
  standing: readonly [number, number];
  laneId: string | null;
  /** Its character in the zone rows. */
  mapChar: string;
  /** It would rather speak for peace than lend its bases: these take so much more goodwill, and only such a state offers to mediate. */
  wary?: number;
  /** It may change camps: it keeps a grant for a shorter time, and an ally's faults count in full. */
  swing?: true;
}

export interface SiteSpec {
  id: string;
  name: string;
  typeId: StructureTypeId;
  /** Top-left tile. */
  x: number;
  y: number;
  /** null = a neutral state's own base. */
  owner: CountryId | null;
  stateId: string | null;
}

export interface LaneSpec {
  id: string;
  name: string;
  x: number;
  y: number;
  radius: number;
  /** What a convoy sent this way brings: the nearer to the fighting, the more. */
  convoy: number;
}

export interface ExportSpec {
  id: string;
  name: string;
  credits: number;
  siteId: string | null;
  laneId: string;
}
