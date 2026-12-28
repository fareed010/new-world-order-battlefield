/** Instanced drawing of one model: its core and its near-camera details, sharing per-instance state. */

import { DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, type BufferGeometry, type Matrix4, type MeshStandardMaterial, type Vector3 } from 'three';
import { castersIn, isWide, reachOf } from '../casters';
import { FITTED, Kit, LEVELS, type Chimney, type Fit, type Level, type Part, type Vent } from './kit';
import { STYLE_STEP, typeMaterials, type SharedUniforms, type TypeMaterials } from './material';

/** Everything the shader wants to know about one instance. */
export interface Look {
  /** Owner colour, linear. */
  r: number;
  g: number;
  b: number;
  /** Height up to which it is built. */
  line: number;
  damage: number;
  light: number;
  dim: number;
  yaw: number;
  /** A gun's elevation; how far the machinery of a superweapon has turned. */
  pitch: number;
  /** A gun's recoil in tiles; in a workshop, how busy it is (0..1); for a superweapon, seconds since it was fired, or -1. */
  recoil: number;
  door: number;
  clock: number;
  wind: number;
  seed: number;
  /** Row of its holes in the scar texture, 0 = whole. */
  scar: number;
  /** The nation that built it (nations.ts), 0 = nobody. */
  style: number;
}

const FIRST_CAPACITY = 16;
/** What an instance is there for: to be seen, or to throw the shadow of a finer model, in every shadow map or only in wide ones. */
const CAST = { seen: 0, always: 1, wide: 2 } as const;
type Cast = (typeof CAST)[keyof typeof CAST];
/** What a model stands on: where, and the footprint and contact shade of the building it belongs to. */
export interface Base {
  readonly fit: Fit;
  readonly w: number;
  readonly d: number;
  readonly shade: number;
}
export const UNMOVED: Fit = { x: 0, y: 0, z: 0, sx: 1, sy: 1, sz: 1, turned: false };

const STATE = ['iTeam', 'iState', 'iAnim', 'iClock', 'iFit', 'iSize'] as const;
const WIDTH: Readonly<Record<(typeof STATE)[number], number>> = { iTeam: 4, iState: 4, iAnim: 4, iClock: 4, iFit: 4, iSize: 4 };

class Layer {
  mesh: InstancedMesh<BufferGeometry, MeshStandardMaterial>;
  private capacity = FIRST_CAPACITY;
  /** Where each group ends, in the order they lie in the buffers: drawn, then throwing a shadow for a finer model (Cast). */
  private readonly ends = [0, 0, 0];
  /** Nothing in it is wide enough to see in a wide shadow map. */
  slight = false;
  castsShadow = true;
  private readonly span: number;

  constructor(
    private readonly geometry: BufferGeometry,
    private readonly materials: TypeMaterials,
    private readonly parent: Group,
  ) {
    this.span = reachOf(geometry);
    this.mesh = this.build();
  }

  /** How far instance `i` gets from its origin, stretched and set aside as it is. */
  private readonly reach = (i: number): number => {
    const [fit, size] = [this.geometry.attributes.iFit.array, this.geometry.attributes.iSize.array];
    const o = i * 4;
    return this.span * Math.max(size[o], size[o + 1], size[o + 2]) + Math.hypot(fit[o], fit[o + 1], fit[o + 2]);
  };

  private build(): InstancedMesh<BufferGeometry, MeshStandardMaterial> {
    for (const name of STATE) {
      this.geometry.setAttribute(name, new InstancedBufferAttribute(new Float32Array(this.capacity * WIDTH[name]), WIDTH[name]).setUsage(DynamicDrawUsage));
    }
    const mesh = new InstancedMesh(this.geometry, this.materials.surface, this.capacity);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.customDepthMaterial = this.materials.shadow;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.count = 0;
    mesh.visible = false;
    mesh.onBeforeRender = () => {
      mesh.count = this.ends[0];
    };
    mesh.onBeforeShadow = (_renderer, _object, _camera, sun) => {
      const most = isWide(sun) ? (this.slight ? 0 : this.ends[2]) : this.ends[1];
      mesh.count = castersIn(sun, mesh.instanceMatrix.array, most, this.reach);
    };
    this.parent.add(mesh);
    return mesh;
  }

  begin(): void {
    this.ends.fill(0);
  }

  add(matrix: Matrix4, l: Look, base: Base, group: Cast = CAST.seen): void {
    const { ends } = this;
    if (ends[2] === this.capacity) this.grow();
    // The first of every later group makes room at that group's end.
    for (let g = 2; g > group; g--) if (ends[g] > ends[g - 1]) this.move(ends[g - 1], ends[g]);
    this.put(ends[group], matrix, l, base);
    for (let g = group; g < 3; g++) ends[g]++;
  }

  private move(from: number, to: number): void {
    const shift = (a: InstancedBufferAttribute, width: number) => a.array.copyWithin(to * width, from * width, (from + 1) * width);
    shift(this.mesh.instanceMatrix, 16);
    for (const s of STATE) shift(this.geometry.attributes[s] as InstancedBufferAttribute, WIDTH[s]);
  }

  private put(i: number, matrix: Matrix4, l: Look, { fit, w, d, shade }: Base): void {
    this.mesh.setMatrixAt(i, matrix);
    const a = this.geometry.attributes;
    (a.iTeam as InstancedBufferAttribute).setXYZW(i, l.r, l.g, l.b, l.scar);
    (a.iState as InstancedBufferAttribute).setXYZW(i, l.line, l.damage, l.light, l.dim);
    (a.iAnim as InstancedBufferAttribute).setXYZW(i, l.yaw, l.pitch, l.recoil, l.door);
    (a.iClock as InstancedBufferAttribute).setXYZW(i, l.clock, l.wind, l.seed, shade + l.style * STYLE_STEP);
    (a.iFit as InstancedBufferAttribute).setXYZW(i, fit.x, fit.y, fit.z, w * 8 + d);
    (a.iSize as InstancedBufferAttribute).setXYZW(i, fit.sx, fit.sy, fit.sz, fit.turned ? 1 : 0);
  }

  /** Twice the room. Buffers cannot be resized in place, so the mesh and its instance data are replaced. */
  private grow(): void {
    const old = this.mesh;
    const matrices = old.instanceMatrix.array;
    const states = STATE.map((s) => this.geometry.attributes[s].array);
    this.capacity *= 2;
    this.parent.remove(old);
    old.dispose();
    this.geometry.dispose();
    this.mesh = this.build();
    this.mesh.instanceMatrix.array.set(matrices);
    STATE.forEach((s, i) => (this.geometry.attributes[s].array as Float32Array).set(states[i]));
  }

  end(): void {
    const { mesh } = this;
    const n = this.ends[2];
    mesh.count = n;
    if (!this.castsShadow) mesh.castShadow = false;
    mesh.visible = n > 0;
    if (!n) return;
    const flush = (a: InstancedBufferAttribute, width: number) => {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * width);
      a.needsUpdate = true;
    };
    flush(mesh.instanceMatrix, 16);
    for (const s of STATE) flush(this.geometry.attributes[s] as InstancedBufferAttribute, WIDTH[s]);
  }

  dispose(): void {
    this.mesh.dispose();
    this.geometry.dispose();
  }
}

export interface ModelSpec {
  readonly w: number;
  readonly d: number;
  readonly build: (k: Kit) => void;
  /** Thin or passing things that no camera is kept out of: they stand aside for a rider's view (sight.ts). */
  readonly parts?: 'cut' | 'whole';
}

export class Batch {
  readonly height: number;
  readonly parts: readonly Part[];
  readonly gunPart: number;
  readonly muzzles: readonly Vector3[];
  readonly chimneys: readonly Chimney[];
  readonly fires: readonly Vent[];
  readonly triangles: { core: number; detail: number };
  private readonly core: Layer;
  private readonly fine: Layer | null;
  private readonly materials: TypeMaterials;
  readonly base: Base;

  constructor(spec: ModelSpec, kit: Kit, shadeLayer: number, shared: SharedUniforms, parent: Group) {
    this.height = kit.height;
    this.parts = kit.parts;
    this.gunPart = kit.gunPart;
    this.muzzles = kit.muzzles;
    this.chimneys = kit.chimneys;
    this.fires = kit.fires;
    this.materials = typeMaterials(kit, shared, spec.parts);
    this.base = { fit: UNMOVED, w: spec.w, d: spec.d, shade: shadeLayer };
    const core = Kit.geometry(kit.core);
    if (!core) throw new Error('empty structure model');
    const fine = Kit.geometry(kit.fine);
    this.triangles = { core: core.attributes.position.count / 3, detail: (fine?.attributes.position.count ?? 0) / 3 };
    this.core = new Layer(core, this.materials, parent);
    this.fine = fine && new Layer(fine, this.materials, parent);
    if (this.fine) this.fine.slight = true;
  }

  shadowless(): void {
    this.core.castsShadow = false;
  }
  /** Leave wide shadow maps to a coarser model. */
  slight(): void {
    this.core.slight = true;
  }
  begin(): void {
    this.core.begin();
    this.fine?.begin();
  }
  /** Only its shadow: what is seen is a finer model. */
  shade(matrix: Matrix4, look: Look, group: Cast, base = this.base): void {
    this.core.add(matrix, look, base, group);
  }
  add(matrix: Matrix4, look: Look, near: boolean, base = this.base): void {
    this.core.add(matrix, look, base);
    if (near) this.fine?.add(matrix, look, base);
  }
  /** `fineShadows`: whether the small fittings are near enough for their shadows to show. */
  end(fineShadows: boolean): void {
    this.core.end();
    if (!this.fine) return;
    this.fine.mesh.castShadow = fineShadows && this.core.castsShadow;
    this.fine.end();
  }
  dispose(): void {
    this.core.dispose();
    this.fine?.dispose();
    this.materials.surface.dispose();
    this.materials.shadow.dispose();
  }
}

/** Screen pixels a tile takes up below which the coarser models are drawn: what they leave out is about a pixel wide. */
const COARSER: readonly number[] = [90, 36, 15];
export const levelAt = (pixels: number): Level => (pixels < COARSER[2] ? 3 : pixels < COARSER[1] ? 2 : pixels < COARSER[0] ? 1 : 0);
/** The model that throws the shadow of the finer ones: what they have more is about a texel of the shadow map there. */
const CASTER: Level = 2;

/** One model at every level of coarseness. */
export class Shape {
  readonly levels: readonly Batch[];

  constructor(spec: ModelSpec, kits: readonly Kit[], shadeLayer: number, shared: SharedUniforms, parent: Group) {
    this.levels = kits.map((k) => new Batch(spec, k, shadeLayer, shared, parent));
    this.levels[0].slight();
    this.levels[1].shadowless();
  }

  get full(): Batch {
    return this.levels[0];
  }

  add(matrix: Matrix4, look: Look, level: Level, near = false, base?: Base): void {
    this.levels[level].add(matrix, look, near && level <= FITTED, base);
    if (level < CASTER) this.levels[CASTER].shade(matrix, look, level ? CAST.always : CAST.wide, base);
  }
}

export function kitsOf(spec: ModelSpec): Kit[] {
  return LEVELS.map((level) => {
    const k = new Kit(level);
    spec.build(k);
    return k;
  });
}
