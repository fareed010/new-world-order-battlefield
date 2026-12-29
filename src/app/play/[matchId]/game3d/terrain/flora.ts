/** Woods, bushes and grass: where they stand, how they bend in the wind and fall under tracks. */

import {
  DoubleSide,
  Group,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshDepthMaterial,
  MeshStandardMaterial,
  SRGBColorSpace,
  Texture,
  Vector2,
  Vector3,
} from 'three';
import { Terrain as Tile, type Entity } from '@/engine';
import type { Frame, Quality } from '../contract';
import { Carpet } from './carpet';
import { PLANTS, type Climate, type Plant } from './climate';
import type { Cover } from './cover';
import { surfaceAt } from './rock';
import { NODES_PER_TILE, PAD, type Heightfield, type NodeArea } from './heightfield';
import { clamp01, fbm, noise2, randomFrom, smoothstep } from './noise';
import { DRY_GRASS_SHIFT, grassGeometry, plantGeometry } from './plantModels';
import { edges, type Country } from './places';
import { PLACE_GLSL, Placements, Scatter } from './scatter';
import { GROUND_GLSL, LAND_GLSL, MATT_GLSL, NODE_UV_GLSL, NOISE_GLSL, TILE_GLSL, foliagePicture, landSize, patchMaterial, patchShader, rgb, uploadOnce, type SharedUniforms } from './shading';
import type { TileTexture } from './tileTexture';

/** Height range of each plant in tiles, and how near a vehicle must pass to flatten it. */
const SIZE: Readonly<Record<Plant, readonly [number, number, number]>> = {
  conifer: [0.72, 1.3, 0.42],
  broadleaf: [0.62, 1.02, 0.42],
  tropical: [0.78, 1.3, 0.42],
  palm: [0.72, 1.12, 0.42],
  shrub: [0.16, 0.34, 0.4],
  bush: [0.2, 0.42, 0.42],
  reed: [0.2, 0.42, 0.3],
};
/** Share of the spread in size that trees reach beside houses, where people keep them small. */
const GARDEN = 0.35;
/** These lose their leaves in the cold. */
const SHEDS: ReadonlySet<Plant> = new Set(['broadleaf', 'shrub', 'bush']);
const NEAR: Readonly<Record<Quality, number>> = { low: 9, medium: 13, high: 24 };
const FAR: Readonly<Record<Quality, number>> = { low: 90, medium: 160, high: 260 };
const CROWDING: Readonly<Record<Quality, number>> = { low: 0.55, medium: 0.85, high: 1 };
const GRASS: Readonly<Record<Quality, { side: number; spacing: number }>> = { low: { side: 0, spacing: 1 }, medium: { side: 96, spacing: 0.16 }, high: { side: 150, spacing: 0.135 } };
/** Camera height above the ground up to which single tufts are drawn. */
const GRASS_CEILING = 8;

export async function loadFoliage(anisotropy: number, quality: Quality): Promise<Texture> {
  const url = foliagePicture(landSize(quality));
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const texture = new Texture(await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }));
  texture.flipY = false;
  texture.colorSpace = SRGBColorSpace;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = Math.min(4, anisotropy);
  texture.needsUpdate = true;
  return uploadOnce(texture);
}

/** Thin leaves would fade out in small mipmaps: raise their alpha with the mip level. */
const leafAlpha = (perLevel: number) => /* glsl */ `
{
  vec2 texel = vMapUv * vec2(2048.0, 1024.0);
  float lod = 0.5 * log2(max(dot(dFdx(texel), dFdx(texel)), dot(dFdy(texel), dFdy(texel))));
  diffuseColor.a *= 1.0 + ${perLevel.toFixed(3)} * clamp(lod, 0.0, 6.0);
}
`;

function pick(weights: Partial<Record<Plant, number>>, roll: number): Plant | null {
  let total = 0;
  for (const p of PLANTS) total += weights[p] ?? 0;
  let left = roll * total;
  for (const p of PLANTS) {
    left -= weights[p] ?? 0;
    if (left < 0) return p;
  }
  return null;
}

export class Flora {
  readonly object = new Group();
  private readonly kinds: { scatter: Scatter; crush: number }[] = [];
  private readonly material: MeshStandardMaterial;
  private readonly depth: MeshDepthMaterial;
  private readonly grass: Mesh<InstancedBufferGeometry, MeshStandardMaterial> | null;
  private readonly disposables: { dispose(): void }[] = [];
  private first = true;
  private meadow: Carpet | null = null;

  constructor(
    private readonly field: Heightfield,
    climate: Climate,
    cover: Cover,
    private readonly shared: SharedUniforms,
    atlas: Texture,
    splat: Texture,
    quality: Quality,
    private readonly seed: number,
    abroad: Uint8Array,
    country: Country,
    hedges: boolean,
  ) {
    const { width, height } = field.grid;
    this.material = this.plantMaterial(atlas, quality);
    this.depth = this.plantDepth(atlas);
    this.disposables.push(this.material, this.depth, atlas);
    const placed = plant(field, climate, cover, CROWDING[quality], seed, abroad, country, hedges);
    for (const p of PLANTS) {
      if (!placed[p].count) continue;
      const models = plantGeometry(p);
      this.disposables.push(...models);
      const tall = SIZE[p][1] > 0.8;
      const scatter = new Scatter(placed[p], width, height, models, this.material, this.depth, tall ? NEAR[quality] : NEAR[quality] * 0.6, tall ? FAR[quality] : FAR[quality] * 0.35, tall);
      this.kinds.push({ scatter, crush: SIZE[p][2] });
      this.object.add(scatter.object);
    }
    this.grass = GRASS[quality].side ? this.buildGrass(atlas, splat, climate, quality) : null;
    if (this.grass) this.object.add(this.grass);
  }

  private static readonly vertexHead = /* glsl */ `
    attribute vec2 leaf;
    attribute vec3 pivot;
    attribute vec3 facing;
    varying vec2 vLeaf;
    varying vec4 vLook;
    varying vec3 vAt;
    ${TILE_GLSL}
    ${PLACE_GLSL}
    // A card seen along its edge is a blade no leaf has, and breaks into dots: it draws back into its bough before that.
    vec3 turnedAway(vec3 p) {
      if (dot(facing, facing) < 0.5) return p;
      vec3 toEye = cameraPosition - (placeTurn(pivot) * place.w + place.xyz);
      float turned = abs(dot(placeTurn(facing), toEye)) / max(length(toEye), 0.001);
      return mix(pivot, p, smoothstep(0.06, 0.26, turned));
    }
    // How much of the plant may be drawn: of a felled one, wherever along its length something is in the way.
    float inTheWay() {
      if (pose.z < 0.0) return standing(place, place.w);
      float t = clamp((uTime - pose.z) / 0.75, 0.0, 1.0);
      vec4 fallen = vec4(cos(pose.w), 0.0, sin(pose.w), 0.0) * place.w * t * t;
      vec4 crown = vec4(place.xyz, place.w * mix(1.0, 0.45, t * t));
      return min(standing(crown + fallen * 0.35, place.w), min(standing(crown + fallen * 0.65, place.w), standing(crown + fallen * 0.95, place.w)));
    }
    // It goes leaf by leaf, each drawing back into its bough in its turn, while the whole of it shrinks: see-through it would be a screen of dots.
    vec3 bared(vec3 p, float left) {
      float turn = 0.6 * fract(sin(dot(pivot, vec3(12.99, 78.23, 37.72))) * 4375.85);
      return mix(pivot, p, smoothstep(turn, turn + 0.4, left)) * smoothstep(0.0, 0.7, left);
    }
    // What sheds its leaves stands in bare twigs on snowy ground: its leaf cards show the atlas's twigs.
    float winter() { return step(2.0, pose.y) * max(mod(floor(pose.y), 2.0), step(0.5, uSnow)); }
    vec2 dressed(vec2 uv) {
      return uv.y < 0.5 && uv.x > 0.25 && uv.x < 0.5 ? uv + vec2(0.5 * winter(), 0.0) : uv;
    }
    vec3 plantPoint(vec3 p) {
      vec3 v = placeTurn(p) * place.w;
      if (pose.z < 0.0) {
        float gust = sin(uTime * 1.7 + place.x * 0.35 + place.z * 0.22) * 0.6 + sin(uTime * 3.9 + place.x * 1.3 + p.x * 5.0) * 0.3 + 0.5;
        float flutter = sin(uTime * 7.0 + p.x * 21.0 + p.z * 17.0) * 0.25;
        v.xz += uWind * (gust + flutter) * leaf.x * p.y * 0.075 * place.w;
      }
      // Woods nobody has seen are not there to be seen.
      return (v * step(0.08, tileData(place.xz).r) * ducked(place)) + place.xyz;
    }
  `;

  private plantMaterial(atlas: Texture, quality: Quality): MeshStandardMaterial {
    const material = new MeshStandardMaterial({ map: atlas, alphaTest: 0.42, side: DoubleSide, roughness: 0.72, metalness: 0 });
    material.alphaToCoverage = quality !== 'low';
    patchMaterial(material, 'plant', (shader) =>
      patchShader(shader, this.shared, {
        vertexHead: Flora.vertexHead,
        vertex: {
          beginnormal_vertex: 'vec3 objectNormal = placeTurn(normal);',
          begin_vertex: 'vec3 transformed = plantPoint(bared(turnedAway(position), inTheWay()));\nvAt = transformed;\nvLeaf = leaf;\nvLook = vec4(fract(pose.y), mod(floor(pose.y), 2.0), tileData(place.xz).r, winter());',
          uv_vertex: '@\nvMapUv = dressed(vMapUv);',
        },
        fragmentHead: `varying vec2 vLeaf;\nvarying vec4 vLook;\nvarying vec3 vAt;\nuniform vec3 uSun;\n${TILE_GLSL}`,
        fragment: {
          map_fragment: /* glsl */ `
            @
            ${leafAlpha(0.08)}
            // Thin twigs would break up into dots.
            diffuseColor.a *= 1.0 + 0.7 * vLook.w * step(0.001, vLeaf.x);
            // Every plant its own green: darker, yellower or duller.
            diffuseColor.rgb *= mix(vec3(0.44, 0.78, 0.4), vec3(0.84, 1.02, 0.46), vLook.x);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.1, 0.07, 0.048) * (0.7 + 0.6 * vLook.x), vLook.w * step(0.001, vLeaf.x) * 0.85);
            diffuseColor.rgb *= 0.35 + 0.65 * vLeaf.y;
          `,
          normal_fragment_begin: 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
          lights_physical_fragment: /* glsl */ `
            float snowed = max(vLook.y, uSnow * 0.7);
            if (snowed > 0.0) {
              // Snow lies in pads on top of what faces up, needles showing through it, none on the undersides; twigs carry a dusting.
              vec3 card = cross(dFdx(vViewPosition), dFdy(vViewPosition));
              // A sliver of a card has no side to it.
              card *= sign(dot(card, vViewPosition)) / max(length(card), 1e-12);
              float above = smoothstep(-0.12, 0.3, dot(card, viewMatrix[1].xyz));
              float tone = smoothstep(0.03, 0.14, sampledDiffuseColor.g);
              float lies = vLeaf.y * 0.55 + dot(normal, viewMatrix[1].xyz) * 0.3 + tone * 0.55 - clump(vAt * 2.7) * 0.75;
              float cap = snowed * above * smoothstep(0.1, 0.65, lies) * (1.0 - 0.6 * vLook.w);
              diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.66, 0.71, 0.79) * (0.6 + 0.4 * vLeaf.y), cap * 0.85);
            }
            ${MATT_GLSL}
          `,
          aomap_fragment: /* glsl */ `
            {
              // Sunlight through the leaves, seen from the shaded side.
              vec3 toSun = normalize((viewMatrix * vec4(uSun, 0.0)).xyz);
              float through = pow(clamp(dot(-normalize(vViewPosition), toSun) * -1.0, 0.0, 1.0), 3.0);
              reflectedLight.indirectDiffuse *= 0.55 + 0.45 * vLeaf.y;
              reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1.0, 1.05, 0.5) * (0.1 + 0.5 * (1.0 - through) * clamp(-dot(normal, toSun), 0.0, 1.0)) * uDaylight * vLeaf.y * 0.5;
            }
          `,
          opaque_fragment: 'outgoingLight = fogOfWar(foreign(outgoingLight, vAt.xz), vLook.z, vAt.xz);\n@',
        },
      }),
    );
    return material;
  }

  private plantDepth(atlas: Texture): MeshDepthMaterial {
    const depth = new MeshDepthMaterial({ map: atlas, alphaTest: 0.4, side: DoubleSide });
    patchMaterial(depth, 'plant-depth', (shader) =>
      patchShader(shader, this.shared, {
        vertexHead: Flora.vertexHead,
        vertex: { begin_vertex: 'vec3 transformed = plantPoint(position);', uv_vertex: '@\nvMapUv = dressed(vMapUv);' },
        fragment: { map_fragment: `@\n${leafAlpha(0.08)}` },
      }),
    );
    return depth;
  }

  /** A square of tufts that slides along under the camera; the shader finds each one's ground. */
  private buildGrass(atlas: Texture, splat: Texture, climate: Climate, quality: Quality): Mesh<InstancedBufferGeometry, MeshStandardMaterial> {
    const { side, spacing } = GRASS[quality];
    const model = grassGeometry();
    const geometry = new InstancedBufferGeometry();
    for (const [name, attribute] of Object.entries(model.attributes)) geometry.setAttribute(name, attribute);
    geometry.setIndex(model.index);
    const slots = new Float32Array(side * side * 2);
    for (let i = 0; i < side * side; i++) {
      slots[i * 2] = i % side;
      slots[i * 2 + 1] = Math.floor(i / side);
    }
    // In no order, so that any first part of them is a thinner meadow.
    const rnd = randomFrom(side);
    for (let i = side * side - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      for (let c = 0; c < 2; c++) [slots[i * 2 + c], slots[j * 2 + c]] = [slots[j * 2 + c], slots[i * 2 + c]];
    }
    this.meadow = new Carpet(geometry, slots, side, spacing);
    const material = new MeshStandardMaterial({ map: atlas, alphaTest: 0.35, side: DoubleSide, roughness: 0.8, metalness: 0 });
    material.alphaToCoverage = true;
    const uniforms = {
      ...this.shared,
      uSplat: { value: splat },
      uNodes: { value: new Vector2(this.field.nx, this.field.nz) },
      uGrass: { value: rgb(climate.grass) },
      uArid: { value: rgb(climate.arid) },
    };
    patchMaterial(material, `grass-${side}`, (shader) =>
      patchShader(shader, uniforms, {
        vertexHead: /* glsl */ `
          attribute vec2 leaf;
          attribute vec2 slot;
          attribute float sprig;
          varying vec4 vBlade;
          varying float vSeen;
          varying vec3 vAt;
          uniform sampler2D uSplat;
          uniform vec2 uNodes;
          uniform vec2 uWind;
          ${TILE_GLSL}
          ${NODE_UV_GLSL}
          ${NOISE_GLSL}
          ${LAND_GLSL}
          ${GROUND_GLSL}
          uniform vec3 uGrass;
          uniform vec3 uArid;
          varying vec3 vSoil;
          varying float vCrop;
          uniform sampler2D uScars;
          uniform sampler2D uSinged;
          uniform sampler2D uUse;
        `,
        vertex: {
          uv_vertex: '@',
          beginnormal_vertex: /* glsl */ `
            vec2 cell = slot + ${side.toFixed(1)} * floor((cameraPosition.xz / ${spacing.toFixed(4)} - slot) / ${side.toFixed(1)} + 0.5);
            vec2 grain = cell + sprig * vec2(17.3, 9.1);
            float r1 = hash12(grain);
            float r2 = hash12(grain + 71.3);
            float r3 = hash12(grain + 13.7);
            float r4 = hash12(grain + 37.1);
            vec2 at = (cell + vec2(r3, r1) * 1.6 - 0.3) * ${spacing.toFixed(4)};
            // Tufts crowd round older ones, some close and some hardly.
            vec2 family = floor(at * 5.3);
            vec2 root = (family + 0.2 + 0.6 * vec2(hash12(family + 5.0), hash12(family + 23.0))) / 5.3;
            vec4 use = texture2D(uUse, nodeUv(at, uNodes));
            float cropped = step(0.09, use.g);
            at = mix(at, root, (1.0 - cropped) * r4 * 0.45 * hash12(family + 41.0));
            vec4 cover = texture2D(uSplat, nodeUv(at, uNodes));
            vec4 info = tileData(at);
            float patches = vnoise(at * 1.7) * 0.6 + vnoise(at * 5.3) * 0.4;
            float arid = smoothstep(0.36, 0.64, cover.a + (patches - 0.5) * 0.45);
            float thick = thicket(at);
            // Short turf wherever it is green, deep grass in the drifts; on dry land only the drifts, and thin.
            float lush = mix(0.72 + 0.28 * thick, 0.5 * thick, arid);
            lush *= (1.0 - smoothstep(0.2, 0.45, cover.r)) * (1.0 - smoothstep(0.3, 0.6, cover.g)) * (1.0 - smoothstep(0.25, 0.5, cover.b));
            // Crops stand in rows, thick and even, and the wheels of whoever tends them leave lanes; roads are bare.
            int crop = int(use.b * 7.97);
            float along = use.a * 3.14159265;
            float tall = 1.0;
            float tone = 1.0;
            if (cropped > 0.5) {
              vec2 over = vec2(-sin(along), cos(along));
              float across = dot(at, over) + (vnoise(at * 1.3) - 0.5) * 0.03;
              float off = floor(across / 0.15 + 0.5) * 0.15 - across + (r4 - 0.5) * 0.05;
              at += over * off;
              float lane = abs(abs(fract((across + off) / 1.05) - 0.5) * 1.05 - 0.075);
              lush = (crop == 0 ? 1.0 : crop == 1 ? 0.95 : crop == 2 ? 0.0 : crop == 3 ? 1.0 : crop == 4 ? 0.8 : 0.35) * (1.0 - smoothstep(0.3, 0.6, cover.b)) * smoothstep(0.02, 0.05, lane);
              tall = (crop == 0 ? 1.25 : crop == 3 ? 1.2 : crop == 4 ? 0.7 : 0.85) * (0.72 + 0.5 * vnoise(at * 0.9 + 17.0));
              tone = 0.82 + 0.36 * vnoise(at * 0.35 + 40.0);
            }
            lush *= (1.0 - smoothstep(0.2, 0.6, info.b)) * (1.0 - smoothstep(0.02, 0.2, info.g));
            lush *= smoothstep(0.55, 0.66, 1.0 - texture2D(uUse, nodeUv(at, uNodes)).r);
            lush *= 1.0 - smoothstep(0.1, 0.35, max(texture2D(uScars, nodeUv(at, uNodes)).r, texture2D(uSinged, at / uSize).r));
            lush *= step(0.0, at.x) * step(0.0, at.y) * step(at.x, uSize.x) * step(at.y, uSize.y);
            float level = ground(at);
            vec3 toEye = cameraPosition - vec3(at.x, level, at.y);
            float away = length(toEye);
            // The meadow thins out tuft by tuft and sinks into the ground's own picture of it, so it has no edge.
            float last = ${((side * spacing) / 2 - 0.4).toFixed(2)} * mix(0.62, 1.0, fract(r4 * 9.0));
            float near = 1.0 - smoothstep(${((side * spacing) * 0.12).toFixed(2)}, ${((side * spacing) * 0.42).toFixed(2)}, away);
            // From straight above a tuft is only the edges of its cards. Snow lies over the short grass; only taller tufts stand out of it.
            float grow = step(r4, lush * (1.0 - 0.8 * uSnow)) * (1.0 - smoothstep(last * 0.78, last, away)) * step(0.08, info.r) * (1.0 - smoothstep(0.42, 0.78, toEye.y / away));
            // Tall in the heart of a drift, down to turf at its edge.
            float heart = smoothstep(0.0, 0.6, lush - r4) * thick;
            float seedy = step(0.88, fract(r4 * 23.0) + 0.4 * arid) * step(0.25, thick);
            float h = mix(0.035, 0.075, r2) + heart * mix(0.0, 0.085, r2 * r2) + seedy * mix(0.02, 0.06, r1);
            vec2 spread = vec2(mix(0.07, 0.13, r1) * mix(1.0, 0.72, seedy));
            float turn = r2 * 6.2832;
            if (cropped > 0.5) {
              h = mix(0.09, 0.108, r2) * tall;
              seedy = crop == 0 || crop == 5 ? 1.0 : 0.0;
              // Along its row one plant runs into the next.
              spread = vec2(0.13, 0.085);
              turn = along + (r2 - 0.5) * 0.35;
            }
            // The short turf is under it whole; what still shows is dry and tall.
            grow *= mix(1.0, max(seedy, step(0.5, cropped)), smoothstep(0.25, 0.7, uSnow));
            h *= (1.0 - 0.3 * uSnow) * grow;
            // Buried to the tips: a few dry stalks stand out of the snow, not whole cushions.
            spread *= grow * (1.0 - 0.5 * uSnow);
            // Blades of a low tuft stand up as those of a tall one do, or it would lie flat and be seen along its edge.
            vec2 flat2 = position.xz * spread * mix(1.0, clamp(h / 0.12, 0.45, 1.0), position.y);
            vec3 blade = vec3(cos(turn) * flat2.x - sin(turn) * flat2.y, position.y * h, sin(turn) * flat2.x + cos(turn) * flat2.y);
            // Its foot follows the slope and stands a little in the ground, or a card on a hillside would end in a straight edge over it.
            vec2 steep = vec2(ground(at + vec2(0.2, 0.0)) - level, ground(at + vec2(0.0, 0.2)) - level) / 0.2;
            blade.y += dot(steep, blade.xz) - 0.12 * h;
            // All lean a little one way, each family its own.
            vec2 lean = vec2(hash12(family + 3.0), hash12(family + 9.0)) - 0.5;
            float gust = sin(uTime * 2.1 + at.x * 0.9 + at.y * 0.6) * 0.6 + sin(uTime * 4.7 + at.x * 2.9) * 0.25 + 0.5;
            blade.xz += (uWind * gust * 0.5 + lean * 0.5) * blade.y * position.y;
            blade += vec3(at.x, level, at.y);
            // Lit as the slope it grows on.
            vec3 objectNormal = normalize(vec3(-steep.x, 1.0, -steep.y) + vec3(normal.x, 0.0, normal.z) * 0.25 * near);
            vec3 picture = satellite(at);
            vec3 land = countryside(picture, mix(textureLod(uMacro, at / uSize, 4.5).rgb, picture, smoothstep(0.0, 1.0, offMap(at))), mix(uGrass, uArid, smoothstep(0.3, 0.75, cover.a)));
            vSoil = mix(turfColor(land, uGrass, uArid, cover.a), dustColor(land, uArid), arid) * broadPatches(at) * (1.0 - 0.2 * thick * (1.0 - arid));
            if (cropped > 0.5) vSoil = tone * (crop == 0 ? vec3(0.4, 0.28, 0.088) : crop == 1 ? vec3(0.062, 0.135, 0.022) : crop == 3 ? vec3(0.09, 0.15, 0.02) : crop == 4 ? vec3(0.085, 0.2, 0.026) : mix(uGrass, uArid, 0.8));
            vCrop = cropped * (1.0 + float(crop));
            #ifdef USE_MAP
              vMapUv.x += seedy > 0.5 ? ${DRY_GRASS_SHIFT.toFixed(2)} : 0.0;
            #endif
            vBlade = vec4(position.y, seedy, fract(r3 * 7.0 + r1), near);
            vSeen = info.r;
          `,
          begin_vertex: 'vec3 transformed = blade;\nvAt = blade;',
        },
        fragmentHead: `varying vec4 vBlade;\nvarying float vSeen;\nvarying vec3 vAt;\nvarying vec3 vSoil;\nvarying float vCrop;\n${TILE_GLSL}`,
        fragment: {
          map_fragment: /* glsl */ `
            @
            ${leafAlpha(0.14)}
            if (smoothstep(0.12, 0.5, distance(vAt, cameraPosition)) < sieve()) discard;
            // A blade seen along its edge thins out before it shows as a flat card.
            diffuseColor.a *= smoothstep(0.04, 0.3, abs(dot(normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition))), normalize(vViewPosition))));
            float shade = dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)) / 0.085;
            // Its blades part at the foot, so that it grows out of the ground instead of standing on it with a straight edge.
            float foot = 0.1 + 0.08 * sin(vMapUv.x * 230.0) + 0.06 * sin(vMapUv.x * 97.0 + vBlade.z * 6.0);
            diffuseColor.a *= smoothstep(foot, foot + 0.24, vBlade.x + (shade - 1.0) * 0.12);
            // The colour of the ground it grows on, a little its own close by and none of it from afar.
            vec3 hue = vSoil * mix(vec3(1.12), mix(vec3(1.0, 1.08, 0.92), vec3(1.42, 1.34, 1.16), vBlade.z), vBlade.w);
            if (vCrop < 0.5) hue = mix(hue, vec3(0.36, 0.29, 0.13), vBlade.y * smoothstep(0.35, 0.8, vBlade.x) * 0.45 * vBlade.w);
            else if (vCrop > 3.5 && vCrop < 4.5) hue = mix(hue, vec3(0.62, 0.48, 0.02), smoothstep(0.35, 0.7, vBlade.x));
            float depth = vCrop > 0.5 ? 0.6 : 0.8;
            diffuseColor.rgb = hue * mix(1.0, clamp(shade, 0.4, 1.8), depth * mix(0.35, 0.8, vBlade.w)) * mix(1.0, mix(0.66, 1.36, clamp(vBlade.x, 0.0, 1.0)), mix(0.4, 1.0, vBlade.w));
            // Bleached by the cold; the snow round the root covers it instead of whitening it, which showed as scraps of paper.
            diffuseColor.a *= mix(1.0, smoothstep(0.1, 0.45, vBlade.x), uSnow);
            diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.3, 0.28, 0.22), vec3(0.34, 0.29, 0.17), vBlade.x), uSnow * 0.85);
          `,
          normal_fragment_begin: 'vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;',
          lights_physical_fragment: MATT_GLSL,
          opaque_fragment: 'outgoingLight = fogOfWar(outgoingLight, vSeen, vAt.xz);\n@',
        },
      }),
    );
    this.disposables.push(model, geometry, material);
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    return mesh;
  }

  /** Draw only this share of the grass. */
  thin(share: number): void {
    this.meadow?.thin(share);
  }

  settle({ i0, j0, i1, j1 }: NodeArea): void {
    const { field } = this;
    const [x0, z0, x1, z1] = [field.nodeX(i0), field.nodeX(j0), field.nodeX(i1), field.nodeX(j1)];
    const heightAt = (x: number, z: number) => surfaceAt(field, x, z);
    for (const k of this.kinds) k.scatter.settle(x0, z0, x1, z1, heightAt);
  }

  update(frame: Frame, tiles: TileTexture, buildingsAppeared: boolean): void {
    const { camera } = frame;
    if (buildingsAppeared) for (const k of this.kinds) k.scatter.hideOn(tiles.cleared);
    // Vehicles this nation sees drive trees down; what already stood in their way when the match loaded lies flat.
    const now = this.first ? 0 : this.shared.uTime.value;
    this.first = false;
    for (let i = 0; i < frame.units.length; i++) {
      const u: Entity = frame.units[i];
      if (u.category !== 'vehicle' || u.layer === 'air') continue;
      const x = (u.prevX + (u.x - u.prevX) * frame.alpha) / 256;
      const z = (u.prevY + (u.y - u.prevY) * frame.alpha) / 256;
      for (const k of this.kinds) k.scatter.fell(x, z, k.crush, now);
    }
    for (const k of this.kinds) k.scatter.update(frame);
    if (!this.grass) return;
    const ground = this.field.heightAt(camera.position.x, camera.position.z);
    this.grass.visible = camera.position.y - ground < GRASS_CEILING;
    if (this.grass.visible) this.meadow?.pick(camera, ground);
  }

  /** A blast throws down what stands round it, away from it, and leaves nothing in the crater. */
  blast(x: number, z: number, radius: number): void {
    for (const k of this.kinds) {
      k.scatter.clear(x, z, radius * 0.85);
      k.scatter.fell(x, z, radius * 2.1, this.shared.uTime.value);
    }
  }

  dispose(): void {
    for (const k of this.kinds) k.scatter.dispose();
    for (const d of this.disposables) d.dispose();
  }
}

/** Choose a spot for every plant: near tile corners where units rarely drive, thick on crags, none on ore or fords. */
function plant(field: Heightfield, climate: Climate, cover: Cover, crowding: number, seed: number, abroad: Uint8Array, country: Country, hedges: boolean): Record<Plant, Placements> {
  const { width, height, tiles, spawns } = field.grid;
  const out = Object.fromEntries(PLANTS.map((p) => [p, new Placements()])) as Record<Plant, Placements>;
  const rnd = randomFrom(seed + 101);
  const normal = new Vector3();
  // Nothing grows on the banks of a ford; the roads there keep themselves clear.
  const onTrack = (x: number, z: number) => field.crossings.some((c) => Math.abs((x - c.x) * c.dx + (z - c.z) * c.dz) < 1.5 && Math.abs((z - c.z) * c.dx - (x - c.x) * c.dz) < 0.75);
  const taken = (node: number, tile: number) => country.use[node * 4] > 95 || country.use[node * 4 + 1] > 0 || country.homes.built[tile] === 1;
  const beside = (x: number, z: number) => {
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const [tx, tz] = [Math.floor(x) + dx, Math.floor(z) + dz];
        if (tx >= 0 && tz >= 0 && tx < width && tz < height && country.homes.built[tz * width + tx]) return true;
      }
    return false;
  };
  for (let ty = 0; ty < height; ty++) {
    for (let tx = 0; tx < width; tx++) {
      const t = tiles[ty * width + tx];
      if (t !== Tile.Grass && t !== Tile.Rock && t !== Tile.Beach) continue;
      const wood = 0.5 + 0.9 * fbm(tx * 0.13, ty * 0.13, 4, seed + 51);
      const inWood = smoothstep(1 - climate.woods - 0.08, 1 - climate.woods + 0.12, wood);
      let base = Infinity;
      for (const s of spawns) base = Math.min(base, Math.hypot(s.x - tx, s.y - ty));
      const room = smoothstep(4.5, 9, base);
      const want = (t === Tile.Beach ? 0.22 : climate.density * (0.06 + inWood * (t === Tile.Rock ? 1.1 : 0.72))) * crowding * room * (abroad[ty * width + tx] ? 0.35 : 1);
      const n = Math.floor(want + rnd());
      for (let k = 0; k < n; k++) {
        const corner = t === Tile.Rock ? 0.5 : 0.27;
        const x = tx + (t === Tile.Rock ? rnd() : (rnd() < 0.5 ? 0 : 1) + (rnd() - 0.5) * 2 * corner);
        const z = ty + (t === Tile.Rock ? rnd() : (rnd() < 0.5 ? 0 : 1) + (rnd() - 0.5) * 2 * corner);
        const roll = rnd();
        const size = rnd();
        const yaw = rnd() * Math.PI * 2;
        const tint = rnd();
        const cx = Math.floor(x);
        const cz = Math.floor(z);
        if (cx < 0 || cz < 0 || cx >= width || cz >= height) continue;
        const under = tiles[cz * width + cx];
        if (under === Tile.Ore || under === Tile.Ford) continue;
        const q = Math.round((z + PAD) * NODES_PER_TILE) * field.nx + Math.round((x + PAD) * NODES_PER_TILE);
        if (field.shore[q] < 0.18 || onTrack(x, z) || taken(q, cz * width + cx)) continue;
        if (field.normalAt(x, z, normal).y < 0.72) continue;
        const dry = cover.splat[q * 4 + 3] / 255 + (tint - 0.5) * 0.3;
        // Woods thin out where the land is dry.
        if (t !== Tile.Beach && dry > 0.5 && rnd() < (dry - 0.5) * 1.3) continue;
        const kind = pick(t === Tile.Beach ? climate.coast : dry > 0.5 ? climate.parched : climate.green, roll);
        if (!kind) continue;
        const [lo, hi] = SIZE[kind];
        const snowy = cover.splat[q * 4 + 2] > 110 ? 1 : 0;
        const y = surfaceAt(field, x, z);
        const kept = beside(x, z) ? GARDEN : 1;
        // On rock only where a tread is broad enough to hold a root.
        if (t === Tile.Rock && [-0.24, 0.24].some((d) => Math.abs(surfaceAt(field, x + d, z) - y) > 0.12 || Math.abs(surfaceAt(field, x, z + d) - y) > 0.12)) continue;
        out[kind].add(x, y - (t === Tile.Rock ? 0.03 : 0), z, lo + (hi - lo) * size * size * kept, yaw, clamp01(tint) * 0.98 + snowy + (SHEDS.has(kind) ? 2 : 0));
      }
    }
  }
  // Hedges round the fields, with gaps to drive through.
  if (hedges)
    for (const f of country.fields)
      for (const e of edges(f, 0.24, 0.1)) {
        const [tx, tz] = [Math.floor(e.x), Math.floor(e.z)];
        const q = Math.round((e.z + PAD) * NODES_PER_TILE) * field.nx + Math.round((e.x + PAD) * NODES_PER_TILE);
        if (tx < 0 || tz < 0 || tx >= width || tz >= height || country.use[q * 4] > 120 || country.use[q * 4 + 1] > 60 || country.homes.built[tz * width + tx]) continue;
        if (noise2(e.x * 0.8, e.z * 0.8, seed + 81) > 0.35) continue;
        out.bush.add(e.x, field.heightAt(e.x, e.z), e.z, 0.17 + 0.1 * rnd(), rnd() * 6.283, rnd() * 0.98 + (cover.splat[q * 4 + 2] > 110 ? 1 : 0));
      }
  // Reeds and thickets follow the rivers, in clumps, on the bank and in the shallows.
  const { nx, nz, shore, river, ford } = field;
  for (let p = 0; p < nx * nz; p++) {
    if (river[p] < 0.5 || ford[p] > 0.2 || shore[p] < -0.03 || shore[p] > 0.75) continue;
    const x = field.nodeX(p % nx) + (rnd() - 0.5) * 0.16;
    const z = field.nodeX(Math.floor(p / nx)) + (rnd() - 0.5) * 0.16;
    const [tx, tz] = [Math.floor(x), Math.floor(z)];
    if (tx < 0 || tz < 0 || tx >= width || tz >= height || tiles[tz * width + tx] === Tile.Ford || tiles[tz * width + tx] === Tile.Ore || onTrack(x, z)) continue;
    const thick = smoothstep(-0.15, 0.4, noise2(x * 0.55, z * 0.55, seed + 71)) * crowding;
    const reeds = shore[p] < 0.2;
    if (rnd() > thick * (reeds ? 0.42 : 0.05)) continue;
    const kind = reeds ? 'reed' : pick(climate.green, rnd());
    if (!kind) continue;
    const [lo, hi] = SIZE[kind];
    const size = rnd();
    out[kind].add(x, field.heightAt(x, z), z, lo + (hi - lo) * size * size * (reeds ? 1 : 0.7), rnd() * Math.PI * 2, rnd() * 0.98 + (cover.splat[p * 4 + 2] > 110 ? 1 : 0));
  }
  return out;
}
