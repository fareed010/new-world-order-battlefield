/**
 * Events on the map (MatchConfig.mapEvents; rules in src/config/mapEvents.ts): supply drops, a downed
 * satellite, an ore convoy, a corridor that pays whoever holds it. Deterministic: an own seeded PRNG, integer
 * maths, entities in id order. Without the setting nothing here exists, so other matches play as before.
 */

import type { EntityId, PlayerId, TilePos } from '@/shared/types';
import { IN_PERSON, MAP_EVENTS, MAP_EVENT_KINDS, MAP_EVENT_SITES, MAP_EVENT_TIMING, type MapEventKind } from '@/config/mapEvents';
import { SUBTILES_PER_TILE as S } from '@/config/units';
import { NEUTRAL_OWNER_ID } from './constants';
import { finalizeHash, hashInt } from './math';
import { Mulberry32 } from './prng';
import { isTerrainBuildable, isTerrainPassable, type Entity, type PlayerState, type SimState } from './types';

const HALF = S >> 1;
const SEED_MIX = 0x6d2b79f5;
/** A unit takes a crate this near to it (subtiles). */
const PICKUP = S + (S >> 2);
const UNREACHED = 0x7fffffff;

export interface SupplyCrate extends TilePos {
  /** Nation that took it, or null while it lies there. */
  takenBy: PlayerId | null;
  takenTick: number;
}

/** One event, public to every nation. Read-only for renderers. */
export interface MapEvent {
  readonly id: number;
  readonly kind: MapEventKind;
  /** Centre tile; for a convoy its leading truck. */
  x: number;
  y: number;
  readonly announcedTick: number;
  /** It is there from this tick on. */
  readonly startTick: number;
  /** Over at this tick at the latest. */
  readonly endTick: number;
  /** Tick it was decided or ran out, or -1. */
  overTick: number;
  readonly crates: SupplyCrate[];
  /** Convoy: where it comes in and leaves, and the trucks still on the road. */
  readonly route: readonly TilePos[];
  truckIds: EntityId[];
  trucksSent: number;
  /** Satellite: who is taking it over. Zone: who is paid. */
  holderId: PlayerId | null;
  /** Rivals stand in it together. */
  contested: boolean;
  /** Satellite: ticks of the takeover so far. */
  progress: number;
}

/** What just happened, for announcements (render only). */
export interface MapEventNews {
  readonly tick: number;
  readonly eventId: number;
  readonly kind: MapEventKind;
  readonly what: 'announced' | 'started' | 'taken' | 'held' | 'over';
  /** Who did it, and what it was worth (0 = nothing). */
  readonly playerId: PlayerId | null;
  readonly credits: number;
  readonly inPerson: boolean;
  readonly x: number;
  readonly y: number;
}

/** What the events need from the simulation. */
export interface MapEventHost {
  readonly state: SimState;
  isHostile(a: PlayerId, b: PlayerId): boolean;
  /** Sends a neutral truck off along `route` (its first tile is where it stands); null = no way through. */
  sendTruck(route: readonly TilePos[], hp: number): Entity | null;
  entity(id: EntityId): Entity | undefined;
  /** Takes a truck that reached its goal off the map. */
  retire(e: Entity): void;
  territoryAt(tile: number): number;
}

/** News kept for observers that look less often than every tick. */
const NEWS_KEPT = 32;

export class MapEvents {
  readonly active: MapEvent[] = [];
  readonly news: MapEventNews[] = [];
  /** Nations that see the whole map, and until when. */
  readonly intel: { playerId: PlayerId; untilTick: number }[] = [];
  private readonly rng: Mulberry32;
  private nextTick: number;
  private made = 0;
  private bag: MapEventKind[] = [];
  /** Walking distance to each tile from each start (terrain only), made with the first event. */
  private walks: Int32Array[] | null = null;

  constructor(private readonly host: MapEventHost, matchSeed: number) {
    this.rng = new Mulberry32((matchSeed ^ SEED_MIX) >>> 0);
    this.nextTick = MAP_EVENT_TIMING.firstTicks + this.pick(MAP_EVENT_TIMING.firstSpreadTicks);
  }

  update(): void {
    const { tick, phase } = this.host.state;
    for (let i = this.intel.length - 1; i >= 0; i--) if (tick >= this.intel[i].untilTick) this.intel.splice(i, 1);
    if (phase !== 'running') return;
    for (let i = this.active.length - 1; i >= 0; i--) {
      const e = this.active[i];
      if (e.overTick < 0) this.play(e, tick);
      else if (tick - e.overTick >= MAP_EVENT_TIMING.lingerTicks) this.active.splice(i, 1);
    }
    if (tick >= this.nextTick && this.active.length === 0) this.announce(this.nextKind());
  }

  hash(h: number): number {
    h = hashInt(hashInt(hashInt(hashInt(h, 0x4d45), this.rng.state), this.nextTick), this.made);
    h = hashInt(h, this.bag.length);
    for (const i of this.intel) h = hashInt(hashInt(h, this.indexOf(i.playerId)), i.untilTick);
    for (const e of this.active) {
      h = hashInt(hashInt(hashInt(hashInt(h, e.id), MAP_EVENT_KINDS.indexOf(e.kind)), e.x), e.y);
      h = hashInt(hashInt(hashInt(h, e.startTick), e.overTick), e.progress);
      h = hashInt(hashInt(hashInt(h, this.indexOf(e.holderId)), e.contested ? 1 : 0), e.trucksSent);
      for (const c of e.crates) h = hashInt(hashInt(hashInt(h, c.x), c.y), this.indexOf(c.takenBy));
      for (const id of e.truckIds) h = hashInt(h, id);
    }
    return finalizeHash(h);
  }

  /** A convoy truck was shot: its ore goes to the nation that did it. */
  truckLost(truck: Entity, byPlayer: PlayerId | null, inPerson: boolean): void {
    const e = this.active.find((o) => o.truckIds.includes(truck.id));
    if (!e) return;
    e.truckIds = e.truckIds.filter((id) => id !== truck.id);
    const p = this.host.state.players.find((o) => o.id === byPlayer);
    if (p) this.pay(e, p, MAP_EVENTS.convoy.creditsEach, inPerson, Math.floor(truck.x / S), Math.floor(truck.y / S), 'taken');
  }

  // -------------------------------------------------------------------------
  // Beginning
  // -------------------------------------------------------------------------

  private pick(n: number): number {
    return n > 0 ? this.rng.nextInt(n) : 0;
  }

  /** Crates first (they explain themselves), then every kind once per round in a drawn order. */
  private nextKind(): MapEventKind {
    if (this.bag.length === 0) {
      this.bag = [...MAP_EVENT_KINDS];
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = this.pick(i + 1);
        [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
      }
      if (this.made === 0) this.bag = [...this.bag.filter((k) => k !== 'supply'), 'supply'];
    }
    return this.bag.pop()!;
  }

  announce(kind: MapEventKind): MapEvent | null {
    const { tick } = this.host.state;
    this.nextTick = tick + MAP_EVENT_TIMING.gapTicks;
    const at = this.site();
    if (!at) return null;
    const rule = MAP_EVENTS[kind];
    const route = kind === 'convoy' ? this.route(at) : [];
    if (!route) return null;
    const e: MapEvent = {
      id: ++this.made,
      kind,
      x: route.length ? route[0].x : at.x,
      y: route.length ? route[0].y : at.y,
      announcedTick: tick,
      startTick: tick + rule.warnTicks,
      endTick: tick + rule.warnTicks + rule.lastTicks,
      overTick: -1,
      crates: kind === 'supply' ? this.scatter(at) : [],
      route,
      truckIds: [],
      trucksSent: 0,
      holderId: null,
      contested: false,
      progress: 0,
    };
    this.active.push(e);
    this.say(e, 'announced');
    return e;
  }

  /** Free ground two living rivals reach about equally soon, clear of starts, buildings and held land. */
  private site(): TilePos | null {
    const { state } = this.host;
    const W = state.width;
    this.walks ??= state.players.map((p) => this.walkFrom(p.spawn));
    const walks = this.walks.filter((_, i) => !state.players[i].defeated);
    let best: TilePos | null = null;
    let bestScore = 0;
    for (let k = 0; k < MAP_EVENT_SITES.tries; k++) {
      const x = 3 + this.pick(W - 6);
      const y = 3 + this.pick(state.height - 6);
      const i = y * W + x;
      if (!isTerrainBuildable(state.tiles[i]) || !this.clear(x, y)) continue;
      let near = UNREACHED;
      let next = UNREACHED;
      for (const w of walks) {
        if (w[i] < near) [next, near] = [near, w[i]];
        else if (w[i] < next) next = w[i];
      }
      if (near === UNREACHED || near < MAP_EVENT_SITES.spawnTiles) continue;
      const gap = next === UNREACHED ? 200 : next - near;
      const score = gap * 3 + near + (this.host.territoryAt(i) !== 0 ? 60 : 0) + this.blockedRound(x, y);
      if (!best || score < bestScore) {
        best = { x, y };
        bestScore = score;
      }
    }
    return best;
  }

  /** Tiles nobody can walk on within a corridor's reach of (x, y): open ground makes the better fight. */
  private blockedRound(x: number, y: number): number {
    const { width: W, height: H, tiles } = this.host.state;
    const r = MAP_EVENTS.zone.radiusTiles;
    let n = 0;
    for (let ty = y - r; ty <= y + r; ty++) for (let tx = x - r; tx <= x + r; tx++) if (tx < 0 || ty < 0 || tx >= W || ty >= H || !isTerrainPassable(tiles[ty * W + tx])) n++;
    return n;
  }

  private clear(x: number, y: number): boolean {
    const { state } = this.host;
    const r = MAP_EVENT_SITES.buildingTiles;
    for (let ty = Math.max(0, y - r); ty <= Math.min(state.height - 1, y + r); ty++)
      for (let tx = Math.max(0, x - r); tx <= Math.min(state.width - 1, x + r); tx++) if (state.structureGrid[ty * state.width + tx] !== 0) return false;
    return true;
  }

  /** Crate places round the site that can be reached from it within a few steps. */
  private scatter(at: TilePos): SupplyCrate[] {
    const W = this.host.state.width;
    const r = MAP_EVENTS.supply.scatterTiles;
    const near = this.walkFrom(at, r * 2);
    const out: SupplyCrate[] = [{ x: at.x, y: at.y, takenBy: null, takenTick: -1 }];
    for (let k = 0; k < 60 && out.length < MAP_EVENTS.supply.crates; k++) {
      const x = at.x - r + this.pick(2 * r + 1);
      const y = at.y - r + this.pick(2 * r + 1);
      if (x < 1 || y < 1 || x >= W - 1 || y >= this.host.state.height - 1 || near[y * W + x] === UNREACHED) continue;
      if (out.every((c) => (c.x - x) ** 2 + (c.y - y) ** 2 >= 9)) out.push({ x, y, takenBy: null, takenTick: -1 });
    }
    return out;
  }

  /** In at one side of the contested ground, through it, out at the other. */
  private route(mid: TilePos): TilePos[] | null {
    const { state } = this.host;
    const W = state.width;
    const walk = this.walkFrom(mid);
    const ends: TilePos[] = [];
    for (let k = 0; k < MAP_EVENT_SITES.tries * 2 && ends.length < 24; k++) {
      const x = 2 + this.pick(W - 4);
      const y = 2 + this.pick(state.height - 4);
      const d = walk[y * W + x];
      if (d === UNREACHED || d * 2 < MAP_EVENTS.convoy.minRouteTiles || !this.clear(x, y)) continue;
      if (state.players.some((p) => !p.defeated && Math.max(Math.abs(p.spawn.x - x), Math.abs(p.spawn.y - y)) < MAP_EVENT_SITES.spawnTiles)) continue;
      ends.push({ x, y });
    }
    // The pair that lies most nearly on opposite sides of the middle.
    let best: TilePos[] | null = null;
    let bestDot = 0;
    for (let i = 0; i < ends.length; i++) {
      for (let j = i + 1; j < ends.length; j++) {
        const dot = (ends[i].x - mid.x) * (ends[j].x - mid.x) + (ends[i].y - mid.y) * (ends[j].y - mid.y);
        if (dot < bestDot) {
          best = [ends[i], mid, ends[j]];
          bestDot = dot;
        }
      }
    }
    return best;
  }

  /** Steps over passable terrain from a tile, at most `limit` of them. */
  private walkFrom(from: TilePos, limit = UNREACHED - 1): Int32Array {
    const { width: W, height: H, tiles } = this.host.state;
    const dist = new Int32Array(W * H).fill(UNREACHED);
    const queue = new Int32Array(W * H);
    let tail = 0;
    dist[from.y * W + from.x] = 0;
    queue[tail++] = from.y * W + from.x;
    for (let head = 0; head < tail; head++) {
      const i = queue[head];
      const d = dist[i] + 1;
      if (d > limit) break;
      const x = i % W;
      const go = (j: number): void => {
        if (dist[j] !== UNREACHED || !isTerrainPassable(tiles[j])) return;
        dist[j] = d;
        queue[tail++] = j;
      };
      if (x + 1 < W) go(i + 1);
      if (x > 0) go(i - 1);
      if (i + W < W * H) go(i + W);
      if (i >= W) go(i - W);
    }
    return dist;
  }

  // -------------------------------------------------------------------------
  // Playing
  // -------------------------------------------------------------------------

  private play(e: MapEvent, tick: number): void {
    if (tick < e.startTick) return;
    if (tick === e.startTick) this.say(e, 'started');
    if (e.kind === 'supply') this.playSupply(e, tick);
    else if (e.kind === 'convoy') this.playConvoy(e, tick);
    else this.playGround(e, tick);
    if (e.overTick < 0 && tick >= e.endTick) this.finish(e, null, 0, false);
  }

  private finish(e: MapEvent, playerId: PlayerId | null, credits: number, inPerson: boolean): void {
    const { tick } = this.host.state;
    for (const id of e.truckIds) {
      const truck = this.host.entity(id);
      if (truck) this.host.retire(truck);
    }
    e.truckIds = [];
    e.overTick = tick;
    this.nextTick = tick + MAP_EVENT_TIMING.gapTicks + this.pick(MAP_EVENT_TIMING.spreadTicks);
    this.say(e, 'over', playerId, credits, inPerson);
  }

  private playSupply(e: MapEvent, tick: number): void {
    for (const c of e.crates) {
      if (c.takenBy !== null) continue;
      const cx = c.x * S + HALF;
      const cy = c.y * S + HALF;
      let best: Entity | null = null;
      let bestD = PICKUP * PICKUP + 1;
      for (const u of this.host.state.entities) {
        if (!this.onGround(u)) continue;
        const d = (u.x - cx) ** 2 + (u.y - cy) ** 2;
        if (d < bestD) [best, bestD] = [u, d];
      }
      const p = best && this.host.state.players.find((o) => o.id === best.ownerId);
      if (!p) continue;
      c.takenBy = p.id;
      c.takenTick = tick;
      this.pay(e, p, MAP_EVENTS.supply.creditsEach, best!.drive !== null, c.x, c.y, 'taken');
    }
    if (e.crates.every((c) => c.takenBy !== null)) this.finish(e, null, 0, false);
  }

  private playConvoy(e: MapEvent, tick: number): void {
    const rule = MAP_EVENTS.convoy;
    if (e.trucksSent < rule.trucks && (tick - e.startTick) % rule.spacingTicks === 0) {
      e.trucksSent++;
      const truck = this.host.sendTruck(e.route, rule.truckHp);
      if (truck) e.truckIds.push(truck.id);
    }
    const goal = e.route[e.route.length - 1];
    for (const id of [...e.truckIds]) {
      const truck = this.host.entity(id);
      if (truck && truck.hp > 0 && truck.order === 'move') continue;
      const there = truck && (Math.floor(truck.x / S) - goal.x) ** 2 + (Math.floor(truck.y / S) - goal.y) ** 2 <= 9;
      // One that got stuck on the way stays a prize until the time is up.
      if (truck && truck.hp > 0 && !there) continue;
      e.truckIds = e.truckIds.filter((o) => o !== id);
      if (truck) this.host.retire(truck);
    }
    const lead = e.truckIds.length ? this.host.entity(e.truckIds[0]) : undefined;
    if (lead) {
      e.x = Math.floor(lead.x / S);
      e.y = Math.floor(lead.y / S);
    } else if (e.trucksSent >= rule.trucks) this.finish(e, null, 0, false);
  }

  /** Satellite and corridor: whoever stands there with no rival in it. */
  private playGround(e: MapEvent, tick: number): void {
    const { players, entities } = this.host.state;
    const r = (e.kind === 'zone' ? MAP_EVENTS.zone.radiusTiles : MAP_EVENTS.satellite.radiusTiles) * S + HALF;
    const cx = e.x * S + HALF;
    const cy = e.y * S + HALF;
    const count = new Array<number>(players.length).fill(0);
    const present: PlayerState[] = [];
    let ridden = -1;
    for (const u of entities) {
      if (!this.onGround(u) || (u.x - cx) ** 2 + (u.y - cy) ** 2 > r * r) continue;
      const p = players.find((o) => o.id === u.ownerId);
      if (!p || p.defeated) continue;
      if (count[p.index]++ === 0) present.push(p);
      if (u.drive && ridden < 0) ridden = p.index;
    }
    e.contested = present.some((a) => present.some((b) => a !== b && this.host.isHostile(a.id, b.id)));
    if (e.contested) return;
    // The most units; ties go to the lowest index.
    let lead: PlayerState | null = null;
    for (const p of present) if (!lead || count[p.index] > count[lead.index] || (count[p.index] === count[lead.index] && p.index < lead.index)) lead = p;
    if (e.kind === 'zone') {
      const before = e.holderId;
      e.holderId = lead?.id ?? null;
      if (lead && before !== lead.id) this.say(e, 'held', lead.id);
      if (lead && (tick - e.startTick) % MAP_EVENTS.zone.payTicks === 0) this.pay(e, lead, MAP_EVENTS.zone.creditsEach, ridden === lead.index, e.x, e.y, null);
      return;
    }
    if (!lead) {
      e.progress = Math.max(0, e.progress - 1);
      if (e.progress === 0) e.holderId = null;
      return;
    }
    if (e.holderId !== lead.id) {
      if (e.holderId === null || this.host.isHostile(lead.id, e.holderId)) e.progress = 0;
      e.holderId = lead.id;
    }
    const inPerson = ridden === lead.index;
    e.progress += inPerson ? IN_PERSON.captureRate : 1;
    if (e.progress < MAP_EVENTS.satellite.captureTicks) return;
    this.intel.push({ playerId: lead.id, untilTick: tick + MAP_EVENTS.satellite.intelTicks });
    this.finish(e, lead.id, this.pay(e, lead, MAP_EVENTS.satellite.credits, inPerson, e.x, e.y, null), inPerson);
  }

  private onGround(u: Entity): boolean {
    return u.kind === 'unit' && u.hp > 0 && u.layer !== 'air' && !u.naval && u.transportId === null && u.ownerId !== NEUTRAL_OWNER_ID;
  }

  private pay(e: MapEvent, p: PlayerState, credits: number, inPerson: boolean, x: number, y: number, what: MapEventNews['what'] | null): number {
    const sum = inPerson ? Math.floor((credits * IN_PERSON.creditsPct) / 100) : credits;
    p.credits += sum;
    if (what) this.say(e, what, p.id, sum, inPerson, x, y);
    return sum;
  }

  private say(e: MapEvent, what: MapEventNews['what'], playerId: PlayerId | null = null, credits = 0, inPerson = false, x = e.x, y = e.y): void {
    this.news.push({ tick: this.host.state.tick, eventId: e.id, kind: e.kind, what, playerId, credits, inPerson, x, y });
    if (this.news.length > NEWS_KEPT) this.news.shift();
  }

  private indexOf(id: PlayerId | null): number {
    return id === null ? -1 : this.host.state.players.findIndex((p) => p.id === id);
  }
}
