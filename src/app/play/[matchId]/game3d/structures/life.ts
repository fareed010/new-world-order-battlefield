/**
 * Everyday life in a yard: the crew and forklifts on their rounds, builders on a site, ore on its way from a
 * harvester into the smelter, a helicopter being fitted out, and the banks and ramps that join a yard to its ground.
 */

import { Matrix4, Quaternion, Vector3 } from 'three';
import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import type { EntityId } from '@/shared/types';
import type { Frame, ModuleContext, Quality } from '../contract';
import { Batch, type Look, type ModelSpec } from './batch';
import { turn, type Gate } from './exits';
import type { Kit } from './kit';
import { ORE_BELT } from './modelsBase';
import { FORK, LOADER, STRIDE, airframe, bank, bankCorner, forklift, load, loader, lump, ramp, worker } from './modelsLife';
import { RAMPS, ROUTES, Track, deckOf, type Route } from './routes';

const MODELS = { worker, forklift, load, lump, loader, airframe, bank, bankCorner, ramp } as const satisfies Record<string, (k: Kit) => void>;
type Prop = keyof typeof MODELS;
const PROPS = Object.keys(MODELS) as Prop[];
export const LIFE_MODELS: readonly ModelSpec[] = PROPS.map((p) => ({ w: 1, d: 1, build: MODELS[p] }));
/** Too small or too many to be worth a shadow. */
const SHADOWLESS: ReadonlySet<Prop> = new Set<Prop>(['lump', 'bank', 'bankCorner', 'ramp']);

/** Tiles from the camera within which a yard is lived in. */
const LIFE_RANGE: Readonly<Record<Quality, number>> = { low: 16, medium: 34, high: 52 };
const WALK = 0.34;
const DRIVE = 0.62;
/** Under fire everyone makes for the door this much faster, and nobody comes out for a while. */
const HURRY = 2.3;
const ALARM_S = 8;
/** Beyond this damage nobody works there. */
const ABANDONED = 0.6;
const STOP_S = { worker: 3.5, forklift: 1.6 } as const;
/** Ore keeps coming up the belt this long after a harvester has tipped, in seconds. */
const TIP_S = 6;
/** The loader is wheeled out when a harvester is this near, in tiles. */
const EXPECTED = 3;
const LUMPS = { belt: 15, loader: 7 } as const;

/** A bank's shoulder and slope (run over fall), its least fall worth covering, and its widest reach. */
const BANK = { shoulder: 0.17, run: 0.6, least: 0.1, reach: 0.46 } as const;
const RAMP = { run: 3, least: 0.025, reach: 0.62 } as const;

interface Mate {
  route: Route;
  track: Track;
  stopAt: number;
  s: number;
  /** Seconds left indoors or at the stop. */
  wait: number;
  stopped: boolean;
  yaw: number;
  stride: number;
  /** Forks up (1) or down (0). */
  fork: number;
  carrying: boolean;
  /** A load stands at the stop. */
  parked: boolean;
}

interface Loading {
  x: number;
  z: number;
  yaw: number;
  /** 0 = put away, 1 = in place. */
  out: number;
  /** Seconds of ore left to come. */
  ore: number;
}

export interface Yard extends Gate {
  readonly look: Look;
}

interface Living {
  mates: Mate[];
  alarm: number;
  loading: Loading | null;
  /** Fill of the main belt, bottom to top, as a wave that moves up. */
  flow: number;
  tipping: number;
  banks: { prop: 'bank' | 'bankCorner' | 'ramp'; at: Matrix4 }[];
  /** Ground and height the banks were laid for. */
  laidAt: number;
  laidFrame: number;
}

const fract = (v: number) => v - Math.floor(v);

export class Life {
  private readonly batches = {} as Record<Prop, Batch>;
  private readonly yards = new Map<EntityId, Living>();
  private readonly look: Look = { r: 1, g: 1, b: 1, line: 1000, damage: 0, light: 0, dim: 0, yaw: 0, pitch: 0, recoil: 0, door: 0, clock: 0, wind: 0, seed: 0, scar: 0, style: 0 };
  private readonly m = new Matrix4();
  private readonly at = new Vector3();
  private readonly turned = new Quaternion();
  private readonly size = new Vector3();
  private readonly up = new Vector3(0, 1, 0);
  private frameNo = 0;
  /** Off when the machine cannot keep up. */
  crowded = true;

  constructor(
    private readonly ctx: ModuleContext,
    batches: readonly Batch[],
  ) {
    PROPS.forEach((p, i) => {
      this.batches[p] = batches[i];
      if (SHADOWLESS.has(p)) batches[i].shadowless();
    });
  }

  begin(): void {
    this.frameNo++;
  }

  forget(id: EntityId): void {
    this.yards.delete(id);
  }

  private living(b: Yard): Living {
    let l = this.yards.get(b.id);
    if (!l) {
      const seed = b.look.seed;
      l = {
        mates: (ROUTES[b.type] ?? []).map((route, i): Mate => {
          const track = new Track(route.path);
          // Found in the middle of their work, not all at the door.
          const share = fract(seed * 7.3 + i * 0.41);
          return { route, track, stopAt: track.distanceTo(route.stop), s: share * track.length, wait: 0, stopped: false, yaw: route.who === 'worker' ? track.yaw(share * track.length) : track.forkYaw(share * track.length, track.distanceTo(route.stop)), stride: 0, fork: 0, carrying: false, parked: false };
        }),
        alarm: 0,
        loading: null,
        flow: seed,
        tipping: 0,
        banks: [],
        laidAt: NaN,
        laidFrame: -1000,
      };
      this.yards.set(b.id, l);
      for (const m of l.mates) m.carrying = m.s < m.stopAt;
    }
    return l;
  }

  /** Ground, banks and ramps: drawn for every yard in view, remembered ones too. */
  earthworks(b: Yard, frame: Frame): void {
    if (b.type === 'naval_yard') return;
    const l = this.living(b);
    if (l.laidAt !== b.y || this.frameNo - l.laidFrame > 90) this.lay(b, l, frame);
    const { look } = this;
    this.paint(b);
    look.light = 0;
    look.dim = b.look.dim;
    for (const e of l.banks) this.batches[e.prop].add(e.at, look, false);
  }

  private paint(b: Yard): void {
    const { look } = this;
    look.r = b.look.r;
    look.g = b.look.g;
    look.b = b.look.b;
    look.seed = b.look.seed;
    look.style = b.look.style;
    look.light = b.look.light;
    look.dim = look.damage = look.door = look.recoil = look.clock = 0;
  }

  private lay(b: Yard, l: Living, frame: Frame): void {
    l.laidAt = b.y;
    l.laidFrame = this.frameNo;
    l.banks.length = 0;
    const { terrain } = this.ctx;
    const { structureGrid, width, height } = frame.state;
    const built = (x: number, z: number) => {
      const [i, j] = [Math.floor(x), Math.floor(z)];
      return i < 0 || j < 0 || i >= width || j >= height || structureGrid[j * width + i] !== 0;
    };
    const top = b.y + deckOf(b.type) - 0.012;
    const inset = 0.03;
    const put = (prop: 'bank' | 'bankCorner' | 'ramp', x: number, z: number, yaw: number, sx: number, sy: number, sz: number, y = top) => {
      const at = new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromAxisAngle(this.up, -yaw), new Vector3(sx, sy, sz));
      l.banks.push({ prop, at });
    };
    // Fall from the deck to the lowest soil a little way out.
    const fall = (x: number, z: number, ox: number, oz: number, reach: number) => {
      let low = Infinity;
      for (const t of [-0.42, 0, 0.42]) low = Math.min(low, terrain.heightAt(x + ox * reach - oz * t, z + oz * reach + ox * t));
      return top - low;
    };
    const reachOf = (f: number) => Math.min(BANK.reach, BANK.shoulder + f * BANK.run);
    // Sides facing +Z, -X, -Z, +X; each remembers the bank at its two ends for the corners.
    const ends: number[][] = [];
    for (let side = 0; side < 4; side++) {
      const yaw = (side * Math.PI) / 2;
      const [ox, oz] = [Math.round(-Math.sin(yaw)), Math.round(Math.cos(yaw))];
      const [rx, rz] = [Math.round(Math.cos(yaw)), Math.round(Math.sin(yaw))];
      const n = side % 2 ? b.d : b.w;
      const out = (side % 2 ? b.w : b.d) / 2 - inset;
      const falls: number[] = [];
      for (let i = 0; i < n; i++) {
        const along = i + 0.5 - n / 2;
        const [x, z] = [b.x + rx * along + ox * out, b.z + rz * along + oz * out];
        const f = built(x + ox * 0.5, z + oz * 0.5) ? 0 : fall(x, z, ox, oz, 0.42);
        falls.push(f > BANK.least ? f : 0);
        if (f > BANK.least) put('bank', x, z, yaw, 1, f + 0.06, reachOf(f));
      }
      ends.push([falls[0], falls[n - 1]]);
    }
    for (let side = 0; side < 4; side++) {
      // The right end of a side meets the left end of the one before it, going round.
      const [a, c] = [ends[side][1], ends[(side + 3) % 4][0]];
      if (!a || !c) continue;
      const yaw = (side * Math.PI) / 2;
      const [w, d] = side % 2 ? [b.d, b.w] : [b.w, b.d];
      const [lx, lz] = [w / 2 - inset, d / 2 - inset];
      put('bankCorner', b.x + lx * Math.cos(yaw) - lz * Math.sin(yaw), b.z + lx * Math.sin(yaw) + lz * Math.cos(yaw), yaw, reachOf(c), Math.max(a, c) + 0.06, reachOf(a));
    }
    for (const [x, w] of RAMPS[b.type] ?? []) {
      const [px, pz] = [b.x + x, b.z + b.d / 2 - inset];
      if (built(px, pz + 0.5)) continue;
      const f = fall(px, pz, 0, 1, 0.5);
      if (f > RAMP.least && f < 0.6) put('ramp', px, pz, 0, w, f + 0.02, Math.min(RAMP.reach, Math.max(0.24, f * RAMP.run)), top + 0.012);
    }
  }

  /** Everything that moves about a finished yard. `working`: it is making something. */
  update(b: Yard, e: Entity, frame: Frame, working: boolean): void {
    const l = this.living(b);
    const { dt } = frame;
    if (b.type === 'refinery') this.expect(b, l, frame);
    const hit = frame.fx.hits.has(b.id);
    l.alarm = hit ? ALARM_S : Math.max(0, l.alarm - dt);
    const near = this.near(b, frame);
    if (!near) return;
    this.paint(b);
    if (b.type === 'refinery') this.ore(b, l, frame);
    if (b.type === 'airfield' && working) this.fitting(b, e);
    if (!this.crowded || frame.reducedMotion) return;
    for (const m of l.mates) {
      this.walk(m, l, b, dt);
      this.show(m, b);
    }
  }

  private near(b: Yard, frame: Frame): boolean {
    return this.at.set(b.x, b.y, b.z).distanceTo(frame.camera.position) < LIFE_RANGE[frame.quality];
  }

  private walk(m: Mate, l: Living, b: Yard, dt: number): void {
    const kind = m.route.who;
    const alarmed = l.alarm > 0;
    const lift = m.stopped || !m.carrying ? 0 : 1;
    m.fork += Math.max(-dt * 1.4, Math.min(dt * 1.4, lift * 0.3 - m.fork));
    if (m.wait > 0) {
      m.wait -= alarmed && m.stopped ? dt * 20 : dt;
      if (m.stopped && m.wait <= 0) {
        m.stopped = false;
        if (kind === 'forklift') {
          // Set the load down, or fetch the one left last time.
          m.parked = m.carrying;
          m.carrying = !m.carrying;
          m.s += 0.001;
        }
      }
      // Come to rest with both feet together.
      const rest = Math.round(m.stride / Math.PI) * Math.PI;
      m.stride += (rest - m.stride) * Math.min(1, dt * 10);
      return;
    }
    const indoors = m.s <= 0;
    if (indoors && (alarmed || b.look.damage > ABANDONED)) return;
    const speed = (kind === 'worker' ? WALK : DRIVE) * (alarmed ? HURRY : 1);
    const before = m.s;
    // Forklifts slow down round the bends.
    const inside = (s: number) => Math.max(0.03, Math.min(s, m.track.length - 0.03));
    const goal = kind === 'worker' ? m.track.yaw(inside(m.s)) : m.track.forkYaw(inside(m.s), m.stopAt);
    const bend = kind === 'forklift' ? 1 - 0.6 * Math.min(1, Math.abs(turn(0, goal - m.yaw, 9)) * 1.5) : 1;
    m.s += speed * bend * dt;
    const homeward = before >= m.stopAt ? 1 : -1;
    m.stride += kind === 'worker' ? (speed * dt * Math.PI * 2) / STRIDE : homeward * speed * bend * dt;
    m.yaw = turn(m.yaw, goal, dt * (kind === 'worker' ? 8 : 4.5));
    if (before < m.stopAt && m.s >= m.stopAt) {
      m.s = m.stopAt;
      m.stopped = true;
      m.wait = STOP_S[kind] * (0.7 + 0.6 * fract(m.stride * 3.1));
      if (alarmed) m.wait = 0.05;
    } else if (m.s >= m.track.length) {
      m.s = 0;
      m.wait = 1.5 + 4 * fract(m.stride * 1.7 + b.look.seed);
      m.yaw = m.track.yaw(0.03);
      // Out with a load if the place is free, else out to fetch it.
      if (kind === 'forklift') m.carrying = !m.parked;
    }
  }

  private show(m: Mate, b: Yard): void {
    const { look } = this;
    const deck = b.y + deckOf(b.type);
    const kind = m.route.who;
    if (m.parked) {
      const yaw = m.track.forkYaw(m.stopAt, m.stopAt);
      this.place('load', b.x + m.track.x(m.stopAt) + Math.cos(yaw) * FORK.reach, deck, b.z + m.track.z(m.stopAt) + Math.sin(yaw) * FORK.reach, yaw, 1);
    }
    if (m.s <= 0) return;
    const [x, z] = [b.x + m.track.x(m.s), b.z + m.track.z(m.s)];
    look.clock = m.stride;
    look.door = m.fork;
    this.place(kind, x, deck, z, m.yaw, kind === 'worker' ? 1.05 : 1);
    look.door = look.clock = 0;
    if (kind === 'forklift' && m.carrying) this.place('load', x + Math.cos(m.yaw) * FORK.reach, deck + FORK.low + m.fork * FORK.lift, z + Math.sin(m.yaw) * FORK.reach, m.yaw, 1);
  }

  private place(prop: Prop, x: number, y: number, z: number, yaw: number, scale: number): void {
    this.turned.setFromAxisAngle(this.up, -yaw);
    this.batches[prop].add(this.m.compose(this.at.set(x, y, z), this.turned, this.size.setScalar(scale)), this.look, false);
  }

  // -------------------------------------------------------------------------
  // Ore
  // -------------------------------------------------------------------------

  /** Watch for harvesters on their way to this refinery, and wheel the loader to where they will stand. */
  private expect(b: Yard, l: Living, frame: Frame): void {
    const { dt } = frame;
    let coming: Entity | null = null;
    for (const u of frame.units) {
      if (u.cargoCapacity === 0 || u.targetId !== b.id) continue;
      if (u.harvestState === 'unloading') {
        coming = u;
        l.tipping = TIP_S;
        break;
      }
      if (u.harvestState !== 'to_refinery') continue;
      const [x, z] = [u.x / SUBTILES_PER_TILE, u.y / SUBTILES_PER_TILE];
      if (Math.max(Math.abs(x - b.x) - b.w / 2, Math.abs(z - b.z) - b.d / 2) < EXPECTED) coming ??= u;
    }
    l.tipping = Math.max(0, l.tipping - dt);
    if (coming && (!l.loading || l.loading.out < 0.05)) {
      const end = coming.harvestState === 'unloading' || !coming.path.length ? null : coming.path[coming.path.length - 1];
      const { width } = frame.state;
      const [tx, tz] = end === null ? [Math.floor(coming.x / SUBTILES_PER_TILE) + 0.5, Math.floor(coming.y / SUBTILES_PER_TILE) + 0.5] : [(end % width) + 0.5, Math.floor(end / width) + 0.5];
      const [ex, ez] = [Math.max(b.x - b.w / 2, Math.min(b.x + b.w / 2, tx)), Math.max(b.z - b.d / 2, Math.min(b.z + b.d / 2, tz))];
      // At a corner it stands across the longer front.
      const [nx, nz] = Math.abs(tz - ez) >= Math.abs(tx - ex) ? [0, Math.sign(ez - tz)] : [Math.sign(ex - tx), 0];
      const clampIn = (v: number, mid: number, size: number) => Math.max(mid - size / 2 + 0.2, Math.min(mid + size / 2 - 0.2, v));
      l.loading = { x: nx ? ex : clampIn(ex, b.x, b.w), z: nz ? ez : clampIn(ez, b.z, b.d), yaw: Math.atan2(nz, nx), out: 0, ore: 0 };
    }
    if (!l.loading) return;
    const wanted = coming !== null || l.tipping > 1;
    l.loading.out = Math.max(0, Math.min(1, l.loading.out + (wanted ? dt * 1.6 : -dt * 0.8)));
    l.loading.ore = l.tipping;
    if (l.loading.out === 0 && !wanted) l.loading = null;
  }

  private ore(b: Yard, l: Living, frame: Frame): void {
    const run = b.look.light > 0.1 ? 1 : 0;
    // A thin stream from the stock in the hopper, a full belt after a delivery.
    const full = l.tipping > 0 ? 1 : 0.45;
    if (!frame.reducedMotion) l.flow += frame.dt * run * 0.3;
    const deck = b.y;
    const lumps = (n: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, speed: number, share: number, wide: number) => {
      for (let i = 0; i < n; i++) {
        const phase = l.flow * speed + i / n;
        const id = Math.floor(phase) * n - i;
        const h = fract(Math.sin(id * 12.9898 + b.look.seed * 78.2) * 43758.5453);
        if (h > share) continue;
        const f = fract(phase);
        const side = (fract(h * 17.3) - 0.5) * wide;
        const len = Math.hypot(x1 - x0, z1 - z0) || 1;
        this.place('lump', x0 + (x1 - x0) * f - ((z1 - z0) / len) * side, y0 + (y1 - y0) * f, z0 + (z1 - z0) * f + ((x1 - x0) / len) * side, h * 40, 0.75 + fract(h * 91) * 0.7);
      }
    };
    const { from, to } = ORE_BELT;
    lumps(LUMPS.belt, b.x + from[0], deck + from[1] + 0.008, b.z + from[2], b.x + to[0], deck + to[1] + 0.008, b.z + to[2], 1, full, 0.06);
    const p = l.loading;
    if (!p) return;
    const soil = this.ctx.terrain.heightAt(p.x - Math.cos(p.yaw) * 0.15, p.z - Math.sin(p.yaw) * 0.15);
    const y = Math.max(soil, b.y - 0.3);
    const ease = p.out * p.out * (3 - 2 * p.out);
    // It rolls out from under the yard's edge.
    const [bx, bz] = [p.x + Math.cos(p.yaw) * (1 - ease) * 0.25, p.z + Math.sin(p.yaw) * (1 - ease) * 0.25];
    this.place('loader', bx, y - (1 - ease) * 0.42, bz, p.yaw, 1);
    if (p.ore <= 0 || p.out < 0.9) return;
    const at = (d: number, h: number): readonly [number, number, number] => [bx + Math.cos(p.yaw) * d, y + h, bz + Math.sin(p.yaw) * d];
    const [a, c, pit] = [at(LOADER.from[0], LOADER.from[1] + 0.03), at(LOADER.to[0], LOADER.to[1] + 0.03), at(LOADER.pit[0], LOADER.pit[1] - 0.03)];
    lumps(LUMPS.loader, ...a, ...c, 1.9, 1, 0.05);
    // The pile in the pit goes down as the belt carries it off.
    const pile = p.ore / TIP_S;
    for (let i = 0; i < 9; i++) {
      const [s, r] = [i * 2.4, 0.02 + 0.045 * Math.sqrt(i / 9)];
      this.place('lump', pit[0] + Math.cos(s) * r, pit[1] + pile * (0.09 - r * 0.7), pit[2] + Math.sin(s) * r, s, 1.3);
    }
  }

  /** The helicopter that will lift off from this pad when it is done. */
  private fitting(b: Yard, e: Entity): void {
    if (e.productionProgress < 1) return;
    this.place('airframe', b.x + 0.16, b.y + deckOf(b.type) + 0.012, b.z + 0.4, Math.PI / 4, 1.15);
  }

  /** Builders round a site that is going up. */
  site(b: Yard, frame: Frame, seconds: number): void {
    if (!this.crowded || frame.reducedMotion || !this.near(b, frame)) return;
    this.paint(b);
    const { structureGrid, width, height } = frame.state;
    const { terrain } = this.ctx;
    for (let i = 0; i < 4; i++) {
      const side = i % 2;
      const half = (side ? b.d : b.w) / 2;
      const out = (side ? b.w : b.d) / 2 + 0.13 + (i >> 1) * 0.09;
      // To and fro along the two near fronts, with a pause at each end.
      const beat = (seconds * WALK * 0.9) / (half * 2) + i * 0.37 + b.look.seed * 5;
      const f = fract(beat / 2) * 2;
      const back = f > 1;
      const g = Math.min(1, Math.max(0, ((back ? f - 1 : f) - 0.12) / 0.76));
      const along = (back ? 1 - g : g) * 2 * (half - 0.08) - (half - 0.08);
      const [x, z] = side ? [b.x + out, b.z + along] : [b.x + along, b.z + out];
      const [tx, tz] = [Math.floor(x), Math.floor(z)];
      if (tx < 0 || tz < 0 || tx >= width || tz >= height || structureGrid[tz * width + tx] !== 0) continue;
      const moving = g > 0 && g < 1;
      const yaw = moving ? (side ? Math.PI / 2 : 0) + (back ? Math.PI : 0) : side ? Math.PI : -Math.PI / 2;
      this.look.clock = moving ? (along * Math.PI * 2) / STRIDE : 0;
      this.place('worker', x, terrain.heightAt(x, z), z, yaw, 1.05);
    }
    this.look.clock = 0;
  }
}
