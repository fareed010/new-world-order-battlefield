/** The beds of rock cut in beds.ts, as meshes. */

import { BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardMaterial, Vector2, type Texture } from 'three';
import { CHUNK, bedded, type Beds } from './beds';
import type { Climate } from './climate';
import { BED_RIM, type Heightfield, type NodeArea } from './heightfield';
import { LAYERS, NODE_UV_GLSL, NOISE_GLSL, ROCK_LAYER, TILE_GLSL, patchMaterial, patchShader, rgb, type DetailTextures, type SharedUniforms } from './shading';

function geometryOf({ position, normal, look, faces }: Beds): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setAttribute('normal', new BufferAttribute(normal, 4, true));
  g.setAttribute('look', new BufferAttribute(look, 4, true));
  g.userData.faces = faces;
  g.computeBoundingSphere();
  return g;
}

export class Crags {
  readonly object = new Group();
  private readonly meshes = new Map<number, Mesh<BufferGeometry, MeshStandardMaterial>>();
  private readonly material: MeshStandardMaterial;
  private readonly across: number;

  constructor(private readonly field: Heightfield, climate: Climate, shared: SharedUniforms, textures: { detail: DetailTextures; splat: Texture }, beds: readonly (Beds | null)[], private readonly seed: number) {
    this.across = Math.ceil(field.grid.width / CHUNK);
    this.material = cragMaterial(field, climate, shared, textures);
    beds.forEach((b, key) => this.place(key, b));
  }

  private place(key: number, beds: Beds | null): void {
    const old = this.meshes.get(key);
    old?.geometry.dispose();
    if (!beds) {
      if (old) this.object.remove(old);
      this.meshes.delete(key);
      return;
    }
    const geometry = geometryOf(beds);
    if (old) {
      old.geometry = geometry;
      return;
    }
    const mesh = new Mesh(geometry, this.material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    // Shadows are drawn from the sides turned away from the sun, which treads never are.
    mesh.onBeforeShadow = () => mesh.geometry.setDrawRange(0, mesh.geometry.userData.faces);
    mesh.onAfterShadow = () => mesh.geometry.setDrawRange(0, Infinity);
    this.meshes.set(key, mesh);
    this.object.add(mesh);
  }

  /** Cut the beds again where the ground under them moved. */
  settle({ i0, j0, i1, j1 }: NodeArea): void {
    const { field } = this;
    for (const key of [...this.meshes.keys()]) {
      const [x, z] = [(key % this.across) * CHUNK, Math.floor(key / this.across) * CHUNK];
      if (field.nodeX(i0) > x + CHUNK || field.nodeX(i1) < x || field.nodeX(j0) > z + CHUNK || field.nodeX(j1) < z) continue;
      if (touchesRock(field, { i0, j0, i1, j1 })) this.place(key, bedded(field, key % this.across, Math.floor(key / this.across), this.seed));
    }
  }

  dispose(): void {
    for (const m of this.meshes.values()) m.geometry.dispose();
    this.material.dispose();
  }
}

function touchesRock({ nx, rock }: Heightfield, { i0, j0, i1, j1 }: NodeArea): boolean {
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (rock[j * nx + i] > BED_RIM) return true;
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
      `,
      fragment: {
        map_fragment: /* glsl */ `
          vec3 face = normalize(vFace);
          vec3 k = pow(abs(face), vec3(4.0));
          k /= k.x + k.y + k.z;
          vec3 q = vAt * ${(tiles * 1.5).toFixed(3)};
          vec3 stone = texture(uAlbedo, vec3(q.zy, ${ROCK_LAYER}.0)).rgb * k.x + texture(uAlbedo, vec3(q.xz, ${ROCK_LAYER}.0)).rgb * k.y + texture(uAlbedo, vec3(q.xy, ${ROCK_LAYER}.0)).rgb * k.z;
          stone /= vec3(${mean.map((v) => v.toFixed(4)).join(', ')});
          vec3 rx = texture(uRelief, vec3(q.zy, ${ROCK_LAYER}.0)).rgb;
          vec3 ry = texture(uRelief, vec3(q.xz, ${ROCK_LAYER}.0)).rgb;
          vec3 rz = texture(uRelief, vec3(q.xy, ${ROCK_LAYER}.0)).rgb;
          vec3 dent = vec3(0.0, rx.y * 2.0 - 1.0, rx.x * 2.0 - 1.0) * k.x + vec3(ry.x * 2.0 - 1.0, 0.0, 1.0 - ry.y * 2.0) * k.y + vec3(rz.x * 2.0 - 1.0, rz.y * 2.0 - 1.0, 0.0) * k.z;
          float pit = rx.z * k.x + ry.z * k.y + rz.z * k.z;
          vec3 land = satellite(vAt.xz);
          land *= 0.5 / max(0.5, max(land.r, max(land.g, land.b)));
          vec3 stoneColor = mix(uRock, land, 0.25) * mix(vec3(dot(stone, vec3(0.33))), stone, 0.7) * mix(0.6, 1.2, smoothstep(0.25, 0.75, pit));
          // Thin layers inside each bed, stained where water runs down; treads gather dust.
          float upright = 1.0 - k.y;
          float layer = vnoise(vec2(vLook.w * 5.0 + vLook.y * 97.0 + vnoise(vAt.xz * 1.3) * 1.2, (vAt.x - vAt.z) * 0.6));
          stoneColor *= mix(1.0, 0.62 + 0.72 * layer, upright * 0.9);
          // Partings between beds, worn open in places.
          stoneColor *= 1.0 - 0.45 * upright * smoothstep(0.14, 0.02, vLook.w) * smoothstep(0.3, 0.6, vnoise(vAt.xz * 2.7 + vLook.y * 31.0));
          stoneColor *= mix(1.0, 0.7 + 0.6 * vnoise(vec2((vAt.x + vAt.z * 0.7) * 5.0, vAt.y * 0.8)), upright * 0.6);
          // Beds of their own stone: dark shale, pale limestone, rusty sandstone, each fading along its length.
          float own = clamp(vLook.y + (vnoise(vAt.xz * 0.7) - 0.5) * 0.5, 0.0, 1.0);
          stoneColor *= mix(vec3(0.66, 0.65, 0.66), vec3(1.32, 1.27, 1.18), own);
          stoneColor *= mix(vec3(1.0), vec3(1.18, 0.86, 0.66), vLook.z * 0.75);
          stoneColor = mix(stoneColor, land * 0.9, (1.0 - upright) * 0.35 * smoothstep(0.35, 0.7, vnoise(vAt.xz * 2.3)));
          float corner = smoothstep(0.1, 0.8, vLook.x);
          stoneColor *= mix(0.42, 1.0, corner);
          float lying = smoothstep(0.35, 0.75, face.y);
          float snow = clamp(texture2D(uSplat, nodeUv(vAt.xz, uNodes)).b * 1.7 - vnoise(vAt.xz * 3.1) * 0.5, 0.0, 1.0) * lying;
          stoneColor = mix(stoneColor, vec3(0.7, 0.75, 0.82), snow);
          diffuseColor.rgb = stoneColor;
        `,
        normal_fragment_begin: 'vec3 normal = normalize((viewMatrix * vec4(normalize(face + dent * 1.7 * (1.0 - 0.8 * snow)), 0.0)).xyz);\nvec3 nonPerturbedNormal = normal;',
        normal_fragment_maps: '',
        lights_physical_fragment: '@\nmaterial.specularF90 = 0.22;',
        aomap_fragment: 'reflectedLight.indirectDiffuse *= mix(0.5, 1.0, corner);\nreflectedLight.indirectSpecular *= mix(0.3, 1.0, corner);',
        opaque_fragment: 'outgoingLight = fogOfWar(foreign(outgoingLight, vAt.xz), tileData(vAt.xz).r, vAt.xz, formOf(face, dot(stoneColor, vec3(0.2126, 0.7152, 0.0722)) / dot(uRock, vec3(0.2126, 0.7152, 0.0722))));\n@',
      },
    }),
  );
  return material;
}
