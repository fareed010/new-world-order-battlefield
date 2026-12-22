/** Boulders at the foot of crags and in dry country, and ore outcrops that shrink as they are mined. */

import {
  BufferGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  MeshDepthMaterial,
  MeshStandardMaterial,
  Vector3,
  type DataArrayTexture,
} from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Terrain as Tile } from '@/engine';
import type { Frame, Quality } from '../contract';
import type { Climate } from './climate';
import type { Cover } from './cover';
import { NODES_PER_TILE, PAD, type Heightfield, type NodeArea } from './heightfield';
import { fbm, noise2, randomFrom } from './noise';
import { PLACE_GLSL, Placements, Scatter } from './scatter';
import { LAYERS, NOISE_GLSL, ROCK_LAYER, TILE_GLSL, floats, patchMaterial, patchShader, rgb, type SharedUniforms } from './shading';
import type { TileTexture } from './tileTexture';

const NEAR: Readonly<Record<Quality, number>> = { low: 6, medium: 10, high: 16 };
const FAR: Readonly<Record<Quality, number>> = { low: 50, medium: 80, high: 120 };
/** Share of its size a boulder sits in the ground. */
const BOULDER_SINK = 0.12;
/** Outcrops on a full ore tile. */
const OUTCROPS = 6;

/** A weathered block: a ball cut by random planes, then roughened. */
function boulder(detail: number): BufferGeometry {
  const ball = new IcosahedronGeometry(1, detail);
  ball.deleteAttribute('normal');
  ball.deleteAttribute('uv');
  const g = mergeVertices(ball, 1e-4);
  ball.dispose();
  const rnd = randomFrom(37);
  const cuts = Array.from({ length: 14 }, () => ({ n: new Vector3(rnd() - 0.5, (rnd() - 0.35) * 0.9, rnd() - 0.5).normalize(), d: 0.42 + rnd() * 0.3 }));
  const p = g.attributes.position;
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const c of cuts) {
      const over = v.dot(c.n) - c.d;
      if (over > 0) v.addScaledVector(c.n, -over * 0.97);
    }
    v.multiplyScalar(1 + 0.1 * noise2(v.x * 3 + v.y * 2, v.z * 3 - v.y, 3));
    p.setXYZ(i, v.x * 0.85, v.y * 0.66 + 0.16, v.z * 0.7);
  }
  g.computeVertexNormals();
  return g;
}

/** Crystals leaning out of a lump. */
function outcrop(sides: number, small: number): BufferGeometry {
  const rnd = randomFrom(61);
  const position: number[] = [];
  const face = (a: Vector3, b: Vector3, c: Vector3) => position.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  const spike = (x: number, z: number, lean: number, yaw: number, r: number, h: number) => {
    const axis = new Vector3(Math.cos(yaw) * lean, 1, Math.sin(yaw) * lean).normalize();
    const u = new Vector3(axis.y, -axis.x, 0).normalize();
    const w = new Vector3().crossVectors(axis, u);
    const ring = (at: number, k: number) =>
      Array.from({ length: sides }, (_, i) => {
        const t = (i / sides) * Math.PI * 2 + yaw;
        return new Vector3(x, -0.12, z).addScaledVector(axis, at).addScaledVector(u, Math.cos(t) * k).addScaledVector(w, Math.sin(t) * k);
      });
    const lo = ring(0, r * 0.9);
    const hi = ring(h * 0.74, r);
    const tip = new Vector3(x, -0.12, z).addScaledVector(axis, h).addScaledVector(u, r * 0.25);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      face(lo[i], hi[i], lo[j]);
      face(lo[j], hi[i], hi[j]);
      face(hi[i], tip, hi[j]);
    }
  };
  spike(0, 0, 0.1, 0.5, 0.17, 1);
  for (let k = 0; k < small; k++) {
    const a = (k / small) * Math.PI * 2 + rnd() * 0.6;
    const d = 0.16 + rnd() * 0.16;
    spike(Math.cos(a) * d, Math.sin(a) * d, 0.35 + rnd() * 0.5, a, 0.08 + rnd() * 0.06, 0.42 + rnd() * 0.42);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', floats(position, 3));
  g.computeVertexNormals();
  return g;
}

export class Stones {
  readonly object = new Group();
  private readonly boulders: Scatter | null = null;
  private readonly ore: Scatter | null;
  private readonly disposables: { dispose(): void }[] = [];

  constructor(private readonly field: Heightfield, climate: Climate, cover: Cover, shared: SharedUniforms, albedo: DataArrayTexture, quality: Quality, seed: number) {
    const { width, height } = field.grid;
    const placed = placeBoulders(field, cover, seed);
    if (placed.count) {
      const models: [BufferGeometry, BufferGeometry] = [boulder(quality === 'high' ? 3 : 2), boulder(1)];
      const material = boulderMaterial(climate, shared, albedo);
      const depth = new MeshDepthMaterial();
      patchMaterial(depth, 'boulder-depth', (shader) =>
        patchShader(shader, shared, { vertexHead: TILE_GLSL + PLACE_GLSL, vertex: { begin_vertex: 'vec3 transformed = placeTurn(position) * place.w * step(0.08, tileData(place.xz).r) + place.xyz;' } }),
      );
      this.boulders = new Scatter(placed, width, height, models, material, depth, NEAR[quality], FAR[quality]);
      this.object.add(this.boulders.object);
      this.disposables.push(...models, material, depth);
    }
    this.ore = this.buildOre(field, shared, quality, seed);
    if (this.ore) this.object.add(this.ore.object);
  }

  private buildOre(field: Heightfield, shared: SharedUniforms, quality: Quality, seed: number): Scatter | null {
    const { width, height, tiles } = field.grid;
    const rnd = randomFrom(seed + 7);
    const placed = new Placements();
    for (let i = 0; i < tiles.length; i++) {
      if (tiles[i] !== Tile.Ore) continue;
      const tx = i % width;
      const tz = Math.floor(i / width);
      const turn = rnd() * 6.283;
      for (let k = 0; k < OUTCROPS; k++) {
        const a = turn + k * 2.399963;
        const d = 0.12 + 0.33 * Math.sqrt((k + 0.5) / OUTCROPS);
        const x = tx + 0.5 + Math.cos(a) * d;
        const z = tz + 0.5 + Math.sin(a) * d;
        // Ordered by k, so a tile's outcrops go one after another as it is mined.
        placed.add(x, field.heightAt(x, z), z, 0.13 + rnd() * rnd() * 0.24, rnd() * 6.283, k / OUTCROPS);
      }
    }
    if (!placed.count) return null;
    const head = /* glsl */ `
      attribute vec4 place;
      attribute vec4 pose;
      ${TILE_GLSL}
      vec3 orePoint(vec3 p) {
        float left = texture2D(uTiles, (floor(place.xz) + 0.5) / uSize).g;
        float size = smoothstep(pose.y * 0.8 - 0.02, pose.y * 0.8 + 0.2, sqrt(left)) * step(0.002, left) * step(0.08, tileData(place.xz).r) * (0.55 + 0.45 * sqrt(left));
        float s = sin(pose.x);
        float c = cos(pose.x);
        return vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z) * place.w * size + place.xyz - vec3(0.0, (1.0 - size) * 0.1, 0.0);
      }
    `;
    const material = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.24, metalness: 0.35, side: DoubleSide });
    patchMaterial(material, 'ore', (shader) =>
      patchShader(shader, shared, {
        vertexHead: `${head}\nvarying vec4 vOre;\nvarying vec2 vAt;`,
        vertex: {
          beginnormal_vertex: 'vec3 objectNormal = vec3(cos(pose.x) * normal.x - sin(pose.x) * normal.z, normal.y, sin(pose.x) * normal.x + cos(pose.x) * normal.z);',
          begin_vertex: 'vec3 transformed = orePoint(position);\nvOre = vec4(position, tileData(place.xz).r);\nvAt = place.xz;',
        },
        fragmentHead: `varying vec4 vOre;\nvarying vec2 vAt;\n${TILE_GLSL}\n${NOISE_GLSL}`,
        fragment: {
          map_fragment: /* glsl */ `
            float vein = vnoise(vOre.xy * 9.0 + vOre.z * 7.0);
            diffuseColor.rgb = mix(vec3(0.2, 0.09, 0.02), vec3(0.95, 0.5, 0.07), smoothstep(0.2, 0.75, vein * 0.6 + vOre.y * 0.75));
          `,
          roughnessmap_fragment: 'float roughnessFactor = mix(0.55, roughness, smoothstep(0.0, 0.5, vOre.y));',
          emissivemap_fragment: /* glsl */ `
            {
              // Facets flash as the eye moves past them.
              vec3 toEye = normalize(vViewPosition);
              float facet = hash12(floor(normal.xy * 23.0) + floor(vOre.xz * 6.0));
              float glint = pow(max(0.0, sin(facet * 40.0 + dot(toEye, vec3(31.0, 23.0, 17.0)) + uTime * 0.6)), 24.0);
              totalEmissiveRadiance += vec3(1.0, 0.72, 0.26) * (glint * 1.6 * step(0.25, vOre.y) + 0.05) * (0.25 + 0.75 * uDaylight);
            }
          `,
          opaque_fragment: 'outgoingLight = fogOfWar(outgoingLight, vOre.w, vAt);\n@',
        },
      }),
    );
    const depth = new MeshDepthMaterial({ side: DoubleSide });
    patchMaterial(depth, 'ore-depth', (shader) => patchShader(shader, shared, { vertexHead: head, vertex: { begin_vertex: 'vec3 transformed = orePoint(position);' } }));
    const models: [BufferGeometry, BufferGeometry] = [outcrop(6, 6), outcrop(4, 3)];
    this.disposables.push(...models, material, depth);
    return new Scatter(placed, width, height, models, material, depth, NEAR[quality], 1000);
  }

  settle({ i0, j0, i1, j1 }: NodeArea): void {
    const { field } = this;
    const [x0, z0, x1, z1] = [field.nodeX(i0), field.nodeX(j0), field.nodeX(i1), field.nodeX(j1)];
    const heightAt = (x: number, z: number) => field.heightAt(x, z);
    this.boulders?.settle(x0, z0, x1, z1, heightAt, BOULDER_SINK);
    this.ore?.settle(x0, z0, x1, z1, heightAt);
  }

  update(frame: Frame, tiles: TileTexture, buildingsAppeared: boolean): void {
    if (buildingsAppeared) this.boulders?.hideOn(tiles.cleared);
    this.boulders?.update(frame);
    this.ore?.update(frame);
  }

  dispose(): void {
    this.boulders?.dispose();
    this.ore?.dispose();
    for (const d of this.disposables) d.dispose();
  }
}

function boulderMaterial(climate: Climate, shared: SharedUniforms, albedo: DataArrayTexture): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  const mean = LAYERS[ROCK_LAYER].mean.map((v) => v.toFixed(3)).join(', ');
  patchMaterial(material, 'boulder', (shader) =>
    patchShader(
      shader,
      { ...shared, uAlbedo: { value: albedo }, uRock: { value: rgb(climate.rock) } },
      {
        vertexHead: `${TILE_GLSL}\n${PLACE_GLSL}\nvarying vec4 vStone;\nvarying vec3 vStoneNormal;\nvarying float vShade;\nvarying vec2 vAt;`,
        vertex: {
          beginnormal_vertex: 'vec3 objectNormal = placeTurn(normal);\nvStoneNormal = normal;',
          begin_vertex: 'vec3 transformed = placeTurn(position) * place.w * step(0.08, tileData(place.xz).r) + place.xyz;\nvAt = place.xz;\nvStone = vec4(position * place.w * 1.6 + pose.y * 9.0, tileData(place.xz).r);\nvShade = position.y;',
        },
        fragmentHead: `precision highp sampler2DArray;\nvarying vec4 vStone;\nvarying vec3 vStoneNormal;\nvarying float vShade;\nvarying vec2 vAt;\nuniform sampler2DArray uAlbedo;\nuniform vec3 uRock;\n${TILE_GLSL}`,
        fragment: {
          map_fragment: /* glsl */ `
            vec3 k = pow(abs(vStoneNormal), vec3(3.0));
            k /= k.x + k.y + k.z;
            vec3 stone = texture(uAlbedo, vec3(vStone.zy, ${ROCK_LAYER}.0)).rgb * k.x + texture(uAlbedo, vec3(vStone.xz, ${ROCK_LAYER}.0)).rgb * k.y + texture(uAlbedo, vec3(vStone.xy, ${ROCK_LAYER}.0)).rgb * k.z;
            stone /= vec3(${mean});
            diffuseColor.rgb = uRock * mix(vec3(dot(stone, vec3(0.33))), stone, 0.5) * 1.35 * mix(0.5, 1.0, smoothstep(-0.05, 0.3, vShade));
          `,
          opaque_fragment: 'outgoingLight = fogOfWar(foreign(outgoingLight, vAt), vStone.w, vAt);\n@',
        },
      },
    ),
  );
  return material;
}

function placeBoulders(field: Heightfield, cover: Cover, seed: number): Placements {
  const out = new Placements();
  const rnd = randomFrom(seed + 303);
  const normal = new Vector3();
  const { width, height, tiles } = field.grid;
  for (let tz = 0; tz < height; tz++) {
    for (let tx = 0; tx < width; tx++) {
      const t = tiles[tz * width + tx];
      if (t !== Tile.Grass && t !== Tile.Rock && t !== Tile.Beach) continue;
      const q0 = ((tz + PAD) * NODES_PER_TILE + 2) * field.nx + (tx + PAD) * NODES_PER_TILE + 2;
      const dry = cover.splat[q0 * 4 + 3] / 255;
      const field2 = Math.max(0, fbm(tx * 0.22, tz * 0.22, 3, seed + 9));
      const want = t === Tile.Rock ? 1.6 : t === Tile.Beach ? 0.12 : 0.05 + dry * field2 * 1.3;
      for (let n = Math.floor(want + rnd()); n > 0; n--) {
        const x = tx + rnd();
        const z = tz + rnd();
        const size = t === Tile.Rock ? 0.12 + rnd() * rnd() * 0.5 : 0.03 + rnd() * rnd() * rnd() * 0.16;
        const yaw = rnd() * 6.283;
        const look = rnd();
        if (field.heightAt(x, z) < -0.05 || field.normalAt(x, z, normal).y < 0.8) continue;
        out.add(x, field.heightAt(x, z) - size * BOULDER_SINK, z, size, yaw, look);
      }
    }
  }
  // Stones of the river lie in and beside every ford.
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] !== Tile.Ford) continue;
    for (let n = 0; n < 9; n++) {
      const x = (i % width) + rnd() * 1.2 - 0.1;
      const z = Math.floor(i / width) + rnd() * 1.2 - 0.1;
      const size = 0.035 + rnd() * rnd() * 0.09;
      const [yaw, look] = [rnd() * 6.283, rnd()];
      if (x < 0 || z < 0 || x >= width || z >= height) continue;
      out.add(x, field.heightAt(x, z) - size * BOULDER_SINK, z, size, yaw, look);
    }
  }
  return out;
}
