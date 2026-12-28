/**
 * The war in the air of World Crisis: every flight the local side knows of as a formation of missiles, drones or aircraft
 * with its trail, the rounds of air defence that rise to meet it, and what happens where it strikes. All of it follows from
 * Frame.theatre; nothing here is remembered of a flight that the side has lost sight of.
 */

import { Color, DynamicDrawUsage, Euler, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3, type BufferGeometry } from 'three';
import { FLIGHT_KINDS, type FlightKind } from '@/config/theatre';
import { THEATRE_ARMS } from '@/config/theatre/arms';
import { SUBTILES_PER_TILE } from '@/engine';
import type { Frame, ModuleContext } from '../contract';
import type { CrisisFlight, Intercept } from '../crisis';
import { arcOf, arcs, flightAt, newPoint, struck } from '../flightPath';
import { drawnScale } from '../drawnScale';
import { explode } from './blasts';
import { flyer, rotor } from './flyers';
import { BORDER, WAVE } from './marks';
import { between, rand, spread } from './random';
import type { Stage } from './stage';
import { Trails } from './trails';

/** Bodies of one flight. */
export const MOST_BODIES = 24;
/** Drawn in full within this many tiles of the eye, and at most so many of a kind and together; the others from a few sides. */
const NEAR = 42;
export const MOST_NEAR = { kind: 40, all: 80 } as const;
/** Of one kind from far off: two sides of 48 flights each will not all be of one kind. */
export const MOST_FAR = 720;
export const MOST_TRAILS = 760;
/** Seconds a formation takes to slide into a new course. */
const SLIDE_S = 0.8;
/** Tiles a second of an interceptor, and the least and most seconds it is under way. */
const ROUND = { speed: 20, least: 0.4, most: 1.25 } as const;
/** Ticks before a missile leaves in which its launcher steams. */
const STEAM = 70;

interface Look {
  /** Tiles between neighbours, along and across. */
  readonly gap: readonly [number, number];
  readonly size: number;
  /** Trail: length in tiles (share of the leg for an arc), width, thickness, grey. */
  readonly trail: readonly [number, number, number, number];
  /** Light of its engine, and its size. */
  readonly fire: readonly [number, number, number, number];
}
const LOOKS: Readonly<Record<FlightKind, Look>> = {
  drone: { gap: [0.95, 0.85], size: 1, trail: [1.4, 0.022, 0.16, 0.8], fire: [0, 0, 0, 0] },
  cruise: { gap: [1.2, 0.9], size: 1, trail: [3.4, 0.035, 0.42, 0.86], fire: [5, 2.4, 0.8, 0.12] },
  ballistic: { gap: [0.4, 1.3], size: 1.15, trail: [0.5, 0.1, 0.85, 0.94], fire: [6, 3, 1, 0.24] },
  hypersonic: { gap: [1, 1], size: 1.2, trail: [0.4, 0.09, 0.6, 0.95], fire: [5.4, 4.2, 5, 0.32] },
  recon_drone: { gap: [1.6, 1.6], size: 1, trail: [1.6, 0.02, 0.12, 0.9], fire: [0, 0, 0, 0] },
  strike_jet: { gap: [1.05, 1.05], size: 1, trail: [6.5, 0.03, 0.3, 0.96], fire: [4.5, 2.4, 1.5, 0.13] },
  fighter: { gap: [1.05, 1.05], size: 0.92, trail: [6.5, 0.028, 0.3, 0.96], fire: [3.4, 2.6, 3.8, 0.12] },
  raid_helo: { gap: [1.4, 1.2], size: 1.1, trail: [0, 0, 0, 0], fire: [0, 0, 0, 0] },
};
/** Fireball of one munition where it strikes, and how far from the middle the others of its group fall. */
const STRIKES: Readonly<Partial<Record<FlightKind, readonly [size: number, wide: number]>>> = { drone: [0.72, 0.8], cruise: [1.05, 1], ballistic: [1.55, 1.3], hypersonic: [2.7, 0], strike_jet: [1.15, 1.2] };

/** A body shot down in the simulation flies on in the picture until the round reaches it. */
interface Doomed {
  slot: number;
  at: number;
}
interface Track {
  flight: CrisisFlight;
  /** Where it left, where that is known: only the own side's launches and those seen from space. */
  fromX: number;
  fromZ: number;
  known: boolean;
  readonly doomed: Doomed[];
  seenTick: number;
  /** What is left of the step to a new course. */
  slideX: number;
  slideZ: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  bank: number;
  shownAt: number;
  steamAt: number;
  ringAt: number;
}

/** Place of body `i` in its formation, in tiles behind and to the side of the middle, and above it. */
export function slotOf(kind: FlightKind, i: number, out: [number, number, number]): [number, number, number] {
  const [along, across] = LOOKS[kind].gap;
  const jitter = Math.sin(i * 12.9898) * 43758.5453;
  const [a, b] = [jitter - Math.floor(jitter) - 0.5, jitter * 7 - Math.floor(jitter * 7) - 0.5];
  if (kind === 'strike_jet' || kind === 'fighter' || kind === 'raid_helo' || kind === 'recon_drone') {
    // Fours in a wedge, the next four behind it.
    const [four, j] = [Math.floor(i / 4), i % 4];
    const [back, side] = [[0, 0], [1, 1], [1, -1], [2, -2]][j];
    out[0] = -(back * along + four * along * 3.2);
    out[1] = side * across + (four % 2 ? across * 0.6 : 0);
    out[2] = -back * 0.12 - four * 0.25;
  } else if (kind === 'ballistic' || kind === 'hypersonic') {
    const row = Math.ceil(i / 2) * (i % 2 ? 1 : -1);
    out[0] = -i * along;
    out[1] = row * across * 0.55 + a * 0.5;
    out[2] = -i * 0.35;
  } else {
    const wide = kind === 'drone' ? 4 : 3;
    out[0] = -(Math.floor(i / wide) * along + a * 0.4 + (i % 2) * along * 0.35);
    out[1] = ((i % wide) - (wide - 1) / 2) * across + b * 0.3;
    out[2] = a * 0.35;
  }
  return out;
}

export class Flights {
  readonly object = new Group();
  readonly trails = new Trails(MOST_TRAILS);
  private readonly near = {} as Record<FlightKind, InstancedMesh<BufferGeometry, MeshStandardMaterial>>;
  private readonly far = {} as Record<FlightKind, InstancedMesh<BufferGeometry, MeshStandardMaterial>>;
  private readonly blades: InstancedMesh<BufferGeometry, MeshStandardMaterial>;
  private readonly material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.3 });
  private readonly tracks = new Map<number, Track>();
  /** Tick of the last round of air defence shown. */
  private heard = -1;
  private readonly point = newPoint();
  private readonly slot: [number, number, number] = [0, 0, 0];
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly turn = new Euler(0, 0, 0, 'YZX');
  private readonly at = new Vector3();
  private readonly size = new Vector3();
  private readonly from = new Vector3();
  private readonly tint = new Color();
  private readonly paint = new Color();
  private drawnNear = 0;
  private lit = 0;
  private lastTick = -1;

  constructor(
    private readonly st: Stage,
    private readonly ctx: ModuleContext,
  ) {
    const mesh = (g: BufferGeometry, most: number) => {
      const m = new InstancedMesh(g, this.material, most);
      m.instanceMatrix.setUsage(DynamicDrawUsage);
      m.setColorAt(0, this.tint.set(0xffffff));
      m.instanceColor!.setUsage(DynamicDrawUsage);
      m.frustumCulled = false;
      m.count = 0;
      m.visible = false;
      this.object.add(m);
      return m;
    };
    for (const kind of FLIGHT_KINDS) {
      this.near[kind] = mesh(flyer(kind, true), MOST_NEAR.kind);
      this.near[kind].castShadow = true;
      this.far[kind] = mesh(flyer(kind, false), MOST_FAR);
    }
    this.blades = mesh(rotor(), MOST_NEAR.kind + 96);
    this.object.add(this.trails.mesh);
  }

  update(frame: Frame): void {
    const { theatre } = frame;
    this.object.visible = !!theatre && (theatre.flights.length > 0 || this.tracks.size > 0);
    if (!theatre) return;
    const tick = frame.state.tick - 1 + frame.alpha;
    if (frame.state.tick !== this.lastTick) {
      this.lastTick = frame.state.tick;
      for (const f of theatre.flights) this.follow(f, frame.state.tick);
      const before = this.heard;
      for (const i of theatre.intercepts) {
        if (i.tick <= before) continue;
        this.heard = Math.max(this.heard, i.tick);
        this.meet(frame, i, tick);
      }
      for (const [id, t] of this.tracks) if (t.seenTick < frame.state.tick && this.over(frame, t, tick)) this.tracks.delete(id);
    }
    for (const kind of FLIGHT_KINDS) this.near[kind].count = this.far[kind].count = 0;
    this.blades.count = this.drawnNear = this.lit = 0;
    this.trails.begin(this.ctx.env.daylight);
    for (const t of this.tracks.values()) this.fly(frame, t, tick);
    this.trails.end();
    for (const kind of FLIGHT_KINDS) {
      this.flush(this.near[kind]);
      this.flush(this.far[kind]);
    }
    this.flush(this.blades);
  }

  private flush(m: InstancedMesh): void {
    m.visible = m.count > 0;
    if (!m.visible) return;
    for (const a of [m.instanceMatrix, m.instanceColor!]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, m.count * a.itemSize);
      a.needsUpdate = true;
    }
  }

  // -------------------------------------------------------------------------
  // What happened since the last tick
  // -------------------------------------------------------------------------

  private follow(f: CrisisFlight, tick: number): void {
    let t = this.tracks.get(f.id);
    if (!t) {
      const known = f.phase === 'ready' || arcs(f.kind);
      t = { flight: f, fromX: f.x0 / SUBTILES_PER_TILE, fromZ: f.y0 / SUBTILES_PER_TILE, known, doomed: [], seenTick: tick, slideX: 0, slideZ: 0, x: NaN, y: 0, z: 0, yaw: NaN, bank: 0, shownAt: -1, steamAt: 0, ringAt: 0 };
      this.tracks.set(f.id, t);
    }
    const was = t.flight;
    t.flight = f;
    t.seenTick = tick;
    if (was.phase === 'ready' && f.phase !== 'ready') this.leaves(t);
    if (was.phase !== 'back' && f.phase === 'back') {
      if (f.kind === 'strike_jet') this.strikes(was, Math.max(1, f.count));
      t.fromX = f.x0 / SUBTILES_PER_TILE;
      t.fromZ = f.y0 / SUBTILES_PER_TILE;
    }
    if (!Number.isNaN(t.x) && (was.phase !== f.phase || was.legStart !== f.legStart)) {
      const p = flightAt(f, tick - 1, Infinity, this.point);
      t.slideX = t.x - p.x;
      t.slideZ = t.z - p.z;
      // Farther than a turn takes it: it is somewhere else, not on another course.
      if (Math.hypot(t.slideX, t.slideZ) > 14) t.slideX = t.slideZ = 0;
    }
  }

  /** A flight the side no longer hears of: it has struck, or it is lost from sight. True when nothing of it is left to draw. */
  private over(frame: Frame, t: Track, tick: number): boolean {
    const f = t.flight;
    if (t.seenTick === frame.state.tick - 1 && struck(f, frame.state.tick)) {
      const left = f.count - t.doomed.length;
      if (left > 0 || !t.doomed.length) this.strikes(f, Math.max(1, left));
      return true;
    }
    return t.doomed.length === 0 || tick > f.legEnd + 4;
  }

  private leaves(t: Track): void {
    const { st } = this;
    const [x, z] = [t.fromX, t.fromZ];
    const y = st.ground(x, z);
    const { kind, count } = t.flight;
    if (kind === 'raid_helo') return st.dust(x, z, 14, 0.7, 0.3, 1.6, 0.4);
    const big = arcs(kind);
    for (let n = 0; n < Math.min(big ? count : 5, 8); n++) {
      st.later(n * (big ? 0.16 : 0.1), () => {
        const [px, pz] = [x + spread() * 0.4, z + spread() * 0.4];
        st.glow(px, y + 0.3, pz, big ? 1.5 : 0.8, 0.3, 6, 3.2, 1.1);
        if (big) {
          st.light(px, y + 1, pz, 12, 26, 0.7, 1, 0.66, 0.34);
          st.shake(px, y, pz, 0.5);
          st.marks.add(WAVE, st.now, px, pz, 2.4, 0.7, 0.9, 0.8, 0.7, 0.6);
          st.dust(px, pz, 26, 0.9, 0.7, 3.4, 0.6);
        }
        // Exhaust thrown out round the launcher, then a column where the missile went up.
        for (let i = 0; i < st.many(big ? 22 : 7); i++) {
          const a = rand() * Math.PI * 2;
          const v = between(0.5, big ? 2.6 : 1.1);
          st.smoke(px, y + 0.12, pz, Math.cos(a) * v, between(0.05, 0.5), Math.sin(a) * v, big ? 0.28 : 0.12, between(0.5, big ? 1.5 : 0.7), between(1.6, big ? 5 : 2.4), 0.86, big ? 0.6 : 0.4, 0.5, 0.3);
        }
      });
    }
  }

  /** `n` munitions at once on the target of a flight. */
  private strikes(f: CrisisFlight, n: number): void {
    const { st } = this;
    const look = STRIKES[f.kind];
    if (!look) return;
    const [size, wide] = look;
    const [x, z] = [f.target.x + 0.5, f.target.y + 0.5];
    const shown = Math.min(n, 7);
    for (let i = 0; i < shown; i++) {
      const a = i * 2.4 + rand();
      const r = i === 0 ? 0 : wide * Math.sqrt(i / shown) * between(0.7, 1.1);
      const [px, pz] = [x + Math.cos(a) * r, z + Math.sin(a) * r];
      st.later(st.calm ? 0 : i * between(0.06, 0.13), () => {
        const y = st.ground(px, pz);
        const s = size * (i === 0 ? 1 : between(0.65, 0.9));
        explode(st, px, y + 0.25, pz, s, { debris: 9, scorch: 26, smoke: i < 3 ? 1.5 : 0.7, earth: f.kind !== 'drone' });
        if (i < 3 && !st.isWater(px, pz)) st.ignite(px, y + 0.05, pz, 0.32 * size, between(9, 16));
      });
    }
    if (f.kind !== 'hypersonic' && (f.kind !== 'ballistic' || n < 3)) return;
    st.flash(f.kind === 'hypersonic' ? 0.5 : 0.22, 0.4);
    st.marks.add(WAVE, st.now, x, z, size * 3.4, 0.9, 2.2, 1.7, 1.1, 1);
    st.shake(x, st.ground(x, z), z, 1);
  }

  // -------------------------------------------------------------------------
  // Air defence
  // -------------------------------------------------------------------------

  private meet(frame: Frame, i: Intercept, tick: number): void {
    const t = this.tracks.get(i.flightId);
    if (frame.state.tick - i.tick > 10) return;
    const { st, from } = this;
    const battery = frame.sim.getEntity(i.batteryId);
    const seen = !!battery && frame.sees(battery);
    const f = t?.flight;
    // The one it was fired at: the last of the formation goes first.
    const slot = f ? f.count + t.doomed.length - (i.hit ? 0 : 1) : 0;
    const high = f ? Math.max(0.6, flightAt(f, tick, Infinity, this.point).high) : 1.5;
    const [tx, tz] = [i.x / SUBTILES_PER_TILE, i.y / SUBTILES_PER_TILE];
    if (seen && this.ctx.modules.structures?.muzzle(i.batteryId, from)) {
      // From its own tube.
    } else if (seen) from.set(battery.x / SUBTILES_PER_TILE + battery.tileW / 2, 0, battery.y / SUBTILES_PER_TILE + battery.tileH / 2).setY(st.ground(from.x, from.z) + 0.5);
    else {
      // Its place is not known: the round comes into sight on its way up.
      const a = rand() * Math.PI * 2;
      from.set(tx + Math.cos(a) * 3, st.ground(tx, tz) + high * 0.3, tz + Math.sin(a) * 3);
    }
    const wait = rand() * 0.25;
    const [ax, ay, az] = [from.x, from.y, from.z];
    const far = Math.hypot(tx - ax, high, tz - az);
    const life = Math.min(ROUND.most, Math.max(ROUND.least, far / ROUND.speed));
    const at = st.now + wait + life;
    if (i.hit && t) t.doomed.push({ slot: Math.max(0, Math.min(MOST_BODIES - 1, slot)), at });
    const [bx, by, bz] = this.ahead(t, slot, tick + (wait + life) * 20, tx, st.ground(tx, tz) + high, tz);
    const [mx, my, mz] = i.hit ? [bx, by, bz] : [bx + spread() * 1.2, by + between(0.4, 1.3), bz + spread() * 1.2];
    const burst = () => {
      if (i.hit) {
        const big = f && arcs(f.kind) ? 0.95 : f?.kind === 'drone' ? 0.42 : 0.6;
        explode(st, mx, my, mz, big, { air: true, debris: st.calm ? 0 : 6, scorch: 0, smoke: 0.7 });
        return;
      }
      // Missed: it blows itself up beside the target.
      st.glow(mx, my, mz, 0.55, 0.14, 6, 5, 3.4);
      for (let k = 0; k < st.many(7); k++) st.smoke(mx, my, mz, spread() * 0.6, spread() * 0.5, spread() * 0.6, 0.12, between(0.25, 0.5), between(0.7, 1.6), 0.3, 0.55, 0.3);
    };
    if (st.calm) return st.later(0, burst);
    const guns = battery?.typeId === 'sam_point' && far < 7 && !THEATRE_ARMS[frame.sim.findPlayer(battery.ownerId)?.countryId ?? '']?.structures.sam_point.gunless;
    st.later(wait, () => {
      st.glow(ax, ay, az, guns ? 0.4 : 1.1, 0.12, 9, 5.4, 2);
      if (guns) {
        for (let k = 0; k < 5; k++) st.tracer(ax, ay, az, mx + spread() * 0.3, my + spread() * 0.3, mz + spread() * 0.3, far / life, 0.4, 0.02, 7, 3.6, 1.2, k * 0.05);
        st.later(life, burst);
        return;
      }
      for (let k = 0; k < st.many(10); k++) st.smoke(ax, ay - 0.1, az, spread() * 1.2, between(-0.1, 0.5), spread() * 1.2, 0.12, between(0.35, 0.8), between(0.9, 2.2), 0.85, 0.5, 0.4);
      const b = st.bodies.launch('missile', st.now, life, far > 9 ? 1.9 : 1.4, ax, ay, az, mx, my, mz);
      b.lead.set(ax + (mx - ax) * 0.12, ay + Math.max(1.2, (my - ay) * 0.55), az + (mz - az) * 0.12);
      b.bends = true;
      b.trail = 'rocket';
      b.onEnd = burst;
    });
  }

  /** Where body `slot` of a flight will be at `tick`. */
  private ahead(t: Track | undefined, slot: number, tick: number, x: number, y: number, z: number): [number, number, number] {
    if (!t || t.flight.phase === 'ready') return [x, y, z];
    const f = t.flight;
    if (arcs(f.kind)) {
      const k = Math.min(1, (tick - f.legStart) / Math.max(1, f.legEnd - f.legStart));
      this.onArc(t, slot, k, this.at);
      return [this.at.x, this.at.y, this.at.z];
    }
    flightAt(f, tick, Infinity, this.point);
    const p = flightAt(f, tick, this.flown(t), this.point);
    const [along, across, up] = slotOf(f.kind, slot, this.slot);
    const [c, s] = [Math.cos(p.yaw), Math.sin(p.yaw)];
    const [px, pz] = [p.x + along * c - across * s, p.z + along * s + across * c];
    return [px, this.st.ground(px, pz) + p.high + up, pz];
  }

  // -------------------------------------------------------------------------
  // The formation
  // -------------------------------------------------------------------------

  /** Tiles flown since the launcher, where that is known. */
  private flown(t: Track): number {
    return t.known ? Math.hypot(this.point.x - t.fromX, this.point.z - t.fromZ) : Infinity;
  }

  private readonly a = new Vector3();
  private readonly b = new Vector3();
  /** The leg of one missile of a salvo, into `a` and `b`: they leave close together and come down spread out. */
  private legOf(t: Track, slot: number): number {
    const f = t.flight;
    const { st, a, b } = this;
    const [x0, z0, x1, z1] = [f.x0 / SUBTILES_PER_TILE, f.y0 / SUBTILES_PER_TILE, f.x1 / SUBTILES_PER_TILE, f.y1 / SUBTILES_PER_TILE];
    const far = Math.hypot(x1 - x0, z1 - z0) || 1;
    const [c, s] = [(x1 - x0) / far, (z1 - z0) / far];
    const [along, across] = slotOf(f.kind, slot, this.slot);
    a.set(x0 - across * 0.25 * s, 0, z0 + across * 0.25 * c);
    b.set(x1 + along * 0.4 * c - across * 0.7 * s, 0, z1 + along * 0.4 * s + across * 0.7 * c);
    a.y = st.ground(x0, z0) + 0.35;
    b.y = st.ground(x1, z1) + 0.2;
    return arcOf(f.kind, far) * (1 + (slot % 3) * 0.05 - (slot % 2) * 0.04);
  }
  private onArc(t: Track, slot: number, k: number, out: Vector3): number {
    const arc = this.legOf(t, slot);
    out.lerpVectors(this.a, this.b, k);
    out.y += arc * 4 * k * (1 - k);
    return arc;
  }

  private fly(frame: Frame, t: Track, tick: number): void {
    const f = t.flight;
    const { st } = this;
    if (f.phase === 'ready') return this.steam(frame, t, tick);
    let n = 0;
    for (const d of t.doomed) if (d.at > st.now) t.doomed[n++] = d;
    t.doomed.length = n;
    const alive = t.seenTick >= frame.state.tick ? f.count : 0;
    const bodies = Math.min(MOST_BODIES, alive);
    const look = LOOKS[f.kind];
    const player = frame.state.players[f.side];
    this.paint.set(player ? frame.colorOf(player.id) : '#ffffff');
    this.tint.setRGB(1, 1, 1).lerp(this.paint, 0.24).multiplyScalar(1.15);
    if (arcs(f.kind)) {
      this.warn(frame, t);
      const k = Math.min(1, (tick - f.legStart) / Math.max(1, f.legEnd - f.legStart));
      for (let i = 0; i < bodies; i++) this.missile(frame, t, i, k, look);
      for (const d of t.doomed) if (d.slot >= bodies) this.missile(frame, t, d.slot, k, look);
      return;
    }
    flightAt(f, tick, Infinity, this.point);
    const p = flightAt(f, tick, this.flown(t), this.point);
    const ease = Math.exp(-frame.dt / (SLIDE_S / 3));
    t.slideX *= ease;
    t.slideZ *= ease;
    const [x, z] = [p.x + t.slideX, p.z + t.slideZ];
    // Over hills they rise and sink softly.
    const floor = Math.max(st.ground(x, z), st.ground(x + Math.cos(p.yaw) * 1.5, z + Math.sin(p.yaw) * 1.5));
    const y = Number.isNaN(t.x) ? floor + p.high : t.y + (floor + p.high - t.y) * (1 - Math.exp(-frame.dt * 7));
    const climb = Number.isNaN(t.x) || frame.dt <= 0 ? 0 : Math.atan2(y - t.y, Math.max(0.02, Math.hypot(x - t.x, z - t.z)));
    let turn = Number.isNaN(t.yaw) ? 0 : p.yaw - t.yaw;
    turn -= Math.PI * 2 * Math.round(turn / (Math.PI * 2));
    const swing = turn * (1 - Math.exp(-frame.dt * (f.phase === 'loiter' ? 12 : 3)));
    t.yaw = Number.isNaN(t.yaw) ? p.yaw : t.yaw + swing;
    const lean = f.kind === 'drone' || f.kind === 'cruise' ? 0.4 : 0.95;
    const bank = f.phase === 'loiter' ? lean * 0.7 : Math.max(-lean, Math.min(lean, turn * 1.4));
    t.bank += (bank - t.bank) * (1 - Math.exp(-frame.dt * 4));
    t.x = x;
    t.y = y;
    t.z = z;
    for (let i = 0; i < bodies; i++) this.flier(frame, t, i, climb, look);
    for (const d of t.doomed) if (d.slot >= bodies) this.flier(frame, t, d.slot, climb, look);
  }

  private steam(frame: Frame, t: Track, tick: number): void {
    const { flight: f } = t;
    const { st } = this;
    const left = f.legStart - tick;
    if (!arcs(f.kind) || left > STEAM || st.now < t.steamAt) return;
    t.steamAt = st.now + 0.07;
    const y = st.ground(t.fromX, t.fromZ);
    if (!st.inView(t.fromX, y, t.fromZ, 4)) return;
    const k = 1 - Math.max(0, left) / STEAM;
    st.smoke(t.fromX + spread() * 0.25, y + between(0.1, 0.5), t.fromZ + spread() * 0.25, spread() * 0.4 + 0.2, between(0, 0.25), spread() * 0.4, 0.1, between(0.3, 0.7), between(0.9, 2), 0.92, 0.16 + 0.3 * k, 0, 0.2);
  }

  /** What comes down on the own side is marked on the ground for as long as it falls. */
  private warn(frame: Frame, t: Track): void {
    const { st } = this;
    const f = t.flight;
    if (st.now < t.ringAt || !frame.theatre) return;
    t.ringAt = st.now + 0.6;
    const own = f.side === frame.theatre.side;
    st.marks.add(BORDER, st.now, f.target.x + 0.5, f.target.y + 0.5, f.kind === 'hypersonic' ? 2.6 : 1.8, 1.2, own ? 0.5 : 3, own ? 1.2 : 0.35, own ? 1.6 : 0.2, own ? 0.35 : 0.9);
  }

  private missile(frame: Frame, t: Track, i: number, lead: number, look: Look): void {
    const { at } = this;
    const f = t.flight;
    // A salvo leaves one after the other and arrives together.
    const k = Math.min(1, Math.max(0, lead - i * 0.008 * (1 - lead)));
    if (k <= 0 || k >= 1) return;
    const arc = this.onArc(t, i, k, at);
    const [x, y, z] = [at.x, at.y, at.z];
    const { a, b } = this;
    const flat = Math.hypot(b.x - a.x, b.z - a.z);
    const slope = Math.atan2(b.y - a.y + arc * 4 * (1 - 2 * k), flat);
    // Off its launcher it stands upright, then it leans into its arc.
    const upright = Math.max(0, 1 - (k * flat) / 2.5);
    this.turn.set(0, -Math.atan2(b.z - a.z, b.x - a.x), slope + (Math.PI / 2 - slope) * upright * upright);
    const burning = k < 0.36;
    const falling = Math.max(0, (k - 0.72) / 0.28);
    const [r, g, bl, big] = look.fire;
    const glow = burning ? 1 : falling * 0.8;
    const [length, width, thick, grey] = look.trail;
    const tail = Math.max(0, k - length);
    // After burn-out only the smoke of the climb still hangs there, thinning.
    const head = burning || f.kind === 'hypersonic' ? k : 0.36 + (k - 0.36) * 0.02;
    this.trails.add(a.x, a.y, a.z, b.x, b.y, b.z, arc, tail, head, width * (1 + k), thick * (burning ? 1 : Math.max(0, 1 - (k - 0.36) * 2.6)), grey, burning ? r : 0, g, bl, burning ? 0.05 : 0);
    if (!burning) this.trails.add(a.x, a.y, a.z, b.x, b.y, b.z, arc, Math.max(0.36, k - 0.05 - falling * 0.07), k, width * (0.45 + falling * 0.5), 0.3 + falling * 0.3, grey, r * falling, g * falling * 0.7, bl * falling * 0.5, 0.45 * falling);
    const spot = this.put(frame, f.kind, x, y, z, look.size);
    if (glow > 0.05 && spot < 90) {
      const [c, s] = [Math.cos(this.turn.y), -Math.sin(this.turn.y)];
      const back = burning ? -0.55 : 0.5;
      const lie = Math.cos(this.turn.z) * back;
      this.shine(x + c * lie, y + Math.sin(this.turn.z) * back, z + s * lie, big * (burning ? 2.4 : 1.5 + falling), r * glow, g * glow, bl * glow);
    }
  }

  private flier(frame: Frame, t: Track, i: number, climb: number, look: Look): void {
    const { st } = this;
    const { kind, phase } = t.flight;
    const [along, across, up] = slotOf(kind, i, this.slot);
    const flown = t.known ? Math.min(1, Math.hypot(t.x - t.fromX, t.z - t.fromZ) / 4) : 1;
    // They file out of their launcher and spread into formation.
    const open = 0.25 + 0.75 * flown;
    const [c, s] = [Math.cos(t.yaw), Math.sin(t.yaw)];
    const bob = this.st.calm ? 0 : Math.sin(st.now * 1.7 + i * 2.1) * 0.05;
    const x = t.x + along * c - across * open * s;
    const z = t.z + along * s + across * open * c;
    const y = Math.max(st.ground(x, z) + 0.12, t.y + up * open + bob);
    const nose = Math.max(-1.1, Math.min(1.1, kind === 'raid_helo' ? -0.12 : climb));
    this.turn.set(-t.bank, -t.yaw, nose);
    const distance = this.put(frame, kind, x, y, z, look.size);
    const [length, width, thick, grey] = look.trail;
    const run = Math.min(length, t.known ? Math.max(0, Math.hypot(t.x - t.fromX, t.z - t.fromZ) + along) : length) * (phase === 'loiter' ? 0.3 : 1);
    const [r, g, b, big] = look.fire;
    if (run > 0.1) {
      const [dx, dy, dz] = [c * Math.cos(nose), Math.sin(nose), s * Math.cos(nose)];
      this.trails.add(x - dx * run, Math.max(st.ground(x - dx * run, z - dz * run) + 0.1, y - dy * run), z - dz * run, x - dx * 0.25, y - dy * 0.25, z - dz * 0.25, 0, 0, 1, width, thick, grey, r, g, b, big > 0 ? 0.07 : 0);
    }
    if (big > 0 && distance < 60) this.shine(x - c * 0.42, y, z - s * 0.42, big, r, g, b);
  }

  /** The light of an engine, for the nearest few dozen. */
  private shine(x: number, y: number, z: number, size: number, r: number, g: number, b: number): void {
    if (this.lit >= 40 || !this.st.inView(x, y, z, 1)) return;
    this.lit++;
    this.st.glow(x, y, z, size, 0.05, r, g, b);
  }

  /** One body with the pose in `turn`. Returns its distance from the eye. */
  private put(frame: Frame, kind: FlightKind, x: number, y: number, z: number, size: number): number {
    const { at, m, q } = this;
    at.set(x, y, z);
    const eye = frame.camera.position;
    const distance = at.distanceTo(eye);
    const full = distance < NEAR && this.drawnNear < MOST_NEAR.all && this.near[kind].count < MOST_NEAR.kind;
    const mesh = full ? this.near[kind] : this.far[kind];
    if (mesh.count >= mesh.instanceMatrix.count) return distance;
    if (full) this.drawnNear++;
    this.size.setScalar(size * drawnScale(false, Math.max(0, distance - 4)) * (1 + Math.max(0, Math.min(1.2, (distance - 40) / 70))));
    m.compose(at, q.setFromEuler(this.turn), this.size);
    mesh.setMatrixAt(mesh.count, m);
    mesh.setColorAt(mesh.count++, this.tint);
    if (kind === 'raid_helo' && this.blades.count < this.blades.instanceMatrix.count) {
      this.turn.y += this.st.calm ? 0.4 : this.st.now * 31;
      m.compose(at, q.setFromEuler(this.turn), this.size);
      this.blades.setMatrixAt(this.blades.count, m);
      this.blades.setColorAt(this.blades.count++, this.tint);
    }
    return distance;
  }

  dispose(): void {
    for (const kind of FLIGHT_KINDS)
      for (const mesh of [this.near[kind], this.far[kind]]) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
    this.blades.geometry.dispose();
    this.blades.dispose();
    this.material.dispose();
    this.trails.dispose();
    this.tracks.clear();
  }
}
