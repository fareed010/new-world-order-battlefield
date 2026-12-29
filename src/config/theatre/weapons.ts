/**
 * Long-range war in World Crisis (docs/theatre-design.md, sections 9 to 11): what flies, what shoots it down and what sees it
 * coming. Integers only: distances in tiles, speeds in subtiles a tick, times in ticks, chances in percent.
 */
import { CHAIR_AIR, CHAIR_INTEL, CHAIR_NAVY } from './chairs';
import type { BatteryId, FlightKind, SideSpec, StockId } from './types';

/** How an interceptor sees a flight: the columns of a battery's hit chances. */
export const HIT_CLASSES = ['drone', 'cruise', 'ballistic', 'hypersonic', 'jet', 'helicopter'] as const;
export type HitClass = (typeof HIT_CLASSES)[number];

export interface FlightSpec {
  name: string;
  speed: number;
  /** Longest way out; 0 = anywhere. */
  rangeTiles: number;
  /** Of each one that arrives, warhead he_shell. */
  damage: number;
  /** 0 = only what stands on the target tile. */
  radiusTiles: number;
  /** Between the order and leaving. */
  prepareTicks: number;
  /** One more loaded from the store, for each source. */
  reloadTicks: number;
  hitClass: HitClass;
  /** Which of a sensor's two reaches finds it; 'launch' = seen from space from the start to the end. */
  sensed: 'high' | 'low' | 'launch';
  /** Aircraft with a crew: they come home, and a loss hurts more than a missile's. */
  crewed?: true;
  /** It returns and is back in the store after this long. */
  turnaroundTicks?: number;
  /** It circles over its target this long. */
  loiterTicks?: number;
  /** Circling, it sees this far. */
  seesTiles?: number;
  /** Circling, it shoots at enemy flights this near. */
  guardsTiles?: number;
  /** It follows a target its side sees. */
  steers?: true;
  /** The most it takes off a structure, percent of its max hp. */
  structureCapPct?: number;
}

export const FLIGHTS: Readonly<Record<FlightKind, FlightSpec>> = {
  drone: { name: 'Attack drone', speed: 34, rangeTiles: 150, damage: 110, radiusTiles: 0, prepareTicks: 40, reloadTicks: 60, hitClass: 'drone', sensed: 'low' },
  cruise: { name: 'Cruise missile', speed: 72, rangeTiles: 140, damage: 280, radiusTiles: 1, prepareTicks: 40, reloadTicks: 160, hitClass: 'cruise', sensed: 'low', steers: true },
  ballistic: { name: 'Ballistic missile', speed: 128, rangeTiles: 120, damage: 420, radiusTiles: 1, prepareTicks: 100, reloadTicks: 300, hitClass: 'ballistic', sensed: 'launch' },
  hypersonic: { name: 'Hypersonic missile', speed: 200, rangeTiles: 0, damage: 1_000, radiusTiles: 2, prepareTicks: 60, reloadTicks: 0, hitClass: 'hypersonic', sensed: 'launch', structureCapPct: 60 },
  recon_drone: { name: 'Reconnaissance drone', speed: 44, rangeTiles: 120, damage: 0, radiusTiles: 0, prepareTicks: 40, reloadTicks: 100, hitClass: 'drone', sensed: 'low', turnaroundTicks: 100, loiterTicks: 1_200, seesTiles: 8 },
  strike_jet: { name: 'Strike jet', speed: 88, rangeTiles: 85, damage: 520, radiusTiles: 1, prepareTicks: 60, reloadTicks: 100, hitClass: 'jet', sensed: 'high', crewed: true, turnaroundTicks: 900, steers: true },
  fighter: { name: 'Fighter', speed: 104, rangeTiles: 60, damage: 0, radiusTiles: 0, prepareTicks: 40, reloadTicks: 100, hitClass: 'jet', sensed: 'high', crewed: true, turnaroundTicks: 500, loiterTicks: 1_200, guardsTiles: 10, steers: true },
  raid_helo: { name: 'Raid helicopter', speed: 52, rangeTiles: 70, damage: 0, radiusTiles: 0, prepareTicks: 80, reloadTicks: 0, hitClass: 'helicopter', sensed: 'low', crewed: true },
};

/** LAUNCH: which chairs may order it. A ship's cruise missiles are the Navy's, everything else of the Air Forces' comes from any other source. */
export const LAUNCH_CHAIRS: Readonly<Partial<Record<FlightKind, number>>> = {
  drone: CHAIR_AIR,
  cruise: CHAIR_AIR | CHAIR_NAVY,
  ballistic: CHAIR_AIR,
  recon_drone: CHAIR_AIR | CHAIR_INTEL,
  strike_jet: CHAIR_AIR,
  fighter: CHAIR_AIR,
};
export const LAUNCH_MAX_SOURCES = 12;
export const LAUNCH_MAX_COUNT = 24;
/** Flights a side may have in the air at once. */
export const MAX_FLIGHTS_PER_SIDE = 48;
/** A target in a neutral state must be this near an enemy's structure. */
export const TARGET_NEAR_TILES = 2;
/** A flight that steers looks for its target again this often. */
export const STEER_TICKS = 20;
/** When the target of what is flying is gone, it goes on to the nearest other one its side knows within this many tiles of there. A missile that falls from space cannot. */
export const NEXT_TARGET_TILES = 14;
/** Whatever moves is such a target only if it was seen so shortly before. */
export const NEXT_TARGET_SEEN_TICKS = 40;
/** Loads are filled on ticks divisible by this. */
export const LOAD_STEP_TICKS = 10;
/** A launcher this near an own missile garrison reloads in half the time. */
export const GARRISON_TILES = 6;

/** BUY: price of one, and the chairs that may pay for it. */
export const STOCK: Readonly<Record<StockId, { cost: number; chairs: number }>> = {
  drone: { cost: 70, chairs: CHAIR_AIR },
  cruise: { cost: 260, chairs: CHAIR_AIR | CHAIR_NAVY },
  ballistic: { cost: 420, chairs: CHAIR_AIR },
  strike_jet: { cost: 1_300, chairs: CHAIR_AIR },
  fighter: { cost: 1_100, chairs: CHAIR_AIR },
  recon_drone: { cost: 160, chairs: CHAIR_AIR | CHAIR_INTEL },
};
/** What one costs this side. */
export const priceOf = (side: Pick<SideSpec, 'prices'>, item: StockId): number => side.prices?.[item] ?? STOCK[item].cost;
export const BUY_MAX_COUNT = 24;

export interface BatterySpec {
  name: string;
  rangeTiles: number;
  /** Interceptors in one volley. */
  shots: number;
  volleyTicks: number;
  magazine: number;
  roundCost: number;
  /** One round more. */
  refillTicks: number;
  /** Percent, in the order of HIT_CLASSES. */
  chances: readonly number[];
  /** Cheap shots: it keeps none for something worse, and no order to save counts it. */
  spends?: true;
}

export const BATTERIES: Readonly<Record<BatteryId, BatterySpec>> = {
  point: { name: 'Point defence', rangeTiles: 5, shots: 3, volleyTicks: 16, magazine: 40, roundCost: 20, refillTicks: 20, chances: [55, 40, 0, 0, 25, 50], spends: true },
  point_far: { name: 'Point defence', rangeTiles: 7, shots: 2, volleyTicks: 16, magazine: 30, roundCost: 25, refillTicks: 24, chances: [50, 45, 0, 0, 25, 0], spends: true },
  medium: { name: 'Medium battery', rangeTiles: 12, shots: 2, volleyTicks: 36, magazine: 16, roundCost: 80, refillTicks: 80, chances: [65, 60, 35, 0, 50, 60] },
  long: { name: 'Long-range battery', rangeTiles: 22, shots: 2, volleyTicks: 20, magazine: 8, roundCost: 240, refillTicks: 160, chances: [0, 45, 75, 2, 55, 40] },
};
/** No round is loaded this soon after a shot. */
export const REFILL_QUIET_TICKS = 40;
/** Magazines are looked at on ticks divisible by this. */
export const REFILL_STEP_TICKS = 20;
/** Interceptors a battery has when it is bought, percent of its magazine; the rest is loaded and paid for one by one. */
export const NEW_MAGAZINE_PCT = 50;
/** Policy 'hold': only what is aimed this near an own structure or ship. */
export const HOLD_TILES = 3;

/** Fighters on patrol: chance of one shot, in the order of HIT_CLASSES. */
export const PATROL = Object.freeze({ everyTicks: 60, volleys: 4, chances: Object.freeze([60, 40, 0, 0, 45, 60]) });

/** How far a sensor finds jets ('high') and what flies low. */
export const SENSORS: Readonly<Record<string, { high: number; low: number }>> = {
  early_radar: { high: 34, low: 16 },
  ...Object.fromEntries(['command_centre', 'air_base', 'fleet_anchorage', 'carrier', 'destroyer', 'sam_point', 'sam_medium', 'sam_long'].map((id) => [id, { high: 16, low: 12 }])),
};
/** Seeing and tracking are worked out on ticks divisible by this. */
export const SIGHT_STEP_TICKS = 4;
/** A flight stays known this long after it left the last sensor's reach. */
export const TRACK_HOLD_TICKS = 40;
/** A flight this near its target is known to who stands there, whatever his sensors. */
export const SIREN_TILES = 14;
/** What stands this near the target is what the flight is aimed at. */
export const AIMED_TILES = 3;

/** Launchers and submarines are seen only this near, */
export const STEALTH_TILES = 3;
/** by a destroyer this near (submarines), */
export const SONAR_TILES = 6;
/** or for this long after they launched or fired. */
export const EXPOSED_TICKS = 160;
/** What was seen is remembered this long. */
export const CONTACT_TICKS = 1_800;
/** The same for a battery or a base that was built in the course of the war. */
export const BUILT_CONTACT_TICKS = 6_000;

/** The President's strike: ready this long after the start and after each use. */
export const HYPERSONIC_POWER_ID = 'hypersonic';
export const HYPERSONIC_READY_TICKS = 8_400;

export const MINES = Object.freeze({
  cost: 150,
  perField: 6,
  radiusTiles: 2,
  maxFields: 10,
  /** Never this near a state's own base. */
  clearTiles: 4,
  damage: 260,
  chancePct: 8,
  everyTicks: 20,
  sweepTiles: 3,
  sweepTicks: 40,
  seenTiles: 4,
  /** The unit that lays them. */
  layer: 'missile_boat',
});
