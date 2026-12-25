/**
 * Field Orders' one-tap ATTACK on its way: the army goes from line to line across its road, tanks in front and artillery
 * behind, on as soon as most of its strength stands there, and from the last one, out of the enemy's reach, it goes in. The
 * slowest leave first, so that the quick ones do not wait alone in front. Struck on the way, those who are there fight and the
 * rest come up to them: to fall back under fire cost more than it saved. Everything goes out as ordinary MOVE orders. Pure TypeScript: the controller and the headless checks run the same march.
 */

import { isTilePassable, SUBTILES_PER_TILE as S, type Entity, type LocalCommand, type Simulation } from '@/engine';
import { arcs } from '@/config/driving';
import type { EntityId, PlayerId, TilePos } from '@/shared/types';
import { goInBands } from './armyMarch';

/** The front row stands this many tiles short of the target: out of reach of turrets and artillery. */
export const LINE_TILES = 20;
/**
 * A longer way goes line by line, each this many tiles on: with one line near the enemy, the soldiers and guns that leave first
 * met his army on the road alone. Of 118 first attacks by Field orders 67% lost two thirds or more so, line by line 39%.
 */
const LEG_TILES = 20;
/** Units go to places in groups of this many, a group every GROUP_ROOM tiles along the line and from row to row. */
const GROUP = 4;
const GROUP_ROOM = 3;
/** Groups side by side: a small army stands in one row, a large one gets as broad as this. */
const ABREAST = 7;
/** Within so many tiles of its place a unit has arrived. */
const ARRIVED = 4.5;
/** It goes in once this share of its strength is in place. */
export const READY_SHARE = 0.8;
/** A road is reckoned this much longer than the straight line, and this long (seconds) is added before the wait ends anyway. */
const ROAD = 1.35;
const PATIENCE_S = 20;
/** Until its orders have reached a unit it still reads as idle. */
const SETTLE_S = 2;
/** A blow counts for this long (seconds). */
const QUIET_S = 4;
/** Longest that the quick ones are held back on the last stretch (seconds). */
const GO_IN_HOLD_S = 14;

export interface AssaultHost {
  readonly sim: Simulation;
  readonly nationId: PlayerId;
  /** Queue one order; false = it may not be sent now. */
  order(cmd: LocalCommand): boolean;
  /** What a unit counts for (unitStrength). */
  strength(e: Entity): number;
}

/** It goes in, with `together` of its `of` units in place; `struck`: on the way there it was fired on. */
export interface AssaultNews {
  together: number;
  of: number;
  struck: boolean;
}

/** What the player reads when it goes in. */
export function assaultText({ together, of, struck }: AssaultNews): string {
  const how = of === 1 ? '1 unit attacking' : together >= of ? `${of} units attacking together` : `${together} of ${of} units attacking, the rest close behind`;
  return `${struck ? 'Line formed under fire' : 'Line formed'}: ${how}`;
}

interface Group {
  ids: EntityId[];
  at: TilePos;
  leaves: number;
  sent: boolean;
}

const far = (e: Entity, p: { x: number; y: number }) => Math.hypot(e.x / S - p.x - 0.5, e.y / S - p.y - 0.5);
const middleOf = (es: readonly Entity[]) => ({ x: es.reduce((n, e) => n + e.x, 0) / es.length / S - 0.5, y: es.reduce((n, e) => n + e.y, 0) / es.length / S - 0.5 });

export class Assault {
  /** 'forming' = on the way to the line or waiting in it; 'in' = the last stretch, still sending groups; null = all are sent. */
  phase: 'forming' | 'in' | null = null;
  /** Middle of the line it forms. */
  line: TilePos | null = null;
  private ids: EntityId[];
  /** Trained since the army left (join). */
  private late: EntityId[] = [];
  private groups: Group[] = [];
  private startTick = 0;
  private until = 0;
  private struck = false;
  /** The line it forms is the one it goes in from. */
  private last = true;
  /** Where the line stands, which way is back from it, how far its ends are from the middle, and how many groups have joined there. */
  private shape: { front: { x: number; y: number }; ux: number; uy: number; half: number; start: TilePos; joined: number } | null = null;
  /** How far from the target (tiles) it formed the line before. */
  private lastLen = Infinity;

  constructor(private readonly host: AssaultHost, ids: readonly EntityId[], readonly target: TilePos) {
    this.ids = [...ids];
  }

  get gathering(): boolean {
    return this.phase === 'forming';
  }

  /** It forms a line, but not yet the one before the enemy. */
  get onTheWay(): boolean {
    return this.gathering && !this.last;
  }

  /** How many stand in the line it forms. */
  get inLine(): number {
    return this.gathering ? this.living().filter((e) => this.inPlace(e)).length : 0;
  }

  /** Somebody on the way there or in the line was hit a moment ago. */
  get underFire(): boolean {
    return this.gathering && this.hitLately(this.living()).length > 0;
  }

  /** Sends the army on its way. False = no order went out. */
  begin(): boolean {
    const army = this.living();
    if (!army.length) return false;
    this.form(army);
    if (!this.groups.length) this.goIn(army);
    return this.release();
  }

  /**
   * Units trained since the army left come up to the line it forms and go in with it. Nobody waits for them. Returns those
   * who are on their way.
   */
  join(units: readonly Entity[]): Entity[] {
    const come = this.gathering ? units.filter((e) => !this.ids.includes(e.id) && !this.late.includes(e.id)) : [];
    if (!come.length || !this.callUp(come)) return [];
    this.late.push(...come.map((e) => e.id));
    return come;
  }

  /** To both ends of the line, in groups with places of their own, tanks farther in front. */
  private callUp(units: readonly Entity[]): boolean {
    const { shape } = this;
    if (!shape) return false;
    const { front, ux, uy, half, start } = shape;
    const come = [...units].sort((a, b) => this.rank(a) - this.rank(b) || a.id - b.id);
    let any = false;
    for (let i = 0; i < come.length; i += GROUP, shape.joined++) {
      const side = (half + GROUP_ROOM * (1 + (shape.joined >> 1) % 2)) * (shape.joined % 2 ? -1 : 1);
      const back = GROUP_ROOM * (shape.joined >> 2);
      const at = this.openNear({ x: Math.round(front.x + ux * back - uy * side), y: Math.round(front.y + uy * back + ux * side) }, start, false) ?? this.groups.at(-1)?.at;
      if (at && this.host.order({ type: 'MOVE', unitIds: come.slice(i, i + GROUP).map((e) => e.id), target: at, attackMove: true })) any = true;
    }
    return any;
  }

  /** The player gave these units orders of their own. */
  drop(ids: ReadonlySet<EntityId>): void {
    this.late = this.late.filter((id) => !ids.has(id));
    this.ids = this.ids.filter((id) => !ids.has(id));
    for (const g of this.groups) g.ids = g.ids.filter((id) => !ids.has(id));
    this.groups = this.groups.filter((g) => g.ids.length);
    if (!this.ids.length) this.phase = null;
  }

  /** After every tick. */
  step(): AssaultNews | null {
    if (!this.phase) return null;
    const { sim } = this.host;
    const army = this.living();
    if (!army.length) {
      this.phase = null;
      return null;
    }
    const struck = this.hitLately(army);
    if (this.phase === 'in') {
      if (struck.length) for (const g of this.groups) g.leaves = 0;
      this.release();
      if (this.groups.every((g) => g.sent)) this.phase = null;
      return null;
    }
    // Shot at, nobody waits for his turn to leave.
    if (struck.length) for (const g of this.groups) g.leaves = 0;
    this.release();
    this.struck ||= struck.length > 0;
    if (sim.tick - this.startTick < this.ticks(SETTLE_S)) return null;
    const placed = army.filter((e) => this.inPlace(e));
    const ready = this.weight(placed) >= this.weight(army) * READY_SHARE;
    const stuck = army.every((e) => e.order === 'idle') && this.groups.every((g) => g.sent);
    if (!ready && !stuck && sim.tick < this.until) return null;
    if (!this.last) {
      this.form(army);
      if (this.groups.length) {
        this.release();
        this.callUp(this.living(this.late));
        return null;
      }
    }
    this.ids.push(...this.late);
    this.late = [];
    const all = this.living();
    this.goIn(all);
    this.release();
    return { together: placed.length, of: all.length, struck: this.struck };
  }

  private hitLately(army: readonly Entity[]): Entity[] {
    const { tick } = this.host.sim;
    return army.filter((e) => e.lastHitTick > this.startTick && tick - e.lastHitTick < this.ticks(QUIET_S));
  }

  private ticks(seconds: number): number {
    return seconds * this.host.sim.config.tickRateHz;
  }

  private living(ids: readonly EntityId[] = this.ids): Entity[] {
    const { sim, nationId } = this.host;
    return ids.map((id) => sim.getEntity(id)).filter((e): e is Entity => !!e && e.hp > 0 && e.ownerId === nationId && e.transportId === null);
  }

  private weight(es: readonly Entity[]): number {
    return es.reduce((n, e) => n + (this.host.strength(e) * e.hp) / e.maxHp, 0);
  }

  private speed(e: Entity): number {
    return this.host.sim.getUnitDef(e)?.speed ?? 0;
  }

  private inPlace(e: Entity): boolean {
    const g = this.groups.find((o) => o.ids.includes(e.id));
    // Whoever fights beside his place is there.
    return !!g && g.sent && far(e, g.at) <= (e.order === 'attack' ? ARRIVED * 2 : ARRIVED);
  }

  /** Tanks, then the rest, then whatever shoots in an arc; ships and aircraft keep to themselves. */
  private rank(e: Entity): number {
    const def = this.host.sim.getUnitDef(e);
    if (def?.weapon && arcs(def.weapon)) return 3;
    return def?.armorClass === 'heavy' ? 0 : def?.category === 'infantry' ? 2 : 1;
  }

  /** Every group's place in the next line on the way to the target, across that way; none if the army is as near already. */
  private form(army: readonly Entity[]): void {
    const { sim } = this.host;
    const ground = army.filter((e) => e.layer !== 'air' && !e.naval);
    this.groups = [];
    this.shape = null;
    this.startTick = sim.tick;
    if (ground.length < 2) return;
    const from = middleOf(ground);
    const [dx, dy] = [from.x - this.target.x, from.y - this.target.y];
    const len = Math.hypot(dx, dy);
    if (len < LINE_TILES + ARRIVED * 1.5) return;
    // Where water or rock bends the road a line may bring them no nearer: then the rest of the way is one march, as the path goes.
    this.last = len < LINE_TILES + LEG_TILES * 1.5 || len > this.lastLen - LEG_TILES / 2;
    this.lastLen = len;
    const back = this.last ? LINE_TILES : len - LEG_TILES;
    this.layOut(army, { x: this.target.x + (dx * back) / len, y: this.target.y + (dy * back) / len }, dx / len, dy / len);
  }

  /** The groups' places round `front`, with (ux, uy) pointing back the way the army comes from. */
  private layOut(army: readonly Entity[], front: { x: number; y: number }, ux: number, uy: number): void {
    const { sim } = this.host;
    const lead = army.find((e) => e.layer !== 'air' && !e.naval);
    if (!lead) return;
    const start = { x: Math.floor(lead.x / S), y: Math.floor(lead.y / S) };
    const across = (e: Entity) => -(e.x / S - front.x) * uy + (e.y / S - front.y) * ux;
    const groups: Group[] = [];
    let row = 0;
    let broadest = 1;
    const kinds = new Map<string, Entity[]>();
    // Of one rank and one speed, so that a group stays together.
    for (const e of army) {
      const own = e.layer === 'air' ? 'air' : e.naval ? 'sea' : `${this.rank(e)}`;
      kinds.set(own, [...(kinds.get(own) ?? []), e]);
    }
    for (const kind of [...kinds.keys()].sort()) {
      const units = kinds.get(kind)!;
      const lone = kind === 'air' || kind === 'sea';
      const size = lone ? units.length : GROUP;
      const many = Math.ceil(units.length / size);
      for (let done = 0; done < many; row++) {
        const n = Math.min(ABREAST, many - done);
        broadest = Math.max(broadest, n);
        // Whoever stands farther to one side takes that side: nobody crosses the others' way.
        const next = units.slice(done * size, (done + n) * size).sort((a, b) => across(a) - across(b) || a.id - b.id);
        for (let k = 0; k < n; k++) {
          const side = (k - (n - 1) / 2) * GROUP_ROOM;
          const at = this.openNear({ x: Math.round(front.x + ux * row * GROUP_ROOM - uy * side), y: Math.round(front.y + uy * row * GROUP_ROOM + ux * side) }, start, lone);
          const ids = next.slice(k * size, (k + 1) * size).map((e) => e.id);
          if (at && ids.length) groups.push({ ids, at, leaves: 0, sent: false });
        }
        done += n;
      }
    }
    this.groups = groups;
    this.shape = { front, ux, uy, half: ((broadest - 1) / 2) * GROUP_ROOM, start, joined: 0 };
    this.line = { x: Math.round(front.x), y: Math.round(front.y) };
    // Everybody arrives together: each leaves as much later as it is quicker.
    const road = (g: Group) => {
      const units = g.ids.map((id) => sim.getEntity(id)!);
      return Math.max(...units.map((e) => (far(e, g.at) * ROAD * S) / Math.max(1, this.speed(e))));
    };
    const longest = Math.max(0, ...groups.map(road));
    for (const g of groups) g.leaves = sim.tick + Math.round(longest - road(g));
    this.until = sim.tick + Math.round(longest * ROAD) + this.ticks(PATIENCE_S);
    this.phase = 'forming';
  }

  private openNear(at: TilePos, start: TilePos, any: boolean): TilePos | null {
    const { sim } = this.host;
    const { width, height } = sim.state;
    for (let r = 0; r <= 6; r++)
      for (let y = at.y - r; y <= at.y + r; y++)
        for (let x = at.x - r; x <= at.x + r; x++) {
          if (Math.max(Math.abs(x - at.x), Math.abs(y - at.y)) !== r || x < 0 || y < 0 || x >= width || y >= height) continue;
          if (any || (isTilePassable(sim.state, x, y) && sim.sameGroundRegion(start, { x, y }))) return { x, y };
        }
    return null;
  }

  /** The last stretch, all to one place: the quick ones a little later. */
  private goIn(army: readonly Entity[]): void {
    const { sim } = this.host;
    const from = middleOf(army);
    const bands = goInBands(army.map((e) => ({ id: e.id, speed: this.speed(e) })), Math.hypot(from.x - this.target.x, from.y - this.target.y) * S);
    this.groups = bands.map((b) => ({ ids: b.ids, at: this.target, leaves: sim.tick + Math.min(b.delayTicks, this.ticks(GO_IN_HOLD_S)), sent: false }));
    this.startTick = sim.tick;
    this.phase = 'in';
  }

  /** Orders for the groups whose time has come. */
  private release(): boolean {
    const { sim } = this.host;
    let any = false;
    for (const g of this.groups) {
      if (g.sent || g.leaves > sim.tick) continue;
      const ids = g.ids.filter((id) => (sim.getEntity(id)?.hp ?? 0) > 0);
      g.sent = !ids.length || this.host.order({ type: 'MOVE', unitIds: ids, target: g.at, attackMove: true });
      any ||= g.sent && ids.length > 0;
    }
    return any;
  }
}
