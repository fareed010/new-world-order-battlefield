/**
 * The end of a building. Shot down: it buckles, its sections break off one after another from where it was hit
 * worst, and what is left is stumps of its walls and heaps on the old floor. Units may go anywhere there, so
 * heaps are pressed flat and walls broken through just ahead of them.
 * Sold: it is taken apart behind scaffolding, top first.
 */

import { Matrix4, Quaternion, Vector3 } from 'three';
import { afloat, type StructureTypeId } from './kinds';
import type { PlayableCountryId } from '@/config/countries';
import { SUBTILES_PER_TILE } from '@/engine';
import type { Frame, ModuleContext } from '../contract';
import type { Batch, Look, Shape } from './batch';
import type { Gate } from './exits';
import { MAX_WOUNDS, WHOLE, chance, heightOn, type Piece, type Scars, type Wound } from './damage';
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
/** Height of the middle heap while it piles up and once it has settled, and of any that was driven over, as shares of the model. */
const PILED = 1.4;
const HEAPED = 2.7;
export const SETTLED = 0.8;
const FLATTENED = 0.45;
/** Walls are left standing up to this height, in tiles. */
const STUMP = 0.62;
/** Wreckage gives way this far ahead of whatever comes, in tiles; the way broken through a wall; and how far on the next begins. */
const AHEAD = 0.45;
const GAP = 1.05;
const STRIDE = 0.55;
/** What is no higher than this is no wall. */
const LOW = 0.13;
/** Share of the heaps that is torn steel rather than masonry. */
const STEEL: Readonly<Record<StructureTypeId, number>> = {
  construction_yard: 0.5,
  power_plant: 0.45,
  barracks: 0.12,
  refinery: 0.7,
  war_factory: 0.65,
  radar: 0.4,
  airfield: 0.45,
  naval_yard: 0.6,
  tech_center: 0.3,
  superweapon_site: 0.4,
  gun_turret: 0.35,
  missile_emplacement: 0.4,
  oil_derrick: 0.85,
  hospital: 0.08,
  radar_tower: 0.7,
  border_checkpoint: 0.25,
  command_centre: 0.2,
  air_base: 0.4,
  naval_base: 0.4,
  fleet_anchorage: 0.85,
  army_base: 0.55,
  missile_garrison: 0.2,
  early_radar: 0.35,
  oil_terminal: 0.85,
  sea_post: 0.3,
  sam_point: 0.6,
  sam_medium: 0.75,
  sam_long: 0.75,
  forward_base: 0.6,
};
/** The edge of the old floor is broken away about this far in. */
const RAGGED = 0.07;
const GRAVITY = 4.2;
const CHUNKS = 26;
const TICK_LINE = 1000;

export interface Fallen extends Gate {
  readonly look: Look;
  readonly wounds: readonly Wound[];
  readonly native: PlayableCountryId | undefined;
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

export interface Heap {
  x: number;
  z: number;
  /** Tiles across. */
  size: number;
  /** Height once it has settled, as a share of the model. */
  tall: number;
  /** Outside the yard. */
  spilt: boolean;
  steel: boolean;
  seed: number;
  /** How flat it has been driven, 0..1. */
  crushed: number;
}

/** Height of a heap as a share of the model: `settle` 0 = just fallen, 1 = at rest. */
export function heapHeight(h: Pick<Heap, 'tall' | 'crushed'>, settle: number): number {
  const stands = h.tall * (PILED + (1 - PILED) * settle);
  return stands + (Math.min(stands, FLATTENED) - stands) * h.crushed;
}

interface Ruin<B> {
  building: B;
  bornMs: number;
  destroyed: boolean;
  /** Seconds it still stands, waiting for what killed it to be seen to land. */
  lag: number;
  sections: Section[];
  heaps: Heap[];
  /** Ways broken through what is left of the walls, and how much of those stands, 0..1. */
  gaps: Wound[];
  standing: number;
  /** The yard, its edge broken away. */
  piece: Piece;
  /** Fall of the floor to the ground around it. */
  settle: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (v: number) => v * v * (3 - 2 * v);

export interface RuinParts {
  readonly house: (b: Fallen) => House;
  /** Heaps: of masonry, of steel. */
  readonly wreckage: Shape;
  readonly scrap: Shape;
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
    this.all.push({ building: b, bornMs: frame.nowMs, destroyed: false, lag: this.lagOf(b, frame), sections: this.breakUp(b), heaps: this.heapUp(b, frame), gaps: [], standing: 1, piece: { x0: -b.w / 2 + RAGGED, x1: b.w / 2 - RAGGED, z0: -b.d / 2 + RAGGED, z1: b.d / 2 - RAGGED, y0: -99, y1: 0 }, settle: this.settleOf(b) });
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
      if (!this.parts.inView(b, this.parts.house(b).height(b.look.style))) continue;
      if (since < COLLAPSE_S) this.fall(r, since, frame);
      this.debris(r, since);
      this.heap(r, since);
      if (floors < FLOORS && !afloat(b.type) && this.at.set(b.x, b.y, b.z).distanceTo(frame.camera.position) < FLOOR_RANGE) {
        floors++;
        this.remains(r, since);
        if (since < COLLAPSE_S + RUBBLE_S) this.parts.earthworks(b, frame);
      }
    }
  }

  /** Sold: it comes down the way it went up. */
  private dismantle(b: Fallen, age: number, frame: Frame, seconds: number): void {
    const house = this.parts.house(b);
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
    const house = this.parts.house(b);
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
    const top = this.parts.house(b).height(b.look.style);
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
    const wet = afloat(b.type);
    const rise = smooth(clamp01((age - BUCKLE_S - 0.3) / (SPREAD_S + 0.5)));
    if (rise <= 0) return;
    const settle = smooth(clamp01((age - COLLAPSE_S * 0.8) / 2.2));
    const sink = clamp01((age - COLLAPSE_S - (wet ? 4 : RUBBLE_S)) / SINK_S);
    if (sink >= 1) return;
    this.paint(b);
    this.look.damage = 0.62;
    this.look.scar = this.parts.scars.row([], WHOLE, 0, 1, -1);
    const floor = b.y - r.settle * settle + FLOOR_LINE - 0.03;
    for (const h of r.heaps) {
      const ground = wet ? terrain.waterLevel - 0.06 : h.spilt ? terrain.heightAt(h.x, h.z) : Math.max(terrain.heightAt(h.x, h.z), floor);
      this.look.seed = h.seed;
      this.turn.setFromAxisAngle(this.up, h.seed * Math.PI * 2);
      this.at.set(h.x, ground - sink * 0.35, h.z);
      this.size.set(h.size, Math.max(0.05, rise * heapHeight(h, settle)), h.size);
      const shape = h.steel ? this.parts.scrap : this.parts.wreckage;
      shape.add(this.m.compose(this.at, this.turn, this.size), this.look, this.parts.eye.level(this.m));
    }
  }

  /** Heaps over the old floor, highest in the middle, and what slid out over the edge of the yard. */
  private heapUp(b: Fallen, frame: Frame): Heap[] {
    const { seed } = b.look;
    const { structureGrid, width, height } = frame.state;
    const heaps: Heap[] = [];
    let n = 0;
    const put = (x: number, z: number, size: number, tall: number, spilt: boolean) =>
      heaps.push({ x: b.x + x, z: b.z + z, size, tall, spilt, steel: chance(seed, n, 74) < STEEL[b.type], seed: chance(seed, n++, 71), crushed: 0 });
    for (let i = 0; i < b.w; i++) {
      for (let j = 0; j < b.d; j++) {
        const [x, z] = [i + 0.5 - b.w / 2 + (chance(seed, n, 72) - 0.5) * 0.5, j + 0.5 - b.d / 2 + (chance(seed, n, 73) - 0.5) * 0.5];
        const middle = 1 - Math.hypot(x, z) / (Math.hypot(b.w, b.d) / 2);
        put(x, z, 1.05 + chance(seed, n, 75) * 0.45, 0.9 + (HEAPED - 0.9) * middle * (0.6 + 0.6 * chance(seed, n, 76)), false);
      }
    }
    if (afloat(b.type)) return heaps;
    const round = 2 * (b.w + b.d);
    for (let s = 0.3; s < round; s += 0.55 + chance(seed, n, 77) * 0.6) {
      const [side, along] = s < b.w ? [0, s] : s < b.w + b.d ? [1, s - b.w] : s < 2 * b.w + b.d ? [2, s - b.w - b.d] : [3, s - 2 * b.w - b.d];
      const size = 0.4 + chance(seed, n, 78) ** 1.5 * 0.65;
      const out = (chance(seed, n, 79) - 0.35) * 0.3;
      const [ox, oz] = [[0, -1], [1, 0], [0, 1], [-1, 0]][side];
      const [x, z] = ox ? [ox * (b.w / 2 + out), along - b.d / 2] : [along - b.w / 2, oz * (b.d / 2 + out)];
      // Nothing slides into the building next door.
      const [tx, tz] = [Math.floor(b.x + x + ox * 0.5), Math.floor(b.z + z + oz * 0.5)];
      if (tx < 0 || tz < 0 || tx >= width || tz >= height || structureGrid[tz * width + tx]) {
        n++;
        continue;
      }
      put(x, z, size, 0.55 + chance(seed, n, 80) * 0.5, true);
    }
    return heaps;
  }

  /** Whatever drives over the ruin presses its heaps down for good, and breaks through the walls in its way. */
  private crush(r: Ruin<Fallen>, frame: Frame): void {
    const b = r.building;
    for (const u of frame.units) {
      if (u.layer !== 'ground' || u.transportId !== null) continue;
      const [x, z] = [u.x / SUBTILES_PER_TILE, u.y / SUBTILES_PER_TILE];
      if (Math.abs(x - b.x) > b.w / 2 + AHEAD || Math.abs(z - b.z) > b.d / 2 + AHEAD) continue;
      for (const h of r.heaps) if (Math.hypot(h.x - x, h.z - z) < h.size / 2 + AHEAD) h.crushed = Math.min(1, h.crushed + frame.dt * 5);
      if (r.standing > 0) this.breach(r, x - b.x, z - b.z, frame.dt);
    }
    for (const g of r.gaps) g.r = Math.min(g.size, g.r + frame.dt * 10);
  }

  /** Open the walls near a point of the yard, the nearest first. */
  private breach(r: Ruin<Fallen>, x: number, z: number, dt: number): void {
    const b = r.building;
    const relief = this.parts.house(b).relief(b.look.style);
    for (let ring = 0; ring <= 3; ring++) {
      for (let i = 0; i < (ring ? 8 : 1); i++) {
        const a = (i / 8) * Math.PI * 2;
        const [wx, wz] = [x + (Math.cos(a) * AHEAD * ring) / 3, z + (Math.sin(a) * AHEAD * ring) / 3];
        if (heightOn(relief, wx, wz) < LOW || r.gaps.some((g) => Math.hypot(g.x - wx, g.z - wz) < STRIDE)) continue;
        if (r.gaps.length < MAX_WOUNDS) r.gaps.push({ x: wx, y: 0.25, z: wz, size: GAP, roof: false, ox: 0, oz: 0, r: 0 });
        // More ways through than can be kept apart: no wall is left standing.
        else r.standing = Math.max(0, r.standing - dt * 2);
      }
    }
  }

  /** The old floor plan under and between the heaps, and the stumps of the walls on it. */
  private remains(r: Ruin<Fallen>, age: number): void {
    const b = r.building;
    const { look } = b;
    const house = this.parts.house(b);
    const settle = smooth(clamp01((age - COLLAPSE_S * 0.8) / 2.2));
    const sink = clamp01((age - COLLAPSE_S - RUBBLE_S) / SINK_S);
    const { piece } = r;
    piece.y1 = FLOOR_LINE + (Math.min(STUMP, house.height(look.style) * 0.6) - FLOOR_LINE) * r.standing;
    look.line = TICK_LINE;
    look.light = 0;
    look.damage = 0.7;
    look.scar = this.parts.scars.row(r.gaps, piece, 0, 1, 0.1 + look.seed);
    house.remains(this.m.makeTranslation(b.x, b.y - r.settle * settle - sink * (piece.y1 + 0.15), b.z), look);
  }

  private fumes(r: Ruin<Fallen>, age: number, time: number): void {
    const b = r.building;
    const { smoke } = this.parts;
    const { windX, windZ } = this.ctx.env;
    const { seed } = b.look;
    const width = Math.min(b.w, b.d);
    // Whatever can burn goes up while it buckles.
    if (age > 0 && age < COLLAPSE_S * 0.6) {
      const { fires } = this.parts.house(b).full;
      for (let i = 0; i < fires.length; i++) smoke.flames(b.x + fires[i].at.x, b.y + fires[i].at.y * (1 - age / COLLAPSE_S), b.z + fires[i].at.z, fires[i].size * Math.min(1.2, age * 4), time, 1, seed + i * 0.43);
    }
    // Dust bursts out at the foot of each section as it lands, and hangs.
    for (let i = 0; i < r.sections.length; i++) {
      const s = r.sections[i];
      const t = age - s.start - 0.25;
      if (t < 0 || t > 3.4) continue;
      smoke.column(b.x + s.cx * 1.15, b.y - 0.05, b.z + s.cz * 1.15, 0.62, time, 0.5 * Math.min(1, t * 5) * clamp01((3.4 - t) / 2.6), 0.47, 0.22, 2.2, windX + s.cx * 0.35, windZ + s.cz * 0.35, seed + i * 0.31);
    }
    if (afloat(b.type) && age > COLLAPSE_S + 4) return;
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
