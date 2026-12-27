/** Work of the Special Forces, of Intelligence and of the Defence Minister's staff in World Crisis (docs/theatre-design.md, section 12). Integers, times in ticks. */
import { CHAIR_DEFENCE, CHAIR_FINANCE, CHAIR_GROUND, CHAIR_INTEL, CHAIR_NAVY, CHAIR_PRESIDENT, CHAIR_SPECIAL } from './chairs';
import type { OpId } from './types';

export interface OpSpec {
  chair: number;
  /** Paid when it is ordered; all that is lost when it fails. */
  cost: number;
  /** At the place, after the flight where a team flies. */
  ticks: number;
  chancePct: number;
  /** A team goes by helicopter; when that is shot down the operation fails. */
  flies?: true;
  /** It costs nothing but can be ordered only this often, and does not count towards OPS_AT_ONCE: what a chair always can decide. */
  everyTicks?: number;
}

export const OPS: Readonly<Record<OpId, OpSpec>> = Object.freeze({
  sabotage: { chair: CHAIR_SPECIAL, cost: 300, ticks: 200, chancePct: 80, flies: true },
  spot: { chair: CHAIR_SPECIAL, cost: 150, ticks: 20, chancePct: 90, flies: true },
  rescue: { chair: CHAIR_SPECIAL, cost: 50, ticks: 100, chancePct: 85, flies: true },
  satellite: { chair: CHAIR_INTEL, cost: 250, ticks: 100, chancePct: 100 },
  trace: { chair: CHAIR_INTEL, cost: 300, ticks: 300, chancePct: 70 },
  influence: { chair: CHAIR_INTEL, cost: 350, ticks: 600, chancePct: 70 },
  decoy: { chair: CHAIR_INTEL, cost: 200, ticks: 200, chancePct: 100 },
  counter_spy: { chair: CHAIR_INTEL, cost: 300, ticks: 100, chancePct: 100 },
  confirm: { chair: CHAIR_INTEL, cost: 80, ticks: 60, chancePct: 90 },
  guide: { chair: CHAIR_SPECIAL, cost: 40, ticks: 60, chancePct: 95 },
  alert: { chair: CHAIR_DEFENCE, cost: 0, ticks: 10, chancePct: 100 },
  call: { chair: CHAIR_PRESIDENT, cost: 0, ticks: 60, chancePct: 100, everyTicks: 500 },
  convoy: { chair: CHAIR_FINANCE, cost: 0, ticks: 400, chancePct: 100, everyTicks: 440 },
  dig_in: { chair: CHAIR_GROUND, cost: 0, ticks: 60, chancePct: 100, everyTicks: 300 },
  muster: { chair: CHAIR_GROUND, cost: 0, ticks: 100, chancePct: 100, everyTicks: 440 },
  resupply: { chair: CHAIR_GROUND, cost: 0, ticks: 100, chancePct: 100, everyTicks: 400 },
  listen: { chair: CHAIR_INTEL, cost: 0, ticks: 40, chancePct: 100, everyTicks: 300 },
  engineers: { chair: CHAIR_DEFENCE, cost: 0, ticks: 200, chancePct: 100, everyTicks: 260 },
  sonar: { chair: CHAIR_NAVY, cost: 0, ticks: 40, chancePct: 100, everyTicks: 300 },
});
/** Operations a chair may have under way. */
export const OPS_AT_ONCE = 3;
/** Where a team can start from. */
export const RAID_SOURCES: readonly string[] = Object.freeze(['air_base', 'carrier', 'forward_base', 'fleet_anchorage']);

/** Share of its max hp a base loses, though never its last, and how long it is down. */
export const SABOTAGE = Object.freeze({ damagePct: 45, downTicks: 1_200 });
/** Troops this near a place see a raid coming: it works so much less often, in percent points for each of them. */
export const RAID_GUARDS = Object.freeze({ withinTiles: 6, lessPct: 15, mostPct: 30 });
export const SPOT = Object.freeze({ radiusTiles: 7, ticks: 3_600 });
export const SATELLITE = Object.freeze({ radiusTiles: 12, ticks: 400, everyTicks: 1_200 });
export const TRACE = Object.freeze({ launchers: 2, withinTiles: 40 });
export const INFLUENCE = Object.freeze({ own: 13, enemy: 13, caught: 5 });
/** `renewTicks`: how often its radio is heard, which keeps it on the enemy's map. */
export const DECOY = Object.freeze({ ticks: 3_600, renewTicks: 200, types: Object.freeze(['ballistic_launcher', 'cruise_launcher', 'drone_launcher']) as readonly string[] });
/** While it lasts, enemy influence and sabotage work this much less often, in percent points. */
export const COUNTER_SPY = Object.freeze({ ticks: 2_400, lessPct: 35 });

/**
 * A marked enemy: the side knows where it is, its missiles follow it, and they do this much more to it, percent. Intelligence confirms
 * a ship or a launcher it knows of; a team of the Special Forces guides onto a base it watches (within `teamTiles`).
 */
export const MARK = Object.freeze({ ticks: 600, morePct: 25, teamTiles: 9 });
/** One place at a time: batteries this near it shoot at everything, drones too, and hit so much more often, in percent points. */
export const ALERT = Object.freeze({ ticks: 600, withinTiles: 14, morePct: 20 });
/** The President calls the head of a neighbouring state: so much goodwill, up to a standing of `upTo`. */
export const CALL = Object.freeze({ gain: 2, upTo: 60 });
/** One place at a time: within so many tiles the side's troops heal, mend a base so many times as fast, and spot raids better, in percent points. It takes `units` of them. */
export const DIG_IN = Object.freeze({ units: 2, withinTiles: 7, ticks: 1_200, mendTimes: 2, healPermille: 60, lessPct: 10 });
/** Volunteers report at a base of the side or of a host, while the side has fewer troops than `upTo`. */
export const MUSTER = Object.freeze({ typeId: 'rifleman', count: 2, upTo: 30, withinTiles: 6 });
/** Trucks bring a battery so many interceptors, beside what it is sent anyway. */
export const RESUPPLY = Object.freeze({ rounds: 3 });
/** What a listening post hears of: a smaller place than a satellite's, but always one. */
export const LISTEN = Object.freeze({ radiusTiles: 8, ticks: 500 });
/** A warship listens to the sea within so many tiles of it: whatever hides there is seen for a while. */
export const SONAR = Object.freeze({ withinTiles: 10, radiusTiles: 7, ticks: 300 });
/** Engineers bring a damaged base this much of its strength back, percent, and end what a raid did to it. */
export const ENGINEERS = Object.freeze({ mendPct: 12 });
