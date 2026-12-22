/**
 * Pieces knocked off machines: armour, running gear, skin and plating in the paint of the unit they came from. They
 * fly, bounce, come to lie flat, glow for a moment, and after a while dissolve.
 */

import { Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Quaternion, Vector3 } from 'three';
import type { Frame, ModuleContext } from '../contract';
import { Kit, type P3 } from './kit';
import type { Motion } from './models/model';
import { unitMaterials, type SharedUniforms, type UnitMaterials } from './shader';

const between = (a: number, b: number) => a + Math.random() * (b - a);

/** Pieces of each kind lying about at once; the oldest makes room. */
const CAPACITY = 48;
/** Seconds a piece lies there, and takes to dissolve. */
const LIFE: readonly [number, number] = [9, 15];
const FADE_S = 2.5;
const COOL_S = 4;
const GRAVITY = 9;
/** Larger than life, or nobody would see them from above. */
const SIZE = 1.35;

/** Pieces in metres, lying flat (thin side up), as deep as `thick`. */
const KINDS = {
  /** Armour plate, cracked and bent. */
  armour: {
    thick: 0.09,
    build: (k: Kit) => {
      const torn = (pts: readonly (readonly [number, number])[], y: number) => pts.map(([x, z]): P3 => [x, y, z]);
      k.paint('camo').plate(torn([[-0.5, -0.32], [-0.1, -0.42], [0.06, -0.2], [0.02, 0.1], [0.1, 0.36], [-0.3, 0.4], [-0.56, 0.12]], 0.05), 0.07);
      k.at([0.05, 0.05, 0], () => k.plate(torn([[0, -0.2], [0.34, -0.3], [0.52, -0.02], [0.4, 0.2], [0.05, 0.36], [-0.03, 0.1]], 0), 0.07), 0, 0, 0.38);
      k.paint('gun').box(0.22, 0.05, 0.06, 0.01, [-0.25, 0.11, 0.1]);
      k.bar([[-0.42, 0.09, -0.2], [-0.2, 0.16, -0.24], [0, 0.09, -0.12]], 0.018);
    },
  },
  /** A strip of skirt or bodywork, curled at one end. */
  panel: {
    thick: 0.05,
    build: (k: Kit) => {
      const w = [0.26, 0.28, 0.25, 0.29, 0.2, 0.09];
      const at: readonly (readonly [number, number])[] = [[-0.7, 0.02], [-0.35, 0.05], [0, 0.03], [0.32, 0.1], [0.55, 0.26], [0.62, 0.46]];
      k.paint('camo').loft(at.map(([x, y], i): P3[] => [[x, y, -w[i]], [x, y, w[i] * 0.9], [x - 0.02, y + 0.035, w[i] * 0.9], [x - 0.02, y + 0.035, -w[i]]]));
      k.paint('gun').box(0.05, 0.05, 0.44, 0.01, [-0.4, 0.09, 0]);
      k.paint('steel').cyl(0.025, 0.05, 'y', 6, [0.1, 0.09, 0.15]).cyl(0.025, 0.05, 'y', 6, [0.1, 0.09, -0.15]);
    },
  },
  /** A few links of track, thrown off in a curl. */
  links: {
    thick: 0.06,
    build: (k: Kit) => {
      let [x, y, a] = [-0.42, 0.04, 0];
      for (let i = 0; i < 6; i++) {
        k.at([x, y, 0], () => {
          k.paint('track').box(0.145, 0.04, 0.5, 0.008).box(0.05, 0.05, 0.05, 0.008, [0.08, 0, 0.24]).box(0.05, 0.05, 0.05, 0.008, [0.08, 0, -0.24]).box(0.05, 0.1, 0.05, 0.01, [0, 0.06, 0]);
          k.paint('rubber').box(0.1, 0.03, 0.18, 0.006, [0, -0.03, 0.12]).box(0.1, 0.03, 0.18, 0.006, [0, -0.03, -0.12]);
        }, 0, 0, a);
        x += Math.cos(a) * 0.17;
        y += Math.sin(a) * 0.17;
        a += i > 1 ? 0.42 : 0.04;
      }
    },
  },
  /** A road wheel with its rubber on. */
  wheel: {
    thick: 0.1,
    build: (k: Kit) => {
      k.paint('rubber').lathe([[0.22, -0.08], [0.31, -0.09], [0.34, -0.05], [0.34, 0.05], [0.31, 0.09], [0.22, 0.08]], 'y', 20, [0, 0.09, 0]);
      k.paint('base').cyl(0.23, 0.1, 'y', 18, [0, 0.09, 0]).cyl(0.09, 0.2, 'y', 12, [0, 0.09, 0]);
      k.paint('dark');
      for (let i = 0; i < 6; i++) k.cyl(0.03, 0.12, 'y', 8, [Math.cos(i * 1.047) * 0.155, 0.09, Math.sin(i * 1.047) * 0.155]);
    },
  },
  /** Aircraft skin on its ribs. */
  skin: {
    thick: 0.06,
    build: (k: Kit) => {
      const rows: readonly (readonly [number, number, number])[] = [[-0.5, 0.02, 0.26], [-0.2, 0.09, 0.38], [0.15, 0.1, 0.34], [0.45, 0.03, 0.16]];
      k.paint('air').loft(rows.map(([x, y, w]): P3[] => [[x, y, -w], [x + 0.05, y + 0.05, 0], [x, y, w], [x, y - 0.02, w], [x + 0.05, y + 0.03, 0], [x, y - 0.02, -w]]));
      k.paint('steel').bar([[-0.2, 0.04, -0.46], [-0.2, 0.1, 0], [-0.2, 0.04, 0.5]], 0.022).bar([[0.15, 0.05, -0.42], [0.15, 0.11, 0], [0.15, 0.04, 0.36]], 0.022);
    },
  },
  /** Ship's plating with a stiffener. */
  plating: {
    thick: 0.07,
    build: (k: Kit) => {
      const torn = ([[-0.6, -0.3], [0.1, -0.44], [0.55, -0.2], [0.42, 0.1], [0.6, 0.34], [-0.2, 0.42], [-0.5, 0.14]] as const).map(([x, z]): P3 => [x, 0.04, z]);
      k.paint('naval').plate(torn, 0.05);
      k.paint('navalDark').box(0.9, 0.09, 0.05, 0.01, [0, 0.1, -0.12]).box(0.7, 0.09, 0.05, 0.01, [0, 0.1, 0.16]);
    },
  },
} as const satisfies Record<string, { thick: number; build(k: Kit): void }>;
type Kind = keyof typeof KINDS;

const MADE_OF: Readonly<Record<Motion, readonly Kind[]>> = {
  tracked: ['armour', 'panel', 'links', 'armour', 'wheel'],
  wheeled: ['panel', 'wheel', 'panel', 'armour'],
  walker: ['armour', 'panel'],
  foot: [],
  helicopter: ['skin'],
  jet: ['skin'],
  ship: ['plating'],
  hover: ['plating', 'panel'],
};

interface Piece {
  alive: boolean;
  age: number;
  life: number;
  size: number;
  nation: number;
  seed: number;
  resting: boolean;
  /** Lies in water, going down. */
  sinks: boolean;
  readonly at: Vector3;
  readonly v: Vector3;
  readonly q: Quaternion;
  readonly flat: Quaternion;
  readonly axis: Vector3;
  spin: number;
}

/** Where the pieces come from. */
export interface Source {
  motion: Motion;
  /** Tiles per metre of the model. */
  scale: number;
  nation: number;
  /** Bounding radius in tiles. */
  radius: number;
  x: number;
  y: number;
  z: number;
}

const UP = new Vector3(0, 1, 0);

class Heap {
  readonly mesh: InstancedMesh;
  private readonly pieces: Piece[] = [];
  private next = 0;
  private live = 0;
  private readonly iC: InstancedBufferAttribute;
  private readonly iD: InstancedBufferAttribute;

  constructor(
    private readonly kind: Kind,
    materials: UnitMaterials,
  ) {
    const kit = new Kit(0);
    KINDS[kind].build(kit);
    const g = kit.build();
    const still = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
    this.iC = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
    this.iD = new InstancedBufferAttribute(new Float32Array(CAPACITY * 4), 4);
    g.setAttribute('iA', still).setAttribute('iB', still).setAttribute('iC', this.iC).setAttribute('iD', this.iD);
    this.mesh = new InstancedMesh(g, materials.surface, CAPACITY);
    this.mesh.customDepthMaterial = materials.shadow;
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  take(): Piece {
    let p = this.pieces[this.next];
    if (!p) this.pieces[this.next] = p = { alive: false, age: 0, life: 0, size: 1, nation: 0, seed: 0, resting: false, sinks: false, at: new Vector3(), v: new Vector3(), q: new Quaternion(), flat: new Quaternion(), axis: new Vector3(), spin: 0 };
    this.next = (this.next + 1) % CAPACITY;
    if (!p.alive) this.live++;
    p.alive = true;
    p.age = 0;
    p.resting = p.sinks = false;
    return p;
  }

  update(frame: Frame, ctx: ModuleContext): void {
    if (this.live === 0) {
      this.mesh.visible = false;
      return;
    }
    let n = 0;
    for (const p of this.pieces) {
      if (!p.alive) continue;
      p.age += frame.dt;
      if (p.age >= p.life) {
        p.alive = false;
        this.live--;
        continue;
      }
      if (!p.resting) this.fly(p, frame.dt, ctx);
      if (!frame.seesPoint(p.at.x, p.at.z)) continue;
      SCALE.setScalar(p.size);
      this.mesh.setMatrixAt(n, M.compose(p.at, p.q, SCALE));
      // Red hot at first, then scorched paint.
      const heat = Math.max(0, 1 - p.age / COOL_S);
      this.iC.setXYZW(n, 0, 0, 0, 0.73 + 0.12 * heat);
      this.iD.setXYZW(n, 0, p.nation, p.seed, Math.min(1, (p.life - p.age) / FADE_S));
      n++;
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    this.mesh.instanceMatrix.needsUpdate = this.iC.needsUpdate = this.iD.needsUpdate = true;
  }

  private fly(p: Piece, dt: number, ctx: ModuleContext): void {
    const { terrain } = ctx;
    if (p.sinks) {
      p.at.y -= dt * 0.12;
      p.q.multiply(TURN.setFromAxisAngle(p.axis, p.spin * 0.12 * dt));
      return;
    }
    p.v.y -= GRAVITY * dt;
    p.at.addScaledVector(p.v, dt);
    p.q.premultiply(TURN.setFromAxisAngle(p.axis, p.spin * dt));
    const ground = terrain.heightAt(p.at.x, p.at.z);
    if (ground < terrain.waterLevel && p.at.y < terrain.waterLevel) {
      p.sinks = true;
      p.life = Math.min(p.life, p.age + FADE_S);
      return;
    }
    if (p.at.y > ground + p.size * KINDS[this.kind].thick) return;
    p.at.y = ground;
    terrain.normalAt(p.at.x, p.at.z, NORMAL);
    // It keeps the way it was turned, and falls onto its flat side.
    FORWARD.set(1, 0, 0).applyQuaternion(p.q);
    p.flat.setFromUnitVectors(UP, NORMAL).multiply(TURN.setFromAxisAngle(UP, -Math.atan2(FORWARD.z, FORWARD.x)));
    const slow = Math.abs(p.v.y) < 1.1;
    p.v.set(p.v.x * 0.5, slow ? 0 : -p.v.y * 0.32, p.v.z * 0.5);
    p.spin *= 0.5;
    p.q.slerp(p.flat, slow ? 1 - Math.exp(-18 * dt) : 0.45);
    if (slow && p.q.angleTo(p.flat) < 0.03 && Math.hypot(p.v.x, p.v.z) < 0.05) {
      p.q.copy(p.flat);
      p.resting = true;
    }
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.dispose();
  }
}

const [M, SCALE, NORMAL, FORWARD, TURN] = [new Matrix4(), new Vector3(), new Vector3(), new Vector3(), new Quaternion()];

export class Debris {
  readonly object = new Group();
  private readonly materials: UnitMaterials;
  private readonly heaps = {} as Record<Kind, Heap>;

  constructor(
    private readonly ctx: ModuleContext,
    shared: SharedUniforms,
  ) {
    this.materials = unitMaterials(shared, { scale: 0.1, turret: new Vector3(), trunnion: new Vector3(), swayY: 0, look: { blotch: 0.3, panel: 1, panelStrength: 0, dust: 0 }, bones: null, dissolves: true });
    for (const kind of Object.keys(KINDS) as Kind[]) {
      this.heaps[kind] = new Heap(kind, this.materials);
      this.object.add(this.heaps[kind].mesh);
    }
  }

  /** Throw `count` pieces off a machine, `force` 1 for a hit and more for its end. */
  throw(from: Source, count: number, force: number): void {
    const kinds = MADE_OF[from.motion];
    if (kinds.length === 0) return;
    const n = this.ctx.quality === 'low' ? Math.ceil(count / 2) : count;
    for (let i = 0; i < n; i++) {
      const p = this.heaps[kinds[Math.floor(Math.random() * kinds.length)]].take();
      const a = Math.random() * Math.PI * 2;
      const out = between(0.35, 1.25) * Math.sqrt(force);
      p.life = between(...LIFE);
      p.size = from.scale * SIZE * between(0.65, 1.1);
      p.nation = from.nation;
      p.seed = Math.random();
      p.at.set(from.x + Math.cos(a) * from.radius * 0.45, from.y + from.radius * between(0.25, 0.55), from.z + Math.sin(a) * from.radius * 0.45);
      p.v.set(Math.cos(a) * out, between(1.3, 2.7) * Math.sqrt(force), Math.sin(a) * out);
      p.q.random();
      p.axis.randomDirection();
      p.spin = between(5, 14);
    }
  }

  update(frame: Frame): void {
    for (const kind in this.heaps) this.heaps[kind as Kind].update(frame, this.ctx);
  }

  dispose(): void {
    for (const h of Object.values(this.heaps)) h.dispose();
    this.materials.surface.dispose();
    this.materials.shadow.dispose();
  }
}
