/**
 * What makes a defence or a superweapon site look dangerous: searchlights, warning lamps, the charge of a
 * superweapon counted up its pylons and round its silo, and the launch itself. All light is drawn in three
 * calls: lamps as camera-facing glows, beams as cones, and the pools beams throw on the ground.
 */

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  CylinderGeometry,
  DoubleSide,
  DstColorFactor,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  OneFactor,
  PlaneGeometry,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  Vector3,
} from 'three';
import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import type { EntityId } from '@/shared/types';
import type { Frame, ModuleContext } from '../contract';
import type { Look } from './batch';
import { PAD } from './props';
import type { Smoke } from './smoke';

const TICKS_PER_SECOND = 20;

// ---------------------------------------------------------------------------
// The countdown and launch of a superweapon, in seconds
// ---------------------------------------------------------------------------

/** The doors start to part this long before the weapon is charged, and the weapon is up this long before. */
const OPEN_S = 16;
export const RAISED_S = 2;
/** The last lamps, round the silo, count this long down. */
const FINAL_S = 60;
/** The pad is cleared this long before. */
export const CLEAR_S = 8;
/** The doors stay open this long after a launch. */
export const VENT_S = 5.5;
/** Climb of the weapon, in tiles per second squared, and how long it is in sight. */
const THRUST = 5.5;
export const FLIGHT_S = 4.4;
const TRAIL_S = 8;
/** Below everything: where a weapon is that has left. */
const AWAY = -60;

/** How far the silo is open (0..1) with this many seconds of charging left. */
export const siloOpen = (left: number): number => Math.min(1, Math.max(0, (OPEN_S - left) / (OPEN_S - RAISED_S)));
/** Height of the weapon above its place this long after its launch, in tiles. */
export const climb = (s: number): number => (s < 0 || s === Infinity ? 0 : s > FLIGHT_S ? AWAY : 0.5 * THRUST * s * s);

/** Seconds of charging the owner's superweapon still needs at full power. */
export const chargeLeft = (p: { superweaponCharge: number; superweaponChargeTicks: number }): number => Math.max(0, p.superweaponChargeTicks - p.superweaponCharge) / TICKS_PER_SECOND;

// ---------------------------------------------------------------------------
// Watching for the enemy
// ---------------------------------------------------------------------------

/** A defence turns to an enemy this far beyond its range, in tiles, and looks round for one this often, in seconds. */
const WATCH_BEYOND = 3;
const WATCH_EVERY_S = 0.3;
/** It stands down this long after the last enemy. */
const STAND_DOWN_S = 6;
const SHOT_ALERT_S = 4;

/** Places on the models (modelsField.ts). */
export const TURRET_LIGHT = { x: 0.09, y: PAD + 0.43, z: 0 } as const;
export const LAUNCHER_LIGHT = { x: -0.1, y: PAD + 0.82, z: 0 } as const;
export const PYLON = { x: 1.12, foot: PAD + 0.24, top: PAD + 1.0, inset: 0.11, beacon: 1.23, beaconIn: 0.18 } as const;
const RIM = { r: 0.78, y: PAD + 0.28 } as const;
const STEPS = 5;
const RIM_LAMPS = 12;

const BEAM_RANGE = 75;
const GLOW_RANGE = 260;
/** A lamp never gets smaller on the screen than this share of its distance. */
const FAR_GLOW = 0.0075;

const GLOWS = 320;
const BEAMS = 48;
const POOLS = 12;
const POOL_CELLS = 8;

const FOG = /* glsl */ `
#include <fog_pars_fragment>
float thHaze() {
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      return exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      return 1.0 - smoothstep(fogNear, fogFar, vFogDepth);
    #endif
  #else
    return 1.0;
  #endif
}
`;

/** A defence as this module sees it. */
export interface Post {
  readonly id: EntityId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly look: Look;
  /** The enemy it watches, 0..1 how alarmed it is, and seconds until it looks round again. */
  watch: EntityId | null;
  alert: number;
  lookIn: number;
  /** Seconds since its superweapon left, Infinity = it is in its silo. */
  launchS: number;
}

const quad = () => {
  const g = new InstancedBufferGeometry();
  const plane = new PlaneGeometry(2, 2);
  g.index = plane.index;
  g.setAttribute('position', plane.attributes.position);
  return g;
};

/** Per-instance numbers that are written anew every frame. */
class Rows {
  readonly attribute: InstancedBufferAttribute;
  constructor(g: InstancedBufferGeometry, name: string, capacity: number) {
    this.attribute = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(DynamicDrawUsage);
    g.setAttribute(name, this.attribute);
  }
  set(i: number, a: number, b: number, c: number, d: number): void {
    this.attribute.setXYZW(i, a, b, c, d);
  }
  flush(n: number): void {
    this.attribute.clearUpdateRanges();
    this.attribute.addUpdateRange(0, n * 4);
    this.attribute.needsUpdate = true;
  }
}

const material = (vertexShader: string, fragmentShader: string) =>
  new ShaderMaterial({
    uniforms: UniformsUtils.clone(UniformsLib.fog),
    vertexShader: `#include <fog_pars_vertex>\n${vertexShader}`,
    fragmentShader: `${FOG}\n${fragmentShader}`,
    transparent: true,
    depthWrite: false,
    fog: true,
    blending: AdditiveBlending,
  });

export class Threat {
  readonly object = new Group();
  private readonly glowGeometry = quad();
  private readonly glowAt = new Rows(this.glowGeometry, 'iAt', GLOWS);
  private readonly glowLook = new Rows(this.glowGeometry, 'iGlow', GLOWS);
  private readonly glows: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly beamGeometry = new InstancedBufferGeometry();
  private readonly beamFrom: Rows;
  private readonly beamTo: Rows;
  private readonly beamLook: Rows;
  private readonly beams: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly poolGeometry = new BufferGeometry();
  private readonly poolAt: BufferAttribute;
  private readonly poolLook: BufferAttribute;
  private readonly pools: Mesh<BufferGeometry, ShaderMaterial>;
  private nGlow = 0;
  private nBeam = 0;
  private nPool = 0;
  private readonly at = new Vector3();
  private readonly eye = new Vector3();
  private frame: Frame | null = null;
  /** 0 = day, 1 = dark enough for searchlights. */
  private dark = 0;
  private seconds = 0;

  constructor(private readonly ctx: ModuleContext) {
    this.glows = new Mesh(
      this.glowGeometry,
      material(
        /* glsl */ `
        attribute vec4 iAt;   // place, radius
        attribute vec4 iGlow; // colour
        varying vec2 vAt;
        varying vec3 vGlow;
        void main() {
          vAt = position.xy;
          vGlow = iGlow.rgb;
          vec4 mvPosition = modelViewMatrix * vec4(iAt.xyz, 1.0);
          // In front of the fitting it shines from.
          mvPosition.xyz *= 1.0 - 0.06 / max(0.2, -mvPosition.z);
          mvPosition.xy += position.xy * iAt.w;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
        /* glsl */ `
        varying vec2 vAt;
        varying vec3 vGlow;
        void main() {
          float d = length(vAt);
          if (d > 1.0) discard;
          float halo = (1.0 - d) * (1.0 - d);
          float core = smoothstep(0.3, 0.12, d);
          gl_FragColor = vec4((vGlow * (halo * 0.5 + core)) * thHaze(), 1.0);
        }`,
      ),
    );

    const cone = new CylinderGeometry(1, 1, 1, 20, 1, true);
    this.beamGeometry.index = cone.index;
    this.beamGeometry.setAttribute('position', cone.attributes.position);
    this.beamFrom = new Rows(this.beamGeometry, 'iFrom', BEAMS);
    this.beamTo = new Rows(this.beamGeometry, 'iTo', BEAMS);
    this.beamLook = new Rows(this.beamGeometry, 'iGlow', BEAMS);
    this.beams = new Mesh(
      this.beamGeometry,
      material(
        /* glsl */ `
        attribute vec4 iFrom; // where it starts, radius there
        attribute vec4 iTo;   // where it ends, radius there
        attribute vec4 iGlow; // colour
        varying float vAlong;
        varying vec3 vOut;
        varying vec3 vSeen;
        varying vec3 vGlow;
        void main() {
          vAlong = position.y + 0.5;
          vGlow = iGlow.rgb;
          vec3 way = normalize(iTo.xyz - iFrom.xyz);
          vec3 u = normalize(cross(abs(way.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0), way));
          vec3 v = cross(way, u);
          vec3 side = u * position.x + v * position.z;
          vec4 mvPosition = modelViewMatrix * vec4(mix(iFrom.xyz, iTo.xyz, vAlong) + side * mix(iFrom.w, iTo.w, vAlong), 1.0);
          vOut = (modelViewMatrix * vec4(side, 0.0)).xyz;
          // Across the beam only: seen from the end it is as bright as from the side.
          vec3 axis = (modelViewMatrix * vec4(way, 0.0)).xyz;
          vec3 seen = normalize(-mvPosition.xyz);
          vSeen = seen - axis * dot(seen, axis);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
        /* glsl */ `
        varying float vAlong;
        varying vec3 vOut;
        varying vec3 vSeen;
        varying vec3 vGlow;
        void main() {
          float across = abs(dot(normalize(vOut), normalize(vSeen + 1e-5)));
          float fade = (1.0 - vAlong) * (1.0 - vAlong) * 0.9 + 0.1 * (1.0 - vAlong);
          gl_FragColor = vec4(vGlow * pow(across, 8.0) * fade * smoothstep(0.0, 0.02, vAlong) * thHaze(), 1.0);
        }`,
      ),
    );
    this.beams.material.side = DoubleSide;

    const side = POOL_CELLS + 1;
    this.poolAt = new BufferAttribute(new Float32Array(POOLS * side * side * 3), 3).setUsage(DynamicDrawUsage);
    this.poolLook = new BufferAttribute(new Float32Array(POOLS * side * side * 3), 3).setUsage(DynamicDrawUsage);
    const index: number[] = [];
    for (let p = 0; p < POOLS; p++)
      for (let j = 0; j < POOL_CELLS; j++)
        for (let i = 0; i < POOL_CELLS; i++) {
          const a = p * side * side + j * side + i;
          index.push(a, a + side, a + 1, a + 1, a + side, a + side + 1);
        }
    this.poolGeometry.setIndex(index);
    this.poolGeometry.setAttribute('position', this.poolAt);
    this.poolGeometry.setAttribute('aPool', this.poolLook);
    this.pools = new Mesh(
      this.poolGeometry,
      material(
        /* glsl */ `
        attribute vec3 aPool; // place in the pool, strength
        varying vec3 vPool;
        void main() {
          vPool = aPool;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
        /* glsl */ `
        varying vec3 vPool;
        void main() {
          float d = length(vPool.xy);
          float lit = smoothstep(1.0, 0.55, d) * (0.7 + 0.3 * smoothstep(0.7, 0.0, d));
          gl_FragColor = vec4(vec3(1.0, 0.95, 0.82) * lit * vPool.z * thHaze(), 1.0);
        }`,
      ),
    );
    // Lights what lies under it: the ground's own colour comes up.
    Object.assign(this.pools.material, { blending: CustomBlending, blendSrc: DstColorFactor, blendDst: OneFactor, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    for (const m of [this.pools, this.beams, this.glows]) {
      m.frustumCulled = false;
      m.visible = false;
      m.renderOrder = 4;
      this.object.add(m);
    }
  }

  begin(frame: Frame, seconds: number): void {
    this.nGlow = this.nBeam = this.nPool = 0;
    this.frame = frame;
    this.seconds = seconds;
    this.eye.copy(frame.camera.position);
    this.dark = Math.min(1, Math.max(0, (1 - this.ctx.env.daylight - 0.35) / 0.35));
  }

  end(): void {
    const show = (m: Mesh, n: number) => (m.visible = n > 0);
    if (show(this.glows, this.nGlow)) {
      this.glowGeometry.instanceCount = this.nGlow;
      this.glowAt.flush(this.nGlow);
      this.glowLook.flush(this.nGlow);
    }
    if (show(this.beams, this.nBeam)) {
      this.beamGeometry.instanceCount = this.nBeam;
      for (const r of [this.beamFrom, this.beamTo, this.beamLook]) r.flush(this.nBeam);
    }
    if (show(this.pools, this.nPool)) {
      this.poolGeometry.setDrawRange(0, this.nPool * POOL_CELLS * POOL_CELLS * 6);
      this.poolAt.needsUpdate = this.poolLook.needsUpdate = true;
    }
    this.frame = null;
  }

  private glow(x: number, y: number, z: number, size: number, r: number, g: number, b: number): void {
    if (this.nGlow === GLOWS) return;
    const far = this.at.set(x, y, z).distanceTo(this.eye);
    if (far > GLOW_RANGE) return;
    const i = this.nGlow++;
    this.glowAt.set(i, x, y, z, Math.max(size, far * FAR_GLOW));
    this.glowLook.set(i, r, g, b, 0);
  }

  private beam(x: number, y: number, z: number, dx: number, dy: number, dz: number, length: number, from: number, to: number, r: number, g: number, b: number): void {
    if (this.nBeam === BEAMS) return;
    const i = this.nBeam++;
    this.beamFrom.set(i, x, y, z, from);
    this.beamTo.set(i, x + dx * length, y + dy * length, z + dz * length, to);
    this.beamLook.set(i, r, g, b, 0);
  }

  /** Light on the ground at (x, z), only where the player sees the ground. */
  private pool(x: number, z: number, radius: number, strength: number): void {
    const { frame } = this;
    if (this.nPool === POOLS || !frame) return;
    const { terrain } = this.ctx;
    const side = POOL_CELLS + 1;
    let v = this.nPool++ * side * side;
    for (let j = 0; j < side; j++) {
      for (let i = 0; i < side; i++, v++) {
        const [u, w] = [(i / POOL_CELLS) * 2 - 1, (j / POOL_CELLS) * 2 - 1];
        const [px, pz] = [x + u * radius, z + w * radius];
        this.poolAt.setXYZ(v, px, Math.max(terrain.heightAt(px, pz), terrain.waterLevel) + 0.025, pz);
        this.poolLook.setXYZ(v, u, w, frame.seesPoint(px, pz) ? strength : 0);
      }
    }
  }

  // -------------------------------------------------------------------------
  // Defences
  // -------------------------------------------------------------------------

  /** Look round for the nearest enemy in sight this defence could shoot at, and grow alarmed or calm down. */
  guard(b: Post, e: Entity, frame: Frame, sinceShot: number): void {
    b.lookIn -= frame.dt;
    if (b.lookIn <= 0) {
      b.lookIn += WATCH_EVERY_S * (0.8 + 0.4 * b.look.seed);
      b.watch = e.complete ? this.nearestFoe(b, e, frame) : null;
    }
    const alarmed = b.watch !== null || sinceShot < SHOT_ALERT_S;
    b.alert = Math.min(1, Math.max(0, b.alert + (alarmed ? frame.dt * 3 : -frame.dt / STAND_DOWN_S)));
  }

  private nearestFoe(b: Post, e: Entity, frame: Frame): EntityId | null {
    const weapon = frame.sim.getStructureDef(e)?.weapon;
    if (!weapon) return null;
    let least = weapon.rangeTiles + WATCH_BEYOND;
    let found: EntityId | null = null;
    for (const o of frame.units) {
      if (o.ownerId === e.ownerId || o.hp <= 0 || o.transportId !== null || !weapon.targets.includes(o.layer)) continue;
      const d = Math.hypot(o.x / SUBTILES_PER_TILE - b.x, o.y / SUBTILES_PER_TILE - b.z);
      if (d >= least || !frame.sim.isHostile(e.ownerId, o.ownerId)) continue;
      least = d;
      found = o.id;
    }
    return found;
  }

  /** Warning lamp and searchlight of a gun or a missile launcher. `aim`: what it points at, if anything. */
  defence(b: Post, missile: boolean, aim: Readonly<Vector3> | null): void {
    const { look } = b;
    if (look.light < 0.05) return;
    const calm = this.frame!.reducedMotion;
    const [c, s] = [Math.cos(look.yaw), Math.sin(look.yaw)];
    const fit = missile ? LAUNCHER_LIGHT : TURRET_LIGHT;
    const [x, y, z] = [b.x + fit.x * c, b.y + fit.y, b.z + fit.x * s];
    if (b.alert > 0.02) {
      const pulse = calm ? 0.7 : 0.25 + 0.75 * Math.max(0, Math.sin(this.seconds * 9 + look.seed * 6)) ** 2;
      const k = b.alert * pulse * look.light * 2.4;
      this.glow(b.x - 0.16 * c, y - 0.01, b.z - 0.16 * s, 0.1, k, k * 0.07, k * 0.03);
    }
    const k = this.dark * look.light;
    if (k < 0.02 || this.at.set(b.x, b.y, b.z).distanceTo(this.eye) > BEAM_RANGE) return;
    const keen = 0.55 + 0.45 * b.alert;
    const sway = calm ? 0 : this.seconds;
    let [dx, dy, dz] = [c, 0, s];
    let length: number;
    if (aim) {
      this.at.subVectors(aim, this.at.set(x, y, z));
      length = Math.max(0.5, this.at.length());
      this.at.divideScalar(length);
      [dx, dy, dz] = [this.at.x, this.at.y, this.at.z];
    } else if (missile) {
      // Combing the sky.
      const up = 0.95 + 0.25 * Math.sin(sway * 0.31 + look.seed * 9);
      const turn = look.yaw + 0.7 * Math.sin(sway * 0.23 + look.seed * 5);
      [dx, dy, dz] = [Math.cos(turn) * Math.cos(up), Math.sin(up), Math.sin(turn) * Math.cos(up)];
      length = 0;
    } else {
      const reach = 3.4 + 1.3 * Math.sin(sway * 0.4 + look.seed * 7);
      const [gx, gz] = [b.x + c * reach, b.z + s * reach];
      this.at.set(gx, this.ctx.terrain.heightAt(gx, gz), gz).sub(this.eyeOf(x, y, z));
      length = this.at.length();
      this.at.divideScalar(length);
      [dx, dy, dz] = [this.at.x, this.at.y, this.at.z];
    }
    this.glow(x, y, z, 0.12, 2.6 * k, 2.5 * k, 2.1 * k);
    const open = missile ? 0.045 : 0.11;
    const air = k * keen * (missile ? 0.24 : 0.17);
    const drawn = missile ? Math.max(length * 1.15, 15) : length;
    this.beam(x, y, z, dx, dy, dz, drawn, 0.045, 0.045 + drawn * open * 1.25, air, air * 0.96, air * 0.84);
    if (length === 0 || dy > 0.05) return;
    const radius = Math.max(0.55, 0.05 + length * open * 1.6);
    this.pool(x + dx * length, z + dz * length, radius, 5.5 * k * keen);
  }

  private readonly lamp = new Vector3();
  private eyeOf(x: number, y: number, z: number): Vector3 {
    return this.lamp.set(x, y, z);
  }

  // -------------------------------------------------------------------------
  // Superweapons
  // -------------------------------------------------------------------------

  /** `share` 0..1 charged, `left` seconds to go. */
  silo(b: Post, share: number, left: number): void {
    const { look } = b;
    const on = look.light;
    if (on > 0.03) {
      const calm = this.frame!.reducedMotion;
      const ready = left <= 0;
      const final = left < FINAL_S;
      // The nearer to zero, the faster everything pulses.
      const hz = ready ? 2.6 : final ? 0.7 + 1.3 * (1 - left / FINAL_S) : 0.4;
      const beat = calm ? 0.8 : 0.5 + 0.5 * Math.sin(this.seconds * hz * Math.PI * 2);
      const day = 1.5 - this.dark * 0.9;
      const [r, g, blue] = final ? [1, 0.07, 0.03] : [1, 0.42, 0.06];
      const lit = share * STEPS;
      for (let p = 0; p < 4; p++) {
        const [sx, sz] = [p === 0 || p === 3 ? -1 : 1, p < 2 ? -1 : 1];
        const inward = Math.SQRT1_2;
        for (let i = 0; i < STEPS; i++) {
          const level = Math.min(1, Math.max(0, lit - i));
          if (level <= 0) break;
          const f = i / (STEPS - 1);
          // The pylons lean in towards the silo.
          const at = PYLON.x - (PYLON.inset + 0.07 * f * f) * inward;
          const k = on * day * (level < 1 && !ready ? level * (0.25 + beat) : ready ? 0.5 + beat : 1);
          this.glow(b.x + sx * at, b.y + PYLON.foot + (PYLON.top - PYLON.foot) * f, b.z + sz * at, 0.085, r * k, g * k, blue * k);
        }
        const tip = PYLON.x - PYLON.beaconIn * inward;
        const k = on * day * (final ? 0.4 + 2.2 * beat : 0.8 * beat);
        this.glow(b.x + sx * tip, b.y + PYLON.beacon, b.z + sz * tip, final ? 0.24 : 0.14, k, k * 0.06, k * 0.03);
      }
      if (final) {
        const count = ready ? RIM_LAMPS : Math.ceil((1 - left / FINAL_S) * RIM_LAMPS);
        const chase = calm ? 0 : Math.floor(this.seconds * 14) % RIM_LAMPS;
        for (let i = 0; i < count; i++) {
          const a = (i / RIM_LAMPS) * Math.PI * 2 - Math.PI / 2;
          const k = on * day * (ready ? (i === chase || i === (chase + 6) % RIM_LAMPS ? 2.4 : 0.6) : i === count - 1 ? 0.4 + 1.6 * beat : 1);
          this.glow(b.x + Math.cos(a) * RIM.r, b.y + RIM.y, b.z + Math.sin(a) * RIM.r, 0.075, k, k * 0.07, k * 0.03);
        }
      }
      // Light from inside the open silo, up through the steam.
      const shaft = look.door * on * (0.02 + 0.16 * this.dark) * (0.75 + 0.25 * beat);
      if (shaft > 0.01) this.beam(b.x, b.y + PAD + 0.1, b.z, 0, 1, 0, 4 + 5 * this.dark, 0.48, 0.9, shaft, shaft * 0.16, shaft * 0.05);
      if (this.dark > 0.05 && this.at.set(b.x, b.y, b.z).distanceTo(this.eye) < BEAM_RANGE * 2) {
        for (const side of [-1, 1]) {
          const t = calm ? 0 : this.seconds * (final ? 0.7 : 0.25) + side;
          const [lean, turn] = [0.3 + 0.16 * Math.sin(t * 0.9), t * side];
          const k = this.dark * on * (final ? 0.2 : 0.12);
          this.beam(b.x + side * 1.12, b.y + PAD + 1.1, b.z - 1.12, Math.cos(turn) * Math.sin(lean), Math.cos(lean), Math.sin(turn) * Math.sin(lean), 18, 0.05, 0.75, k, k * 0.95, k * 0.85);
        }
      }
    }
  }

  /** Fire, light and smoke of a weapon that left `b` `b.launchS` seconds ago. */
  launch(b: Post, smoke: Smoke): void {
    const t = b.launchS;
    if (t > TRAIL_S || this.frame!.reducedMotion) return;
    const { windX, windZ } = this.ctx.env;
    const mouth = b.y + PAD + 0.25;
    smoke.launch(b.x, mouth, b.z, t, THRUST, FLIGHT_S, TRAIL_S, windX * 0.5, windZ * 0.5, b.look.seed);
    if (t >= FLIGHT_S) return;
    const y = mouth - 0.3 + climb(t);
    const k = Math.min(1, t * 8) * (0.85 + 0.15 * Math.sin(t * 71));
    this.glow(b.x, y - 0.15, b.z, 0.95, 5 * k, 2.6 * k, 0.9 * k);
    this.glow(b.x, y - 0.5, b.z, 0.55, 4 * k, 1.5 * k, 0.4 * k);
    this.beam(b.x, y, b.z, 0, -1, 0, Math.min(2.6, 0.7 + climb(t)), 0.17, 0.3, 3.4 * k, 1.7 * k, 0.6 * k);
    const ground = Math.max(0, 1 - t / 1.6);
    if (ground > 0) this.pool(b.x, b.z, 5.5, ground * k * (0.7 + 6 * this.dark));
  }

  dispose(): void {
    for (const m of [this.glows, this.beams, this.pools]) {
      m.geometry.dispose();
      m.material.dispose();
    }
  }
}
