/**
 * The events on the map (`state.mapEvents`), which every nation knows about: crates that float down on
 * parachutes, a satellite that burns through the sky and lies there broken, the corridor's stakes, and flares
 * so that a place can be found from the ground.
 */

import {
  BoxGeometry,
  BufferAttribute,
  Color,
  CylinderGeometry,
  Euler,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { MAP_EVENTS } from '@/config/mapEvents';
import { TICK_RATE_HZ } from '@/shared/types';
import type { MapEvent } from '@/engine';
import type { Frame } from '../contract';
import { explode, shockwave } from './blasts';
import { BORDER } from './marks';
import { PUFF } from './particles';
import { between, rand, spread } from './random';
import type { Stage } from './stage';

const TAU = Math.PI * 2;
const NOBODY = 0xf2b544;
/** Seconds a crate hangs in the air, and its height when it is let go (tiles). */
const FALL_S = 11;
const FALL_FROM = 15;
/** Seconds the satellite is seen coming, and where from. */
const STREAK_S = 4.5;
const STREAK_UP = 85;
const STREAK_SIDE = 70;
const STAKES = 14;

const piece = (g: BufferGeometry, hex: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): BufferGeometry => {
  const flat = g.index ? g.toNonIndexed() : g;
  if (flat !== g) g.dispose();
  flat.applyMatrix4(new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(1, 1, 1)));
  const c = new Color(hex);
  const n = flat.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  flat.setAttribute('color', new BufferAttribute(colors, 3));
  flat.deleteAttribute('uv');
  return flat;
};
const box = (hex: number, w: number, h: number, d: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => piece(new BoxGeometry(w, h, d), hex, x, y, z, rx, ry, rz);
const rod = (hex: number, r: number, l: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0, sides = 8) => piece(new CylinderGeometry(r, r, l, sides), hex, x, y, z, rx, ry, rz);
const merged = (parts: BufferGeometry[]): BufferGeometry => {
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
};

/** A pallet with four strapped cases, about a metre and a half across. */
function crateGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  for (const z of [-0.15, 0, 0.15]) parts.push(box(0x7a5c38, 0.44, 0.03, 0.05, 0, 0.015, z));
  for (let i = 0; i < 5; i++) parts.push(box(0x8d6d45, 0.07, 0.015, 0.4, -0.18 + i * 0.09, 0.038, 0));
  const cases: [number, number, number, number][] = [[0x56603c, -0.1, 0.12, -0.09], [0x4f5838, 0.105, 0.12, -0.09], [0x5b6540, -0.1, 0.12, 0.095], [0x525c3a, 0.105, 0.12, 0.095]];
  for (const [c, x, y, z] of cases) {
    parts.push(box(c, 0.195, 0.145, 0.175, x, y, z), box(0x3c4429, 0.2, 0.018, 0.18, x, y + 0.045, z));
    for (const s of [-1, 1]) parts.push(box(0x9a9a8e, 0.02, 0.03, 0.006, x + s * 0.05, y + 0.035, z + Math.sign(z) * 0.09));
  }
  parts.push(box(0x5f6a45, 0.24, 0.1, 0.2, 0.01, 0.245, 0, 0, 0.12), box(0xd9d5c4, 0.1, 0.004, 0.1, 0.01, 0.297, 0, 0, 0.12));
  // Orange webbing over the whole load.
  for (const x of [-0.1, 0.105]) parts.push(box(0xd0601c, 0.028, 0.006, 0.4, x, 0.2, 0), box(0xd0601c, 0.028, 0.16, 0.006, x, 0.12, 0.186), box(0xd0601c, 0.028, 0.16, 0.006, x, 0.12, -0.182));
  return merged(parts);
}

/** Round cargo canopy with its lines, hung from the top of the crate. */
function canopyGeometry(): BufferGeometry {
  const dome = new SphereGeometry(0.78, 28, 8, 0, TAU, 0, Math.PI * 0.44);
  const p = dome.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 1 + 0.05 * Math.cos(Math.atan2(p.getZ(i), p.getX(i)) * 14);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * 0.72 + 0.95, p.getZ(i) * k);
  }
  dome.computeVertexNormals();
  const cloth = piece(dome, 0xc9c3ad, 0, 0, 0);
  // Every other pair of gores is orange.
  const at = cloth.attributes.position;
  const colors = cloth.attributes.color;
  const orange = new Color(0xc4571b);
  for (let i = 0; i < at.count; i += 3) {
    const x = at.getX(i) + at.getX(i + 1) + at.getX(i + 2);
    const z = at.getZ(i) + at.getZ(i + 1) + at.getZ(i + 2);
    if (Math.floor(((Math.atan2(z, x) + Math.PI) / TAU) * 7) % 2 === 0) for (let k = 0; k < 3; k++) colors.setXYZ(i + k, orange.r, orange.g, orange.b);
  }
  const parts = [cloth];
  const up = new Vector3(0, 1, 0);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * TAU;
    const from = new Vector3(Math.cos(a) * 0.08, 0.3, Math.sin(a) * 0.08);
    const dir = new Vector3(Math.cos(a) * 0.76, 1.08, Math.sin(a) * 0.76).sub(from);
    const line = new CylinderGeometry(0.0035, 0.0035, dir.length(), 3).toNonIndexed();
    line.applyQuaternion(new Quaternion().setFromUnitVectors(up, dir.clone().normalize()));
    parts.push(piece(line, 0xa8a390, from.x + dir.x / 2, from.y + dir.y / 2, from.z + dir.z / 2));
  }
  return merged(parts);
}

/** What is left of a satellite: a scorched foil body on its side, one wing of panels bent up, one torn off, the dish. */
function satelliteGeometry(): BufferGeometry {
  const foil = 0xb08a3a;
  const parts: BufferGeometry[] = [
    box(foil, 0.62, 0.42, 0.44, 0, 0.13, 0, 0.18, 0.3, 0.42),
    box(0x2a2622, 0.3, 0.44, 0.46, -0.2, 0.05, 0.07, 0.18, 0.3, 0.42),
    box(0xd8d5cc, 0.05, 0.3, 0.3, 0.3, 0.28, -0.08, 0.18, 0.3, 0.42),
    rod(0x8c8e90, 0.018, 0.5, 0.05, 0.36, -0.34, 0.9, 0.2, 0.2),
    rod(0x4a4a4a, 0.07, 0.12, -0.36, 0.02, 0.18, 0, 0.3, 1.9, 14),
    rod(0x8c8e90, 0.008, 0.62, 0.32, 0.52, 0.1, 0.25, 0, -0.5),
  ];
  const panel = (x: number, y: number, z: number, rx: number, ry: number, rz: number, burnt = false) => {
    parts.push(box(0x9fa2a4, 0.36, 0.014, 0.3, x, y, z, rx, ry, rz));
    const turn = new Quaternion().setFromEuler(new Euler(rx, ry, rz));
    for (let i = 0; i < 6; i++) {
      const o = new Vector3(((i % 3) - 1) * 0.115, 0.009, i < 3 ? -0.07 : 0.07).applyQuaternion(turn);
      parts.push(box(burnt && i % 2 ? 0x17171a : 0x16305e, 0.105, 0.006, 0.125, x + o.x, y + o.y, z + o.z, rx, ry, rz));
    }
  };
  panel(0.12, 0.52, -0.5, 1.0, 0.2, 0.15);
  panel(0.2, 0.76, -0.68, 0.75, 0.3, 0.35, true);
  panel(-0.55, 0.05, 0.75, 0.1, 0.8, -0.08, true);
  panel(0.85, 0.05, 0.42, -0.12, -0.5, 0.1);
  const dish = new SphereGeometry(0.24, 20, 6, 0, TAU, 0, Math.PI * 0.32);
  parts.push(piece(dish, 0xdedbd0, 0.62, 0.06, -0.36, 2.5, 0, 0.5));
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const r = 0.5 + i * 0.12;
    parts.push(box(i % 3 ? 0x26231f : foil, 0.05 + (i % 4) * 0.03, 0.02, 0.07, Math.cos(a) * r, 0.015, Math.sin(a) * r, 0.2 * i, a, 0.15));
  }
  return merged(parts);
}

/** A steel stake with a lamp housing. The cloth is a part of its own, in the holder's colour. */
const stakeGeometry = () => merged([rod(0x3a3c3e, 0.012, 0.8, 0, 0.4, 0), rod(0xd8d6cc, 0.0135, 0.1, 0, 0.62, 0), rod(0x222426, 0.025, 0.05, 0, 0.81, 0)]);
const flagGeometry = () => merged([box(0xffffff, 0.24, 0.14, 0.006, 0.13, 0.7, 0)]);

/** The flags of one zone: whoever holds it colours them. */
const banner = () => new MeshStandardMaterial({ color: NOBODY, roughness: 0.85, side: 2 });

/** What one event has on the field. */
interface Scene {
  readonly event: MapEvent;
  readonly group: Group;
  readonly crates: Mesh[];
  readonly canopies: Mesh[];
  readonly flags: MeshStandardMaterial | null;
  readonly wreck: Mesh | null;
  readonly heading: number;
  taken: number;
  landed: boolean;
  plane: boolean;
  ringAt: number;
  owed: number;
}

export class Prizes {
  readonly object = new Group();
  private readonly scenes: Scene[] = [];
  private readonly material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.74, metalness: 0.08 });
  private readonly metal = new MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.45 });
  private readonly cloth = new MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: 2 });
  private readonly flag = banner();
  private readonly shapes = new Map<string, BufferGeometry>();
  private readonly tint = new Color();

  constructor(private readonly st: Stage) {
    // Never drawn: with them the programs are made behind the loading screen and not when the first prize is announced (warmup.ts).
    const samples = [this.material, this.metal, this.cloth, this.flag].map((m) => new Mesh(this.shape('crate', crateGeometry), m));
    for (const s of samples) {
      s.castShadow = true;
      s.visible = false;
      this.object.add(s);
    }
  }

  update(frame: Frame): void {
    const events = frame.state.mapEvents;
    for (let i = this.scenes.length - 1; i >= 0; i--) {
      const s = this.scenes[i];
      if (events.includes(s.event)) continue;
      this.object.remove(s.group);
      s.flags?.dispose();
      this.scenes.splice(i, 1);
    }
    for (const e of events) {
      const s = this.scenes.find((o) => o.event === e) ?? this.enter(e, frame);
      const left = (e.startTick - frame.state.tick - frame.alpha) / TICK_RATE_HZ;
      if (e.kind === 'supply') this.supply(s, left, frame);
      else if (e.kind === 'satellite') this.satellite(s, left, frame);
      else if (e.kind === 'zone') this.zone(s, frame);
      else if (left > 0) this.flare(s, e.x + 0.5, e.y + 0.5, 1, 0.42, 0.1, frame.dt);
    }
  }

  private shape(name: string, make: () => BufferGeometry): BufferGeometry {
    let g = this.shapes.get(name);
    if (!g) this.shapes.set(name, (g = make()));
    return g;
  }

  private enter(event: MapEvent, frame: Frame): Scene {
    const st = this.st;
    const group = new Group();
    const put = (g: BufferGeometry, m: MeshStandardMaterial, shadow = true): Mesh => {
      const mesh = new Mesh(g, m);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    };
    const crates: Mesh[] = [];
    const canopies: Mesh[] = [];
    let flags: MeshStandardMaterial | null = null;
    let wreck: Mesh | null = null;
    const [x, z] = [event.x + 0.5, event.y + 0.5];
    if (event.kind === 'supply') {
      event.crates.forEach((c, i) => {
        const crate = put(this.shape('crate', crateGeometry), this.material);
        crate.scale.setScalar(1.35);
        crate.rotation.y = i * 2.1 + event.id;
        const canopy = put(this.shape('canopy', canopyGeometry), this.cloth);
        canopy.scale.setScalar(1.35);
        crate.visible = canopy.visible = false;
        crate.position.set(c.x + 0.5, 0, c.y + 0.5);
        crates.push(crate);
        canopies.push(canopy);
      });
    } else if (event.kind === 'satellite') {
      wreck = put(this.shape('satellite', satelliteGeometry), this.metal);
      wreck.position.set(x, st.ground(x, z), z);
      wreck.rotation.y = event.id * 1.7;
      wreck.scale.setScalar(1.25);
      wreck.visible = false;
    } else if (event.kind === 'zone') {
      flags = banner();
      const r = MAP_EVENTS.zone.radiusTiles + 0.5;
      for (let i = 0; i < STAKES; i++) {
        const a = (i / STAKES) * TAU;
        const [px, pz] = [x + Math.cos(a) * r, z + Math.sin(a) * r];
        if (st.isWater(px, pz)) continue;
        const stake = put(this.shape('stake', stakeGeometry), this.metal);
        const flag = put(this.shape('flag', flagGeometry), flags);
        stake.position.set(px, st.ground(px, pz), pz);
        flag.position.copy(stake.position);
        flag.rotation.y = a + 0.6;
        stake.scale.setScalar(1.3);
        flag.scale.setScalar(1.3);
        crates.push(flag);
      }
    }
    this.object.add(group);
    const s: Scene = {
      event,
      group,
      crates,
      canopies,
      flags,
      wreck,
      heading: event.id * 2.4,
      taken: event.crates.filter((c) => c.takenBy !== null).length,
      landed: frame.state.tick > event.startTick + TICK_RATE_HZ,
      plane: frame.state.tick > event.startTick - (FALL_S - 2) * TICK_RATE_HZ,
      ringAt: 0,
      owed: 0,
    };
    this.scenes.push(s);
    return s;
  }

  private supply(s: Scene, left: number, frame: Frame): void {
    const st = this.st;
    const { event: e } = s;
    const [x, z] = [e.x + 0.5, e.y + 0.5];
    if (!s.plane && left < FALL_S + 1.2) {
      s.plane = true;
      if (!st.calm) {
        const [dx, dz] = [Math.cos(s.heading), Math.sin(s.heading)];
        const y = st.ground(x, z) + FALL_FROM + 2.4;
        const p = st.bodies.launch('transport', st.now, 9, 2.4, x - dx * 24, y, z - dz * 24, x + dx * 96, y + 7, z + dz * 96);
        p.level = false;
      }
    }
    for (let i = 0; i < e.crates.length; i++) {
      const c = e.crates[i];
      const crate = s.crates[i];
      const canopy = s.canopies[i];
      if (c.takenBy !== null) {
        if (crate.visible) {
          const { x: cx, y: cy, z: cz } = crate.position;
          st.sparks(cx, cy + 0.3, cz, 14, 2, 0.6, 0.9);
          st.glow(cx, cy + 0.3, cz, 0.9, 0.35, 2.2, 1.5, 0.5);
          st.dust(cx, cz, 10, 0.5, 0.3, 0.9, 0.4);
        }
        crate.visible = canopy.visible = false;
        continue;
      }
      // One leaves the ramp after the other; the last is down when the drop begins.
      const own = Math.max(0, left - (e.crates.length - 1 - i) * 0.35);
      const [gx, gz] = [c.x + 0.5, c.y + 0.5];
      const ground = st.ground(gx, gz);
      const k = Math.min(1, own / FALL_S);
      crate.visible = left < FALL_S;
      const swing = k > 0 ? Math.sin(st.now * 1.7 + i * 2) * 0.09 : 0;
      crate.position.set(gx - st.ctx.env.windX * own * 0.35, ground + k * FALL_FROM, gz - st.ctx.env.windZ * own * 0.35);
      crate.rotation.z = swing;
      const down = own <= 0;
      if (down && canopy.visible && !canopy.userData.down) {
        canopy.userData.down = true;
        canopy.userData.at = st.now;
        st.dust(gx, gz, 16, 0.7, 0.35, 1.3, 0.45);
      }
      // The canopy fills as it opens, and collapses beside the crate on the ground.
      const fallen = canopy.userData.down ? st.now - (canopy.userData.at as number) : 0;
      canopy.visible = crate.visible && fallen < 2.2 && (!down || canopy.visible);
      const open = Math.min(1, Math.max(0.15, (FALL_S - own) / 1.4));
      const flat = Math.min(1, fallen / 1.6);
      canopy.position.copy(crate.position);
      canopy.position.x += flat * 0.9;
      canopy.position.y -= flat * 0.35;
      canopy.rotation.set(0, i, swing + flat * 0.7);
      canopy.scale.set(1.35 * open, 1.35 * (1 - flat * 0.93), 1.35 * open);
    }
    if (left < FALL_S && e.overTick < 0) this.flare(s, x + 0.7, z + 0.5, 1, 0.3, 0.06, frame.dt);
  }

  private satellite(s: Scene, left: number, frame: Frame): void {
    const st = this.st;
    const { event: e } = s;
    const [x, z] = [e.x + 0.5, e.y + 0.5];
    const y = st.ground(x, z);
    if (!s.plane && left > 0 && left < STREAK_S && !st.calm) {
      s.plane = true;
      const [dx, dz] = [Math.cos(s.heading), Math.sin(s.heading)];
      for (const [k, size] of [[0, 2.4], [1, 1], [2, 1.3]]) {
        const lag = k * 0.16;
        const b = st.bodies.launch('hulk', st.now, left + lag * 0.4, size, x - dx * (STREAK_SIDE + k * 3), y + STREAK_UP + k * 5, z - dz * (STREAK_SIDE - k * 4), x + spread() * k, y, z + spread() * k);
        b.trail = 'burning';
        b.spin.set(3, 2, 4);
      }
    }
    if (left > 0 && left < STREAK_S && !st.calm) {
      const k = left / STREAK_S;
      const [fx, fy, fz] = [x - Math.cos(s.heading) * STREAK_SIDE * k, y + STREAK_UP * k, z - Math.sin(s.heading) * STREAK_SIDE * k];
      st.glow(fx, fy, fz, 3.2, 0.12, 8, 4.4, 1.6);
      if (rand() < frame.dt * 14) st.sparks(fx, fy, fz, 8, 5, 1.1, 0.2);
    }
    if (left <= 0 && !s.landed) {
      s.landed = true;
      explode(st, x, y, z, 1.7, { debris: 26, scorch: 60, smoke: 1.7, earth: true });
      shockwave(st, x, z, 9, 0.9, 1.3);
      st.shake(x, y, z, 1.4);
    }
    if (left > 0) return;
    s.wreck!.visible = e.overTick < 0 || frame.state.tick - e.overTick < 140;
    if (e.overTick >= 0) return;
    st.scorch(x, z, 2.1, 0.7, 0);
    this.ring(s, x, z, MAP_EVENTS.satellite.radiusTiles + 0.5, frame);
    s.owed += frame.dt * 4 * st.density;
    for (; s.owed >= 1; s.owed--) st.smoke(x - 0.25 + spread() * 0.3, y + 0.35, z + spread() * 0.3, 0, between(0.5, 0.9), 0, 0.1, between(0.5, 1), between(2.5, 4), 0.15, 0.38, 0.15, 0.35);
  }

  private zone(s: Scene, frame: Frame): void {
    const { event: e } = s;
    const [x, z] = [e.x + 0.5, e.y + 0.5];
    const here = e.overTick < 0 && frame.state.tick >= e.startTick;
    this.holder(e, frame);
    s.flags!.color.copy(this.tint);
    s.group.visible = e.overTick < 0;
    for (let i = 0; i < s.crates.length; i++) s.crates[i].rotation.y = -Math.atan2(this.st.ctx.env.windZ, this.st.ctx.env.windX) + Math.sin(this.st.now * 3 + i * 1.3) * 0.22;
    if (!here) return;
    this.ring(s, x, z, MAP_EVENTS.zone.radiusTiles + 0.5, frame);
    this.flare(s, x, z, this.tint.r, this.tint.g, this.tint.b, frame.dt);
  }

  /** Colour of whoever holds it, into `tint`: amber for nobody, white while rivals fight over it. */
  private holder(e: MapEvent, frame: Frame): void {
    if (e.contested) this.tint.set(0xf2efe6);
    else this.tint.set(e.holderId === null ? NOBODY : frame.colorOf(e.holderId));
  }

  private ring(s: Scene, x: number, z: number, radius: number, frame: Frame): void {
    const st = this.st;
    if (st.now < s.ringAt) return;
    s.ringAt = st.now + 0.55;
    this.holder(s.event, frame);
    st.marks.add(BORDER, st.now, x, z, radius, 1.1, 0.25 + this.tint.r * 1.2, 0.25 + this.tint.g * 1.2, 0.25 + this.tint.b * 1.2, 0.8);
  }

  /** Coloured signal smoke that leans with the wind. */
  private flare(s: Scene, x: number, z: number, r: number, g: number, b: number, dt: number): void {
    const st = this.st;
    const y = st.ground(x, z);
    s.owed += dt * 11 * st.density;
    for (; s.owed >= 1; s.owed--) {
      const p = st.seed(PUFF, x + spread() * 0.05, y + 0.08, z + spread() * 0.05, between(2.6, 4.6), 0.07, between(0.35, 0.75));
      p.vy = between(1.5, 2.1);
      p.vx = spread() * 0.15;
      p.vz = spread() * 0.15;
      p.drag = 0.5;
      p.lift = 0.12;
      p.wind = 1;
      p.fadeIn = 0.05;
      p.spin = spread() * 0.4;
      p.alpha = 0.5;
      const shade = between(0.65, 0.9);
      p.r = (0.08 + r * 0.8) * shade;
      p.g = (0.08 + g * 0.8) * shade;
      p.b = (0.08 + b * 0.8) * shade;
      p.ground = y;
      st.emit();
    }
    st.glow(x, y + 0.08, z, 0.22, 0.08, 1 + r * 5, 0.6 + g * 5, 0.4 + b * 5);
  }

  dispose(): void {
    for (const s of this.scenes) s.flags?.dispose();
    for (const g of this.shapes.values()) g.dispose();
    this.material.dispose();
    this.metal.dispose();
    this.cloth.dispose();
    this.flag.dispose();
  }
}
