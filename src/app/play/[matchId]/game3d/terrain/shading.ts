/** Uniforms and GLSL shared by the ground, the water and everything that grows on it. */

import {
  BufferAttribute,
  ClampToEdgeWrapping,
  Color,
  DataArrayTexture,
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RedFormat,
  RepeatWrapping,
  SRGBColorSpace,
  Vector2,
  Vector3,
  Vector4,
  type IUniform,
  type Material,
  type Texture,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import type { Quality } from '../contract';
import { NODES_PER_TILE, PAD, type Heightfield, type NodeArea } from './heightfield';
import { clamp01, noise2 } from './noise';
import { AROUND_SPAN, EDGE } from './relief';

/** Ground materials, in texture-array order. `mean` is the texture's average linear colour. */
export const LAYERS = [
  { name: 'grass', mean: [0.32, 0.236, 0.106], tiles: 0.8, roughness: 0.92 },
  { name: 'soil', mean: [0.152, 0.109, 0.064], tiles: 0.62, roughness: 0.95 },
  { name: 'arid', mean: [0.313, 0.183, 0.084], tiles: 0.6, roughness: 0.96 },
  { name: 'rock', mean: [0.232, 0.145, 0.084], tiles: 0.42, roughness: 0.84 },
  { name: 'sand', mean: [0.283, 0.237, 0.196], tiles: 0.7, roughness: 0.93 },
  { name: 'snow', mean: [0.379, 0.379, 0.389], tiles: 0.55, roughness: 0.62 },
] as const;
export const ROCK_LAYER = 3;
/** Green channel of the tile texture where an ore tile has been mined out; more = ore left. */
export const ORE_SPENT = 70;

export interface SharedUniforms {
  [name: string]: IUniform;
  uTime: { value: number };
  uSize: { value: Vector2 };
  uTiles: { value: Texture };
  uHeights: { value: Texture };
  uWind: { value: Vector2 };
  uSun: { value: Vector3 };
  uDaylight: { value: number };
  /** The satellite picture of the map, and whether it is one of the real Earth: country nobody has explored shows as it. */
  uMacro: { value: Texture };
  uCharted: { value: number };
  /** 1 on the land of a theatre, which everybody has a map of: what is out of sight there is in the shade, and no picture. */
  uMapped: { value: number };
  /** The country round the map, and how many maps wide its picture is; without one, the map's own picture. */
  uAround: { value: Texture };
  uAroundSpan: { value: number };
  /** 1 on foreign land, which is drawn but not played on. */
  uAbroad: { value: Texture };
  /** Burnt and churned ground, per node (craters.ts). */
  uScars: { value: Texture };
  /** Where shots and wrecks have burnt the grass off (singed.ts). */
  uSinged: { value: Texture | null };
  /** Roads and fields, per node (places.ts), and how the roads are made: 0 dirt, 1 gravel, 2 asphalt. */
  uUse: { value: Texture };
  uPaving: { value: number };
  /** What stands near the camera, or between it and the unit it rides with (xyz, 1 = riding), turns see-through. */
  uRider: { value: Vector4 };
  /** The enemy in the driver's sights (xyz), and how far the leaves before it have parted (0..1). */
  uQuarry: { value: Vector4 };
  /** Where the crosshair rests (xyz), near enough for crowns to matter, and how far those in the middle of the view have parted (0..1). */
  uGaze: { value: Vector4 };
  /** Tiles kept free of tall crowns round a rider's eye, and round the unit he follows and the way to it. */
  uElbow: { value: Vector2 };
  /** How far trees have ducked for the player who looks down on them, per tile (parting.ts). */
  uParted: { value: Texture | null };
  /** What lies under the fog of war looks like: a faded map from above, mist from eye level (0..1). */
  uMist: { value: Color };
  uAtEyeLevel: { value: number };
  /** Snow lying on the ground, 0..1. */
  uSnow: { value: number };
  /** The part of that snow the terrain draws itself: all of it where no pass over the finished picture lays it (low quality), else 0. */
  uFallen: { value: number };
  /** Random values for `vnoise`. */
  uNoise: { value: Texture };
}

export function sharedUniforms(width: number, height: number, tiles: Texture, heights: Texture, macro: Texture, charted: boolean, abroad: Texture, around: Texture | null, scars: Texture, use: Texture, paving: number): SharedUniforms {
  return {
    uTime: { value: 0 },
    uSize: { value: new Vector2(width, height) },
    uTiles: { value: tiles },
    uHeights: { value: heights },
    uWind: { value: new Vector2(0.5, 0.2) },
    uSun: { value: new Vector3(0, 1, 0) },
    uDaylight: { value: 1 },
    uMacro: { value: macro },
    uCharted: { value: charted ? 1 : 0 },
    uMapped: { value: 0 },
    uAbroad: { value: abroad },
    uAround: { value: around ?? macro },
    uAroundSpan: { value: around ? AROUND_SPAN : 1 },
    uScars: { value: scars },
    uSinged: { value: null },
    uUse: { value: use },
    uPaving: { value: paving },
    uRider: { value: new Vector4() },
    uQuarry: { value: new Vector4() },
    uGaze: { value: new Vector4() },
    uElbow: { value: new Vector2() },
    uParted: { value: null },
    uMist: { value: new Color(0, 0, 0) },
    uAtEyeLevel: { value: 0 },
    uSnow: { value: 0 },
    uFallen: { value: 0 },
    uNoise: { value: noiseTexture() },
  };
}

/** Tile data and fog of war. `fogOfWar` must be the last thing done to a lit colour before haze. */
export const TILE_GLSL = /* glsl */ `
uniform vec2 uSize;
uniform sampler2D uTiles;
uniform float uTime;
uniform vec3 uMist;
uniform float uAtEyeLevel;
uniform float uSnow;
uniform float uDaylight;
uniform sampler2D uMacro;
uniform sampler2D uAbroad;
uniform sampler2D uAround;
uniform float uAroundSpan;
uniform float uCharted;
uniform float uMapped;
uniform vec4 uRider;
uniform vec4 uQuarry;
uniform vec4 uGaze;
uniform vec2 uElbow;
uniform sampler2D uParted;
const vec3 UNSEEN = vec3(0.009, 0.0125, 0.0185);
// Quadratic B-spline over the tile grid: round-edged fog instead of diamonds.
vec4 tileData(vec2 p) {
  vec2 c = floor(p);
  vec2 f = p - c - 0.5;
  vec2 w0 = 0.5 * (0.5 - f) * (0.5 - f);
  vec2 w1 = 0.75 - f * f;
  vec2 w2 = 0.5 * (0.5 + f) * (0.5 + f);
  vec2 g0 = w0 + w1 * 0.5;
  vec2 g1 = w2 + w1 * 0.5;
  vec2 a = (c + 0.5 - w0 / g0) / uSize;
  vec2 b = (c + 0.5 + w2 / g1) / uSize;
  return (texture2D(uTiles, a) * g0.x + texture2D(uTiles, vec2(b.x, a.y)) * g1.x) * g0.y
       + (texture2D(uTiles, vec2(a.x, b.y)) * g0.x + texture2D(uTiles, b) * g1.x) * g1.y;
}
// Tiles off the map.
float offMap(vec2 p) { return length(max(max(-p, p - uSize), 0.0)); }
// The satellite picture: the map's own, and the coarser one of its surroundings from its edge on.
vec3 satellite(vec2 p) {
  vec2 inset = min(p, uSize - p);
  float inside = smoothstep(0.0, ${EDGE.toFixed(1)}, min(inset.x, inset.y));
  vec3 own = textureLod(uMacro, p / uSize, 0.0).rgb;
  if (inside >= 1.0) return own;
  vec3 wide = textureLod(uAround, (p / uSize + (uAroundSpan - 1.0) * 0.5) / uAroundSpan, 0.0).rgb;
  return mix(own, mix(wide, own, inside), uCharted);
}
// Soft lumps a twentieth of a tile wide, fixed to the world (0..1): which leaves go first, and what grows on unknown land.
float clump(vec3 at) {
  vec3 p = at * 21.0;
  vec3 q = p + 1.7 * sin(p.yzx * 0.53 + vec3(0.0, 2.1, 4.2)) + 0.8 * sin(p.zxy * 1.9);
  return clamp(0.5 + 0.21 * (sin(q.x) + sin(q.y * 1.13 + 1.0) + sin(q.z * 0.91 + 2.0)), 0.02, 0.98);
}
// Country known only from the satellite picture: in the same weather as the rest, under a haze.
vec3 chart(vec2 p) {
  vec3 c = satellite(p);
  c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, 0.5);
  c *= 0.42 / max(0.42, max(c.r, max(c.g, c.b)));
  // The picture is blurred this close: lumps of wood and scrub on dry land, none on the sea.
  float dry = smoothstep(-0.01, 0.03, max(c.r, c.g) - c.b * 0.9);
  c *= 1.0 + dry * (0.55 * clump(vec3(p * 0.16, 0.0)) + 0.35 * clump(vec3(p * 0.055, 3.0)) - 0.45);
  c = mix(c, vec3(0.4, 0.43, 0.48), dry * uSnow * 0.7);
  c = c * (0.05 + 0.33 * uDaylight) + UNSEEN * 0.6;
  return mix(UNSEEN, mix(c, uMist * 0.35, 0.14), uCharted);
}
// Foreign country: there to see, not to play on.
vec3 foreign(vec3 color, vec2 p) {
  if (uAtEyeLevel >= 1.0) return color;
  float k = texture2D(uAbroad, p / uSize).r * (1.0 - uAtEyeLevel);
  return mix(color, mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, 0.55) * 0.6, k);
}
// Light and dark of a thing that stands up from the picture, which only knows the ground from above: normal in the world, tone its own brightness against its usual one.
float formOf(vec3 normal, float tone) {
  return clamp(tone, 0.45, 1.4) * (0.68 + 0.34 * normal.y - 0.22 * (normal.x + normal.z));
}
// Land of a theatre, all of which is on the map, where nobody of the side looks now.
vec3 mapped(vec3 color) {
  return mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, 0.74) * mix(mix(vec3(0.8, 0.83, 0.88), vec3(0.56, 0.6, 0.67), uDaylight), vec3(0.82, 0.85, 0.89), uAtEyeLevel);
}
vec3 fogOfWar(vec3 color, float seen, vec2 p, float form) {
  // Off the map there is nothing to discover: the picture from above, the country itself from eye level.
  float beyond = smoothstep(0.0, ${PAD.toFixed(1)}, offMap(p));
  // In plain sight, as most of a picture is, nothing below changes anything.
  if (seen >= 0.95 && beyond <= 0.0) return color;
  vec3 unknown = chart(p) * form;
  vec3 far = mix(unknown, color, uAtEyeLevel);
  float grey = dot(color, vec3(0.2126, 0.7152, 0.0722));
  vec3 explored = mix(vec3(grey), color, mix(0.3, 0.72, uAtEyeLevel)) * mix(vec3(0.42, 0.45, 0.5), vec3(0.82, 0.85, 0.89), uAtEyeLevel);
  // From above never darker than what nobody has seen, or a black line would run between the two.
  explored = max(explored, unknown * (1.0 - uAtEyeLevel));
  if (uMapped > 0.5) {
    explored = mapped(color);
    far = mix(explored, color, uAtEyeLevel);
  }
  color = mix(explored, color, smoothstep(0.55, 0.95, seen));
  return mix(mix(mix(unknown, uMist, uAtEyeLevel), color, smoothstep(0.08, 0.46, seen)), far, beyond);
}
vec3 fogOfWar(vec3 color, float seen, vec2 p) { return fogOfWar(color, seen, p, 1.0); }
// How much a crown leaves free of the line from the eye to a point: 0 = it hides it. crown = the middle of it on the ground
// and how tall it is there; wide = the height of the whole plant, which tells how far it spreads.
float clearOf(vec4 crown, float wide, vec3 end) {
  vec3 way = end - cameraPosition;
  float t = clamp(dot(crown.xz - cameraPosition.xz, way.xz) / max(dot(way.xz, way.xz), 0.01), 0.0, 1.0);
  float gap = distance(crown.xz, cameraPosition.xz + way.xz * t);
  float reach = 0.06 + 0.32 * wide;
  float over = cameraPosition.y + way.y * t - crown.y - crown.w;
  return max(max(smoothstep(reach, reach + 0.06, gap), smoothstep(0.0, 0.06, over)), smoothstep(0.96, 1.0, t));
}
// The same for the middle of the view, which widens with distance: 0 = the crown stands before what is round the crosshair.
float besideGaze(vec4 crown, float wide) {
  vec3 way = uGaze.xyz - cameraPosition;
  float reach = max(length(way.xz), 0.1);
  float along = dot(crown.xz - cameraPosition.xz, way.xz) / reach;
  float gap = distance(crown.xz, cameraPosition.xz + way.xz / reach * along);
  float room = 0.3 * wide + 0.09 * along;
  float over = cameraPosition.y + way.y * along / reach - 0.07 * along - crown.y - crown.w;
  return max(max(smoothstep(room, room + 0.1 + 0.05 * along, gap), smoothstep(-0.05, 0.05, over)), max(step(along, 0.0), smoothstep(reach - 0.5, reach, along)));
}
// How much of a crown may be drawn while somebody rides a unit: 0 = it is in his way.
float standing(vec4 crown, float wide) {
  if (uRider.w < 0.5) return 1.0;
  float left = clearOf(crown, wide, uRider.xyz);
  // An eye inside a crown sees nothing else, and nobody sees a unit inside one.
  left = min(left, smoothstep(0.14, 0.2, distance(crown.xz, cameraPosition.xz) - 0.32 * wide));
  left = min(left, smoothstep(0.0, 0.06, distance(crown.xz, uRider.xz) - 0.32 * wide));
  // Nor may one beside the camera fill half the picture, or crowd the unit. Bushes stay: they hide nothing.
  vec2 way = uRider.xz - cameraPosition.xz;
  float along = clamp(dot(crown.xz - cameraPosition.xz, way) / max(dot(way, way), 0.01), 0.0, 1.0);
  float edge = distance(crown.xz, cameraPosition.xz + way * along) - 0.32 * wide - uElbow.y;
  edge = min(edge, distance(crown.xz, cameraPosition.xz) - 0.32 * wide - uElbow.x);
  left = min(left, max(smoothstep(0.0, 0.25, edge), 1.0 - smoothstep(0.3, 0.5, wide)));
  if (uGaze.w > 0.0) left = min(left, mix(1.0, besideGaze(crown, wide), uGaze.w));
  return uQuarry.w > 0.0 ? min(left, mix(1.0, clearOf(crown, wide, uQuarry.xyz), uQuarry.w)) : left;
}
// How much of its height a plant keeps while the player looks down: trees duck for whoever is among them, and what grows no
// higher than a soldier stays as it is. See-through ones would be a cloud of dots over him.
float ducked(vec4 foot) {
  float open = texture2D(uParted, foot.xz / uSize).r * (1.0 - uAtEyeLevel);
  return 1.0 - open * (1.0 - clamp(0.27 / foot.w, 0.0, 1.0));
}
// How much of a wall is left at a world point: it thins out within reach of an eye that follows a unit, and where it hides
// that unit. An eye inside the unit sees every wall whole.
float wallLeft(vec3 at, float reach) {
  if (uRider.w < 0.5) return 1.0;
  vec3 way = uRider.xyz - cameraPosition;
  float t = dot(at - cameraPosition, way) / max(dot(way, way), 0.01);
  float gap = distance(at, cameraPosition + way * clamp(t, 0.0, 1.0));
  float left = min(smoothstep(reach * 1.4, reach * 2.2, distance(at, cameraPosition)), max(smoothstep(0.2, 0.4, gap), smoothstep(0.8, 0.95, t)));
  return mix(1.0, left, smoothstep(0.3, 0.55, length(way)));
}
#define sieve() ( fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))))
`;

/** Lattice of `noiseTexture`, in cells: the noise repeats after so many. */
const NOISE_CELLS = 256;

/** Needs `uNoise`: one look-up a call instead of four hashes, which matters where a pixel asks for a dozen of them. */
export const NOISE_GLSL = /* glsl */ `
uniform sampler2D uNoise;
float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return textureLod(uNoise, (i + f + 0.5) / ${NOISE_CELLS.toFixed(1)}, 0.0).r;
}
`;

/** Needs NOISE_GLSL. Lies as sky/airPass.ts lays it over the picture at the other qualities. */
export const SNOW_GLSL = /* glsl */ `
uniform float uFallen;
const vec3 SNOW = vec3(0.68, 0.73, 0.81);
// Fresh snow on a face with this normal (world), 0..1: first in patches, at last on all that is not steep.
float fallen(vec3 n, vec2 p) {
  if (uFallen <= 0.01) return 0.0;
  float rest = smoothstep(0.35, 0.85, n.y);
  float spots = vnoise(p * 0.45) * 0.45 + vnoise(p * 1.9 + 9.0) * 0.35 + vnoise(p * 7.0) * 0.2;
  return smoothstep(1.0 - uFallen * 0.6, 1.2 - uFallen * 0.6, spots + 0.35 * rest) * rest * 0.95;
}
`;

/** One random value per lattice cell; the card's own filter runs between them. Half floats: bytes would show as steps close up. */
function noiseTexture(): DataTexture {
  const fract = (v: number) => v - Math.floor(v);
  const data = new Uint16Array(NOISE_CELLS * NOISE_CELLS);
  for (let y = 0; y < NOISE_CELLS; y++)
    for (let x = 0; x < NOISE_CELLS; x++) {
      // hash12 of the cell.
      const [a, b] = [fract(x * 0.1031), fract(y * 0.1031)];
      const d = a * (b + 33.33) + b * (a + 33.33) + a * (a + 33.33);
      data[y * NOISE_CELLS + x] = DataUtils.toHalfFloat(fract((a + b + 2 * d) * (a + d)));
    }
  const texture = new DataTexture(data, NOISE_CELLS, NOISE_CELLS, RedFormat, HalfFloatType);
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.needsUpdate = true;
  return uploadOnce(texture);
}

/** Put GLSL around the standard material's own chunks. A chunk that three no longer has is an error, not a silent no-op. */
export function patchShader(
  shader: WebGLProgramParametersWithUniforms,
  uniforms: Record<string, IUniform>,
  edits: { vertexHead?: string; vertex?: Record<string, string>; fragmentHead?: string; fragment?: Record<string, string> },
): void {
  for (const [k, v] of Object.entries(uniforms)) shader.uniforms[k] = v;
  const apply = (source: string, chunks: Record<string, string> = {}) => {
    for (const [chunk, code] of Object.entries(chunks)) {
      const tag = `#include <${chunk}>`;
      if (!source.includes(tag)) throw new Error(`three's shader has no ${tag}`);
      source = source.replace(tag, () => code.replace('@', tag));
    }
    return source;
  };
  const head = (source: string, code = '') => source.replace('#include <common>', () => `#include <common>\n${code}`);
  shader.vertexShader = head(apply(shader.vertexShader, edits.vertex), edits.vertexHead);
  shader.fragmentShader = head(apply(shader.fragmentShader, edits.fragment), edits.fragmentHead);
}

export function patchMaterial(material: Material, key: string, patch: (shader: WebGLProgramParametersWithUniforms) => void): void {
  material.onBeforeCompile = patch;
  material.customProgramCacheKey = () => `terrain-${key}`;
}

// ---------------------------------------------------------------------------
// Textures
// ---------------------------------------------------------------------------

type LandSize = 'full' | 'half';
const DETAIL_SIZE: Readonly<Record<LandSize, number>> = { full: 1024, half: 512 };

/** Phones, and whoever draws at low quality, get the pictures of the land at half their size (scripts/buildLightLand.ts). */
export const landSize = (quality: Quality): LandSize => (quality === 'low' || window.matchMedia('(pointer: coarse)').matches ? 'half' : 'full');

const landPicture = (name: string, size: LandSize) => `/terrain/${name}${size === 'half' ? '-half' : ''}.webp`;
export const foliagePicture = (size: LandSize) => landPicture('foliage', size);
/** Every picture loadDetail and loadFoliage ask for. */
export const landPictures = (size: LandSize): string[] => [foliagePicture(size), ...LAYERS.flatMap((l) => [landPicture(l.name, size), landPicture(`${l.name}_nh`, size)])];

/** Let go of a texture's pixels once they are on the graphics card; only for textures that never change again. */
export function uploadOnce<T extends Texture>(texture: T): T {
  texture.onUpdate = () => {
    const picture = texture.image as ImageBitmap | { data: unknown };
    if ('close' in picture) picture.close();
    else picture.data = null;
  };
  return texture;
}

async function fetchBitmap(url: string): Promise<ImageBitmap> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
}

export interface DetailTextures {
  albedo: DataArrayTexture;
  /** RG normal, B height. */
  relief: DataArrayTexture;
}

export async function loadDetail(quality: Quality, anisotropy: number): Promise<DetailTextures> {
  const land = landSize(quality);
  const size = DETAIL_SIZE[land];
  const layers = LAYERS.length;
  const canvas = new OffscreenCanvas(size, size);
  const g = canvas.getContext('2d', { willReadFrequently: true })!;
  const build = async (suffix: string) => {
    const bitmaps = await Promise.all(LAYERS.map((l) => fetchBitmap(landPicture(`${l.name}${suffix}`, land))));
    const data = new Uint8Array(size * size * 4 * layers);
    bitmaps.forEach((bitmap, i) => {
      g.drawImage(bitmap, 0, 0, size, size);
      data.set(g.getImageData(0, 0, size, size).data, i * size * size * 4);
      bitmap.close();
    });
    const texture = new DataArrayTexture(data, size, size, layers);
    texture.wrapS = texture.wrapT = RepeatWrapping;
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.anisotropy = Math.min(8, anisotropy);
    texture.needsUpdate = true;
    return uploadOnce(texture);
  };
  const [albedo, relief] = await Promise.all([build(''), build('_nh')]);
  albedo.colorSpace = SRGBColorSpace;
  relief.colorSpace = NoColorSpace;
  return { albedo, relief };
}

/** Node heights of the ground mesh, which stays low under crags, for vertex shaders and water depth (linear filtering, half floats). */
export function heightTexture(field: Heightfield): DataTexture {
  const data = new Uint16Array(field.heights.length);
  for (let i = 0; i < data.length; i++) data[i] = DataUtils.toHalfFloat(field.groundUnder(i));
  const texture = new DataTexture(data, field.nx, field.nz, RedFormat, HalfFloatType);
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
  texture.needsUpdate = true;
  return texture;
}

export function reheight(field: Heightfield, { i0, j0, i1, j1 }: NodeArea, texture: DataTexture): void {
  const data = texture.image.data as Uint16Array;
  for (let j = j0; j <= j1; j++) for (let p = j * field.nx + i0; p <= j * field.nx + i1; p++) data[p] = DataUtils.toHalfFloat(field.groundUnder(p));
  texture.needsUpdate = true;
}

/** Leaves, dust and broken stone have no polish: at a glancing angle they must not turn into grey mirrors. */
export const MATT_GLSL = /* glsl */ `
@
material.specularColor *= 0.45;
material.specularColorBlended *= 0.45;
material.specularF90 = 0.18;
`;

/** World XZ to a node texture's uv. */
export const NODE_UV_GLSL = /* glsl */ `
vec2 nodeUv(vec2 p, vec2 texels) {
  return ((p + ${PAD.toFixed(1)}) / (uSize + ${(PAD * 2).toFixed(1)}) * (texels - 1.0) + 0.5) / texels;
}
`;

/** Colour of open country, for the ground and for what grows on it: grass that has a colour of its own looks strewn over the land. Needs NOISE_GLSL and TILE_GLSL. */
export const LAND_GLSL = /* glsl */ `
// The satellite picture at a point, distrusted where it shows water on land. calm = the same, blurred: its fine colour
// speckle is farmland and cloud edges at another scale, so the light and dark stay and the hue is evened out.
vec3 countryside(vec3 picture, vec3 calm, vec3 local) {
  float lift = dot(picture, vec3(0.3, 0.6, 0.1)) / max(0.01, dot(calm, vec3(0.3, 0.6, 0.1)));
  float trust = smoothstep(0.02, -0.03, picture.b - picture.r) * smoothstep(0.01, 0.04, picture.r + picture.g);
  float glare = max(picture.r, max(picture.g, picture.b));
  vec3 c = mix(picture, calm * clamp(lift, 0.55, 1.5), 0.8) * (0.62 / max(0.62, glare));
  return mix(local, mix(vec3(dot(c, vec3(0.3, 0.6, 0.1))), c, 1.18) * 0.92, trust);
}
vec3 turfColor(vec3 land, vec3 grass, vec3 arid, float dryness) {
  return mix(mix(grass, arid * vec3(0.72, 0.8, 0.55), smoothstep(0.35, 0.9, dryness) * 0.6), land, 0.5);
}
vec3 dustColor(vec3 land, vec3 arid) { return mix(arid, land, 0.6); }
// Large soft patches break up open country.
float broadPatches(vec2 p) { return 0.84 + 0.32 * vnoise(p * 0.23 + 3.0); }
// Where grass stands thick: drifts with ragged edges, from bare (0) to deep (1).
float thicket(vec2 p) { return smoothstep(0.3, 0.8, vnoise(p * 0.55 + 7.0) * 0.55 + vnoise(p * 1.9 + 3.0) * 0.28 + vnoise(p * 5.7) * 0.17); }
`;

/** Height of the ground mesh in a vertex shader. Needs `uHeights`. */
export const GROUND_GLSL = /* glsl */ `
uniform sampler2D uHeights;
float node(ivec2 c) { return texelFetch(uHeights, c, 0).r; }
float ground(vec2 p) {
  vec2 g = (p + ${PAD.toFixed(1)}) * ${NODES_PER_TILE.toFixed(1)};
  ivec2 c = ivec2(floor(g));
  vec2 f = g - floor(g);
  float b = node(c + ivec2(1, 0));
  float d = node(c + ivec2(0, 1));
  if (f.x + f.y <= 1.0) { float a = node(c); return a + (b - a) * f.x + (d - a) * f.y; }
  float e = node(c + ivec2(1, 1));
  return e + (d - e) * (1.0 - f.x) + (b - e) * (1.0 - f.y);
}
`;

/** Ore in a tile from the tile texture's green channel (tileTexture.ts): what is left of it, and whether it was ever dug. */
export const ORE_GLSL = /* glsl */ `
float oreLeft(float g) { return clamp((g - ${(ORE_SPENT / 255).toFixed(4)}) * ${(255 / (255 - ORE_SPENT)).toFixed(4)}, 0.0, 1.0); }
`;

/** Tileable ripples: RG normal, B crest. */
export function rippleTexture(size = 256): DataTexture {
  const h = new Float32Array(size * size);
  const waves = Array.from({ length: 34 }, (_, i) => {
    const a = noise2(i * 1.7, 3.1, 5) * Math.PI * 1.1 + 0.4;
    const f = 2 + Math.floor(Math.pow(i / 34, 1.6) * 26);
    const kx = Math.round(Math.cos(a) * f);
    const ky = Math.round(Math.sin(a) * f);
    return { kx, ky, amp: 1 / Math.pow(Math.max(1, Math.hypot(kx, ky)), 1.15), phase: noise2(i * 3.3, 9.2, 6) * 7 };
  });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0;
      for (const w of waves) {
        const s = Math.sin(((w.kx * x + w.ky * y) / size) * Math.PI * 2 + w.phase);
        sum += (1 - Math.abs(s)) * w.amp * 0.6 + s * w.amp * 0.4;
      }
      h[y * size + x] = sum;
    }
  }
  let low = Infinity;
  let high = -Infinity;
  for (const v of h) {
    low = Math.min(low, v);
    high = Math.max(high, v);
  }
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const p = (y * size + x) * 4;
      data[p] = 255 * clamp01(0.5 - (at(x + 1, y) - at(x - 1, y)) * 0.9);
      data[p + 1] = 255 * clamp01(0.5 - (at(x, y + 1) - at(x, y - 1)) * 0.9);
      data[p + 2] = (255 * (at(x, y) - low)) / (high - low);
      data[p + 3] = 255;
    }
  }
  const texture = new DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

export function rgb(c: readonly [number, number, number]): Color {
  return new Color().setRGB(c[0], c[1], c[2]);
}

export function floats(values: number[], itemSize: number): BufferAttribute {
  return new BufferAttribute(new Float32Array(values), itemSize);
}
