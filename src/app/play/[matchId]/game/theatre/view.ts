/**
 * What the screens of World Crisis know of the match (docs/theatre-design.md, section 17), worked out once a tick for one seat.
 * Pure: reads the simulation and its view of the own side, never what the side may not know.
 */
import {
  BATTERY_IDS,
  CHAIR_NAVY,
  CHAIR_ORDER,
  CHAIR_TITLES,
  DOWN_HP_PCT,
  FLIGHT_KINDS,
  chairIndex,
  type AimId,
  type BatteryId,
  type FirePolicy,
  type FlightKind,
  type LaneSpec,
  type OpId,
  type PeaceTerms,
  type SiteSpec,
  type StateSpec,
} from '@/config/theatre';
import { ZONE_HOME, ZONE_NONE, zonesOf } from '@/config/theatre/zones';
import type { Entity, Simulation } from '@/engine';
import type { TheatreView } from '@/engine/theatre/view';
import { CHAIR_SHORT } from '@/lib/crisis';
import { TICK_RATE_HZ, type EntityId, type PlayerId, type TilePos } from '@/shared/types';
import { SUBTILES_PER_TILE } from '@/config/units';

/** A group in the air, as sections 9 and 11 tell it. */
export interface FlightSeen {
  readonly id: number;
  readonly kind: FlightKind;
  readonly side: number;
  readonly count: number;
  readonly phase: 'ready' | 'out' | 'loiter' | 'back';
  /** This leg in subtiles, and its ticks. */
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly legStart: number;
  readonly legEnd: number;
  readonly target: TilePos;
  readonly targetId: EntityId | null;
}

/** What the rules of loops 126 (flights, aims, peace) and 127 (states, operations) add to the view. Absent = not in play yet, and its cards say so. */
export interface LaterRules {
  readonly flights: readonly FlightSeen[];
  readonly contacts: readonly { readonly id: EntityId; readonly x: number; readonly y: number; readonly tick: number }[];
  readonly aim: { readonly id: AimId; readonly progress: number } | null;
  /** The enemy's, once it is known. */
  readonly foeAim: { readonly id: AimId; readonly progress: number } | null;
  readonly policy: FirePolicy;
  readonly hyperReadyAt: number;
  /** The enemy's open offer to this side. */
  readonly offer: { readonly terms: PeaceTerms; readonly until: number } | null;
  readonly ops: readonly { readonly id: number; readonly op: OpId; readonly endTick: number }[];
  readonly crews: readonly { readonly id: number; readonly x: number; readonly y: number; readonly untilTick: number }[];
}
export type CrisisView = TheatreView & Partial<LaterRules>;

/** Said by a card whose rule the match does not have yet. */
export const NOT_YET = 'Not in this version yet';
export const hasFlights = (v: CrisisView): v is CrisisView & Pick<LaterRules, 'flights'> => v.flights !== undefined;
export const hasOps = (v: CrisisView): v is CrisisView & Pick<LaterRules, 'ops'> => v.ops !== undefined;

/** Everything a card, a panel or the next step may ask about. */
export interface Crisis {
  readonly sim: Simulation;
  readonly view: CrisisView;
  readonly side: 0 | 1;
  readonly seatId: PlayerId;
  readonly nationId: PlayerId;
  readonly foeId: PlayerId;
  /** The seat's chairs. */
  readonly roles: number;
  /** The chair on the screen. */
  readonly chair: number;
  readonly own: readonly Entity[];
  /** Bases of the enemy (public ground) and what else of his is known. */
  readonly foes: readonly Entity[];
  /** Where the player looks: bases near it are taken first. */
  readonly look: TilePos;
}

export function crisisFor(sim: Simulation, seatId: PlayerId, chair: number, look: TilePos): Crisis | null {
  const seat = sim.findSeat(seatId);
  const nation = seat && sim.state.players[seat.nationIndex];
  const view = nation && sim.theatreView(nation.id);
  if (!seat || !nation || !view) return null;
  const foe = sim.state.players[1 - view.side];
  const siteTiles = new Set(view.def.sites.map((s) => tileKey(s)));
  const own: Entity[] = [];
  const foes: Entity[] = [];
  const seen = sim.getVisibility(nation.id);
  for (const e of sim.state.entities) {
    if (e.hp <= 0) continue;
    if (e.ownerId === nation.id) own.push(e);
    else if (e.ownerId === foe.id) {
      const t = tileOf(e);
      const lit = e.kind === 'structure' && seen ? seen[t.y * sim.state.width + t.x] === 2 : false;
      if (e.kind === 'structure' && (siteTiles.has(tileKey(t)) || lit)) foes.push(e);
    }
  }
  return { sim, view, side: view.side, seatId, nationId: nation.id, foeId: foe.id, roles: seat.roles, chair, own, foes, look };
}

const tileKey = (t: TilePos) => t.y * 1024 + t.x;
export const tileOf = (e: Readonly<Entity>): TilePos => ({ x: Math.floor(e.x / SUBTILES_PER_TILE), y: Math.floor(e.y / SUBTILES_PER_TILE) });
/** The middle of what stands or lies there. */
export const middleOf = (e: Readonly<Entity>): TilePos => {
  const t = tileOf(e);
  return e.kind === 'structure' ? { x: t.x + (e.tileW >> 1), y: t.y + (e.tileH >> 1) } : t;
};
export const distance = (a: TilePos, b: TilePos) => Math.hypot(a.x - b.x, a.y - b.y);
export const secondsOf = (ticks: number) => Math.max(0, Math.ceil(ticks / TICK_RATE_HZ));
export const isDown = (e: Readonly<Entity>) => e.hp * 100 < e.maxHp * DOWN_HP_PCT;
export const share = (e: Readonly<Entity>) => e.hp / Math.max(1, e.maxHp);
export const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

export const purseOf = (c: Pick<Crisis, 'view'>, chair: number) => c.view.purses[chairIndex(chair)] ?? 0;
/** The chairs the seat holds, in their order. */
export const heldChairs = (roles: number) => CHAIR_ORDER.filter((b) => (roles & b) !== 0);
export const chairOf = (v: CrisisView, chair: number) => v.chairs.find((q) => q.chair === chair);
/** "Navy (bot)" or "Ana, Navy". */
export function whoHolds(v: CrisisView, chair: number): string {
  const q = chairOf(v, chair);
  return !q || q.bot ? `${CHAIR_SHORT[chair]} (bot)` : `${q.name}, ${CHAIR_SHORT[chair]}`;
}
export const chairTitle = (chair: number) => CHAIR_TITLES[chair] ?? '';

// --- places ------------------------------------------------------------------------------------

export const siteAt = (c: Pick<Crisis, 'view'>, e: Readonly<Entity>): SiteSpec | undefined => {
  const t = tileOf(e);
  return c.view.def.sites.find((s) => s.x === t.x && s.y === t.y);
};

/** A structure's own name: "Bandar Abbas air base", or what it is. */
export function nameOf(c: Pick<Crisis, 'view' | 'sim'>, e: Readonly<Entity>): string {
  const site = e.kind === 'structure' ? siteAt(c, e) : undefined;
  return site?.name ?? (e.kind === 'structure' ? c.sim.getStructureDef(e as Entity)?.name : c.sim.getUnitDef(e as Entity)?.name) ?? e.typeId;
}

export type Ground = { kind: 'home' | 'foe' } | { kind: 'state'; state: StateSpec; index: number } | { kind: 'sea' };
export function groundAt(c: Pick<Crisis, 'view' | 'side'>, t: TilePos): Ground {
  const ch = zonesOf(c.view.def.id)[t.y]?.[t.x] ?? ZONE_NONE;
  if (ch === ZONE_HOME[c.side]) return { kind: 'home' };
  if (ch === ZONE_HOME[1 - c.side]) return { kind: 'foe' };
  const index = c.view.def.states.findIndex((s) => s.mapChar === ch);
  return index < 0 ? { kind: 'sea' } : { kind: 'state', state: c.view.def.states[index], index };
}

const NEAR_SITE = 8;
/** Where that is, in words a person knows from the map. */
export function placeName(c: Pick<Crisis, 'view' | 'side'>, t: TilePos): string {
  let best: { name: string; d: number } | null = null;
  const near = (name: string, at: TilePos, reach: number) => {
    const d = distance(at, t);
    if (d <= reach && (!best || d < best.d)) best = { name, d };
  };
  for (const s of c.view.def.sites) near(s.name, s, NEAR_SITE);
  for (const l of c.view.def.lanes) near(l.name, l, l.radius);
  const found = best as { name: string } | null;
  if (found) return found.name;
  const g = groundAt(c, t);
  return g.kind === 'state' ? g.state.name : g.kind === 'sea' ? 'the open sea' : 'open country';
}

/** Own ships and enemy ships in sight around a lane. */
export const inLane = (e: Readonly<Entity>, l: LaneSpec) => distance(tileOf(e), l) <= l.radius;

// --- what flies --------------------------------------------------------------------------------

/** Section 9: tiles a second, reach in tiles, ticks to prepare. */
export const FLIGHT_NUMBERS: Readonly<Record<FlightKind, { speed: number; range: number; prepare: number }>> = {
  drone: { speed: 34, range: 150, prepare: 40 },
  cruise: { speed: 72, range: 140, prepare: 40 },
  ballistic: { speed: 128, range: 120, prepare: 100 },
  hypersonic: { speed: 200, range: 999, prepare: 60 },
  recon_drone: { speed: 44, range: 120, prepare: 40 },
  strike_jet: { speed: 88, range: 85, prepare: 60 },
  fighter: { speed: 104, range: 60, prepare: 40 },
  raid_helo: { speed: 52, range: 70, prepare: 80 },
};
export const BATTERY_REACH: Readonly<Record<BatteryId, number>> = { point: 5, medium: 12, long: 22 };
/** Missiles that climb out of the air: no leave from a state is needed. */
export const FLIES_ABOVE: readonly FlightKind[] = ['ballistic', 'hypersonic'];
/** How they are counted in a sentence. */
export const FLIGHT_WORDS: Readonly<Record<FlightKind, readonly [one: string, many: string]>> = {
  drone: ['drone', 'drones'],
  cruise: ['cruise missile', 'cruise missiles'],
  ballistic: ['ballistic missile', 'ballistic missiles'],
  hypersonic: ['hypersonic missile', 'hypersonic missiles'],
  recon_drone: ['scout drone', 'scout drones'],
  strike_jet: ['strike jet', 'strike jets'],
  fighter: ['fighter', 'fighters'],
  raid_helo: ['raid helicopter', 'raid helicopters'],
};
export const countOf = (n: number, kind: FlightKind) => `${n} ${FLIGHT_WORDS[kind][n === 1 ? 0 : 1]}`;

export const flightTicks = (kind: FlightKind, tiles: number) => FLIGHT_NUMBERS[kind].prepare + Math.ceil((tiles * SUBTILES_PER_TILE) / FLIGHT_NUMBERS[kind].speed);

const defOf = (c: Crisis, e: Entity) => (e.kind === 'unit' ? c.sim.getUnitDef(e) : c.sim.getStructureDef(e));
/** What stands ready on a base, ship or launcher. Entity.load is of loop 126. */
export const readyOn = (e: Readonly<Entity>, kind: FlightKind): number => (e as Entity & { load?: readonly number[] }).load?.[FLIGHT_KINDS.indexOf(kind)] ?? 0;

/** Own places this chair may launch that kind from: the Navy from ships, everybody else from the ground and the carrier. */
export function launchers(c: Crisis, kind: FlightKind, chair = c.chair): Entity[] {
  return c.own.filter((e) => {
    const holds = defOf(c, e)?.launches?.[kind] ?? 0;
    if (!holds || (e.kind === 'structure' && (!e.complete || isDown(e)))) return false;
    const ship = e.naval && e.kind === 'unit' && e.typeId !== 'carrier';
    return chair === CHAIR_NAVY ? ship : !ship;
  });
}
export const ready = (c: Crisis, kind: FlightKind, chair = c.chair) => launchers(c, kind, chair).reduce((n, e) => n + readyOn(e, kind), 0);

/** The sources for an attack: those in reach with something ready, the nearest first. */
export function sourcesFor(c: Crisis, kind: FlightKind, to: TilePos, chair = c.chair): { e: Entity; ready: number; tiles: number }[] {
  return launchers(c, kind, chair)
    .map((e) => ({ e, ready: readyOn(e, kind), tiles: distance(middleOf(e), to) }))
    .filter((s) => s.ready > 0 && s.tiles <= FLIGHT_NUMBERS[kind].range)
    .sort((a, b) => a.tiles - b.tiles || a.e.id - b.e.id)
    .slice(0, 12);
}

/** Enemy batteries known to this side. */
export function batteriesOf(c: Crisis): { e: Entity; id: BatteryId; reach: number }[] {
  return c.foes.flatMap((e) => {
    const id = c.sim.getStructureDef(e)?.airDefence;
    return id && BATTERY_IDS.includes(id) ? [{ e, id, reach: BATTERY_REACH[id] }] : [];
  });
}
export const defendersAt = (c: Crisis, t: TilePos) => batteriesOf(c).filter((b) => distance(middleOf(b.e), t) <= b.reach).length;
