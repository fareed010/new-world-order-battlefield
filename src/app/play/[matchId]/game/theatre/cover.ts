/** What guards an own base and what comes at it: the Defence Minister's list, his lit step and what the others ask of him go by the same answer. Only what the side sees. Pure. */
import { ALERT, BATTERIES, FLIGHTS } from '@/config/theatre';
import type { Entity } from '@/engine';
import type { StructureTypeId, TilePos } from '@/shared/types';
import { distance, isDown, middleOf, secondsOf, type Crisis } from './view';

export interface Cover {
  /** Seconds until the first strike seen on its way arrives, or null. */
  strikeIn: number | null;
  /** Batteries with interceptors whose range takes the place in, and what they have left together. */
  guns: number;
  rounds: number;
  /** One of them is near enough to be put on alert for it. */
  alertable: boolean;
  /** The batteries round it are on alert now. */
  onAlert: boolean;
  /** A battery that will guard it is being built. */
  building: boolean;
}

export const batteryOf = (c: Pick<Crisis, 'sim'>, e: Entity) => (e.kind === 'structure' ? c.sim.getStructureDef(e) : c.sim.getUnitDef(e))?.airDefence ?? null;

export function coverOf(c: Crisis, e: Entity): Cover {
  const at = middleOf(e);
  const out: Cover = { strikeIn: null, guns: 0, rounds: 0, alertable: false, onAlert: !!c.view.alert && distance(c.view.alert, at) <= ALERT.withinTiles, building: false };
  for (const g of c.own) {
    const id = batteryOf(c, g);
    if (!id || g.transportId !== null) continue;
    const far = distance(middleOf(g), at);
    if (far > BATTERIES[id].rangeTiles) continue;
    if (!g.complete) out.building ||= g.id !== e.id;
    else if (!isDown(g) && g.battery && g.battery.rounds > 0) {
      out.guns++;
      out.rounds += g.battery.rounds;
      out.alertable ||= far <= ALERT.withinTiles;
    }
  }
  for (const f of c.view.flights) {
    if (f.own || f.phase !== 'out' || f.targetId !== e.id || FLIGHTS[f.kind].damage === 0) continue;
    const s = secondsOf(f.arriveAt - c.view.tick);
    if (out.strikeIn === null || s < out.strikeIn) out.strikeIn = s;
  }
  return out;
}

/** It works, and nothing guards it or is about to. */
export function isBare(c: Crisis, e: Entity): boolean {
  if (!e.complete || isDown(e) || batteryOf(c, e)) return false;
  const v = coverOf(c, e);
  return v.guns === 0 && !v.building;
}

/** What a base, a ship or a launcher is worth, to whoever strikes it and to whoever covers it. */
export const WORTH: Readonly<Record<string, number>> = { carrier: 95, missile_garrison: 90, air_base: 80, ballistic_launcher: 78, cruise_launcher: 75, drone_launcher: 72, forward_base: 60, destroyer: 45, submarine: 40, missile_boat: 20, early_radar: 70, naval_base: 60, fleet_anchorage: 60, command_centre: 55, oil_terminal: 40, sam_medium: 35, sam_point: 25, army_base: 30, sam_long: 20 };
/** A base of less than this waits. */
const COVER_WORTH = 55;
/** The base without cover that is worth most. */
export const worthCovering = (c: Crisis): Entity | undefined =>
  c.own.filter((e) => e.kind === 'structure' && (WORTH[e.typeId] ?? 0) >= COVER_WORTH && isBare(c, e)).sort((a, b) => WORTH[b.typeId] - WORTH[a.typeId] || a.id - b.id)[0];

/** "strike in 12 s, no cover", "covered by 2, 5 interceptors left". */
export function coverWords(v: Cover): string {
  const guard = v.guns ? `covered by ${v.guns}` : v.building ? 'a battery is being built' : 'no cover';
  if (v.strikeIn !== null) return `strike in ${v.strikeIn} s, ${v.guns && v.onAlert ? 'on alert' : guard}`;
  return v.guns ? `${guard}, ${v.rounds} ${v.rounds === 1 ? 'interceptor' : 'interceptors'} left` : guard;
}

/** Free ground for a battery close to a base. */
export function spotBeside(c: Crisis, typeId: string, e: Entity): TilePos | null {
  const m = middleOf(e);
  for (let r = 3; r <= 8; r++)
    for (const [dx, dy] of [[-1, 0], [0, 1], [1, 0], [0, -1], [-1, 1], [1, 1], [1, -1], [-1, -1]]) {
      const at = { x: m.x + dx * r, y: m.y + dy * r };
      if (c.sim.canPlaceStructureIgnoringFunds(c.nationId, typeId as StructureTypeId, at)) return at;
    }
  return null;
}
