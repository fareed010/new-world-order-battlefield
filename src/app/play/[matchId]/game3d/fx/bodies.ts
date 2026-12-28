/** Solid things that fly, fall or lie about: missiles, shells, bombs, debris, parachutes, aircraft and wrecks. */

import {
  BoxGeometry,
  BufferAttribute,
  Color,
  CylinderGeometry,
  DodecahedronGeometry,
  DynamicDrawUsage,
  Euler,
  Group,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  SphereGeometry,
  Vector3,
  type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bendAt } from './bore';
import { rand, spread } from './random';

export type Shape = 'missile' | 'shell' | 'bomb' | 'debris' | 'parachute' | 'jet' | 'transport' | 'drone' | 'hulk' | 'airframe';

const CAPACITY: Readonly<Record<Shape, number>> = { missile: 160, shell: 64, bomb: 32, debris: 320, parachute: 32, jet: 4, transport: 4, drone: 4, hulk: 48, airframe: 12 };

export const paint = (g: BufferGeometry, hex: number): BufferGeometry => {
  const flat = g.index ? g.toNonIndexed() : g;
  if (flat !== g) g.dispose();
  const c = new Color(hex);
  const n = flat.attributes.position.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) colors.set([c.r, c.g, c.b], i * 3);
  flat.setAttribute('color', new BufferAttribute(colors, 3));
  flat.deleteAttribute('uv');
  return flat;
};
export const box = (hex: number, l: number, h: number, w: number, x: number, y: number, z: number, yaw = 0, pitch = 0, roll = 0) => {
  const g = new BoxGeometry(l, h, w);
  g.applyMatrix4(new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(roll, yaw, pitch, 'YZX')), new Vector3(1, 1, 1)));
  return paint(g, hex);
};
/** A tube along +X. */
export const tube = (hex: number, r0: number, r1: number, l: number, x: number, y = 0, z = 0, sides = 10) => {
  const g = new CylinderGeometry(r1, r0, l, sides);
  g.rotateZ(-Math.PI / 2);
  g.translate(x, y, z);
  return paint(g, hex);
};
export const merge = (parts: BufferGeometry[]): BufferGeometry => {
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
};
/** A flat swept wing pair. */
export const wings = (hex: number, root: number, tip: number, span: number, sweep: number, x: number, y: number, thick = 0.02): BufferGeometry[] =>
  [1, -1].map((side) => {
    const g = new BoxGeometry(1, thick, 1);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const out = p.getZ(i) + 0.5;
      const chord = root + (tip - root) * out;
      p.setXYZ(i, x + p.getX(i) * chord - sweep * out, y + p.getY(i) * (1 - out * 0.5), side * out * span);
    }
    if (side < 0) {
      // Mirrored: turn the faces outwards again.
      const index = g.index!;
      for (let i = 0; i < index.count; i += 3) {
        const a = index.getX(i);
        index.setX(i, index.getX(i + 2));
        index.setX(i + 2, a);
      }
    }
    g.computeVertexNormals();
    return paint(g, hex);
  });

function build(shape: Shape): BufferGeometry {
  switch (shape) {
    case 'missile':
      return merge([tube(0xd8dad6, 0.022, 0.022, 0.2, 0), tube(0x3a3d3a, 0.022, 0.003, 0.06, 0.13), box(0x55584f, 0.05, 0.1, 0.006, -0.08, 0, 0), box(0x55584f, 0.05, 0.006, 0.1, -0.08, 0, 0)]);
    case 'shell':
      return merge([tube(0x6b6a4c, 0.02, 0.02, 0.07, 0), tube(0xa58a4a, 0.02, 0.002, 0.05, 0.06)]);
    case 'bomb':
      return merge([tube(0x4c5240, 0.05, 0.05, 0.2, 0, 0, 0, 14), tube(0x4c5240, 0.05, 0.008, 0.1, 0.15, 0, 0, 14), tube(0x4c5240, 0.015, 0.05, 0.12, -0.16, 0, 0, 14), box(0x3b3f33, 0.08, 0.15, 0.008, -0.2, 0, 0), box(0x3b3f33, 0.08, 0.008, 0.15, -0.2, 0, 0)]);
    case 'debris': {
      const g = new DodecahedronGeometry(0.06, 0);
      const p = g.attributes.position;
      for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * 1.4, p.getY(i) * 0.35, p.getZ(i) * (0.8 + 0.5 * Math.sign(p.getX(i))));
      g.computeVertexNormals();
      return paint(g, 0x23211f);
    }
    case 'parachute': {
      const canopy = new SphereGeometry(0.42, 20, 7, 0, Math.PI * 2, 0, Math.PI * 0.42);
      const p = canopy.attributes.position;
      // Gores: the cloth bellies out between its lines.
      for (let i = 0; i < p.count; i++) {
        const k = 1 + 0.045 * Math.cos(Math.atan2(p.getZ(i), p.getX(i)) * 10);
        p.setXYZ(i, p.getX(i) * k, p.getY(i) * 0.8 + 0.42, p.getZ(i) * k);
      }
      canopy.computeVertexNormals();
      const parts = [paint(canopy, 0x7d8266), box(0x3d4433, 0.07, 0.16, 0.09, 0, 0, 0), paint(new SphereGeometry(0.035, 8, 6).translate(0, 0.11, 0), 0x4a4d3c), box(0x343a2c, 0.035, 0.13, 0.03, 0, -0.13, 0.025), box(0x343a2c, 0.035, 0.13, 0.03, 0, -0.13, -0.025)];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const line = new CylinderGeometry(0.003, 0.003, 1, 3);
        const from = new Vector3(0, 0.08, 0);
        const to = new Vector3(Math.cos(a) * 0.4, 0.5, Math.sin(a) * 0.4);
        const dir = to.clone().sub(from);
        line.applyMatrix4(new Matrix4().compose(from.clone().add(to).multiplyScalar(0.5), new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.clone().normalize()), new Vector3(1, dir.length(), 1)));
        parts.push(paint(line, 0xb9b6a4));
      }
      return merge(parts);
    }
    case 'jet':
      return merge([
        tube(0x6f777d, 0.13, 0.11, 1.1, -0.05, 0, 0, 12),
        tube(0x5d656b, 0.11, 0.012, 0.6, 0.8, 0, 0, 12),
        paint(new SphereGeometry(0.09, 12, 8).scale(2.4, 0.9, 0.8).translate(0.5, 0.1, 0), 0x1b242b),
        ...wings(0x687076, 0.75, 0.22, 0.72, 0.42, -0.12, 0),
        ...wings(0x687076, 0.34, 0.14, 0.36, 0.2, -0.68, 0),
        box(0x5f676d, 0.34, 0.34, 0.02, -0.68, 0.22, 0.1, 0, 0, 0.3),
        box(0x5f676d, 0.34, 0.34, 0.02, -0.68, 0.22, -0.1, 0, 0, -0.3),
        tube(0x22262a, 0.1, 0.12, 0.12, -0.66, 0, 0, 12),
        box(0x4e555a, 0.4, 0.13, 0.13, 0.12, -0.05, 0.14),
        box(0x4e555a, 0.4, 0.13, 0.13, 0.12, -0.05, -0.14),
      ]);
    case 'transport': {
      const parts = [
        tube(0x737a72, 0.24, 0.24, 1.7, 0, 0, 0, 14),
        tube(0x6a716a, 0.24, 0.06, 0.4, 1.05, -0.03, 0, 14),
        tube(0x6a716a, 0.05, 0.24, 0.9, -1.28, 0.08, 0, 14),
        ...wings(0x6c736c, 0.42, 0.2, 1.75, 0.12, 0.2, 0.24, 0.05),
        ...wings(0x6c736c, 0.32, 0.16, 0.7, 0.12, -1.5, 0.16, 0.035),
        box(0x6a716a, 0.36, 0.62, 0.04, -1.5, 0.45, 0),
        box(0x20282d, 0.12, 0.09, 0.26, 1.02, 0.12, 0),
      ];
      for (const z of [-1.1, -0.6, 0.6, 1.1]) parts.push(tube(0x4d534d, 0.05, 0.065, 0.4, 0.36, 0.2, z), tube(0x99a09a, 0.2, 0.2, 0.012, 0.6, 0.2, z, 16));
      return merge(parts);
    }
    case 'drone':
      return merge([tube(0x8a9196, 0.05, 0.06, 0.7, 0, 0, 0, 10), paint(new SphereGeometry(0.075, 10, 8).scale(1.5, 1, 1).translate(0.36, 0.02, 0), 0x8a9196), ...wings(0x9aa1a6, 0.14, 0.07, 0.95, 0.04, 0.02, 0.04), box(0x7b8287, 0.12, 0.18, 0.012, -0.34, 0.07, 0.09, 0, 0, 0.6), box(0x7b8287, 0.12, 0.18, 0.012, -0.34, 0.07, -0.09, 0, 0, -0.6), paint(new SphereGeometry(0.04, 8, 6).translate(0.3, -0.06, 0), 0x15191c)]);
    case 'hulk': {
      const c = 0x1c1916;
      const rust = 0x33231a;
      const parts = [
        box(c, 0.62, 0.1, 0.34, 0, 0.13, 0, 0, 0.03),
        box(rust, 0.2, 0.06, 0.32, 0.28, 0.17, 0, 0, -0.35),
        box(c, 0.68, 0.11, 0.08, 0, 0.07, 0.19, 0.03),
        box(c, 0.6, 0.11, 0.08, -0.03, 0.06, -0.2, -0.05, 0, 0.12),
        box(rust, 0.27, 0.09, 0.24, -0.06, 0.24, 0.03, 0.5, 0.12, 0.16),
        box(c, 0.12, 0.012, 0.13, -0.24, 0.23, -0.1, 0.4, 0.9),
      ];
      const gun = tube(c, 0.018, 0.015, 0.42, 0.3, 0, 0, 8);
      gun.applyMatrix4(new Matrix4().makeRotationFromEuler(new Euler(0, 0.5, -0.12)).setPosition(-0.02, 0.26, 0.03));
      parts.push(gun);
      for (let i = 0; i < 5; i++) {
        const w = new CylinderGeometry(0.05, 0.05, 0.03, 10).rotateX(Math.PI / 2);
        parts.push(paint(w.translate(-0.24 + i * 0.12, 0.055, 0.24), rust));
      }
      return merge(parts);
    }
    case 'airframe': {
      const boom = tube(0x24211e, 0.02, 0.06, 0.5, -0.36, 0.03);
      return merge([paint(new SphereGeometry(0.14, 10, 8).scale(1.7, 0.95, 0.8), 0x26231f), boom, box(0x2b2622, 0.02, 0.18, 0.08, -0.58, 0.08, 0), box(0x1c1a18, 0.9, 0.01, 0.05, 0.02, 0.17, 0, 0.6, 0.12), box(0x1c1a18, 0.03, 0.03, 0.42, 0, -0.02, 0)]);
    }
  }
}

/** Something in flight or lying about; made by `launch` or `toss`. */
export class Body {
  shape: Shape = 'debris';
  alive = false;
  born = 0;
  life = 1;
  /** Along a path from `a` to `b` (arc height, sideways sway), or loose under gravity. */
  loose = false;
  readonly a = new Vector3();
  readonly b = new Vector3();
  arc = 0;
  sway = 0;
  /** It starts towards this point and bends from there to `b`; `arc` and `sway` are then left out. */
  readonly lead = new Vector3();
  bends = false;
  /** Loose: velocity. */
  readonly v = new Vector3();
  readonly at = new Vector3();
  readonly was = new Vector3();
  readonly turn = new Euler(0, 0, 0, 'YZX');
  readonly spin = new Vector3();
  size = 1;
  /** Drawn as large as the missile on its launcher for whoever is near the ground; `size` is what reads from above, and what its smoke goes by. */
  lifeSize = false;
  /** Smoke it leaves behind. */
  trail: Trail | null = null;
  /** Times as far between two puffs of it: rockets of a long ripple share the smoke of a short one. */
  thin = 1;
  owed = 0;
  /** Stays level instead of pointing along its flight. */
  level = false;
  /** Seconds over which it sinks away at the end of its life. */
  sink = 0;
  onEnd: ((x: number, y: number, z: number) => void) | null = null;
}

export type Trail = 'rocket' | 'shell' | 'burning' | 'debris' | 'contrail';

/** A missile on its launcher (units/models/aircraft.ts) as a share of the flying one: its length and its thickness. */
export const HUNG = { long: 0.52, thick: 0.36 } as const;

const GRAVITY = 9;
const SHAPES = Object.keys(CAPACITY) as Shape[];

export class Bodies {
  readonly object = new Group();
  private readonly meshes = {} as Record<Shape, InstancedMesh<BufferGeometry, MeshStandardMaterial>>;
  private readonly pools = {} as Record<Shape, Body[]>;
  private readonly next = {} as Record<Shape, number>;
  private readonly material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.25 });
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly s = new Vector3();
  private readonly ahead = new Vector3();

  constructor(private readonly groundAt: (x: number, z: number) => number) {
    for (const shape of SHAPES) {
      const mesh = new InstancedMesh(build(shape), this.material, CAPACITY[shape]);
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.castShadow = true;
      mesh.receiveShadow = shape === 'hulk' || shape === 'debris';
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.meshes[shape] = mesh;
      this.pools[shape] = Array.from({ length: CAPACITY[shape] }, () => new Body());
      this.next[shape] = 0;
      this.object.add(mesh);
    }
  }

  private take(shape: Shape, now: number, life: number, size: number): Body {
    const pool = this.pools[shape];
    const b = pool[this.next[shape]];
    this.next[shape] = (this.next[shape] + 1) % pool.length;
    b.shape = shape;
    b.alive = true;
    b.born = now;
    b.life = life;
    b.size = size;
    b.trail = null;
    b.thin = 1;
    b.owed = 0;
    b.arc = b.sway = b.sink = 0;
    b.level = b.loose = b.bends = b.lifeSize = false;
    b.onEnd = null;
    b.turn.set(0, 0, 0);
    b.spin.set(0, 0, 0);
    return b;
  }

  /** Fly from one point to another in `life` seconds. */
  launch(shape: Shape, now: number, life: number, size: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Body {
    const b = this.take(shape, now, life, size);
    b.a.set(x0, y0, z0);
    b.b.set(x1, y1, z1);
    b.at.copy(b.a);
    b.was.copy(b.a);
    return b;
  }

  /** Throw it; it tumbles, bounces and comes to rest. */
  toss(shape: Shape, now: number, life: number, size: number, x: number, y: number, z: number, vx: number, vy: number, vz: number): Body {
    const b = this.take(shape, now, life, size);
    b.loose = true;
    b.at.set(x, y, z);
    b.was.copy(b.at);
    b.v.set(vx, vy, vz);
    b.spin.set(spread() * 9, spread() * 9, spread() * 9);
    b.turn.set(rand() * 6, rand() * 6, rand() * 6);
    b.sink = 1.2;
    return b;
  }

  /** `trail` is called for every body that leaves smoke, with the stretch flown this frame in `was` and `at`. `above`: fromAbove() of drawnScale.ts. */
  update(now: number, dt: number, trail: (b: Body) => void, above = 1): void {
    const [long, thick] = [HUNG.long + (1 - HUNG.long) * above, HUNG.thick + (1 - HUNG.thick) * above];
    for (let k = 0; k < SHAPES.length; k++) {
      const shape = SHAPES[k];
      const mesh = this.meshes[shape];
      const pool = this.pools[shape];
      let n = 0;
      for (let i = 0; i < pool.length; i++) {
        const b = pool[i];
        if (!b.alive) continue;
        const t = (now - b.born) / b.life;
        if (t < 0) continue;
        b.was.copy(b.at);
        if (t >= 1) {
          b.alive = false;
          if (!b.loose) b.at.copy(b.b);
          if (b.trail && !b.loose) trail(b);
          b.onEnd?.(b.at.x, b.at.y, b.at.z);
          b.onEnd = null;
          continue;
        }
        if (b.loose) this.fall(b, dt);
        else this.follow(b, t);
        if (b.trail) trail(b);
        const left = b.life * (1 - t);
        const down = b.sink > 0 && left < b.sink ? (1 - left / b.sink) * 0.35 * b.size : 0;
        if (b.lifeSize) this.s.set(long, thick, thick).multiplyScalar(b.size);
        else this.s.setScalar(b.size);
        this.q.setFromEuler(b.turn);
        this.m.compose(b.at, this.q, this.s);
        this.m.elements[13] -= down;
        mesh.setMatrixAt(n++, this.m);
      }
      if (n > 0 || mesh.count > 0) mesh.instanceMatrix.needsUpdate = true;
      mesh.count = n;
    }
  }

  private pathAt(b: Body, t: number, out: Vector3): Vector3 {
    if (b.bends) return bendAt(b.a, b.lead, b.b, t, out);
    out.lerpVectors(b.a, b.b, t);
    out.y += b.arc * 4 * t * (1 - t);
    if (b.sway !== 0) {
      const dx = b.b.x - b.a.x;
      const dz = b.b.z - b.a.z;
      const side = (Math.sin(t * Math.PI) * (1 - t * 0.4) * b.sway) / (Math.hypot(dx, dz) || 1);
      out.x -= dz * side;
      out.z += dx * side;
    }
    return out;
  }

  private follow(b: Body, t: number): void {
    this.pathAt(b, t, b.at);
    if (b.level) return;
    this.pathAt(b, t + 0.01, this.ahead).sub(b.at);
    b.turn.y = -Math.atan2(this.ahead.z, this.ahead.x);
    b.turn.z = Math.atan2(this.ahead.y, Math.hypot(this.ahead.x, this.ahead.z));
  }

  private fall(b: Body, dt: number): void {
    b.v.y -= GRAVITY * dt;
    b.at.addScaledVector(b.v, dt);
    b.turn.x += b.spin.x * dt;
    b.turn.y += b.spin.y * dt;
    b.turn.z += b.spin.z * dt;
    const floor = this.groundAt(b.at.x, b.at.z) + 0.02 * b.size;
    if (b.at.y > floor) return;
    b.at.y = floor;
    b.v.set(b.v.x * 0.45, Math.abs(b.v.y) < 0.8 ? 0 : -b.v.y * 0.3, b.v.z * 0.45);
    b.spin.multiplyScalar(0.4);
  }

  dispose(): void {
    for (const shape of SHAPES) {
      this.meshes[shape].geometry.dispose();
      this.meshes[shape].dispose();
    }
    this.material.dispose();
  }
}
