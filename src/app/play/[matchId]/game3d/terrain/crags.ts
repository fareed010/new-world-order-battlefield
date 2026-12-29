/** The rock carved in rock.ts, as meshes. */

import { BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardMaterial, Vector2, type Texture } from 'three';
import { inSlices, offThread } from '../offthread';
import type { Climate } from './climate';
import { ROCK_RIM, type Heightfield, type NodeArea } from './heightfield';
import { BEND, carveBlocks, cut, grainOf, note, type CarveJob, type Grain, type Rock } from './rock';
import { LAYERS, NODE_UV_GLSL, NOISE_GLSL, ROCK_LAYER, SNOW_GLSL, TILE_GLSL, patchMaterial, patchShader, rgb, type DetailTextures, type SharedUniforms } from './shading';

function geometryOf({ position, normal, look, index, shown }: Rock): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setAttribute('normal', new BufferAttribute(normal, 4, true));
  g.setAttribute('look', new BufferAttribute(look, 4, true));
  g.setIndex(new BufferAttribute(index, 1));
  g.userData.shown = shown;
  g.setDrawRange(0, shown);
  g.computeBoundingSphere();
  return g;
}

/** Longest that the ground under the rock is copied in one go. */
const CUT_MS = 3;

export class Crags {
  readonly object = new Group();
  private readonly meshes = new Map<number, Mesh<BufferGeometry, MeshStandardMaterial>>();
  private readonly material: MeshStandardMaterial;
  private readonly across: number;
  private readonly grain: Grain;
  /** Pieces whose ground has moved since they were carved. */
  private readonly due = new Set<number>();
  private carving = false;
  private over = false;

  constructor(private readonly field: Heightfield, climate: Climate, shared: SharedUniforms, textures: { detail: DetailTextures; splat: Texture }, rock: readonly (Rock | null)[], private readonly seed: number) {
    this.grain = grainOf(field);
    this.across = Math.ceil(field.grid.width / this.grain.chunk);
    this.material = cragMaterial(field, climate, shared, textures);
    rock.forEach((r, key) => this.place(key, r));
  }

  private place(key: number, rock: Rock | null): void {
    const old = this.meshes.get(key);
    old?.geometry.dispose();
    if (!rock) {
      if (old) this.object.remove(old);
      this.meshes.delete(key);
      return;
    }
    const geometry = geometryOf(rock);
    if (old) {
      old.geometry = geometry;
      return;
    }
    const mesh = new Mesh(geometry, this.material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    // Behind the triangles that are seen lie the fewer ones that throw the shadow.
    mesh.onBeforeShadow = () => mesh.geometry.setDrawRange(mesh.geometry.userData.shown, Infinity);
    mesh.onAfterShadow = () => mesh.geometry.setDrawRange(0, mesh.geometry.userData.shown);
    this.meshes.set(key, mesh);
    this.object.add(mesh);
  }

  /** The rock where the ground under it moved is carved again: each piece once, however many of the areas touch it (update). */
  settle(areas: readonly NodeArea[]): void {
    const { field } = this;
    const { chunk } = this.grain;
    for (const key of [...this.meshes.keys()]) {
      const [x, z] = [(key % this.across) * chunk, Math.floor(key / this.across) * chunk];
      const moved = areas.some((a) => field.nodeX(a.i0) <= x + chunk && field.nodeX(a.i1) >= x && field.nodeX(a.j0) <= z + chunk && field.nodeX(a.j1) >= z && touchesRock(field, a));
      if (moved) this.due.add(key);
    }
  }

  /**
   * The pieces that are due, all at once and in a worker: each takes a tenth of a second or more on a map with ranges of rock.
   * What moves meanwhile has its turn after that.
   */
  update(): void {
    if (this.carving || !this.due.size) return;
    this.carving = true;
    const keys = [...this.due];
    this.due.clear();
    this.recarve(keys)
      .catch((e) => console.error('[terrain] the rock keeps its old shape:', e))
      .finally(() => (this.carving = false));
  }

  private async recarve(keys: readonly number[]): Promise<void> {
    const { field, grain, seed } = this;
    const blocks: CarveJob['blocks'][number][] = [];
    await inSlices(
      keys,
      (key) => {
        const [cx, cz] = [key % this.across, Math.floor(key / this.across)];
        blocks.push({ cx, cz, land: cut(field, cx, cz, grain) });
      },
      CUT_MS,
    );
    if (this.over) return;
    const job: CarveJob = { seed, grain, blocks };
    const carved = await offThread(() => new Worker(new URL('./rock.worker.ts', import.meta.url), { type: 'module' }), job, carveBlocks);
    await inSlices(carved.keys(), (i) => {
      if (this.over) return;
      note(field, blocks[i], grain, carved[i]);
      this.place(keys[i], carved[i].rock);
    });
  }

  dispose(): void {
    this.over = true;
    for (const m of this.meshes.values()) m.geometry.dispose();
    this.material.dispose();
  }
}

function touchesRock({ nx, rock }: Heightfield, { i0, j0, i1, j1 }: NodeArea): boolean {
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (rock[j * nx + i] > ROCK_RIM) return true;
  return false;
}

function cragMaterial(field: Heightfield, climate: Climate, shared: SharedUniforms, t: { detail: DetailTextures; splat: Texture }): MeshStandardMaterial {
  const { mean, tiles, roughness } = LAYERS[ROCK_LAYER];
  const material = new MeshStandardMaterial({ roughness, metalness: 0 });
  const uniforms = { ...shared, uAlbedo: { value: t.detail.albedo }, uRelief: { value: t.detail.relief }, uSplat: { value: t.splat }, uNodes: { value: new Vector2(field.nx, field.nz) }, uRock: { value: rgb(climate.rock) } };
  patchMaterial(material, 'crag', (shader) =>
    patchShader(shader, uniforms, {
      vertexHead: 'attribute vec4 look;\nvarying vec3 vAt;\nvarying vec3 vFace;\nvarying vec4 vLook;',
      vertex: { begin_vertex: '@\nvAt = position;\nvFace = normal;\nvLook = look;' },
      fragmentHead: /* glsl */ `
        precision highp sampler2DArray;
        varying vec3 vAt;
        varying vec3 vFace;
        varying vec4 vLook;
        uniform sampler2DArray uAlbedo;
        uniform sampler2DArray uRelief;
        uniform sampler2D uSplat;
        uniform vec2 uNodes;
        uniform vec3 uRock;
        ${TILE_GLSL}
        ${NODE_UV_GLSL}
        ${NOISE_GLSL}
        ${SNOW_GLSL}
        const vec3 MEAN = vec3(${mean.map((v) => v.toFixed(4)).join(', ')});
        vec3 triplanar(sampler2DArray t, vec3 q, vec3 k) {
          return texture(t, vec3(q.zy, ${ROCK_LAYER}.0)).rgb * k.x + texture(t, vec3(q.xz, ${ROCK_LAYER}.0)).rgb * k.y + texture(t, vec3(q.xy, ${ROCK_LAYER}.0)).rgb * k.z;
        }
      `,
      fragment: {
        map_fragment: /* glsl */ `
          vec3 face = normalize(vFace);
          vec3 k = pow(abs(face), vec3(4.0));
          k /= k.x + k.y + k.z;
          // Grain, and the same picture three times as large for cracks and blocks.
          vec3 q = vAt * ${(tiles * 1.6).toFixed(3)};
          vec3 w = vAt.yzx * ${(tiles * 0.52).toFixed(3)} + 0.37;
          vec3 grain = triplanar(uAlbedo, q, k) / MEAN;
          vec3 broad = triplanar(uAlbedo, w, k.yzx) / MEAN;
          vec3 stone = grain * mix(vec3(1.0), broad, 0.6);
          vec3 rx = texture(uRelief, vec3(q.zy, ${ROCK_LAYER}.0)).rgb;
          vec3 ry = texture(uRelief, vec3(q.xz, ${ROCK_LAYER}.0)).rgb;
          vec3 rz = texture(uRelief, vec3(q.xy, ${ROCK_LAYER}.0)).rgb;
          vec3 dent = vec3(0.0, rx.y * 2.0 - 1.0, rx.x * 2.0 - 1.0) * k.x + vec3(ry.x * 2.0 - 1.0, 0.0, 1.0 - ry.y * 2.0) * k.y + vec3(rz.x * 2.0 - 1.0, rz.y * 2.0 - 1.0, 0.0) * k.z;
          vec3 bx = texture(uRelief, vec3(w.zy, ${ROCK_LAYER}.0)).rgb;
          vec3 by = texture(uRelief, vec3(w.xz, ${ROCK_LAYER}.0)).rgb;
          vec3 bz = texture(uRelief, vec3(w.xy, ${ROCK_LAYER}.0)).rgb;
          // w is the world turned by one axis; turn its dents back.
          dent += 0.9 * (vec3(0.0, bx.y * 2.0 - 1.0, bx.x * 2.0 - 1.0) * k.y + vec3(by.x * 2.0 - 1.0, 0.0, 1.0 - by.y * 2.0) * k.z + vec3(bz.x * 2.0 - 1.0, bz.y * 2.0 - 1.0, 0.0) * k.x).zxy;
          float pit = rx.z * k.x + ry.z * k.y + rz.z * k.z;
          vec3 land = satellite(vAt.xz);
          land *= 0.5 / max(0.5, max(land.r, max(land.g, land.b)));
          vec3 stoneColor = mix(uRock, land, 0.25) * mix(vec3(dot(stone, vec3(0.33))), stone, 0.7) * mix(0.62, 1.18, smoothstep(0.25, 0.75, pit));
          float upright = 1.0 - k.y;
          // Beds, bent as the rock is: bands of pale and dark, fine layers where the rock is bedded at all.
          float level = vAt.y - (vLook.w - 0.5) * ${(2 * BEND).toFixed(1)};
          float along = vnoise(vAt.xz * 1.1);
          stoneColor *= mix(vec3(0.76, 0.75, 0.76), vec3(1.24, 1.2, 1.12), mix(0.5, clamp(vLook.y + (along - 0.5) * 0.3, 0.0, 1.0), 0.35 + 0.65 * vLook.z));
          float layer = vnoise(vec2(level * 17.0 + along * 2.0, (vAt.x - vAt.z) * 0.7));
          stoneColor *= mix(1.0, 0.72 + 0.56 * layer, upright * vLook.z * 0.8);
          // Rust in patches, dark streaks where water runs down, dust and turf on what lies level.
          float rust = smoothstep(0.5, 0.85, vnoise(vec2(level * 1.6, (vAt.x + vAt.z) * 0.45)));
          stoneColor *= mix(vec3(1.0), vec3(1.16, 0.88, 0.69), rust * 0.7);
          float wet = smoothstep(0.55, 0.85, vnoise(vec2((vAt.x + vAt.z * 0.7) * 5.0, vAt.y * 0.7)) * (0.7 + 0.6 * vnoise(vAt.xz * 0.9 + 7.0)));
          stoneColor *= 1.0 - 0.38 * wet * upright;
          stoneColor = mix(stoneColor, land * 0.9, smoothstep(0.7, 0.93, face.y) * 0.6 * smoothstep(0.3, 0.65, vnoise(vAt.xz * 2.3)));
          float corner = smoothstep(0.02, 0.85, vLook.x);
          stoneColor *= mix(0.5, 1.0, corner);
          float lying = smoothstep(0.35, 0.75, face.y);
          float snow = clamp(texture2D(uSplat, nodeUv(vAt.xz, uNodes)).b * 1.7 - vnoise(vAt.xz * 3.1) * 0.5, 0.0, 1.0) * lying;
          snow = max(snow, fallen(face, vAt.xz));
          stoneColor = mix(stoneColor, vec3(0.7, 0.75, 0.82), snow);
          diffuseColor.rgb = stoneColor;
        `,
        normal_fragment_begin: 'vec3 normal = normalize((viewMatrix * vec4(normalize(face + dent * 1.3 * (1.0 - 0.8 * snow)), 0.0)).xyz);\nvec3 nonPerturbedNormal = normal;',
        normal_fragment_maps: '',
        lights_physical_fragment: '@\nmaterial.specularF90 = 0.22;',
        aomap_fragment: 'reflectedLight.indirectDiffuse *= mix(0.5, 1.0, corner);\nreflectedLight.indirectSpecular *= mix(0.3, 1.0, corner);',
        opaque_fragment: 'outgoingLight = fogOfWar(foreign(outgoingLight, vAt.xz), tileData(vAt.xz).r, vAt.xz, formOf(face, dot(stoneColor, vec3(0.2126, 0.7152, 0.0722)) / dot(uRock, vec3(0.2126, 0.7152, 0.0722))));\n@',
      },
    }),
  );
  return material;
}
