/**
 * The end of a building. Shot down: it buckles, its sections break off one after another from where it was hit
 * worst, and what is left is low wreckage on the old floor, which units flatten as they drive over it.
 * Sold: it is taken apart behind scaffolding, top first.
 */

import { Matrix4, Quaternion, Vector3 } from 'three';
import { SUBTILES_PER_TILE } from '@/engine';
import type { Frame, ModuleContext } from '../contract';
import type { Batch, Look, Shape } from './batch';
import type { Gate } from './exits';
import { chance, type Piece, type Scars, type Wound } from './damage';
import type { Eye, House } from './house';
import type { Smoke } from './smoke';

/** Seconds from the first crack to the first section going, then until the last one goes, and one section's fall. */
const BUCKLE_S = 0.7;
const SPREAD_S = 1.6;
const FALL_S = 1.0;
const COLLAPSE_S = BUCKLE_S + SPREAD_S + FALL_S;
const DISMANTLE_S = 2;
/** The wreckage lies this long, then sinks away. */
const RUBBLE_S = 75;
const SINK_S = 6;
/** Fires in the wreckage die down over this long. */
const BURN_S = 32;
/** How long after a building vanishes its destruction may still be reported. */
const DEATH_WAIT_MS = 400;
/** A superweapon's missiles are seen to land this long after the simulation has counted them. */
const STRIKE_LAG_S = 0.9;
/** Old floors are drawn this near the camera, and for this many ruins. */
const FLOOR_RANGE = 45;
const FLOORS = 10;
/** Top of the old floor: the slab and the first course of its walls. */
const FLOOR_LINE = 0.062;
/** Height of the wreckage while it piles up and once it has settled or been driven flat, as shares of the model. */
const PILED = 1.9;
export const SETTLED = 0.8;
const FLATTENED = 0.3;
const GRAVITY = 4.2;
const CHUNKS = 26;
const TICK_LINE = 1000;

export interface Fallen extends Gate {
  readonly look: Look;
  readonly wounds: readonly Wound[];
}

interface Section {
  piece: Piece;
  /** When it goes, in seconds after the first crack. */
  start: number;
  cx: number;
  cz: number;
  /** Way it leans as it goes. */
  ax: number;
  az: number;
  lean: number;
}

interface Ruin<B> {
  building: B;
  bornMs: number;
  destroyed: boolean;
  /** Seconds it still stands, waiting for what killed it to be seen to land. */
  lag: number;
  sections: Section[];
  /** Per tile: how flat the wreckage has been driven, 0..1. */
  crushed: Float32Array;
  /** Fall of the floor to the ground around it. */
  settle: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => v * v * (3 - 2 * v);

export interface RuinParts {
  readonly house: (type: Gate['type']) => House;
  readonly wreckage: Shape;
  readonly eye: Eye;
  /** Whether a building of this height and what lies round it may be in the picture. */
  readonly inView: (b: Fallen, height: number) => boolean;
  readonly chunk: Batch;
  readonly smoke: Smoke;
  readonly scars: Scars;
  /** Scaffolding round a building that far built. */
  readonly scaffold: (b: Fallen, progress: number) => void;
  /** Banks and ramps round the yard: they stay with its floor, until `done`. */
  readonly earthworks: (b: Fallen, frame: Frame) => void;
  readonly done: (b: Fallen) => void;
}

export class Ruins {
  private readonly all: Ruin<Fallen>[] = [];
  private readonly m = new Matrix4();
  private readonly shift = new Matrix4();
  private readonly at = new Vector3();
  private readonly size = new Vector3();
  private readonly one = new Vector3(1, 1, 1);
  private readonly axis = new Vector3();
  private readonly up = new Vector3(0, 1, 0);
  private readonly turn = new Quaternion();
  private readonly look: Look = { r: 1, g: 1, b: 1, line: TICK_LINE, damage: 0, light: 0, dim: 0, yaw: 0, pitch: 0, recoil: 0, door: 0, clock: 0, wind: 0, seed: 0, scar: 0, style: 0 };

  constructor(
    private readonly ctx: ModuleContext,
    private readonly parts: RuinParts,
  ) {}

  add(b: Fallen, frame: Frame): void {
    this.all.push({ building: b, bornMs: frame.nowMs, destroyed: false, lag: this.lagOf(b, frame), sections: this.breakUp(b), crushed: new Float32Array(b.w * b.d), settle: this.settleOf(b) });
  }

  private lagOf(b: Fallen, frame: Frame): number {
    for (const s of frame.fx.strikes) {
      if (frame.nowMs - s.bornMs < 1000 && Math.hypot(s.x + 0.5 - b.x, s.y + 0.5 - b.z) < s.radiusTiles + Math.max(b.w, b.d) / 2) return STRIKE_LAG_S;
    }
    return 0;
  }

  /** New work clears the site. */
  clear(b: Gate): void {
    for (let i = this.all.length - 1; i >= 0; i--) {
      const r = this.all[i].building;
      if (Math.abs(r.x - b.x) < (r.w + b.w) / 2 && Math.abs(r.z - b.z) < (r.d + b.d) / 2) this.remove(i);
    }
  }

  private remove(i: number): void {
    this.parts.done(this.all[i].building);
    this.all.splice(i, 1);
  }

  dispose(): void {
    this.all.length = 0;
  }

  /** How far the floor stands above the lowest ground under it: it settles, so nobody wades through it. */
  private settleOf(b: Fallen): number {
    const { terrain } = this.ctx;
    let low = Infinity;
    for (let i = 0; i <= b.w * 2; i++) for (let j = 0; j <= b.d * 2; j++) low = Math.min(low, terrain.heightAt(b.x + i / 2 - b.w / 2, b.z + j / 2 - b.d / 2));
    return Math.max(0, b.y - low - 0.015);
  }

  /** Cut the building into sections that go one after another, starting at its worst hole. */
  private breakUp(b: Fallen): Section[] {
    const { seed } = b.look;
    const cutsOf = (size: number, most: number, k: number) => {
      const n = Math.min(most, Math.max(1, size));
      return Array.from({ length: n + 1 }, (_, i) => (i === 0 ? -99 : i === n ? 99 : (i / n - 0.5) * size + (chance(seed, i, k) - 0.5) * 0.3));
    };
    const xs = cutsOf(b.w, 3, 41);
    const zs = cutsOf(b.d, 2, 43);
    const worst = b.wounds.reduce<Wound | null>((m, w) => (!m || w.r > m.r ? w : m), null);
    const [ox, oz] = worst ? [worst.x, worst.z] : [(chance(seed, 0, 47) - 0.5) * b.w, (chance(seed, 0, 48) - 0.5) * b.d];
    const sections: Section[] = [];
    let far = 0.01;
    const middle = (cuts: number[], i: number, size: number) => (Math.max(cuts[i], -size / 2) + Math.min(cuts[i + 1], size / 2)) / 2;
    for (let i = 0; i + 1 < xs.length; i++) {
      for (let j = 0; j + 1 < zs.length; j++) {
        const [cx, cz] = [middle(xs, i, b.w), middle(zs, j, b.d)];
        // Falls towards the gap its neighbours have left, more or less.
        const angle = Math.atan2(oz - cz, ox - cx) + (chance(seed, i * 3 + j, 53) - 0.5) * 1.6;
        const start = Math.hypot(cx - ox, cz - oz);
        far = Math.max(far, start);
        sections.push({ piece: { x0: xs[i], x1: xs[i + 1], z0: zs[j], z1: zs[j + 1], y0: 0.05, y1: 99 }, start, cx, cz, ax: Math.sin(angle), az: -Math.cos(angle), lean: 0.35 + chance(seed, i * 3 + j, 59) * 0.4 });
      }
    }
    for (const s of sections) s.start = BUCKLE_S + (s.start / far) * SPREAD_S;
    return sections;
  }

  private wasDestroyed(r: Ruin<Fallen>, frame: Frame): boolean {
    const b = r.building;
    for (const d of frame.fx.deaths) {
      if (d.size !== 'large' || d.bornMs < r.bornMs - DEATH_WAIT_MS) continue;
      if (Math.abs(d.x / SUBTILES_PER_TILE - b.x) <= b.w / 2 && Math.abs(d.y / SUBTILES_PER_TILE - b.z) <= b.d / 2) return true;
    }
    return false;
  }

  update(frame: Frame, seconds: number): void {
    let floors = 0;
    for (let i = this.all.length - 1; i >= 0; i--) {
      const r = this.all[i];
      const { building: b } = r;
      const age = (frame.nowMs - r.bornMs) / 1000;
      if (!r.destroyed && age * 1000 <= DEATH_WAIT_MS) r.destroyed = this.wasDestroyed(r, frame);
      if (age > (r.destroyed ? r.lag + COLLAPSE_S + RUBBLE_S + SINK_S : DISMANTLE_S)) {
        this.remove(i);
        continue;
      }
      if (!frame.seesPoint(b.x, b.z)) continue;
      if (!r.destroyed) {
        this.dismantle(b, age, frame, seconds);
        continue;
      }
      this.crush(r, frame);
      const since = age - r.lag;
      this.fumes(r, since, frame.reducedMotion ? b.look.seed * 10 : seconds);
      if (!this.parts.inView(b, this.parts.house(b.type).height(b.look.style))) continue;
      if (since < COLLAPSE_S) this.fall(r, since, frame);
      this.debris(r, since);
      this.heap(r, since);
      if (floors < FLOORS && b.type !== 'naval_yard' && this.at.set(b.x, b.y, b.z).distanceTo(frame.camera.position) < FLOOR_RANGE) {
        floors++;
        this.floor(r, since);
        if (since < COLLAPSE_S + RUBBLE_S) this.parts.earthworks(b, frame);
      }
    }
  }

  /** Sold: it comes down the way it went up. */
  private dismantle(b: Fallen, age: number, frame: Frame, seconds: number): void {
    const house = this.parts.house(b.type);
    const left = 1 - age / DISMANTLE_S;
    b.look.line = 0.03 + house.height(b.look.style) * smooth(left);
    b.look.light = 0;
    b.look.scar = 0;
    house.add(this.m.makeTranslation(b.x, b.y, b.z), b.look, false);
    this.parts.scaffold(b, Math.min(0.97, left));
    const { windX, windZ } = this.ctx.env;
    const time = frame.reducedMotion ? b.look.seed * 10 : seconds;
    this.parts.smoke.column(b.x, b.y, b.z, Math.min(b.w, b.d) * 0.4, time, 0.35 * Math.min(1, age * 3) * left, 0.5, 0.2, 1.8, windX, windZ, b.look.seed);
  }

  /** The sections, each standing, going or gone. */
  private fall(r: Ruin<Fallen>, age: number, frame: Frame): void {
    const b = r.building;
    const house = this.parts.house(b.type);
    const { look } = b;
    const height = house.height(look.style);
    look.damage = Math.max(look.damage, 0.8 + 0.2 * clamp01(age / BUCKLE_S));
    look.light = 0;
    look.line = TICK_LINE;
    const swell = 1 + 0.35 * clamp01(age / BUCKLE_S);
    for (const s of r.sections) {
      const t = age - s.start;
      const f = Math.max(0, t);
      const drop = 0.5 * GRAVITY * f * f;
      if (drop > height + 0.4) continue;
      // Groans and leans before it goes.
      const strain = smooth(clamp01((t + 0.4) / 0.4));
      const angle = s.lean * (strain * 0.09 + Math.min(1, drop / height));
      const shake = frame.reducedMotion || t > 0 ? 0 : 0.012 * clamp01(age / BUCKLE_S);
      const slide = Math.min(0.3, drop * 0.35);
      this.turn.setFromAxisAngle(this.axis.set(s.ax, 0, s.az), angle);
      this.at.set(b.x + s.cx + Math.sin(age * 61 + s.cx) * shake - s.az * slide, b.y - drop, b.z + s.cz + Math.cos(age * 53 + s.cz) * shake + s.ax * slide);
      this.m.compose(this.at, this.turn, this.one).multiply(this.shift.makeTranslation(-s.cx, 0, -s.cz));
      s.piece.y1 = height * (1.1 - 0.5 * clamp01(drop / height));
      look.scar = this.parts.scars.row(b.wounds, s.piece, 1, swell + drop * 0.9);
      house.add(this.m, look, t < 0);
    }
  }

  /** Chunks thrown out as the sections go; where they come to rest follows from their number alone. */
  private debris(r: Ruin<Fallen>, age: number): void {
    const b = r.building;
    const { seed } = b.look;
    const { terrain } = this.ctx;
    const sink = clamp01((age - COLLAPSE_S - RUBBLE_S) / SINK_S);
    this.paint(b);
    this.look.damage = 0.7;
    const top = this.parts.house(b.type).height(b.look.style);
    for (let i = 0; i < CHUNKS; i++) {
      const s = r.sections[i % r.sections.length];
      const t = age - s.start - chance(seed, i, 61) * 0.35;
      if (t < 0) continue;
      const angle = chance(seed, i, 62) * Math.PI * 2;
      const speed = 0.25 + chance(seed, i, 63) * 0.75;
      const [x0, z0] = [b.x + s.cx + (chance(seed, i, 64) - 0.5) * 0.8, b.z + s.cz + (chance(seed, i, 65) - 0.5) * 0.8];
      const y0 = b.y + top * (0.25 + 0.6 * chance(seed, i, 66));
      const rise = 0.4 + chance(seed, i, 67) * 1.3;
      // Time in the air down to the ground where it lands.
      const guess = (rise + Math.sqrt(rise * rise + 2 * GRAVITY * (y0 - b.y))) / GRAVITY;
      const ground = terrain.heightAt(x0 + Math.cos(angle) * speed * guess, z0 + Math.sin(angle) * speed * guess);
      const land = (rise + Math.sqrt(Math.max(0, rise * rise + 2 * GRAVITY * (y0 - ground)))) / GRAVITY;
      const f = Math.min(t, land);
      const long = 0.07 + chance(seed, i, 68) ** 2 * 0.16;
      this.at.set(x0 + Math.cos(angle) * speed * f, y0 + rise * f - 0.5 * GRAVITY * f * f + long * 0.08 - sink * 0.2, z0 + Math.sin(angle) * speed * f);
      // Tumbles in the air, lies flat on the ground.
      const spin = (land - f) * (5 + 7 * chance(seed, i, 69));
      this.turn.setFromAxisAngle(this.axis.set(Math.cos(angle * 3), 0, Math.sin(angle * 3)), spin);
      this.turn.multiply(this.spare.setFromAxisAngle(this.up, angle * 5));
      this.look.seed = chance(seed, i, 70);
      this.parts.chunk.add(this.m.compose(this.at, this.turn, this.size.set(long, long * 0.8, long)), this.look, false);
    }
  }
  private readonly spare = new Quaternion();

  private heap(r: Ruin<Fallen>, age: number): void {
    const b = r.building;
    const { terrain } = this.ctx;
    const wet = b.type === 'naval_yard';
    const rise = smooth(clamp01((age - BUCKLE_S - 0.3) / (SPREAD_S + 0.5)));
    if (rise <= 0) return;
    const settle = smooth(clamp01((age - COLLAPSE_S * 0.8) / 2.2));
    const sink = clamp01((age - COLLAPSE_S - (wet ? 4 : RUBBLE_S)) / SINK_S);
    if (sink >= 1) return;
    this.paint(b);
    this.look.damage = 0.8;
    for (let i = 0; i < b.w; i++) {
      for (let j = 0; j < b.d; j++) {
        const [x, z] = [b.x + i + 0.5 - b.w / 2, b.z + j + 0.5 - b.d / 2];
        const n = j * b.w + i;
        const seed = chance(b.look.seed, n, 71);
        const middle = 1 - Math.hypot(x - b.x, z - b.z) / (Math.hypot(b.w, b.d) / 2);
        const piled = PILED * (0.6 + middle);
        const rest = SETTLED * (0.7 + 0.3 * seed);
        const height = rise * (piled + (rest - piled) * settle);
        this.look.seed = seed;
        this.turn.setFromAxisAngle(this.up, Math.floor(seed * 4) * (Math.PI / 2));
        const floor = b.y - r.settle * settle + FLOOR_LINE - 0.03;
        const ground = wet ? terrain.waterLevel - 0.06 : Math.max(terrain.heightAt(x, z), floor);
        this.at.set(x, ground - sink * 0.2, z);
        this.size.set(1, Math.max(0.05, height * (1 - r.crushed[n]) + Math.min(height, FLATTENED) * r.crushed[n]), 1);
        this.parts.wreckage.add(this.m.compose(this.at, this.turn, this.size), this.look, this.parts.eye.level(this.m));
      }
    }
  }

  /** Whatever drives over the wreckage presses it down for good. */
  private crush(r: Ruin<Fallen>, frame: Frame): void {
    const b = r.building;
    const [x0, z0] = [b.x - b.w / 2, b.z - b.d / 2];
    for (const u of frame.units) {
      if (u.layer !== 'ground') continue;
      const [i, j] = [Math.floor(u.x / SUBTILES_PER_TILE - x0), Math.floor(u.y / SUBTILES_PER_TILE - z0)];
      if (i < 0 || j < 0 || i >= b.w || j >= b.d) continue;
      const n = j * b.w + i;
      r.crushed[n] = Math.min(1, r.crushed[n] + frame.dt * 3);
    }
  }

  /** The old floor plan, scorched, under and between the wreckage. */
  private floor(r: Ruin<Fallen>, age: number): void {
    const b = r.building;
    const { look } = b;
    const settle = smooth(clamp01((age - COLLAPSE_S * 0.8) / 2.2));
    const sink = clamp01((age - COLLAPSE_S - RUBBLE_S) / SINK_S);
    look.line = FLOOR_LINE;
    look.scar = 0;
    look.light = 0;
    look.damage = 1;
    this.parts.house(b.type).floor(this.m.makeTranslation(b.x, b.y - r.settle * settle - sink * 0.2, b.z), look);
  }

  private fumes(r: Ruin<Fallen>, age: number, time: number): void {
    const b = r.building;
    const { smoke } = this.parts;
    const { windX, windZ } = this.ctx.env;
    const { seed } = b.look;
    const width = Math.min(b.w, b.d);
    // Whatever can burn goes up while it buckles.
    if (age > 0 && age < COLLAPSE_S * 0.6) {
      const { fires } = this.parts.house(b.type).full;
      for (let i = 0; i < fires.length; i++) smoke.flames(b.x + fires[i].at.x, b.y + fires[i].at.y * (1 - age / COLLAPSE_S), b.z + fires[i].at.z, fires[i].size * Math.min(1.2, age * 4), time, 1, seed + i * 0.43);
    }
    // Dust bursts out at the foot of each section as it lands, and hangs.
    for (let i = 0; i < r.sections.length; i++) {
      const s = r.sections[i];
      const t = age - s.start - 0.25;
      if (t < 0 || t > 3.4) continue;
      smoke.column(b.x + s.cx * 1.15, b.y - 0.05, b.z + s.cz * 1.15, 0.62, time, 0.5 * Math.min(1, t * 5) * clamp01((3.4 - t) / 2.6), 0.47, 0.22, 2.2, windX + s.cx * 0.35, windZ + s.cz * 0.35, seed + i * 0.31);
    }
    if (b.type === 'naval_yard' && age > COLLAPSE_S + 4) return;
    const burn = clamp01(1 - (age - COLLAPSE_S) / BURN_S);
    const smoulder = clamp01(1 - age / (COLLAPSE_S + RUBBLE_S * 0.8));
    const y = b.y - r.settle;
    if (smoulder > 0) smoke.column(b.x, y + 0.08, b.z, 0.12 * width, time, 0.15 + smoulder * 0.3, 0.13, 0.8, 3.6, windX * 0.7, windZ * 0.7, seed, 2.4);
    const hearths = 1 + Math.round(width);
    for (let i = 0; i < hearths; i++) {
      const left = burn - i * 0.12;
      if (left <= 0) break;
      const [x, z] = [b.x + (chance(seed, i, 81) - 0.5) * b.w * 0.75, b.z + (chance(seed, i, 82) - 0.5) * b.d * 0.75];
      smoke.flames(x, y + 0.08, z, 0.1 + 0.13 * left, time, Math.min(1, left * 2), seed + i * 0.37);
    }
  }

  private paint(b: Fallen): void {
    const { look } = this;
    look.r = b.look.r;
    look.g = b.look.g;
    look.b = b.look.b;
    look.style = b.look.style;
    look.light = look.dim = look.scar = 0;
    look.line = TICK_LINE;
  }
}
