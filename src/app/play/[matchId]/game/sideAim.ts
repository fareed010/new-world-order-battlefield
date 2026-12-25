/**
 * Something for part of the army to do while the rest grows: the event on the map (src/config/mapEvents.ts), as one press of
 * Field orders. A party of the nearest units goes there, does what the event asks for and comes home when it is over.
 * It reads what every nation is told, and everything goes out as ordinary orders. Pure TypeScript.
 */

import { SUBTILES_PER_TILE as S, type Entity, type LocalCommand, type MapEvent, type Simulation } from '@/engine';
import { arcs } from '@/config/driving';
import { MAP_EVENTS, type MapEventKind } from '@/config/mapEvents';
import { TICK_RATE_HZ, type EntityId, type TilePos } from '@/shared/types';
import { compassName } from './hudText';
import { currentMapEvent } from './mapEventMarks';

/** A party is this share of the army, at least and at most so many; at least twice as many stay at home. */
const SHARE = 0.25;
export const PARTY_LEAST = 5;
const PARTY_MOST = 14;
const HOME_TIMES = 2;
/** A road is reckoned this much longer than the straight line. */
const ROAD = 1.35;
/** So long (seconds) an event must still last when the party gets there. */
const WORTH_S = 12;
/** Hit this lately (seconds), a unit is in a fight; with so many of the army in one, nobody is sent away. */
const FRESH_S = 6;
const FIGHTING_MOST = 8;
/** Its orders are looked at anew this often (ticks). */
const EVERY = 10;

const JOB: Readonly<Record<MapEventKind, string>> = {
  supply: 'collect the crates',
  satellite: 'hold the crash site',
  convoy: 'destroy the trucks',
  zone: 'hold it',
};

function worth(e: MapEvent): number {
  if (e.kind === 'supply') return e.crates.filter((c) => c.takenBy === null).length * MAP_EVENTS.supply.creditsEach;
  if (e.kind === 'satellite') return MAP_EVENTS.satellite.credits;
  if (e.kind === 'convoy') return (e.truckIds.length + MAP_EVENTS.convoy.trucks - e.trucksSent) * MAP_EVENTS.convoy.creditsEach;
  return Math.floor(MAP_EVENTS.zone.lastTicks / MAP_EVENTS.zone.payTicks) * MAP_EVENTS.zone.creditsEach;
}

/** HudSnapshot.sideAim: what Field orders offer, with the units one press sends. */
export interface SideAim {
  text: string;
  why: string;
  units: number;
}

const tilesFrom = (u: Readonly<Entity>, p: TilePos) => Math.hypot(u.x / S - p.x - 0.5, u.y / S - p.y - 0.5);

/** It shoots at somebody or was shot at a moment ago. */
const fighting = (sim: Simulation, u: Readonly<Entity>) => u.order === 'attack' || (u.lastHitTick > 0 && sim.tick - u.lastHitTick < FRESH_S * TICK_RATE_HZ) || (u.lastFireTick > 0 && sim.tick - u.lastFireTick < FRESH_S * TICK_RATE_HZ);

/** Who would go to `event`: the nearest vehicles, then soldiers; artillery stays, and whoever fights. Empty in a battle, when too few would stay at home or nobody gets there in time. */
export function partyFor(sim: Simulation, event: MapEvent, army: readonly Entity[]): Entity[] {
  const busy = new Set(army.filter((u) => fighting(sim, u)));
  if (busy.size >= FIGHTING_MOST) return [];
  const fit = army.filter((u) => {
    if (busy.has(u)) return false;
    const def = sim.getUnitDef(u);
    if (!def?.weapon || u.layer === 'air' || u.naval || u.drive || arcs(def.weapon)) return false;
    const ticks = (tilesFrom(u, event) * ROAD * S) / Math.max(1, def.speed);
    return sim.tick + ticks + WORTH_S * TICK_RATE_HZ < event.endTick;
  });
  const size = Math.min(PARTY_MOST, Math.max(PARTY_LEAST, Math.floor(army.length * SHARE)));
  if (fit.length < size || army.length < size * (1 + HOME_TIMES)) return [];
  const foot = (u: Entity) => (sim.getUnitDef(u)?.category === 'infantry' ? 1 : 0);
  return fit.sort((a, b) => foot(a) - foot(b) || tilesFrom(a, event) - tilesFrom(b, event) || a.id - b.id).slice(0, size);
}

export function sideAim(event: MapEvent, units: number, from: TilePos): SideAim {
  const { name } = MAP_EVENTS[event.kind];
  return {
    text: `${name}, ${compassName(event.x - from.x, event.y - from.y)}: ${JOB[event.kind]}, up to $${worth(event).toLocaleString('en-US')}`,
    why: `One press sends ${units} units, and they come home by themselves. The rest guard your base.`,
    units,
  };
}

export class SideParty {
  private readonly ids: Set<EntityId>;
  private readonly home: TilePos;

  constructor(
    private readonly sim: Simulation,
    private readonly order: (cmd: LocalCommand) => boolean,
    private readonly eventId: number,
    units: readonly Entity[],
    /** Whether this nation sees it now. */
    private readonly sees: (e: Entity) => boolean,
  ) {
    this.ids = new Set(units.map((u) => u.id));
    this.home = { x: Math.floor(units[0].x / S), y: Math.floor(units[0].y / S) };
  }

  has(id: EntityId): boolean {
    return this.ids.has(id);
  }

  /** They were given other orders. */
  drop(ids: Iterable<EntityId>): void {
    for (const id of ids) this.ids.delete(id);
  }

  private living(): Entity[] {
    return [...this.ids].flatMap((id) => this.sim.getEntity(id) ?? []).filter((u) => u.hp > 0 && u.transportId === null && !u.drive);
  }

  /** After every tick. False once it is over: nobody is left, or the rest were sent home. */
  step(): boolean {
    const units = this.living();
    if (!units.length) return false;
    const event = currentMapEvent(this.sim);
    if (!event || event.id !== this.eventId) {
      this.order({ type: 'MOVE', unitIds: units.map((u) => u.id), target: this.home, attackMove: true });
      return false;
    }
    if (this.sim.tick % EVERY === 0) this.lead(event, units);
    return true;
  }

  private lead(event: MapEvent, units: Entity[]): void {
    if (event.kind === 'supply') return this.collect(event, units);
    if (event.kind === 'convoy' && this.hunt(event, units)) return;
    const near = event.kind === 'convoy' ? 4 : MAP_EVENTS[event.kind].radiusTiles - 1;
    const late = units.filter((u) => (u.order === 'idle' ? tilesFrom(u, event) > near : u.order === 'move' && u.moveTarget !== null && Math.hypot(u.moveTarget.x - event.x, u.moveTarget.y - event.y) > near + 3));
    this.go(late, event);
  }

  private go(units: readonly Entity[], to: TilePos): void {
    if (units.length) this.order({ type: 'MOVE', unitIds: units.map((u) => u.id), target: { x: to.x, y: to.y }, attackMove: true });
  }

  /** Each crate has one unit that goes for it, the nearest; the others come along to guard them. */
  private collect(event: MapEvent, units: Entity[]): void {
    const free = units.filter((u) => u.order !== 'attack');
    for (const c of event.crates) {
      if (c.takenBy !== null || !free.length) continue;
      const near = free.reduce((a, b) => (tilesFrom(b, c) < tilesFrom(a, c) ? b : a));
      free.splice(free.indexOf(near), 1);
      if (near.order !== 'move' || near.moveTarget?.x !== c.x || near.moveTarget.y !== c.y) this.go([near], c);
    }
    this.go(free.filter((u) => u.order === 'idle' && tilesFrom(u, event) > MAP_EVENTS.supply.scatterTiles + 1), event);
  }

  /** Everybody at the nearest truck in sight. False while there is none: where the first truck is, every nation is told. */
  private hunt(event: MapEvent, units: Entity[]): boolean {
    const trucks = event.truckIds.flatMap((id) => this.sim.getEntity(id) ?? []).filter((t) => t.hp > 0 && this.sees(t));
    if (!trucks.length) return false;
    const byTruck = new Map<EntityId, EntityId[]>();
    for (const u of units) {
      if (u.order === 'attack' && u.targetId !== null && (this.sim.getEntity(u.targetId)?.hp ?? 0) > 0) continue;
      const t = trucks.reduce((a, b) => (Math.hypot(b.x - u.x, b.y - u.y) < Math.hypot(a.x - u.x, a.y - u.y) ? b : a));
      byTruck.set(t.id, [...(byTruck.get(t.id) ?? []), u.id]);
    }
    for (const [targetId, unitIds] of byTruck) this.order({ type: 'ATTACK', unitIds, targetId });
    return true;
  }
}
