/** Instanced drawing of one model: its core and its near-camera details, sharing per-instance state. */

import { DynamicDrawUsage, Group, InstancedBufferAttribute, InstancedMesh, type BufferGeometry, type Matrix4, type MeshStandardMaterial, type Vector3 } from 'three';
import { Kit, type Chimney, type Part, type Vent } from './kit';
import { typeMaterials, type SharedUniforms, type TypeMaterials } from './material';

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
  pitch: number;
  /** A gun's recoil in tiles; in a workshop, how busy it is (0..1). */
  recoil: number;
  door: number;
  clock: number;
  wind: number;
  seed: number;
  /** Row of its holes in the scar texture, 0 = whole. */
  scar: number;
}

const FIRST_CAPACITY = 16;
const STATE = ['iTeam', 'iState', 'iAnim', 'iClock'] as const;
const WIDTH: Readonly<Record<(typeof STATE)[number], number>> = { iTeam: 4, iState: 4, iAnim: 4, iClock: 4 };

class Layer {
  mesh: InstancedMesh<BufferGeometry, MeshStandardMaterial>;
  private capacity = FIRST_CAPACITY;
  private n = 0;
  castsShadow = true;

  constructor(
    private readonly geometry: BufferGeometry,
    private readonly materials: TypeMaterials,
    private readonly parent: Group,
    private readonly shadeLayer: number,
  ) {
    this.mesh = this.build();
  }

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
    mesh.count = 0;
    mesh.visible = false;
    this.parent.add(mesh);
    return mesh;
  }

  begin(): void {
    this.n = 0;
  }

  add(matrix: Matrix4, l: Look): void {
    if (this.n === this.capacity) this.grow();
    const i = this.n++;
    this.mesh.setMatrixAt(i, matrix);
    const a = this.geometry.attributes;
    (a.iTeam as InstancedBufferAttribute).setXYZW(i, l.r, l.g, l.b, l.scar);
    (a.iState as InstancedBufferAttribute).setXYZW(i, l.line, l.damage, l.light, l.dim);
    (a.iAnim as InstancedBufferAttribute).setXYZW(i, l.yaw, l.pitch, l.recoil, l.door);
    (a.iClock as InstancedBufferAttribute).setXYZW(i, l.clock, l.wind, l.seed, this.shadeLayer);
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
    const { mesh, n } = this;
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

  constructor(spec: ModelSpec, kit: Kit, shadeLayer: number, shared: SharedUniforms, parent: Group) {
    this.height = kit.height;
    this.parts = kit.parts;
    this.gunPart = kit.gunPart;
    this.muzzles = kit.muzzles;
    this.chimneys = kit.chimneys;
    this.fires = kit.fires;
    this.materials = typeMaterials(kit, spec.w, spec.d, shared);
    const core = Kit.geometry(kit.core);
    if (!core) throw new Error('empty structure model');
    const fine = Kit.geometry(kit.fine);
    this.triangles = { core: core.attributes.position.count / 3, detail: (fine?.attributes.position.count ?? 0) / 3 };
    this.core = new Layer(core, this.materials, parent, shadeLayer);
    this.fine = fine && new Layer(fine, this.materials, parent, shadeLayer);
  }

  shadowless(): void {
    this.core.castsShadow = false;
  }
  begin(): void {
    this.core.begin();
    this.fine?.begin();
  }
  add(matrix: Matrix4, look: Look, near: boolean): void {
    this.core.add(matrix, look);
    if (near) this.fine?.add(matrix, look);
  }
  /** `fineShadows`: whether the small fittings are near enough for their shadows to show. */
  end(fineShadows: boolean): void {
    this.core.end();
    if (!this.fine) return;
    this.fine.mesh.castShadow = fineShadows;
    this.fine.end();
  }
  dispose(): void {
    this.core.dispose();
    this.fine?.dispose();
    this.materials.surface.dispose();
    this.materials.shadow.dispose();
  }
}
