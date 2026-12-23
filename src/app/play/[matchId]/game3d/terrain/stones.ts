/** Scree and boulders at the foot of crags, boulders in dry country and in the shallows of fords. */

import {
  BufferGeometry,
  Group,
  IcosahedronGeometry,
  MeshDepthMaterial,
  MeshStandardMaterial,
  Vector3,
  type DataArrayTexture,
} from 'three';
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Terrain as Tile } from '@/engine';
import type { Frame, Quality } from '../contract';
import type { Climate } from './climate';
import type { Cover } from './cover';
import { surfaceAt } from './rock';
import { ROCK_RIM, NODES_PER_TILE, PAD, type Heightfield, type NodeArea } from './heightfield';
import { fbm, noise2, randomFrom } from './noise';
import { PLACE_GLSL, Placements, Scatter } from './scatter';
import { LAYERS, NOISE_GLSL, ROCK_LAYER, SNOW_GLSL, TILE_GLSL, patchMaterial, patchShader, rgb, type SharedUniforms } from './shading';
import type { TileTexture } from './tileTexture';

const NEAR: Readonly<Record<Quality, number>> = { low: 6, medium: 7, high: 16 };
const FAR: Readonly<Record<Quality, number>> = { low: 50, medium: 65, high: 120 };
const SCREE_FAR: Readonly<Record<Quality, number>> = { low: 20, medium: 35, high: 60 };
/** Share of its size a boulder sits in the ground. */
const BOULDER_SINK = 0.12;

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
  // Broken faces meet at edges.
  const broken = toCreasedNormals(g, 0.42);
  g.dispose();
  return broken;
}

export class Stones {
  readonly object = new Group();
  private readonly boulders: Scatter | null = null;
  private readonly scree: Scatter | null = null;
  private readonly disposables: { dispose(): void }[] = [];

  constructor(private readonly field: Heightfield, climate: Climate, cover: Cover, shared: SharedUniforms, albedo: DataArrayTexture, quality: Quality, seed: number) {
    const { width, height } = field.grid;
    const placed = placeBoulders(field, cover, seed);
    const broken = placeScree(field, seed);
    if (placed.count || broken.count) {
      const models: [BufferGeometry, BufferGeometry] = [boulder(quality === 'high' ? 3 : 2), boulder(quality === 'high' ? 1 : 0)];
      const material = boulderMaterial(climate, shared, albedo);
      const depth = new MeshDepthMaterial();
      patchMaterial(depth, 'boulder-depth', (shader) =>
        patchShader(shader, shared, { vertexHead: TILE_GLSL + PLACE_GLSL, vertex: { begin_vertex: 'vec3 transformed = placeTurn(position) * place.w * step(0.08, tileData(place.xz).r) + place.xyz;' } }),
      );
      this.boulders = new Scatter(placed, width, height, models, material, depth, NEAR[quality], FAR[quality]);
      this.object.add(this.boulders.object);
      const chips: [BufferGeometry, BufferGeometry] = [boulder(1), boulder(0)];
      this.scree = new Scatter(broken, width, height, chips, material, depth, NEAR[quality] / 2, SCREE_FAR[quality], false);
      this.object.add(this.scree.object);
      this.disposables.push(...models, ...chips, material, depth);
    }
  }

  settle({ i0, j0, i1, j1 }: NodeArea): void {
    const { field } = this;
    const [x0, z0, x1, z1] = [field.nodeX(i0), field.nodeX(j0), field.nodeX(i1), field.nodeX(j1)];
    const heightAt = (x: number, z: number) => surfaceAt(field, x, z);
    this.boulders?.settle(x0, z0, x1, z1, heightAt, BOULDER_SINK);
    this.scree?.settle(x0, z0, x1, z1, heightAt, BOULDER_SINK);
  }

  blast(x: number, z: number, radius: number): void {
    this.boulders?.clear(x, z, radius);
    this.scree?.clear(x, z, radius);
  }

  update(frame: Frame, tiles: TileTexture, buildingsAppeared: boolean): void {
    for (const s of [this.boulders, this.scree]) {
      if (buildingsAppeared) s?.hideOn(tiles.cleared);
      s?.update(frame);
    }
  }

  dispose(): void {
    this.boulders?.dispose();
    this.scree?.dispose();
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
        fragmentHead: `precision highp sampler2DArray;\nvarying vec4 vStone;\nvarying vec3 vStoneNormal;\nvarying float vShade;\nvarying vec2 vAt;\nuniform sampler2DArray uAlbedo;\nuniform vec3 uRock;\n${TILE_GLSL}\n${NOISE_GLSL}\n${SNOW_GLSL}`,
        fragment: {
          map_fragment: /* glsl */ `
            vec3 k = pow(abs(vStoneNormal), vec3(3.0));
            k /= k.x + k.y + k.z;
            vec3 stone = texture(uAlbedo, vec3(vStone.zy, ${ROCK_LAYER}.0)).rgb * k.x + texture(uAlbedo, vec3(vStone.xz, ${ROCK_LAYER}.0)).rgb * k.y + texture(uAlbedo, vec3(vStone.xy, ${ROCK_LAYER}.0)).rgb * k.z;
            stone /= vec3(${mean});
            diffuseColor.rgb = uRock * mix(vec3(dot(stone, vec3(0.33))), stone, 0.5) * 1.35 * mix(0.5, 1.0, smoothstep(-0.05, 0.3, vShade));
            diffuseColor.rgb = mix(diffuseColor.rgb, SNOW, fallen(normalize(vStoneNormal), vAt));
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
      const want = t === Tile.Rock ? 0.7 : t === Tile.Beach ? 0.12 : 0.05 + dry * field2 * 1.3;
      for (let n = Math.floor(want + rnd()); n > 0; n--) {
        const x = tx + rnd();
        const z = tz + rnd();
        const size = t === Tile.Rock ? 0.1 + rnd() * rnd() * 0.3 : 0.03 + rnd() * rnd() * rnd() * 0.16;
        const yaw = rnd() * 6.283;
        const look = rnd();
        if (field.heightAt(x, z) < -0.05 || field.normalAt(x, z, normal).y < 0.8) continue;
        out.add(x, surfaceAt(field, x, z) - size * BOULDER_SINK, z, size, yaw, look);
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

/** Broken rock below every wall: coarse close in, small where it runs out over the edge of the open ground. */
function placeScree(field: Heightfield, seed: number): Placements {
  const out = new Placements();
  const rnd = randomFrom(seed + 707);
  const normal = new Vector3();
  const { nx, rock, mass, scree } = field;
  const { width, height, tiles } = field.grid;
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] !== Tile.Rock) continue;
    for (let n = 0; n < 150; n++) {
      const x = (i % width) - 0.45 + rnd() * 1.9;
      const z = Math.floor(i / width) - 0.45 + rnd() * 1.9;
      const [keep, big, yaw, look] = [rnd(), rnd(), rnd() * 6.283, rnd()];
      if (x < 0 || z < 0 || x >= width || z >= height) continue;
      const node = Math.round((z + PAD) * NODES_PER_TILE) * nx + Math.round((x + PAD) * NODES_PER_TILE);
      const share = Math.min(ROCK_RIM, rock[node]);
      if (mass[node] > scree[node] + 0.02 || keep > 0.04 + share * 3 || field.heightAt(x, z) < 0.02 || field.normalAt(x, z, normal).y < 0.3) continue;
      const inside = tiles[Math.floor(z) * width + Math.floor(x)] === Tile.Rock;
      const size = 0.024 + big ** 5 * (inside ? 0.17 : 0.07) + 0.1 * share * look;
      out.add(x, surfaceAt(field, x, z) - size * BOULDER_SINK, z, size, yaw, look);
    }
  }
  return out;
}
