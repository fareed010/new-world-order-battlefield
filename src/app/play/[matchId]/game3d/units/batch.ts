/**
 * All units of one shape (a type as one army builds it), drawn with one instanced mesh per level of detail, each
 * throwing the shadow of the next coarser one, and into wide shadow maps that of the coarsest. A layer's buffer holds the units it shows first and those it only casts for after them; the instance
 * count is raised for the shadow pass alone.
 */

import { BufferAttribute, BufferGeometry, Group, InstancedBufferAttribute, InstancedMesh } from 'three';
import { castersIn, isWide, reachOf } from '../casters';
import { FINISH, Kit, PART, type Lod } from './kit';
import type { UnitModel } from './models/model';
import type { UnitRig } from './rig';
import type { Body } from './room';
import { FADED, FOE, type UnitMaterials } from './shader';

const START_CAPACITY = 32;
const EXTRA = ['iA', 'iB', 'iC', 'iD'] as const;

/** One unit as the batch draws it. */
export interface Drawn {
  rig: UnitRig;
  /** 0xrrggbb. */
  team: number;
  nation: number;
  /** At war with the player. */
  foe: boolean;
  /** 0 = whole, 1 = destroyed; a wreck: see WRECK in shader.ts. */
  damage: number;
  load: number;
  light: number;
  /** The camera looks out of it. */
  inside: boolean;
  /** Times life size, about its place on the ground. */
  grow: number;
  /** Tiles it is raised by for that, when it does not stand on its feet. */
  lift: number;
  /** How much of it is drawn: 1 = all, less while it fades out of the player's way. */
  shown: number;
}

/** A model's triangles without its rotor blur, and that blur alone (null: none). */
function parted(g: BufferGeometry): { solid: BufferAttribute; blur: BufferAttribute | null } {
  const index = g.index!;
  const { aInfo } = g.attributes;
  const solid: number[] = [];
  const blur: number[] = [];
  for (let i = 0; i < index.count; i += 3) (aInfo.getY(index.getX(i)) === FINISH.blur ? blur : solid).push(index.getX(i), index.getX(i + 1), index.getX(i + 2));
  if (!blur.length) return { solid: index, blur: null };
  const of = (list: number[]) => new BufferAttribute(new Uint32Array(list), 1);
  return { solid: of(solid), blur: of(blur) };
}

/** What a soldier takes up: his shoulders and the weapon before him, in metres. */
const SOLDIER = 0.55;
/** Parts that reach over what stands beside the machine. */
const ALOFT: ReadonlySet<number> = new Set([PART.turret, PART.mount, PART.barrel, PART.rotorMain, PART.rotorTail, PART.radar]);

/** The box a model's hull stands in. */
function bodyOf({ motion, scale, hull }: UnitModel, g: BufferGeometry): Body {
  if (motion === 'foot') return { long: SOLDIER * scale, wide: SOLDIER * scale, ahead: 0 };
  // In the precision vertices are stored with, so that a stated hull and a measured one are the same number.
  const [back, front, wide] = (hull ?? measured(motion, g)).map(Math.fround);
  return { long: ((front - back) / 2) * scale, wide: wide * scale, ahead: ((front + back) / 2) * scale };
}

/** How far a model's hull reaches back, ahead and to the side. */
export function measured(motion: UnitModel['motion'], g: BufferGeometry): [number, number, number] {
  const { position, aInfo } = g.attributes;
  let [back, front, wide] = [Infinity, -Infinity, 0];
  for (let i = 0; i < position.count; i++) {
    // A walker's cab reaches out over its feet on every side.
    if (motion !== 'walker' && ALOFT.has(aInfo.getX(i))) continue;
    back = Math.min(back, position.getX(i));
    front = Math.max(front, position.getX(i));
    wide = Math.max(wide, Math.abs(position.getZ(i)));
  }
  return [back, front, wide];
}

class Layer {
  mesh!: InstancedMesh;
  private haze: InstancedMesh | null = null;
  private readonly faces: { solid: BufferAttribute; blur: BufferAttribute | null };
  /** Units drawn, further ones that only cast a shadow, and those that cast it only into wide shadow maps. */
  readonly shown: Drawn[] = [];
  readonly shades: Drawn[] = [];
  readonly wide: Drawn[] = [];
  private readonly reach: number;
  private seen = 0;
  private cast = 0;
  private castWide = 0;
  private extras: InstancedBufferAttribute[] = [];

  constructor(
    private readonly group: Group,
    private readonly base: BufferGeometry,
    private readonly materials: UnitMaterials,
  ) {
    this.faces = parted(base);
    this.reach = reachOf(base);
    this.allocate(START_CAPACITY);
  }

  private allocate(capacity: number): void {
    this.free();
    const g = new BufferGeometry();
    g.setIndex(this.faces.solid);
    for (const [name, a] of Object.entries(this.base.attributes)) g.setAttribute(name, a);
    this.extras = EXTRA.map((name) => {
      const a = new InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
      g.setAttribute(name, a);
      return a;
    });
    const mesh = new InstancedMesh(g, this.materials.surface, capacity);
    mesh.customDepthMaterial = this.materials.shadow;
    mesh.castShadow = true;
    // The walls of a cab lie so close inside the hull that its own shadow would stripe them.
    mesh.receiveShadow = !this.base.userData.roofed;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.onBeforeShadow = (_renderer, _object, _camera, sun) => {
      mesh.count = castersIn(sun, mesh.instanceMatrix.array, isWide(sun) ? this.castWide : this.cast, () => this.reach);
    };
    mesh.onAfterShadow = () => {
      mesh.count = this.seen;
    };
    this.mesh = mesh;
    this.group.add(mesh);
    if (!this.faces.blur) return;
    const spun = new BufferGeometry();
    spun.setIndex(this.faces.blur);
    for (const [name, a] of Object.entries(g.attributes)) spun.setAttribute(name, a);
    const haze = new InstancedMesh(spun, this.materials.blur, 0);
    haze.instanceMatrix = mesh.instanceMatrix;
    haze.frustumCulled = false;
    haze.matrixAutoUpdate = false;
    this.haze = haze;
    this.group.add(haze);
  }

  private free(): void {
    if (!this.mesh) return;
    this.group.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.dispose();
    if (!this.haze) return;
    this.group.remove(this.haze);
    this.haze.geometry.dispose();
    this.haze.dispose();
    this.haze = null;
  }

  /** `casts`: which shadow maps it is drawn into. */
  flush(casts: 'none' | 'narrow' | 'all', scale: number): void {
    const { shown, shades, wide } = this;
    const narrow = shown.length + shades.length;
    const total = narrow + wide.length;
    if (total > this.mesh.instanceMatrix.count) this.allocate(Math.max(total, this.mesh.instanceMatrix.count * 2));
    for (let i = 0; i < shown.length; i++) this.write(i, shown[i], scale);
    for (let i = 0; i < shades.length; i++) this.write(shown.length + i, shades[i], scale);
    for (let i = 0; i < wide.length; i++) this.write(narrow + i, wide[i], scale);
    this.seen = this.mesh.count = shown.length;
    this.cast = casts === 'none' ? 0 : narrow;
    this.castWide = casts === 'all' ? total : 0;
    this.mesh.visible = total > 0;
    if (this.haze) {
      this.haze.count = this.seen;
      this.haze.visible = this.seen > 0;
    }
    if (total > 0) {
      upload(this.mesh.instanceMatrix, total);
      for (const a of this.extras) upload(a, total);
    }
    shown.length = shades.length = wide.length = 0;
  }

  private write(i: number, d: Drawn, lifeSize: number): void {
    const { rig } = d;
    const scale = lifeSize * d.grow;
    const { x, y, z, yaw, pitch, roll, turretYaw, barrelPitch } = rig.pose;
    // Axes: forward, then up and right rolled about it.
    const [cy, sy, cp, sp, cr, sr] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch), Math.cos(roll), Math.sin(roll)];
    const [fx, fy, fz] = [cy * cp, sp, sy * cp];
    const [ux, uy, uz] = [-cy * sp, cp, -sy * sp];
    const m = this.mesh.instanceMatrix.array;
    const o = i * 16;
    m[o] = fx * scale;
    m[o + 1] = fy * scale;
    m[o + 2] = fz * scale;
    m[o + 4] = (ux * cr - sy * sr) * scale;
    m[o + 5] = uy * cr * scale;
    m[o + 6] = (uz * cr + cy * sr) * scale;
    m[o + 8] = (-sy * cr - ux * sr) * scale;
    m[o + 9] = -uy * sr * scale;
    m[o + 10] = (cy * cr - uz * sr) * scale;
    m[o + 12] = x;
    m[o + 13] = y + d.lift;
    m[o + 14] = z;
    m[o + 15] = 1;
    const [a, b, c, e] = this.extras;
    const boned = rig.model.skeleton !== undefined;
    if (rig.model.motion === 'foot') a.setXYZW(i, turretYaw, barrelPitch, rig.risesAhead, rig.risesRight);
    else a.setXYZW(i, turretYaw, barrelPitch, rig.recoil, rig.spin);
    if (boned) b.setXYZW(i, rig.rowA, rig.rowB, rig.rowMix, d.load);
    else b.setXYZW(i, rig.left, rig.right, rig.flight ? 1 - rig.rotor : rig.steer, d.load);
    c.setXYZW(i, rig.swayPitch, rig.swayRoll, rig.heave, d.damage);
    e.setXYZW(i, d.team, d.nation + (d.foe ? FOE : 0) + FADED.each * Math.round((1 - d.shown) * FADED.steps), rig.seed, d.light);
  }

  dispose(): void {
    this.free();
    this.base.dispose();
  }
}

function upload(a: InstancedBufferAttribute, count: number): void {
  a.clearUpdateRanges();
  a.addUpdateRange(0, count * a.itemSize);
  a.needsUpdate = true;
}

/** Where the close-up model's corners are and how they are shaded (Kit.build). */
export interface Outside {
  readonly position: Float32Array;
  readonly surf: Uint8Array;
}

export class UnitBatch {
  readonly object = new Group();
  private readonly layers: Layer[];
  private readonly nearShadow: Layer;
  /** The model from within, for whoever looks out of one. */
  private own: Layer | null = null;
  private readonly near: BufferGeometry;
  readonly body: Body;

  constructor(
    readonly model: UnitModel,
    private readonly materials: UnitMaterials,
    shapes: readonly BufferGeometry[] = ([0, 1, 2] as const).map((lod) => buildModel(model, lod)),
  ) {
    const [near, middle, far] = shapes;
    this.near = near;
    this.body = bodyOf(model, far);
    this.layers = [near, middle, far].map((g) => new Layer(this.object, g, materials));
    this.nearShadow = new Layer(this.object, middle, materials);
  }

  /** Queue a unit for this frame. Off-screen units may still throw a shadow into the picture. */
  add(d: Drawn, lod: Lod, onScreen: boolean): void {
    if (d.inside && this.own) {
      this.own.shown.push(d);
      this.nearShadow.shades.push(d);
      this.layers[2].wide.push(d);
      return;
    }
    if (!onScreen) return void this.layers[2].shades.push(d);
    this.layers[lod].shown.push(d);
    if (lod === 0) {
      this.nearShadow.shades.push(d);
      this.layers[2].wide.push(d);
    }
    if (lod === 1) this.layers[2].shades.push(d);
  }

  /** Its model from within is there; until then even its rider sees it from outside. */
  get furnished(): boolean {
    return this.own !== null;
  }

  /** What a worker needs of the close-up model to build the one from within (insides.ts). */
  get outside(): Outside {
    const { position, aSurf } = this.near.attributes;
    return { position: position.array as Float32Array, surf: aSurf.array as Uint8Array };
  }

  /** `inside` = as a worker built it. Without it the model is built here and now, which takes several frames. */
  furnish(inside = buildModel(this.model, 0, true, this.near)): void {
    this.own ??= new Layer(this.object, inside, this.materials);
  }

  flush(): void {
    const { scale } = this.model;
    this.own?.flush('none', scale);
    this.layers[0].flush('none', scale);
    this.nearShadow.flush('narrow', scale);
    this.layers[1].flush('none', scale);
    this.layers[2].flush('all', scale);
  }

  dispose(): void {
    for (const l of this.layers) l.dispose();
    this.nearShadow.dispose();
    this.own?.dispose();
    this.materials.surface.dispose();
    this.materials.shadow.dispose();
    this.materials.blur.dispose();
    this.model.skeleton?.bones.dispose();
  }
}

export function buildModel(model: UnitModel, lod: Lod, occupant = false, outside?: BufferGeometry): BufferGeometry {
  const kit = new Kit(lod, occupant);
  model.build(kit);
  return kit.build(outside);
}

