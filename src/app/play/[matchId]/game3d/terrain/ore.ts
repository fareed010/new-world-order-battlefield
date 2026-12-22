/**
 * An ore field as an open mine: broken ledges of banded, rusty rock shot through with gold, which shrink as
 * they are dug away, and heaps of waste rock round the rim. The ground between them is painted in ground.ts.
 */

import { BufferGeometry, DoubleSide, Euler, Group, IcosahedronGeometry, Matrix4, MeshDepthMaterial, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Terrain as Tile } from '@/engine';
import type { Frame, Quality } from '../contract';
import type { Heightfield, NodeArea } from './heightfield';
import { noise2, randomFrom } from './noise';
import { PLACE_GLSL, Placements, Scatter } from './scatter';
import { NOISE_GLSL, ORE_GLSL, TILE_GLSL, patchMaterial, patchShader, type SharedUniforms } from './shading';
import type { TileTexture } from './tileTexture';

const NEAR: Readonly<Record<Quality, number>> = { low: 6, medium: 10, high: 16 };
/** Ledges on a full ore tile. */
const LEDGES = 5;

/** Colours of a seam from its depth `s` in tiles and a place `q` on it: rgb, and gold in a. */
export const SEAM_GLSL = /* glsl */ `
vec4 seam(float s, vec2 q, float wide) {
  float band = vnoise(vec2(s * 3.1, 2.7)) * 0.55 + vnoise(vec2(s * 9.7, 8.1)) * 0.3 + vnoise(q * vec2(1.3, 5.0)) * 0.15;
  float grain = vnoise(q * vec2(5.0, 11.0)) * 0.4 + vnoise(q * 23.0) * 0.35 + vnoise(q * 61.0) * 0.25;
  vec3 c = mix(vec3(0.028, 0.026, 0.028), vec3(0.12, 0.045, 0.019), smoothstep(0.34, 0.48, band + (grain - 0.5) * 0.3));
  c = mix(c, vec3(0.21, 0.108, 0.04), smoothstep(0.52, 0.64, band + (grain - 0.5) * 0.3));
  c = mix(c, vec3(0.15, 0.135, 0.12), smoothstep(0.7, 0.78, band));
  c *= 0.45 + 1.1 * grain;
  // Gold runs in thin, broken threads along the beds (q.x), with finer ones across them.
  vec2 bent = q + vec2(0.0, (vnoise(q * 1.3 + 5.0) - 0.5) * 0.7 + (vnoise(q * 6.0) - 0.5) * 0.08);
  float along = abs(vnoise(bent * vec2(0.5, 4.2)) - 0.5) / 4.2;
  float across = abs(vnoise(bent * vec2(3.4, 0.9) + 31.0) - 0.5) / 3.4 + 0.006;
  float rich = smoothstep(0.42, 0.66, vnoise(q * vec2(0.6, 1.5) + 43.0) * 0.6 + vnoise(q * 3.7 + 7.0) * 0.4);
  float broken = smoothstep(0.42, 0.52, vnoise(q * 29.0) * 0.5 + vnoise(q * 71.0) * 0.5);
  float gold = smoothstep(0.016 + wide, 0.004 + wide * 0.4, min(along, across)) * rich * broken;
  return vec4(c, gold);
}
`;

/** A block split along flat faces. */
function block(detail: number, seed: number, size: readonly [number, number, number], turn: readonly [number, number, number], at: readonly [number, number, number]): BufferGeometry {
  const g = new IcosahedronGeometry(1, detail);
  g.deleteAttribute('uv');
  const rnd = randomFrom(seed);
  const cuts = Array.from({ length: 9 }, () => ({ n: new Vector3(rnd() - 0.5, (rnd() - 0.4) * 0.8, rnd() - 0.5).normalize(), d: 0.32 + rnd() * 0.26 }));
  const p = g.attributes.position;
  const v = new Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    for (const c of cuts) {
      const over = v.dot(c.n) - c.d;
      if (over > 0) v.addScaledVector(c.n, -over);
    }
    v.multiplyScalar(1.6 + 0.12 * noise2(v.x * 4 + v.y * 3, v.z * 4 - v.y * 2, seed));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.applyMatrix4(new Matrix4().compose(new Vector3(...at), new Quaternion().setFromEuler(new Euler(...turn)), new Vector3(...size)));
  g.computeVertexNormals();
  return g;
}

function merged(parts: BufferGeometry[]): BufferGeometry {
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

/** Tilted beds of rock breaking out of the ground, with rubble at their foot. */
function ledge(near: boolean): BufferGeometry {
  const parts = [
    block(near ? 2 : 0, 5, [0.62, 0.52, 0.36], [0.2, 0.3, 0.38], [0, 0.18, 0]),
    block(near ? 1 : 0, 8, [0.42, 0.36, 0.3], [-0.15, 1.2, 0.5], [0.48, 0.08, 0.3]),
  ];
  if (near) {
    parts.push(block(1, 13, [0.36, 0.24, 0.3], [0.3, 2.2, 0.3], [-0.5, 0.03, 0.34]));
    const rnd = randomFrom(29);
    for (let k = 0; k < 6; k++) {
      const a = k * 1.05 + rnd();
      const s = 0.07 + rnd() * 0.09;
      parts.push(block(0, 40 + k, [s, s * 0.75, s], [rnd() * 3, rnd() * 3, 0], [Math.cos(a) * (0.72 + rnd() * 0.3), 0.02, Math.sin(a) * (0.62 + rnd() * 0.3)]));
    }
  }
  return merged(parts);
}

/** A heap of tipped rock. */
function heap(near: boolean): BufferGeometry {
  const rnd = randomFrom(71);
  const parts = [block(near ? 2 : 1, 3, [0.92, 0.42, 0.8], [0, 0, 0], [0, -0.02, 0])];
  for (let k = 0; k < (near ? 16 : 3); k++) {
    const a = k * 2.399963;
    const r = 0.95 * Math.sqrt((k + 1) / 17);
    const s = 0.07 + rnd() * 0.13;
    parts.push(block(0, 90 + k, [s, s * 0.8, s], [rnd() * 3, rnd() * 3, 0], [Math.cos(a) * r, 0.5 * (1 - r * r) + 0.03, Math.sin(a) * r * 0.9]));
  }
  return merged(parts);
}

export class Ore {
  readonly object = new Group();
  private readonly ledges: Scatter | null = null;
  private readonly heaps: Scatter | null = null;
  private readonly disposables: { dispose(): void }[] = [];

  constructor(private readonly field: Heightfield, shared: SharedUniforms, quality: Quality, seed: number) {
    const { width, height, tiles } = field.grid;
    const rnd = randomFrom(seed + 7);
    const placed = new Placements();
    const waste = new Placements();
    const at = (x: number, z: number) => (x >= 0 && z >= 0 && x < width && z < height ? tiles[z * width + x] : -1);
    for (let i = 0; i < tiles.length; i++) {
      const tx = i % width;
      const tz = Math.floor(i / width);
      if (tiles[i] === Tile.Ore) {
        const turn = rnd() * 6.283;
        for (let k = 0; k < LEDGES; k++) {
          const a = turn + k * 2.399963;
          const d = 0.1 + 0.38 * Math.sqrt((k + 0.5) / LEDGES);
          const x = tx + 0.5 + Math.cos(a) * d;
          const z = tz + 0.5 + Math.sin(a) * d;
          // Beds run one way through the whole field. Ordered by k, so a tile's ledges go one after another as it is mined.
          const strike = 0.7 + 0.8 * noise2(tx * 0.12, tz * 0.12, seed + 19) + (rnd() - 0.5) * 0.7;
          placed.add(x, field.heightAt(x, z), z, 0.08 + rnd() * rnd() * rnd() * 0.4, strike, k / LEDGES);
        }
      } else if (tiles[i] === Tile.Grass && rnd() < 0.3) {
        const side = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dz]) => at(tx + dx, tz + dz) === Tile.Ore);
        if (!side) continue;
        const x = tx + 0.5 + side[0] * 0.3 + (rnd() - 0.5) * 0.4;
        const z = tz + 0.5 + side[1] * 0.3 + (rnd() - 0.5) * 0.4;
        waste.add(x, field.heightAt(x, z) - 0.01, z, 0.16 + rnd() * 0.17, rnd() * 6.283, 2);
      }
    }
    if (!placed.count) return;

    const head = /* glsl */ `
      ${TILE_GLSL}
      ${PLACE_GLSL}
      ${ORE_GLSL}
      float oreSize() {
        float seen = step(0.08, tileData(place.xz).r);
        if (pose.y >= 2.0) return seen;
        float left = sqrt(oreLeft(texture2D(uTiles, (floor(place.xz) + 0.5) / uSize).g));
        return seen * smoothstep(pose.y * 0.8 - 0.02, pose.y * 0.8 + 0.2, left) * step(0.02, left) * (0.6 + 0.4 * left);
      }
      vec3 orePoint(vec3 p) { float size = oreSize(); return placeTurn(p) * place.w * size + place.xyz - vec3(0.0, (1.0 - size) * 0.1, 0.0); }
    `;
    const material = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0, side: DoubleSide });
    patchMaterial(material, 'ore', (shader) =>
      patchShader(shader, shared, {
        vertexHead: `${head}\nvarying vec4 vOre;\nvarying vec3 vFace;\nvarying vec2 vAt;\nvarying float vHigh;\nvarying float vWaste;`,
        vertex: {
          beginnormal_vertex: 'vec3 objectNormal = placeTurn(normal);',
          begin_vertex: 'vec3 transformed = orePoint(position);\nvOre = vec4(position * place.w * 3.4 + vec3(fract(place.x) * 9.0, fract(place.z) * 9.0, 0.0), tileData(place.xz).r);\nvFace = normal;\nvHigh = position.y;\nvAt = place.xz;\nvWaste = step(1.5, pose.y);',
        },
        fragmentHead: `varying vec4 vOre;\nvarying vec3 vFace;\nvarying vec2 vAt;\nvarying float vHigh;\nvarying float vWaste;\n${TILE_GLSL}\n${NOISE_GLSL}\n${SEAM_GLSL}`,
        fragment: {
          map_fragment: /* glsl */ `
            float px = length(fwidth(vOre.xyz));
            vec3 k = abs(vFace);
            vec2 q = k.y > max(k.x, k.z) ? vOre.xz : k.x > k.z ? vOre.zy : vOre.xy;
            vec4 rock = seam(vOre.y * 1.5 + vOre.x * 1.25 + vOre.z * 0.8, q * 1.9, min(0.05, px * 0.12));
            float waste = vWaste;
            float gold = rock.a * (1.0 - waste * 0.85) * smoothstep(-0.05, 0.15, vHigh);
            // Tipped rock is dull and dusty.
            rock.rgb = mix(rock.rgb, vec3(0.14, 0.1, 0.066) * (0.55 + 0.9 * vnoise(q * 13.0)), waste * 0.75);
            // Freshly broken upper faces catch the light, feet lie in the dirt.
            rock.rgb *= mix(0.5, 1.15, smoothstep(-0.1, 0.4, vHigh)) * (0.85 + 0.4 * max(0.0, vFace.y));
            diffuseColor.rgb = mix(rock.rgb, vec3(1.0, 0.56, 0.12), gold);
          `,
          roughnessmap_fragment: 'float roughnessFactor = mix(roughness, 0.3, gold);',
          metalnessmap_fragment: 'float metalnessFactor = gold * 0.75;',
          emissivemap_fragment: /* glsl */ `
            {
              // Flecks of gold flash as the eye moves past them.
              vec3 toEye = normalize(vViewPosition);
              float fleck = hash12(floor(q * 26.0));
              float glint = pow(max(0.0, sin(fleck * 40.0 + dot(toEye, vec3(31.0, 23.0, 17.0)) + uTime * 0.5)), 30.0);
              totalEmissiveRadiance += vec3(1.0, 0.62, 0.18) * gold * (glint * 1.5 + 0.09) * (0.2 + 0.8 * uDaylight);
            }
          `,
          opaque_fragment: 'outgoingLight = fogOfWar(outgoingLight, vOre.w, vAt);\n@',
        },
      }),
    );
    const depth = new MeshDepthMaterial({ side: DoubleSide });
    patchMaterial(depth, 'ore-depth', (shader) => patchShader(shader, shared, { vertexHead: head, vertex: { begin_vertex: 'vec3 transformed = orePoint(position);' } }));
    const rocks: [BufferGeometry, BufferGeometry] = [ledge(true), ledge(false)];
    this.ledges = new Scatter(placed, width, height, rocks, material, depth, NEAR[quality], 1000, false);
    this.object.add(this.ledges.object);
    this.disposables.push(...rocks, material, depth);
    if (!waste.count) return;
    const heaps: [BufferGeometry, BufferGeometry] = [heap(true), heap(false)];
    this.heaps = new Scatter(waste, width, height, heaps, material, depth, NEAR[quality], 160, false);
    this.object.add(this.heaps.object);
    this.disposables.push(...heaps);
  }

  settle({ i0, j0, i1, j1 }: NodeArea): void {
    const { field } = this;
    for (const s of [this.ledges, this.heaps]) s?.settle(field.nodeX(i0), field.nodeX(j0), field.nodeX(i1), field.nodeX(j1), (x, z) => field.heightAt(x, z));
  }

  blast(x: number, z: number, radius: number): void {
    this.heaps?.clear(x, z, radius);
  }

  update(frame: Frame, tiles: TileTexture, buildingsAppeared: boolean): void {
    if (buildingsAppeared) this.heaps?.hideOn(tiles.cleared);
    this.ledges?.update(frame);
    this.heaps?.update(frame);
  }

  dispose(): void {
    this.ledges?.dispose();
    this.heaps?.dispose();
    for (const d of this.disposables) d.dispose();
  }
}
