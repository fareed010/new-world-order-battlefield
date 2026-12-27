/**
 * Missiles, drones and jets (docs/theatre-design.md, section 9). A flight is one record for a group; where it is follows from
 * the leg it flies, so nothing moves tick by tick. Loads are filled from the side's store.
 */
import {
  CHAIR_AIR,
  CHAIR_NAVY,
  CHAIR_PRESIDENT,
  CHAIR_SPECIAL,
  CREW_CHANCE_PCT,
  CREW_TICKS,
  EXPOSED_TICKS,
  FLIGHTS,
  FLIGHT_KINDS,
  GARRISON_TILES,
  HYPERSONIC_READY_TICKS,
  LAUNCH_CHAIRS,
  LAUNCH_MAX_COUNT,
  LAUNCH_MAX_SOURCES,
  LOAD_STEP_TICKS,
  MARK,
  MAX_FLIGHTS_PER_SIDE,
  NEXT_TARGET_SEEN_TICKS,
  NEXT_TARGET_TILES,
  RAID_SOURCES,
  STEER_TICKS,
  STOCK_IDS,
  TARGET_NEAR_TILES,
  WILL,
  type FlightKind,
  type StockId,
} from '@/config/theatre';
import { ZONE_HOME, ZONE_NONE } from '@/config/theatre/zones';
import type { EntityId, LaunchCommand, TilePos } from '@/shared/types';
import { headingOf } from '../drive';
import { clampInt, isqrt } from '../math';
import { SUBTILES_PER_TILE as S, entityCenter, isTerrainNavigable, type Entity } from '../types';
import { distSqTo, middleTile, tileAt, tileCentre, within, works, type Field } from './field';
import { otherSide, type Contact, type Flight, type SideIndex } from './state';

const HALF = S >> 1;
export const kindIndex = (kind: FlightKind): number => FLIGHT_KINDS.indexOf(kind);
export const isFlightKind = (v: unknown): v is FlightKind => (FLIGHT_KINDS as readonly unknown[]).includes(v);
const isStock = (kind: FlightKind): kind is StockId => (STOCK_IDS as readonly string[]).includes(kind);

/** Where a flight is at a tick, in subtiles; heading in 256 steps from east, clockwise. */
export function flightPosition(f: Pick<Flight, 'x0' | 'y0' | 'x1' | 'y1' | 'legStart' | 'legEnd'>, tick: number): { x: number; y: number; heading: number } {
  const n = Math.max(1, f.legEnd - f.legStart);
  const k = clampInt(tick - f.legStart, 0, n);
  const dx = f.x1 - f.x0;
  const dy = f.y1 - f.y0;
  return { x: f.x0 + Math.trunc((dx * k) / n), y: f.y0 + Math.trunc((dy * k) / n), heading: headingOf(dx, dy) };
}

const length = (a: { x: number; y: number }, b: { x: number; y: number }): number => isqrt((b.x - a.x) ** 2 + (b.y - a.y) ** 2);
export const ticksFor = (subtiles: number, kind: FlightKind): number => Math.max(1, Math.ceil(subtiles / FLIGHTS[kind].speed));
/** From `from` over `via` to `to`, in subtiles. */
export function pathLength(from: { x: number; y: number }, via: TilePos | null, to: TilePos): number {
  const end = tileCentre(to);
  if (!via) return length(from, end);
  const mid = tileCentre(via);
  return length(from, mid) + length(mid, end);
}

// --- loads -----------------------------------------------------------------------------------

/** Gives a base, ship or launcher its loads: at the start of the match what its side has ready of each kind, percent, or all of it; null = none, when it is made later. */
export function armLoads(e: Entity, launches: Readonly<Partial<Record<FlightKind, number>>>, ready: Readonly<Partial<Record<FlightKind, number>>> | null): void {
  e.load = FLIGHT_KINDS.map((k) => (ready ? Math.ceil(((launches[k] ?? 0) * (ready[k] ?? 100)) / 100) : 0));
  e.loadAt = FLIGHT_KINDS.map(() => 0);
}

export const loadOf = (e: Readonly<Entity>, kind: FlightKind): number => e.load?.[kindIndex(kind)] ?? 0;

export function reloadLoads(field: Field, toldEmpty: Map<string, number>): void {
  const { tick, host, s } = field;
  if (tick % LOAD_STEP_TICKS !== 0) return;
  const garrisons = host.state.entities.filter((e) => e.typeId === 'missile_garrison' && works(e));
  for (const e of host.state.entities) {
    if (!e.load || !e.loadAt || !works(e)) continue;
    const side = field.sideOf(e);
    if (side === -1) continue;
    const own = s.sides[side];
    const launches = host.defOf(e)?.launches ?? {};
    let near: boolean | null = null;
    for (const kind of STOCK_IDS) {
      const room = launches[kind];
      if (room === undefined) continue;
      const i = kindIndex(kind);
      if (e.load[i] >= room) continue;
      if (e.loadAt[i] === 0) {
        near ??= e.kind === 'unit' && !e.naval && garrisons.some((g) => g.ownerId === e.ownerId && within(distSqTo(g, e.x, e.y), GARRISON_TILES));
        e.loadAt[i] = tick + (near ? FLIGHTS[kind].reloadTicks >> 1 : FLIGHTS[kind].reloadTicks);
      }
      if (tick < e.loadAt[i]) continue;
      const k = STOCK_IDS.indexOf(kind);
      if (own.stock[k] === 0) {
        const key = `${side}:${kind}`;
        if (tick - (toldEmpty.get(key) ?? -1e9) >= 1_200) {
          toldEmpty.set(key, tick);
          field.tell(side, e.naval && kind === 'cruise' ? CHAIR_NAVY : CHAIR_AIR, 'out_of_stock', { id: kind });
        }
        continue;
      }
      own.stock[k]--;
      e.load[i]++;
      e.loadAt[i] = 0;
    }
  }
  for (const side of s.sides) {
    for (const r of side.returning) if (r.readyAt <= tick) side.stock[STOCK_IDS.indexOf(r.item)] += r.count;
    if (side.returning.some((r) => r.readyAt <= tick)) side.returning = side.returning.filter((r) => r.readyAt > tick);
  }
}

// --- orders ----------------------------------------------------------------------------------

/** What a side knows of an enemy entity: where it is, or was last seen. Null: it may not be aimed at. */
export function knownEnemy(field: Field, side: SideIndex, id: EntityId): { tile: TilePos } | null {
  const e = field.host.entity(id);
  const seen = !!e && e.hp > 0 && field.sideOf(e) === otherSide(side) && ((e.seenBy ?? 0) & (1 << side)) !== 0;
  if (seen) return e.layer === 'ground' && e.transportId === null ? { tile: middleTile(e) } : null;
  const c = field.s.sides[side].contacts.find((o) => o.id === id);
  return c ? { tile: { x: c.x, y: c.y } } : null;
}

/** Only what belongs to the war may be aimed at: both homes, the sea, and enemy forces wherever a state has let them in. */
function tileRefusal(field: Field, side: SideIndex, kind: FlightKind, { x, y }: TilePos, knownTarget: boolean): string | null {
  if (kind === 'fighter' || kind === 'recon_drone') return null;
  const zone = field.zoneAt(x, y);
  if (ZONE_HOME.includes(zone)) return null;
  if (isTerrainNavigable(field.host.state.tiles[y * field.host.state.width + x])) return null;
  if (zone === ZONE_NONE && knownTarget) return null;
  const at = tileCentre({ x, y });
  const enemy = otherSide(side);
  if (field.host.state.entities.some((e) => e.kind === 'structure' && e.hp > 0 && field.sideOf(e) === enemy && within(distSqTo(e, at.x, at.y), TARGET_NEAR_TILES))) return null;
  return 'Not a target: a neutral state';
}

const isTile = (field: Field, t: unknown): t is TilePos => {
  const { x, y } = (t ?? {}) as Partial<TilePos>;
  return Number.isInteger(x) && Number.isInteger(y) && x! >= 0 && y! >= 0 && x! < field.host.state.width && y! < field.host.state.height;
};

/** The chairs that may send this weapon from there. */
export const launchChairs = (e: Readonly<Entity>, kind: FlightKind): number =>
  kind === 'cruise' ? (e.naval ? CHAIR_NAVY : CHAIR_AIR) : (LAUNCH_CHAIRS[kind] ?? 0);

export type LaunchOrder = Pick<LaunchCommand, 'sourceIds' | 'weapon' | 'count' | 'target' | 'targetId' | 'via' | 'withId'>;
export interface LaunchPlan {
  parts: { e: Entity; count: number; ticks: number }[];
  target: TilePos;
  targetId: EntityId | null;
  via: TilePos | null;
  arriveAt: number;
}

/** What a LAUNCH would do, or why it is refused (a string). The one place with its rules. */
export function planLaunch(field: Field, side: SideIndex, roles: number, cmd: LaunchOrder): LaunchPlan | string {
  const { s, tick, host } = field;
  const kind: unknown = cmd.weapon;
  if (!isFlightKind(kind) || !LAUNCH_CHAIRS[kind]) return 'Not a weapon to launch';
  if ((LAUNCH_CHAIRS[kind]! & roles) === 0) return 'Not your weapon';
  if (!Number.isInteger(cmd.count) || cmd.count < 1 || cmd.count > LAUNCH_MAX_COUNT) return `Between 1 and ${LAUNCH_MAX_COUNT}`;
  if (!Array.isArray(cmd.sourceIds) || cmd.sourceIds.length === 0 || cmd.sourceIds.length > LAUNCH_MAX_SOURCES) return 'No base, ship or launcher chosen';
  const via = cmd.via ?? null;
  if (via !== null && !isTile(field, via)) return 'Off the map';
  let target: TilePos;
  const targetId = cmd.targetId ?? null;
  if (targetId !== null) {
    const known = knownEnemy(field, side, targetId);
    if (!known) return 'Nobody knows where that is';
    target = known.tile;
  } else {
    if (!isTile(field, cmd.target)) return 'Off the map';
    target = { x: cmd.target.x, y: cmd.target.y };
  }
  const off = tileRefusal(field, side, kind, target, targetId !== null);
  if (off) return off;

  const range = FLIGHTS[kind].rangeTiles * S;
  const ids = [...new Set(cmd.sourceIds)].sort((a, b) => a - b);
  let mine = 0;
  let loaded = 0;
  const parts: LaunchPlan['parts'] = [];
  for (const id of ids) {
    const e = host.entity(id);
    if (!works(e) || field.sideOf(e) !== side || (launchChairs(e, kind) & roles) === 0) continue;
    mine++;
    if (loadOf(e, kind) === 0) continue;
    loaded++;
    const way = pathLength(entityCenter(e), via, target);
    if (way <= range) parts.push({ e, count: 0, ticks: ticksFor(way, kind) });
  }
  if (mine === 0) return 'None of these can launch it for you';
  if (loaded === 0) return 'Nothing is loaded';
  if (parts.length === 0) return 'Too far away';
  for (let left = cmd.count, dealt = true; left > 0 && dealt; ) {
    dealt = false;
    for (const p of parts) {
      if (left === 0 || p.count >= loadOf(p.e, kind)) continue;
      p.count++;
      left--;
      dealt = true;
    }
  }
  const used = parts.filter((p) => p.count > 0);
  if (s.flights.filter((f) => f.side === side).length + used.length > MAX_FLIGHTS_PER_SIDE) return 'Too many of your flights are in the air';
  let arriveAt = tick + FLIGHTS[kind].prepareTicks + Math.max(...used.map((p) => p.ticks));
  if (cmd.withId !== undefined) {
    const other = s.flights.find((f) => f.id === cmd.withId && f.side === side && (f.phase === 'ready' || f.phase === 'out'));
    if (other) arriveAt = Math.max(arriveAt, other.arriveAt);
  }
  return { parts: used, target, targetId, via, arriveAt };
}

export function addFlight(field: Field, side: SideIndex, kind: FlightKind, from: { x: number; y: number }, sourceId: EntityId, count: number, ticks: number, plan: Pick<LaunchPlan, 'target' | 'targetId' | 'via' | 'arriveAt'>, opId?: number): void {
  const { s } = field;
  s.flights.push({
    id: s.nextId++,
    kind,
    side,
    sourceId,
    count,
    launched: count,
    phase: 'ready',
    x0: from.x,
    y0: from.y,
    x1: from.x,
    y1: from.y,
    legStart: plan.arriveAt - ticks,
    legEnd: plan.arriveAt - ticks,
    arriveAt: plan.arriveAt,
    via: plan.via ? { x: plan.via.x, y: plan.via.y } : null,
    target: plan.target,
    targetId: plan.targetId,
    loiterUntil: -1,
    trackedUntil: [-1, -1],
    warned: false,
    shots: 0,
    opId,
  });
}

/** Carries it out; what was launched, or null when it was refused. */
export function launch(field: Field, side: SideIndex, roles: number, cmd: LaunchOrder): LaunchPlan | null {
  const plan = planLaunch(field, side, roles, cmd);
  if (typeof plan === 'string') {
    if (field.s.flights.filter((f) => f.side === side).length >= MAX_FLIGHTS_PER_SIDE) field.tell(side, CHAIR_AIR, 'sky_full');
    return null;
  }
  const i = kindIndex(cmd.weapon);
  for (const { e, count, ticks } of plan.parts) {
    e.load![i] -= count;
    addFlight(field, side, cmd.weapon, entityCenter(e), e.id, count, ticks, plan);
  }
  return plan;
}

/** Why the President's strike cannot go there now, or null. */
export function hypersonicRefusal(field: Field, side: SideIndex, target: unknown): string | null {
  if (field.tick < field.s.sides[side].hyperReadyAt) return 'Not ready yet';
  if (!isTile(field, target)) return 'Off the map';
  return tileRefusal(field, side, 'hypersonic', target, false);
}

export function launchHypersonic(field: Field, side: SideIndex, target: TilePos): void {
  if (hypersonicRefusal(field, side, target) !== null) return;
  field.s.sides[side].hyperReadyAt = field.tick + HYPERSONIC_READY_TICKS;
  const from = tileCentre(field.s.def.sides[side].home);
  const to = { x: target.x, y: target.y };
  const ticks = ticksFor(pathLength(from, null, to), 'hypersonic');
  addFlight(field, side, 'hypersonic', from, -1, 1, ticks, { target: to, targetId: null, via: null, arriveAt: field.tick + FLIGHTS.hypersonic.prepareTicks + ticks });
}

// --- in the air ------------------------------------------------------------------------------

const chairOf = (field: Field, f: Flight): number => (f.kind === 'hypersonic' ? CHAIR_PRESIDENT : f.kind === 'raid_helo' ? CHAIR_SPECIAL : f.kind === 'cruise' && field.host.entity(f.sourceId)?.naval ? CHAIR_NAVY : CHAIR_AIR);

function setLeg(f: Flight, from: { x: number; y: number }, to: { x: number; y: number }, start: number, end: number): void {
  f.x0 = from.x;
  f.y0 = from.y;
  f.x1 = to.x;
  f.y1 = to.y;
  f.legStart = start;
  f.legEnd = Math.max(start + 1, end);
}

function depart(field: Field, f: Flight): void {
  const { tick, host } = field;
  const source = f.sourceId < 0 ? undefined : host.entity(f.sourceId);
  if (f.sourceId >= 0 && (!source || source.hp <= 0 || field.sideOf(source) !== f.side)) {
    f.count = 0;
    return;
  }
  const from = source ? entityCenter(source) : { x: f.x0, y: f.y0 };
  const end = tileCentre(f.target);
  f.phase = 'out';
  if (f.via) {
    const mid = tileCentre(f.via);
    const first = length(from, mid);
    const whole = first + length(mid, end);
    setLeg(f, from, mid, tick, tick + Math.floor(((f.arriveAt - tick) * first) / Math.max(1, whole)));
  } else setLeg(f, from, end, tick, f.arriveAt);
  field.tell(f.side, chairOf(field, f), 'launched', { ...f.target, n: f.count, id: f.kind });
  if (source && host.defOf(source) && 'stealth' in host.defOf(source)!) source.exposedUntil = tick + EXPOSED_TICKS;
  if (FLIGHTS[f.kind].sensed !== 'launch') return;
  const enemy = otherSide(f.side);
  f.trackedUntil[enemy] = Number.MAX_SAFE_INTEGER;
  field.tell(enemy, 0, 'launch_seen', { ...f.target, n: f.count, id: f.kind });
  if (source) noteContact(field, enemy, source);
}

/** Remembers where an enemy is, and how it looks. */
export function noteContact(field: Field, side: SideIndex, e: Entity, site = false): void {
  const { contacts } = field.s.sides[side];
  const { x, y } = middleTile(e);
  const hpPct = Math.ceil((e.hp * 100) / e.maxHp);
  const i = contacts.findIndex((c) => c.id >= e.id);
  if (i >= 0 && contacts[i].id === e.id) Object.assign(contacts[i], { x, y, hpPct, tick: field.tick });
  else contacts.splice(i < 0 ? contacts.length : i, 0, { id: e.id, typeId: e.typeId, x, y, tick: field.tick, hpPct, site });
}

/** Towards the nearest place that takes this kind of aircraft; without one they are lost. */
function headHome(field: Field, f: Flight): void {
  const at = flightPosition(f, field.tick);
  const range = (FLIGHTS[f.kind].rangeTiles * S) ** 2;
  const takes = (e: Entity | undefined): e is Entity => works(e) && field.sideOf(e) === f.side && (f.kind === 'raid_helo' ? RAID_SOURCES.includes(e.typeId) : (field.host.defOf(e)?.launches?.[f.kind] ?? 0) > 0);
  const reach = (e: Entity) => distSqTo(e, at.x, at.y);
  let home = field.host.entity(f.sourceId);
  if (!takes(home) || reach(home) > range) {
    home = undefined;
    for (const e of field.host.state.entities) if (takes(e) && reach(e) <= range && (!home || reach(e) < reach(home))) home = e;
  }
  if (!home) {
    aircraftLost(field, f, f.count, at);
    f.count = 0;
    return;
  }
  const to = entityCenter(home);
  f.phase = 'back';
  f.targetId = home.id;
  f.target = tileAt(to);
  setLeg(f, at, to, field.tick, field.tick + ticksFor(length(at, to), f.kind));
}

/** `n` aircraft with their crews are lost there. */
export function aircraftLost(field: Field, f: Flight, n: number, at: { x: number; y: number }): void {
  if (!FLIGHTS[f.kind].crewed || n <= 0) return;
  const { s, tick } = field;
  field.loseWill(f.side, 'forces', n * (f.kind === 'raid_helo' ? WILL.raidHelo : WILL.aircraft));
  const { x, y } = tileAt(at);
  field.tell(f.side, chairOf(field, f), 'aircraft_lost', { x, y, n, id: f.kind });
  for (let i = 0; i < n; i++) {
    if (s.prng.nextInt(100) >= CREW_CHANCE_PCT) continue;
    s.crews.push({ id: s.nextId++, side: f.side, x, y, untilTick: tick + CREW_TICKS });
    field.tell(f.side, 0, 'crew_down', { x, y });
  }
}

/** A side leaves a base that is no longer its own: aircraft fly to the nearest other one, the rest goes back to the store. */
export function evacuate(field: Field, e: Entity, side: SideIndex): void {
  const { s, tick } = field;
  const at = entityCenter(e);
  const leave = (kind: FlightKind, n: number) => {
    if (!FLIGHTS[kind].turnaroundTicks) {
      if (isStock(kind)) s.sides[side].stock[STOCK_IDS.indexOf(kind)] += n;
      return;
    }
    addFlight(field, side, kind, at, e.id, n, 0, { target: tileAt(at), targetId: null, via: null, arriveAt: tick });
    // The next step sends it home.
    Object.assign(s.flights[s.flights.length - 1], { phase: 'loiter', loiterUntil: tick });
  };
  for (const f of s.flights.filter((q) => q.sourceId === e.id && q.side === side && q.phase === 'ready')) {
    leave(f.kind, f.count);
    f.count = 0;
  }
  drop(s);
  if (e.load) FLIGHT_KINDS.forEach((kind, i) => {
    if (e.load![i] > 0) leave(kind, e.load![i]);
    e.load![i] = 0;
  });
}

/** Its place is followed, and what comes down on it does more. */
const isMarked = (field: Field, side: SideIndex, id: EntityId): boolean => field.s.marks.some((m) => m.side === side && m.id === id);

/** What is on its way to something its side no longer has on its map: the nearest other target there. Soldiers and tanks never are on it, so what was sent at them flies on. */
function nextTarget(field: Field, f: Flight): Contact | null {
  const { s, tick, host } = field;
  const { contacts } = s.sides[f.side];
  const old = host.entity(f.targetId!);
  if (contacts.some((c) => c.id === f.targetId) || (old && old.hp > 0 && old.kind === 'unit' && !old.naval && !old.load)) return null;
  const far = (c: Contact) => (c.x - f.target.x) ** 2 + (c.y - f.target.y) ** 2;
  let best: Contact | null = null;
  for (const c of contacts) {
    if (far(c) > NEXT_TARGET_TILES ** 2 || (best && far(c) >= far(best)) || c.typeId === 'sea_post') continue;
    if (!c.site && !(FLIGHTS[f.kind].steers && tick - c.tick <= NEXT_TARGET_SEEN_TICKS)) continue;
    if (tileRefusal(field, f.side, f.kind, c, true) === null) best = c;
  }
  return best;
}

function turnTo(f: Flight, to: { x: number; y: number }, tick: number): void {
  const at = flightPosition(f, tick);
  setLeg(f, at, to, tick, tick + ticksFor(length(at, to), f.kind));
  f.arriveAt = f.legEnd;
  f.target = tileAt(to);
}

/** Legs begin and end, patrols go home, and what steers follows its target. */
export function moveFlights(field: Field): void {
  const { tick, s, host } = field;
  for (const f of s.flights) {
    if (f.phase === 'ready' && tick >= f.legStart) depart(field, f);
    if (f.count === 0) continue;
    const spec = FLIGHTS[f.kind];
    if (f.phase === 'out') {
      if (f.via && tick >= f.legEnd) {
        setLeg(f, { x: f.x1, y: f.y1 }, tileCentre(f.target), tick, f.arriveAt);
        f.via = null;
      }
      if (spec.steers && f.targetId !== null && !f.via && (tick - f.legStart) % STEER_TICKS === 0 && tick > f.legStart) {
        const t = host.entity(f.targetId);
        if (t && t.hp > 0 && (((t.seenBy ?? 0) & (1 << f.side)) !== 0 || isMarked(field, f.side, t.id))) {
          const to = entityCenter(t);
          if (to.x !== f.x1 || to.y !== f.y1) turnTo(f, to, tick);
        }
      }
      if (spec.damage > 0 && spec.sensed !== 'launch' && f.targetId !== null && !f.via && (tick - f.legStart) % STEER_TICKS === 0 && tick > f.legStart && tick < f.legEnd) {
        const next = nextTarget(field, f);
        if (next) {
          f.targetId = next.id;
          turnTo(f, tileCentre(next), tick);
        }
      }
    } else if (f.phase === 'loiter' && tick >= f.loiterUntil) headHome(field, f);
    else if (f.phase === 'back' && tick >= f.legEnd) {
      const home = f.targetId === null ? undefined : host.entity(f.targetId);
      if (!works(home) || field.sideOf(home) !== f.side) headHome(field, f);
      else {
        if (isStock(f.kind)) s.sides[f.side].returning.push({ item: f.kind, count: f.count, readyAt: tick + (spec.turnaroundTicks ?? 0) });
        f.count = 0;
      }
    }
  }
  drop(s);
}

const drop = (s: Field['s']): void => {
  if (s.flights.some((f) => f.count === 0)) s.flights = s.flights.filter((f) => f.count > 0);
};

/** After the air defence had its turn: what is left of the flights over their targets does its work. `landed`: where munitions came down, and how far they reach. */
export function arrivals(field: Field, landed: (f: Flight, at: { x: number; y: number }, reachSq: number) => void): void {
  const { tick, s } = field;
  for (const f of s.flights) {
    if (f.count === 0 || f.phase !== 'out' || tick < f.arriveAt) continue;
    const spec = FLIGHTS[f.kind];
    if (spec.damage > 0) landed(f, { x: f.x1, y: f.y1 }, impact(field, f));
    const op = f.opId === undefined ? undefined : s.ops.find((o) => o.id === f.opId);
    if (op) {
      f.phase = 'loiter';
      // The team is picked up once its work is decided.
      f.loiterUntil = op.endTick + 1;
      setLeg(f, { x: f.x1, y: f.y1 }, { x: f.x1, y: f.y1 }, tick, f.loiterUntil);
    } else if (spec.loiterTicks) {
      f.phase = 'loiter';
      f.loiterUntil = tick + spec.loiterTicks;
      setLeg(f, { x: f.x1, y: f.y1 }, { x: f.x1, y: f.y1 }, tick, f.loiterUntil);
    } else if (spec.turnaroundTicks) headHome(field, f);
    else f.count = 0;
  }
  drop(s);
}

function impact(field: Field, f: Flight): number {
  const { host, s } = field;
  const spec = FLIGHTS[f.kind];
  const reach = (spec.radiusTiles * S + HALF) ** 2;
  const enemy = otherSide(f.side);
  const hit = host.state.entities.filter((e) => e.hp > 0 && e.transportId === null && e.layer === 'ground' && distSqTo(e, f.x1, f.y1) <= reach);
  let hurt = false;
  for (const e of hit) {
    const theirs = field.sideOf(e) === enemy;
    host.strike(e, Math.floor((f.count * spec.damage * (100 + (theirs && isMarked(field, f.side, e.id) ? MARK.morePct : 0))) / 100), f.side, spec.structureCapPct);
    if (!theirs) continue;
    hurt = true;
    if (e.typeId === 'carrier') field.tell(enemy, CHAIR_NAVY, 'carrier_hit', { ...middleTile(e), n: Math.max(0, Math.ceil((e.hp * 100) / e.maxHp)) });
    // The side learns what its strike did.
    if (e.hp > 0) noteContact(field, f.side, e, s.sides[f.side].contacts.find((c) => c.id === e.id)?.site ?? false);
    else s.sides[f.side].contacts = s.sides[f.side].contacts.filter((c) => c.id !== e.id);
  }
  const at = tileAt({ x: f.x1, y: f.y1 });
  field.tell(f.side, chairOf(field, f), 'impact', { ...at, n: f.count, id: f.kind });
  if (hurt || f.warned) field.tell(enemy, 0, 'leaked', { ...at, n: f.count, id: f.kind });
  return reach;
}
