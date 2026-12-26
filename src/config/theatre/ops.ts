/** Work of the Special Forces, of Intelligence and of the Defence Minister's staff in World Crisis (docs/theatre-design.md, section 12). Integers, times in ticks. */
import { CHAIR_DEFENCE, CHAIR_INTEL, CHAIR_SPECIAL } from './chairs';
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
}

export const OPS: Readonly<Record<OpId, OpSpec>> = Object.freeze({
  sabotage: { chair: CHAIR_SPECIAL, cost: 300, ticks: 200, chancePct: 75, flies: true },
  spot: { chair: CHAIR_SPECIAL, cost: 150, ticks: 20, chancePct: 90, flies: true },
  rescue: { chair: CHAIR_SPECIAL, cost: 50, ticks: 100, chancePct: 85, flies: true },
  satellite: { chair: CHAIR_INTEL, cost: 250, ticks: 100, chancePct: 100 },
  trace: { chair: CHAIR_INTEL, cost: 300, ticks: 300, chancePct: 70 },
  influence: { chair: CHAIR_INTEL, cost: 350, ticks: 600, chancePct: 70 },
  decoy: { chair: CHAIR_INTEL, cost: 200, ticks: 200, chancePct: 100 },
  counter_spy: { chair: CHAIR_INTEL, cost: 300, ticks: 100, chancePct: 100 },
  confirm: { chair: CHAIR_INTEL, cost: 80, ticks: 60, chancePct: 90 },
  guide: { chair: CHAIR_SPECIAL, cost: 40, ticks: 60, chancePct: 95 },
  alert: { chair: CHAIR_DEFENCE, cost: 60, ticks: 10, chancePct: 100 },
});
/** Operations a chair may have under way. */
export const OPS_AT_ONCE = 3;
/** Where a team can start from. */
export const RAID_SOURCES: readonly string[] = Object.freeze(['air_base', 'carrier', 'forward_base', 'fleet_anchorage']);

/** Share of its max hp a base loses, though never its last, and how long it is down. */
export const SABOTAGE = Object.freeze({ damagePct: 45, downTicks: 1_200 });
/** Troops this near a place see a raid coming: it works so much less often, in percent points for each of them. */
export const RAID_GUARDS = Object.freeze({ withinTiles: 6, lessPct: 15, mostPct: 45 });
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
