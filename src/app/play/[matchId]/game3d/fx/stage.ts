/** Everything an effect is made of: particles, ground marks, beams, bodies, lights, shake, flash and a timer. */

import { Color, CustomBlending, DoubleSide, FogExp2, Frustum, Group, MathUtils, Matrix4, Mesh, OneFactor, PlaneGeometry, PointLight, ShaderMaterial, Sphere, Vector2, Vector3, Vector4, ZeroFactor } from 'three';
import { SUBTILES_PER_TILE, Terrain, type Entity } from '@/engine';
import type { Environment, Frame, ModuleContext, Quality, UnitPose } from '../contract';
import { bodyAt } from '../drawnAt';
import { fromAbove } from '../drawnScale';
import { SOUND_SPEED } from '../shotPath';
import { Beams } from './beams';
import { Bodies, type Body } from './bodies';
import { GroundMarks, Scars, TrackMarks } from './marks';
import { FLAT, GLOW, PUFF, PILLAR, Particles, SHEEN, SPARK, type AirUniforms, type Seed, type SightUniforms } from './particles';
import { between, rand, spread } from './random';
import { Shimmer } from './shimmer';

const PARTICLES: Readonly<Record<Quality, number>> = { low: 6000, medium: 14000, high: 24000 };
const DENSITY: Readonly<Record<Quality, number>> = { low: 0.4, medium: 0.7, high: 1 };
const LIGHTS: Readonly<Record<Quality, number>> = { low: 0, medium: 2, high: 3 };
/** How near the line of aim (tiles, on top of its own size) an enemy counts as aimed at, and how fast smoke parts before him. */
const AIM_SLACK = 0.5;
const PART_S = 0.25;
/** Seconds smoke takes to thin when the player leaves his unit for the view from above, and back. */
const RISE_S = 0.8;
/** Most light all blasts together throw on the land. */
const BLAZE = { night: 5, day: 22 } as const;
/** Snow thrown up. */
const POWDER = new Color(0.8, 0.84, 0.9);
/** From a unit's own eyes the air is kept clear this deep, in tiles. */
const FIRST_CLEAR = 6;
/** Times as long as a blast says does its scorch stay on the ground: a battlefield is one for the rest of the match. */
const SCAR_STAYS = 70;
/** Particles alive at once, as a share of all there is room for, from which small things make way for large ones, and how few of them stay. */
const CROWDED = { from: 0.3, to: 0.75, least: 0.3 } as const;
/** Particles live about this long. */
const USUAL_LIFE_S = 1.6;
/** Columns of smoke that stand over a battle at full thickness; more share it. */
const COLUMNS = 9;
/** Light on smoke, dust and marks: from the sun or the moon, and from the sky all round. */
export function airLight({ sunDirection, daylight: day, airTint }: Pick<Environment, 'sunDirection' | 'daylight' | 'airTint'>, sun: Color, sky: Color): void {
  const low = 1 - Math.min(1, sunDirection.y * 2.2);
  sun.setRGB(0.95 * day + 0.07, (0.92 - 0.3 * low) * day + 0.09, (0.86 - 0.52 * low) * day + 0.14).multiply(airTint);
  sky.setRGB(0.32 * day + 0.035, 0.35 * day + 0.045, 0.39 * day + 0.07).multiply(airTint);
}

/** Trauma to picture shift; strong shakes grow faster than weak ones. */
const SHAKE_SHIFT = 0.045;

interface Lamp {
  light: PointLight;
  born: number;
  life: number;
  power: number;
}

interface Cue {
  at: number;
  run: () => void;
}

export class Stage {
  readonly object = new Group();
  /** Seconds on the effect clock. */
  now = 0;
  /** Share of the full particle count to use. */
  readonly density: number;
  readonly calm: boolean;
  readonly particles: Particles;
  readonly marks: GroundMarks;
  readonly tracks: TrackMarks;
  /** Burnt ground, which stays far longer than the other marks. */
  readonly scars: Scars;
  readonly beams: Beams;
  readonly bodies: Bodies;
  readonly tint = new Color();
  /** Set a place alight for some seconds. */
  ignite: (x: number, y: number, z: number, size: number, seconds: number) => void = () => {};
  /** Told of every explosion. */
  blasted: (x: number, y: number, z: number, s: number, air: boolean) => void = () => {};
  /** Trembling air over fires; none at low quality or in reduced motion. */
  readonly shimmer: Shimmer | null;
  private readonly air: AirUniforms = {
    time: { value: 0 },
    wind: { value: new Vector2() },
    sunView: { value: new Vector3(0, 1, 0) },
    sunLight: { value: new Color() },
    skyLight: { value: new Color() },
    fogColor: { value: new Color() },
    fogDensity: { value: 0 },
  };
  private readonly sight: SightUniforms;
  private readonly wasView = new Matrix4();
  private readonly wasLens = new Vector2();
  private riding = false;
  private readonly sightLine = new Vector3();
  private readonly mark = new Vector3();
  private readonly pose: UnitPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };
  private readonly lamps: Lamp[] = [];
  private readonly cues: Cue[] = [];
  private readonly flashPlane: Mesh<PlaneGeometry, ShaderMaterial>;
  private readonly frustum = new Frustum();
  private readonly viewProjection = new Matrix4();
  private readonly ball = new Sphere();
  private flashLeft = 0;
  private flashPower = 0;
  private trauma = 0;
  private shifted = false;
  /** Clouds end softly at walls. Only while the scene is drawn with several samples: its depth is then a texture apart. */
  soft: boolean;

  constructor(readonly ctx: ModuleContext) {
    const { quality } = ctx;
    this.density = DENSITY[quality];
    this.calm = ctx.reducedMotion;
    const terrain = () => ctx.terrain;
    this.sight = {
      canvas: { value: new Vector2(1, 1) },
      sceneDepth: { value: null },
      lastView: { value: new Matrix4() },
      lastLens: { value: new Vector3() },
      clearAt: { value: new Vector4(0, 0, 1, 0) },
      clearing: { value: 0 },
      riderAt: { value: new Vector4() },
      above: { value: 1 },
      inside: { value: 0 },
    };
    this.soft = quality !== 'low';
    this.shimmer = this.soft && !this.calm ? new Shimmer(ctx.camera, ctx.sceneDepth) : null;
    this.particles = new Particles(PARTICLES[quality], this.air, this.sight);
    this.marks = new GroundMarks(quality === 'low' ? 48 : 96, this.air, terrain);
    this.scars = new Scars(quality === 'low' ? 120 : 420, this.air, terrain, ctx.sceneDepth, ctx.terrain.fog);
    this.tracks = new TrackMarks(quality === 'low' ? 1024 : 4096, this.air, terrain);
    this.beams = new Beams(24, this.air);
    this.bodies = new Bodies((x, z) => this.ground(x, z));
    if (this.soft) ctx.veils.push(this.scars.bare, this.particles.mesh);
    this.object.add(this.tracks.mesh, this.scars.mesh, this.marks.mesh, this.bodies.object, this.particles.mesh, this.beams.mesh);
    // Always present and dark when idle, and beside the effects, not among them, as those are hidden from orbit: every shader is made for a number of lights.
    for (let i = 0; i < LIGHTS[quality]; i++) {
      const light = new PointLight(0xffffff, 0, 1, 2);
      this.lamps.push({ light, born: 0, life: 0, power: 0 });
    }
    this.object.addEventListener('added', () => this.lamps.forEach((l) => this.object.parent!.add(l.light)));
    this.flashPlane = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        uniforms: { power: { value: 0 } },
        vertexShader: 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
        fragmentShader: 'uniform float power; void main() { gl_FragColor = vec4( vec3( 1.0, 0.86, 0.68 ) * power, 1.0 ); }',
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneFactor,
        blendSrcAlpha: ZeroFactor,
        blendDstAlpha: OneFactor,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        side: DoubleSide,
      }),
    );
    this.flashPlane.frustumCulled = false;
    this.flashPlane.renderOrder = 100;
    this.flashPlane.visible = false;
    this.object.add(this.flashPlane);
  }

  // -------------------------------------------------------------------------
  // Where things are
  // -------------------------------------------------------------------------

  /** Ground or water surface. */
  ground(x: number, z: number): number {
    return this.isWater(x, z) ? Math.max(this.ctx.terrain.waterLevel, this.ctx.terrain.heightAt(x, z)) : this.ctx.terrain.heightAt(x, z);
  }

  readonly groundAt = (x: number, z: number): number => this.ground(x, z);

  tile(x: number, z: number): number {
    const { width, height, state } = this.ctx;
    const tx = Math.max(0, Math.min(width - 1, Math.floor(x)));
    const ty = Math.max(0, Math.min(height - 1, Math.floor(z)));
    return state.tiles[ty * width + tx];
  }

  isWater(x: number, z: number): boolean {
    const t = this.tile(x, z);
    return t === Terrain.Water || t === Terrain.River;
  }

  /** Colour of the dust raised here, left in `tint`. */
  dustAt(x: number, z: number): Color {
    return this.earthAt(x, z).lerp(POWDER, this.isWater(x, z) ? 0 : this.ctx.env.snow);
  }

  private earthAt(x: number, z: number): Color {
    const t = this.tile(x, z);
    if (t === Terrain.Beach) return this.tint.setRGB(0.42, 0.32, 0.2);
    if (t === Terrain.Rock) return this.tint.setRGB(0.27, 0.24, 0.2);
    return this.tint.setRGB(0.27, 0.195, 0.115);
  }

  inView(x: number, y: number, z: number, radius: number): boolean {
    this.ball.center.set(x, y, z);
    this.ball.radius = radius;
    return this.frustum.intersectsSphere(this.ball);
  }

  // -------------------------------------------------------------------------
  // Building blocks
  // -------------------------------------------------------------------------

  /** Reset the seed to a still, plain puff here. */
  seed(kind: number, x: number, y: number, z: number, life: number, size: number, grow: number): Seed {
    const s = this.particles.next;
    s.x = x;
    s.y = y;
    s.z = z;
    s.vx = s.vy = s.vz = s.delay = s.drag = s.lift = s.spin = s.heat = s.stretch = s.wind = s.fadeIn = s.warm = s.soft = 0;
    s.shade = 1;
    s.wear = 0.6;
    s.life = life;
    s.size = size;
    s.grow = grow;
    s.r = s.g = s.b = s.alpha = 1;
    s.kind = kind;
    s.ground = -1e3;
    return s;
  }

  emit(): void {
    this.busy++;
    this.particles.emit(this.now);
  }

  /** How many of `n` to draw at this quality, at least one. */
  many(n: number): number {
    return Math.max(1, Math.round(n * this.density));
  }

  glow(x: number, y: number, z: number, size: number, life: number, r: number, g: number, b: number, delay = 0): void {
    // Reduced motion: no flashes of any size.
    if (this.calm) return;
    const s = this.seed(GLOW, x, y, z, life, size, size * 0.8);
    const dazzle = 0.5 + 0.5 * this.ctx.env.daylight;
    s.r = r * dazzle;
    s.g = g * dazzle;
    s.b = b * dazzle;
    s.delay = delay;
    this.emit();
  }

  /** How much sun reaches a puff on this side of its cloud (any vector from the cloud's middle). */
  shadeOn(dx: number, dy: number, dz: number): number {
    const { sunDirection: s } = this.ctx.env;
    const l = Math.hypot(dx, dy, dz) || 1;
    return 0.62 + (0.42 * (dx * s.x + dy * s.y + dz * s.z)) / l;
  }

  /** Embers thrown up that float down on the wind, winking out. */
  embers(x: number, y: number, z: number, n: number, size: number, speed: number): void {
    const count = this.many(n);
    const g = this.ground(x, z);
    for (let i = 0; i < count; i++) {
      const a = rand() * Math.PI * 2;
      const out = speed * between(0.1, 0.8);
      const s = this.seed(SPARK, x + Math.cos(a) * size * rand() * 0.6, y + size * rand(), z + Math.sin(a) * size * rand() * 0.6, between(1.3, 3.8), between(0.004, 0.008), 0.003);
      s.vx = Math.cos(a) * out;
      s.vz = Math.sin(a) * out;
      s.vy = speed * between(0.5, 1.5);
      s.drag = 1.7;
      s.lift = -0.75;
      s.wind = between(0.7, 1.5);
      s.stretch = 0.025;
      s.r = 8;
      s.g = between(1.8, 3.6);
      s.b = 0.45;
      s.ground = g;
      s.delay = rand() * 0.25;
      this.emit();
    }
  }

  /** Smoke of one grey level drifting up on the wind. */
  smoke(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, grow: number, life: number, grey: number, alpha: number, heat = 0, lift = 0.5, soft = 0): void {
    const s = this.seed(PUFF, x, y, z, life, size, grow);
    s.vx = vx;
    s.vy = vy;
    s.vz = vz;
    s.drag = 1.6;
    s.lift = lift;
    s.r = grey * 1.04;
    s.g = grey;
    s.b = grey * 0.97;
    s.alpha = alpha;
    // A little heat only lights it at birth; a lot makes it burn.
    if (heat >= 0.6) s.heat = heat;
    else s.warm = heat * 1.5;
    s.soft = soft;
    s.wind = 0.8;
    s.fadeIn = 0.06;
    s.spin = spread() * 0.35;
    s.ground = this.ground(x, z);
    this.emit();
  }

  /** Dust thrown outwards along the ground. */
  dust(x: number, z: number, n: number, reach: number, size: number, life: number, alpha: number): void {
    const water = this.isWater(x, z);
    const c = this.dustAt(x, z);
    if (!water) alpha *= 1 - 0.75 * this.ctx.env.wet * (1 - this.ctx.env.snow);
    const count = this.many(n);
    for (let i = 0; i < count; i++) {
      const a = ((i + rand()) / count) * Math.PI * 2;
      const v = reach * between(0.7, 1.3);
      const px = x + Math.cos(a) * size * 0.4;
      const pz = z + Math.sin(a) * size * 0.4;
      const here = this.ground(px, pz);
      // It rolls along the slope: `v` tiles outwards by the time drag has stopped it.
      const rise = (this.ground(px + Math.cos(a) * v, pz + Math.sin(a) * v) - here) * 3;
      const s = this.seed(PUFF, px, here + size * 0.3, pz, life * between(0.7, 1.2), size * 0.5, size * between(1.1, 1.7));
      s.vx = Math.cos(a) * v * 3;
      s.vz = Math.sin(a) * v * 3;
      s.vy = rise + 0.25;
      s.stretch = rise;
      s.ground = here;
      s.drag = 3;
      s.lift = 0.12;
      s.wind = 0.5;
      s.alpha = alpha;
      s.soft = water ? 0.3 : 0.6;
      s.shade = this.shadeOn(Math.cos(a), 0.5, Math.sin(a));
      if (water) s.r = s.g = s.b = 0.85;
      else {
        s.r = c.r;
        s.g = c.g;
        s.b = c.b;
      }
      s.spin = spread() * 0.5;
      this.emit();
    }
  }

  sparks(x: number, y: number, z: number, n: number, speed: number, life: number, up = 0.5): void {
    const count = this.many(n);
    const g = this.ground(x, z);
    for (let i = 0; i < count; i++) {
      const s = this.seed(SPARK, x, y, z, life * between(0.4, 1.2), 0.006, 0.003);
      s.vx = spread() * speed;
      s.vy = (spread() + up) * speed;
      s.vz = spread() * speed;
      s.drag = 1.2;
      s.lift = -9;
      s.stretch = 0.03;
      s.r = 9;
      s.g = 4.2;
      s.b = 1.1;
      s.ground = g;
      this.emit();
    }
  }

  /** How many of `n` to make of something small, a rifle bullet's dust or its sparks: the fewer, the more is going on. */
  few(n: number): number {
    return Math.max(1, Math.round(n * this.density * this.spare));
  }

  /** Light that a flash throws on the ground, `size` tiles each way. */
  sheen(x: number, z: number, size: number, life: number, r: number, g: number, b: number): void {
    if (this.calm || !this.soft) return;
    // The brighter the day, the less of it shows.
    const k = 1 - 0.6 * this.ctx.env.daylight;
    const s = this.seed(SHEEN, x, this.ground(x, z) + 0.05, z, life, size, size);
    s.r = r * k;
    s.g = g * k;
    s.b = b * k;
    this.emit();
  }

  /** Black smoke standing over something that burns, `s` = the size of the fire in tiles; it marks a battle from far away. Call every frame. */
  column(x: number, y: number, z: number, s: number, dt: number): void {
    this.columns++;
    if (rand() >= dt * 1.7 * this.density * Math.min(1, COLUMNS / Math.max(1, this.columnsWere)) || !this.inView(x, y + 3, z, 7)) return;
    // Low over a fight it must not hide who is in it; from high above it is the sign that there is one: larger, thicker, and grey enough to stand out from dark ground.
    const high = this.aloft * MathUtils.smoothstep(this.ctx.camera.position.y - y, 12, 28);
    const p = this.seed(PILLAR, x + spread() * s * 0.4, y + s * 1.4, z + spread() * s * 0.4, between(6.5, 9.5), s * (0.9 + 1.2 * high), Math.min(1.9 + high, s * between(3.4, 4.8) * (1 + 0.9 * high)));
    p.vy = between(1, 1.35) * (1 + 0.7 * high);
    p.vx = spread() * 0.08;
    p.vz = spread() * 0.08;
    p.drag = 0.22;
    p.lift = 0.05;
    p.wind = 0.55;
    p.r = p.g = p.b = between(0.035, 0.085) + 0.07 * high;
    p.alpha = MathUtils.lerp(0.5, 0.2 + 0.6 * high, this.aloft) * (1 - 0.4 * this.ctx.env.rain);
    p.warm = 1.2;
    p.fadeIn = 0.08;
    p.wear = 0.7;
    p.spin = spread() * 0.25;
    p.shade = 0.8;
    p.ground = y - 1;
    this.emit();
  }
  private columns = 0;
  private columnsWere = 0;

  /** 1 while the player looks down on the battle, 0 on a unit; what is on its way between them in between. */
  get aloft(): number {
    return this.sight.above.value as number;
  }

  /** Share of small effects there is room for. */
  private spare = 1;
  private busy = 0;

  /** A streak of light flying from one point to another. Seen from a height it is thicker and longer, or nobody would see it. */
  tracer(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, speed: number, length: number, width: number, r: number, g: number, b: number, delay = 0): number {
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dz = z1 - z0;
    const distance = Math.max(0.01, Math.hypot(dx, dy, dz));
    const life = distance / speed;
    const weight = 1 + 1.3 * this.aloft;
    const s = this.seed(SPARK, x0, y0, z0, life, width * weight, width * weight);
    s.vx = dx / life;
    s.vy = dy / life;
    s.vz = dz / life;
    s.stretch = Math.min(length * (1 + 0.5 * this.aloft), distance) / speed;
    s.r = r * 1.6;
    s.g = g * 1.6;
    s.b = b * 1.6;
    s.delay = delay;
    this.emit();
    return life;
  }

  /** A sheet of spray and a spreading ring of foam. */
  splash(x: number, z: number, size: number): void {
    const y = this.ground(x, z);
    const n = this.many(22);
    for (let i = 0; i < n; i++) {
      const a = rand() * Math.PI * 2;
      const out = rand() * size * 1.1;
      const s = this.seed(PUFF, x, y + 0.05, z, between(0.7, 1.4), size * 0.14, size * between(0.35, 0.7));
      s.vx = Math.cos(a) * out;
      s.vz = Math.sin(a) * out;
      s.vy = between(1.5, 4.6) * Math.sqrt(size);
      s.drag = 0.7;
      s.lift = -6;
      s.r = 0.86;
      s.g = 0.92;
      s.b = 0.96;
      s.alpha = 0.7;
      s.ground = y;
      this.emit();
    }
    this.foam(x, y, z, size * 0.5, size * 1.9, 2.4, 0.55);
    this.foam(x, y, z, size * 0.2, size * 1.1, 1.6, 0.6);
  }

  foam(x: number, y: number, z: number, size: number, grow: number, life: number, alpha: number): void {
    const s = this.seed(FLAT, x, y + 0.03, z, life, size, grow);
    s.r = 0.85;
    s.g = 0.92;
    s.b = 0.95;
    s.alpha = alpha;
    s.spin = spread() * 0.2;
    s.fadeIn = 0.1;
    this.emit();
  }

  light(x: number, y: number, z: number, reach: number, power: number, life: number, r: number, g: number, b: number): void {
    let best: Lamp | null = null;
    let least = power;
    for (const l of this.lamps) {
      const left = l.life > 0 ? l.power * Math.max(0, 1 - (this.now - l.born) / l.life) : 0;
      if (left < least) {
        least = left;
        best = l;
      }
    }
    if (!best) return;
    best.light.position.set(x, y, z);
    best.light.color.setRGB(r, g, b);
    best.light.distance = reach;
    best.born = this.now;
    best.life = life;
    best.power = this.calm ? power * 0.2 : power;
  }

  /** Shake felt from here, fading with distance to the eye. `strength` 1 = a tank blowing up beside you. */
  shake(x: number, y: number, z: number, strength: number): void {
    if (this.calm) return;
    const away = this.ctx.camera.position.distanceTo(this.ball.center.set(x, y, z));
    const felt = strength / (1 + (away * away) / (30 * Math.max(0.3, strength)));
    if (felt < 0.004) return;
    // On the ground a far blast is felt when it is heard, well after it is seen.
    const late = this.riding ? away / SOUND_SPEED : 0;
    if (late < 0.03) this.trauma = Math.min(1, this.trauma + felt);
    else this.later(late, () => (this.trauma = Math.min(1, this.trauma + felt)));
  }

  flash(power: number, seconds: number): void {
    if (this.calm) return;
    // Dark-adapted eyes need less to be dazzled.
    power *= (0.45 + 0.55 * this.ctx.env.daylight) * (this.riding ? 1 : 0.6);
    this.flashPower = Math.max(power, this.flashLeft > 0 ? this.flashPower : 0);
    this.flashLeft = seconds;
    this.flashPlane.userData.seconds = seconds;
  }

  /** `pit` 0..1 = how deep the ground is dug up there. */
  scorch(x: number, z: number, radius: number, life: number, ember = 0.6, pit = 0): void {
    if (this.isWater(x, z)) return;
    const earth = this.earthAt(x, z).r;
    this.scars.burn(this.now, x, z, radius, life * SCAR_STAYS, ember, pit, earth, this.ctx.env.snow);
    this.ctx.terrain.singe?.(x, z, radius);
  }

  /** Run something later on the effect clock. */
  later(seconds: number, run: () => void): void {
    if (seconds <= 0) run();
    else this.cues.push({ at: this.now + seconds, run });
  }

  // -------------------------------------------------------------------------
  // Frame
  // -------------------------------------------------------------------------

  begin(frame: Frame, now: number): void {
    this.now = now;
    this.columnsWere = this.columns;
    this.columns = 0;
    // `busy` counts every birth and forgets it at the pace particles die: what is in the air now.
    const load = this.busy / this.particles.capacity;
    this.spare = 1 - (1 - CROWDED.least) * MathUtils.smoothstep(load, CROWDED.from, CROWDED.to);
    this.busy *= Math.exp(-frame.dt / USUAL_LIFE_S);
    const { camera } = frame;
    const { env, scene } = this.ctx;
    if (this.shifted) {
      camera.updateProjectionMatrix();
      this.shifted = false;
    }
    this.frustum.setFromProjectionMatrix(this.viewProjection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const a = this.air;
    a.time.value = now;
    a.wind.value.set(env.windX, env.windZ);
    a.sunView.value.copy(env.sunDirection).transformDirection(camera.matrixWorldInverse);
    airLight(env, a.sunLight.value, a.skyLight.value);
    const fog = scene.fog;
    if (fog instanceof FogExp2) {
      a.fogColor.value.copy(fog.color);
      a.fogDensity.value = fog.density;
    }
    this.riding = frame.view.mode === 'third' || frame.view.mode === 'first';
    this.sight.lastView.value.copy(this.wasView);
    this.sight.lastLens.value.set(this.wasLens.x, this.wasLens.y, this.soft && this.wasLens.y !== 0 ? 1 : 0);
    // Drawn with one sample, the scene writes this very texture: then it must not even be bound.
    this.sight.sceneDepth.value = this.soft ? this.ctx.sceneDepth : null;
    this.sight.canvas.value.set(frame.viewW * frame.dpr, frame.viewH * frame.dpr);
    const { above } = this.sight;
    this.sight.inside.value = frame.view.mode === 'first' ? 1 : 0;
    const aim = this.riding ? 0 : 1;
    above.value = frame.dt === 0 ? aim : MathUtils.clamp(above.value + (Math.sign(aim - above.value) * frame.dt) / RISE_S, 0, 1);
    this.part(frame);
    if (this.shimmer) {
      const { x, y, z } = this.sight.clearAt.value;
      const tall = frame.viewH * frame.dpr;
      this.shimmer.keep.set(x / (frame.viewW * frame.dpr), y / tall, z / tall, this.sight.clearing.value);
      this.shimmer.begin();
    }
    let n = 0;
    for (let i = 0; i < this.cues.length; i++) {
      const c = this.cues[i];
      if (c.at <= now) c.run();
      else this.cues[n++] = c;
    }
    this.cues.length = n;
  }

  /** Smoke thins out before the enemy the player has in his sights. */
  private part(frame: Frame): void {
    const { camera, drive, view } = frame;
    const { clearing, clearAt, riderAt } = this.sight;
    riderAt.value.w = 0;
    if (this.riding) {
      // From its own seat: the lower middle of the view, a few tiles deep.
      if (view.mode === 'third') this.frame(frame, this.mark.set(view.focusX, this.ground(view.focusX, view.focusZ) + 0.25, view.focusZ), 0.6, 0.7, riderAt.value);
      else riderAt.value.set(frame.viewW * frame.dpr * 0.5, frame.viewH * frame.dpr * 0.5, frame.viewH * frame.dpr * 0.22, FIRST_CLEAR);
    }
    let nearest = Infinity;
    if (this.riding) {
      const line = this.sightLine;
      if (drive) line.copy(drive.aim).sub(camera.position).normalize();
      else camera.getWorldDirection(line);
      const p = this.pose;
      const consider = (e: Entity, radius: number): void => {
        if (e.id === view.followId || e.transportId !== null || !frame.sim.isHostile(frame.localNationId, e.ownerId)) return;
        const to = this.ball.center;
        if (e.kind === 'unit') {
          bodyAt(this.ctx.modules.units, e, frame.alpha, this.groundAt, p);
          to.set(p.x, p.y + 0.2, p.z);
        } else {
          const [x, z] = [e.x / SUBTILES_PER_TILE, e.y / SUBTILES_PER_TILE];
          to.set(x, this.ground(x, z) + 0.5, z);
        }
        to.sub(camera.position);
        const along = to.dot(line);
        if (along < 0.5 || along > nearest) return;
        if (Math.sqrt(Math.max(0, to.lengthSq() - along * along)) > radius + AIM_SLACK + along * 0.015) return;
        nearest = along;
        this.mark.copy(to).add(camera.position);
        clearAt.value.z = radius + 0.35;
      };
      for (const e of frame.units) consider(e, 0.5);
      for (const e of frame.structures) consider(e, Math.max(e.tileW, e.tileH) * 0.5);
    }
    clearing.value = Math.max(0, Math.min(1, clearing.value + ((nearest < Infinity ? 1 : -1) * frame.dt) / PART_S));
    if (nearest === Infinity) return;
    this.frame(frame, this.mark, clearAt.value.z, 0.4, clearAt.value);
  }

  /** A ball in the world as a disc on the canvas, and the depth up to which it is kept clear. Spends `at`. */
  private frame({ camera, viewW, viewH, dpr }: Frame, at: Vector3, radius: number, behind: number, out: Vector4): void {
    const tall = viewH * dpr;
    const p = at.applyMatrix4(camera.matrixWorldInverse);
    const deep = -p.z;
    p.applyMatrix4(camera.projectionMatrix);
    out.set((p.x * 0.5 + 0.5) * viewW * dpr, (p.y * 0.5 + 0.5) * tall, Math.max(tall * 0.05, (radius * camera.projectionMatrix.elements[5] * tall * 0.5) / Math.max(0.5, deep)), deep + behind);
  }

  end(frame: Frame): void {
    const { now } = this;
    const { x, y, z } = frame.camera.position;
    this.bodies.update(now, frame.dt, this.leaveTrail, this.riding ? 0 : fromAbove(y - this.ground(x, z)));
    this.particles.flush(now);
    this.shimmer?.end(now);
    this.scars.trim(now);
    this.scars.thaw(this.ctx.env.snow);
    this.marks.trim(now);
    this.tracks.trim(now);
    let sum = 0;
    for (const l of this.lamps) {
      const t = l.life > 0 ? (now - l.born) / l.life : 1;
      l.light.intensity = t < 1 ? l.power * (1 - t) * (1 - t) : 0;
      sum += l.light.intensity;
    }
    // However much blows up at once, the land is lit by it and not bleached, least of all to eyes used to the dark.
    const most = MathUtils.lerp(BLAZE.night, BLAZE.day, this.ctx.env.daylight);
    if (sum > most) for (const l of this.lamps) l.light.intensity *= most / sum;
    this.flashLeft = Math.max(0, this.flashLeft - frame.dt);
    const flash = this.flashLeft > 0 ? this.flashPower * (this.flashLeft / this.flashPlane.userData.seconds) ** 2 : 0;
    this.flashPlane.visible = flash > 0.001;
    this.flashPlane.material.uniforms.power.value = flash;
    if (this.trauma > 0.001) {
      // The picture shifts, not the camera, so the camera rig never has to undo it.
      const k = this.trauma * this.trauma * SHAKE_SHIFT;
      const e = frame.camera.projectionMatrix.elements;
      e[8] += k * (Math.sin(now * 71) + Math.sin(now * 43 + 1.3) * 0.6);
      e[9] += k * (Math.sin(now * 83 + 0.7) + Math.sin(now * 37) * 0.6);
      frame.camera.projectionMatrixInverse.copy(frame.camera.projectionMatrix).invert();
      this.shifted = true;
      this.trauma *= Math.exp(-3.2 * frame.dt);
    } else this.trauma = 0;
    const { projectionMatrix: lens, matrixWorldInverse } = frame.camera;
    this.wasView.multiplyMatrices(lens, matrixWorldInverse);
    this.wasLens.set(lens.elements[10], lens.elements[14]);
  }

  private readonly leaveTrail = (b: Body): void => {
    const dx = b.at.x - b.was.x;
    const dy = b.at.y - b.was.y;
    const dz = b.at.z - b.was.z;
    const run = Math.hypot(dx, dy, dz);
    if (run < 1e-4) return;
    const step = ((b.trail === 'rocket' ? 0.09 : b.trail === 'burning' ? 0.12 : b.trail === 'shell' ? 0.06 : b.trail === 'contrail' ? 0.1 : 0.07) * b.thin) / this.density;
    b.owed += run / step;
    const n = Math.min(60, Math.floor(b.owed));
    b.owed -= Math.floor(b.owed);
    for (let i = 0; i < n; i++) {
      const k = (i + rand()) / n;
      const x = b.was.x + dx * k;
      const y = b.was.y + dy * k;
      const z = b.was.z + dz * k;
      if (b.trail === 'rocket') this.smoke(x, y, z, spread() * 0.12, spread() * 0.1, spread() * 0.12, 0.06 * b.size, between(0.18, 0.3) * b.size, between(0.7, 1.5) * b.size, 0.78, 0.42, 0.35, 0.5, 0.75);
      else if (b.trail === 'shell') this.smoke(x, y, z, 0, 0, 0, 0.04, 0.1, 0.45, 0.7, 0.2, 0, 0.5, 1);
      else if (b.trail === 'contrail') this.smoke(x, y, z, 0, 0, 0, 0.08, 0.22, 1.5, 0.9, 0.1, 0, 0.5, 1);
      else if (b.trail === 'burning') this.smoke(x, y, z, spread() * 0.3, spread() * 0.3, spread() * 0.3, 0.12, between(0.4, 0.75), between(1.2, 2.4), 0.09, 0.7, 0.85);
      else this.smoke(x, y, z, 0, 0, 0, 0.05 * b.size, 0.16 * b.size, 0.8, 0.2, 0.4, 0.4, 0.5, 0.9);
    }
    if (b.trail === 'rocket') this.glow(b.at.x - dx * 0.3, b.at.y - dy * 0.3, b.at.z - dz * 0.3, 0.22 * b.size, 0.05, 7, 3.4, 1.1);
  };

  dispose(): void {
    this.shimmer?.dispose();
    this.particles.dispose();
    this.scars.dispose();
    this.marks.dispose();
    this.tracks.dispose();
    this.beams.dispose();
    this.bodies.dispose();
    for (const { light } of this.lamps) {
      light.removeFromParent();
      light.dispose();
    }
    this.flashPlane.geometry.dispose();
    this.flashPlane.material.dispose();
  }
}
