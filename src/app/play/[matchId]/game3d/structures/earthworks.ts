/**
 * How yards sit in the land: stone-faced terraces with planted ledges where the ground falls away, earth banks where it
 * falls less, stairs down to the soil, and ground worn bare round and between the buildings. Everything is draped over
 * the terrain, so it is shaped once per yard and only again when its ground or its neighbours change.
 */

import { BufferAttribute, BufferGeometry, Group, Mesh, MeshStandardMaterial, PlaneGeometry, Vector2, type DataArrayTexture, type IUniform, type Texture } from 'three';
import type { EntityId } from '@/shared/types';
import type { Frame, ModuleContext } from '../contract';
import { LAYER } from './kit';
import { RAMPS, deckOf } from './routes';
import { afloat } from './kinds';
import type { Yard } from './life';

/** How deep a yard's slab lies in the ground, in tiles: a kerb is left. */
export const SUNK = 0.02;
/** Drop from one terrace to the next, and how far each stands out from the yard. Neighbouring tiles stay passable. */
const TIERS = [{ drop: 0.2, out: 0.17 }, { drop: 0.42, out: 0.32 }, { drop: 0.64, out: 0.44 }] as const;
/** Falls below this are left to the kerb; from the second on some yards are terraced, from the third on all are. */
const FALL = { least: 0.035, terrace: 0.24, always: 0.4 } as const;
/** Farthest a bank reaches from the yard. */
const REACH = 0.5;
/** Tiles between two sections of a bank. */
const SECTION = 0.25;
const CORNER_STEPS = 4;
/** Walls go this far below the lowest soil beside them. */
const BURIED = 0.12;
const STAIR = { rise: 0.036, run: 0.052, width: 0.17 } as const;
const RAMP = { run: 3, least: 0.025, most: 0.6, reach: 0.62 } as const;

/** Ground worn round a yard: how far it reaches, and its grid, which falls on every second node of the ground. */
const WORN = { reach: 1.0, steps: 3 } as const;
/** Frames between two looks at the ground under a yard. */
const LOOK_AGAIN = 90;
/** Steps in which the ground fades with its building: each one builds the worn ground round it anew. */
const SHADES = 16;
/** Side of the squares of the map whose earthworks are drawn together, in tiles. */
const CELL = 24;
/** The same for the worn ground, which changes more often. */
const WORN_CELL = 8;
const WORN_SIDE = WORN_CELL * WORN.steps + 1;
/** Room to work one square out in, per node: how worn and how dark it is, whether it lies under a yard, and its place in the mesh. */
const WORN_NODES = { worn: new Float64Array(WORN_SIDE ** 2), dark: new Float64Array(WORN_SIDE ** 2), under: new Uint8Array(WORN_SIDE ** 2), order: new Int16Array(WORN_SIDE ** 2) } as const;
/** Farthest a slope of the worn ground is felt for. */
const FEEL = 0.17;

const KIND = { plain: 0, stone: 1, soil: 2, leaf: 3, track: 4 } as const;
type P3 = readonly [number, number, number];
type Tint = readonly [number, number, number];
const STONE: Tint = [0.33, 0.3, 0.25];
const COPING: Tint = [0.4, 0.38, 0.34];
const SOIL: Tint = [1, 1, 1];
const STEP: Tint = [0.3, 0.28, 0.24];
const RAIL: Tint = [0.05, 0.055, 0.06];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const shadeOf = ({ look }: Yard) => Math.round(look.dim * SHADES) / SHADES;
const hash = (x: number, z: number) => {
  const v = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** Triangles on their way to the graphics card: place, normal, and colour, layer, kind and shade per corner. */
class Heap {
  readonly at: number[] = [];
  readonly normal: number[] = [];
  readonly tint: number[] = [];
  readonly kind: number[] = [];

  private corner(p: P3, n: P3, tint: Tint, layer: number, kind: number, shade: number): void {
    this.at.push(p[0], p[1], p[2]);
    this.normal.push(n[0], n[1], n[2]);
    this.tint.push(tint[0], tint[1], tint[2]);
    this.kind.push(layer, kind, shade);
  }

  tri(a: P3, b: P3, c: P3, tint: Tint, layer: number, kind: number, sa = 1, sb = 1, sc = 1): void {
    const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [vx, vy, vz] = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n: P3 = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(...n);
    if (l < 1e-9) return;
    const unit: P3 = [n[0] / l, n[1] / l, n[2] / l];
    this.corner(a, unit, tint, layer, kind, sa);
    this.corner(b, unit, tint, layer, kind, sb);
    this.corner(c, unit, tint, layer, kind, sc);
  }

  /** Counter-clockwise seen from outside: a and b below, c and d above b and a. */
  quad(a: P3, b: P3, c: P3, d: P3, tint: Tint, layer: number, kind: number, low = 1, high = 1): void {
    this.tri(a, b, c, tint, layer, kind, low, low, high);
    this.tri(a, c, d, tint, layer, kind, low, high, high);
  }

  /** `quad` with one tint along its a-d edge and another along b-c. */
  quadTinted(a: P3, b: P3, c: P3, d: P3, left: Tint, right: Tint, layer: number, kind: number): void {
    const from = this.tint.length;
    this.quad(a, b, c, d, left, layer, kind);
    if (this.tint.length - from === 18) for (const corner of [1, 2, 4]) for (let i = 0; i < 3; i++) this.tint[from + corner * 3 + i] = right[i];
  }
}

/** A point of the yard's edge, the way out from it, and what lies there. */
interface Station {
  x: number;
  z: number;
  ox: number;
  oz: number;
  /** From here to the next one: nothing (a neighbour, a ramp), earthworks, or the stairs. */
  next: 'none' | 'works' | 'stairs';
  /** Fall from the deck to the lowest soil within reach. */
  fall: number;
}

/** A way in for vehicles, from the deck's edge down along +Z. */
interface Ramp {
  readonly x: number;
  readonly z: number;
  readonly w: number;
  readonly fall: number;
  readonly reach: number;
  readonly top: number;
}

interface Site {
  readonly yard: Yard;
  heap: Heap;
  dim: number;
  seen: number;
  looked: number;
  /** What the ground was like when it was shaped, and the height of the yard. */
  sign: number;
  y: number;
}

const SOIL_HEAD = /* glsl */ `
precision highp sampler2DArray;
varying vec3 vAt;
varying vec3 vUp;
varying vec3 vTint;
varying vec4 vKind;
uniform sampler2DArray uColor;
uniform sampler2D uPicture;
uniform float uPictured;
uniform vec2 uMapSize;
uniform float uSnowy;
uniform float uWet;
float ewHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float ewNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(ewHash(i), ewHash(i + vec2(1, 0)), f.x), mix(ewHash(i + vec2(0, 1)), ewHash(i + vec2(1, 1)), f.x), f.y);
}
/** How green the country is here, and the colour of its bare soil, both from the satellite picture. */
vec4 ewLand(vec2 p) {
  vec3 c = mix(vec3(0.26, 0.21, 0.13), textureLod(uPicture, p / uMapSize, 2.0).rgb, uPictured);
  float light = max(0.02, dot(c, vec3(0.3, 0.59, 0.11)));
  float green = smoothstep(-0.12, 0.16, (c.g - c.r) / light);
  vec3 soil = mix(vec3(0.29, 0.215, 0.125), clamp(c / light, 0.4, 1.7) * 0.2, 0.35 * (1.0 - green));
  return vec4(mix(soil, vec3(0.2, 0.15, 0.09), green), green);
}
`;

const SURFACE = /* glsl */ `
  vec3 ewN = normalize(vUp);
  vec2 ewUv = abs(ewN.y) > 0.6 ? vAt.xz : vec2(abs(ewN.x) > abs(ewN.z) ? vAt.z : vAt.x, vAt.y);
  float ewLumps = ewNoise(ewUv * 6.0) * 0.6 + ewNoise(ewUv * 17.0) * 0.4;
  vec3 ewPhoto = texture(uColor, vec3(ewUv * 1.9, vKind.x)).rgb / 0.35;
  vec4 ewHere = ewLand(vAt.xz);
  vec3 ewBase = vTint * ewPhoto * (0.8 + 0.4 * ewLumps);
  float ewRise = 0.0;
  int ewKind = int(vKind.y + 0.5);
  if (ewKind == 1) {
    // Coursed rubble: rows of uneven height, stones of uneven length, dark open joints.
    vec2 p = ewUv + (ewNoise(ewUv * 9.0) - 0.5) * 0.02;
    float row = floor(p.y / 0.062);
    float along = p.x / 0.115 + ewHash(vec2(row, 3.0)) * 7.0;
    along += 0.3 * sin(along * 2.1 + row);
    float stone = ewHash(vec2(floor(along), row));
    vec2 q = abs(fract(vec2(along, p.y / 0.062)) - 0.5) * vec2(0.115, 0.062);
    float joint = min(0.0575 - q.x, 0.031 - q.y);
    float fine = clamp(1.0 - fwidth(p.y) * 22.0, 0.0, 1.0);
    ewRise = smoothstep(0.0, 0.012, joint) * fine;
    vec3 rock = mix(vTint, ewHere.rgb * 1.5, 0.45);
    ewBase = rock * mix(vec3(0.72, 0.7, 0.68), vec3(1.28, 1.2, 1.08), stone) * (0.72 + 0.28 * ewPhoto) * (0.78 + 0.44 * ewLumps);
    ewBase *= mix(1.0, mix(0.3, 1.0, smoothstep(0.001, 0.009, joint)), fine);
    ewBase = mix(ewBase, vec3(0.07, 0.095, 0.03), ewHere.a * 0.55 * smoothstep(0.5, 0.75, ewNoise(ewUv * 3.3 + 9.0)));
  } else if (ewKind == 2) {
    float grown = smoothstep(0.32, 0.6, ewHere.a * 0.85 + (ewLumps - 0.5) * 0.7);
    ewBase = ewHere.rgb * (0.55 + 0.45 * ewPhoto) * (0.7 + 0.6 * ewLumps);
    ewBase = mix(ewBase, vec3(0.1, 0.145, 0.042) * (0.55 + 0.9 * ewNoise(ewUv * 41.0)), grown);
    ewRise = ewLumps * 1.4;
  } else if (ewKind == 3) {
    // Leaves: ragged at the edge, darker inside, dusty in dry country.
    float leaf = ewNoise(ewUv * 95.0) * 0.65 + ewNoise(vAt.zy * 60.0 + 7.0) * 0.35;
    if (leaf < 0.36) discard;
    ewBase = mix(vec3(0.105, 0.105, 0.045), vec3(0.045, 0.085, 0.02), 0.3 + 0.7 * ewHere.a) * (0.15 + 1.5 * leaf) * vTint;
  }
  if (ewKind == 4) {
    // A way in for vehicles: rolled earth and stones, darker where the wheels run (vTint.x = across, in tiles).
    float wheel = 1.0 - smoothstep(0.03, 0.09, abs(abs(vTint.x) - 0.13) + (ewLumps - 0.5) * 0.05);
    ewBase = mix(ewHere.rgb, vec3(0.2, 0.185, 0.16), 0.45) * (0.35 + 0.65 * ewPhoto) * (0.78 + 0.4 * ewLumps) * (1.0 - 0.3 * wheel);
    ewRise = ewLumps;
  }
  float ewWhite = uSnowy * smoothstep(0.45, 0.8, ewN.y + (ewLumps - 0.5) * 0.3);
  ewBase = mix(ewBase * (1.0 - 0.3 * uWet), vec3(0.72, 0.75, 0.8), ewWhite);
  diffuseColor.rgb = ewBase * vKind.z;
`;

const WORN_SURFACE = /* glsl */ `
  vec4 ewHere = ewLand(vAt.xz);
  float ewLumps = ewNoise(vAt.xz * 2.7) * 0.55 + ewNoise(vAt.xz * 8.0) * 0.3 + ewNoise(vAt.xz * 23.0) * 0.15;
  vec3 ewPhoto = texture(uColor, vec3(vAt.xz * 1.7, ${LAYER.gravel}.0)).rgb / 0.35;
  float ewWorn = smoothstep(0.3, 0.75, vKind.x + (ewLumps - 0.5) * 0.75);
  vec3 ewBase = ewHere.rgb * mix(1.0, 0.62, ewWorn * (0.6 + 0.4 * ewNoise(vAt.xz * 1.3 + 4.0))) * (0.5 + 0.5 * ewPhoto) * (0.78 + 0.44 * ewLumps);
  ewBase = mix(ewBase * (1.0 - 0.35 * uWet), vec3(0.5, 0.5, 0.5), uSnowy * 0.55);
  float ewRise = ewLumps;
  diffuseColor.rgb = ewBase;
  diffuseColor.a = ewWorn * 0.86;
`;

const BUMP = /* glsl */ `
  {
    vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
    float h = ewRise * 0.012;
    vec3 r1 = cross(py, normal), r2 = cross(normal, px);
    float det = dot(px, r1);
    vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
    normal = normalize(abs(det) * normal - g);
  }
`;

const DIM = /* glsl */ `
  #include <opaque_fragment>
  if (vKind.w > 0.0) gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(vec3(dot(gl_FragColor.rgb, vec3(0.3, 0.59, 0.11))), gl_FragColor.rgb, 0.4) * 0.42, vKind.w);
`;

export class Earthworks {
  readonly object = new Group();
  private readonly sites = new Map<EntityId, Site>();
  /** One mesh per square of the map that has earthworks. */
  private readonly works = new Map<number, Mesh<BufferGeometry, MeshStandardMaterial>>();
  private readonly stale = new Set<number>();
  private readonly built: MeshStandardMaterial;
  /** One mesh per small square that has worn ground. */
  private readonly worn = new Map<number, Mesh<BufferGeometry, MeshStandardMaterial>>();
  private readonly wornStale = new Set<number>();
  private readonly bare: MeshStandardMaterial;
  private readonly uniforms: Record<string, IUniform>;
  private frameNo = 0;

  constructor(private readonly ctx: ModuleContext, color: IUniform<DataArrayTexture>) {
    this.uniforms = {
      uColor: color,
      uPicture: { value: null as Texture | null },
      uPictured: { value: 0 },
      uMapSize: { value: new Vector2(ctx.width, ctx.height) },
      uSnowy: { value: 0 },
      uWet: { value: 0 },
    };
    this.built = this.material('works', new MeshStandardMaterial({ roughness: 0.95 }), SURFACE);
    this.bare = this.material('worn', new MeshStandardMaterial({ roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }), WORN_SURFACE);
    // Never drawn: with them the programs are made behind the loading screen and not when the first yard is dug (warmup.ts).
    for (const m of [this.built, this.bare]) this.object.add(Object.assign(new Mesh(new PlaneGeometry(), m), { visible: false }));
  }

  private material(name: string, material: MeshStandardMaterial, surface: string): MeshStandardMaterial {
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.uniforms);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 aTint;\nattribute vec4 aKind;\nvarying vec3 vAt;\nvarying vec3 vUp;\nvarying vec3 vTint;\nvarying vec4 vKind;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;\nvUp = normal;\nvTint = aTint;\nvKind = aKind;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\n${SOIL_HEAD}`)
        .replace('#include <map_fragment>', surface)
        .replace('#include <normal_fragment_maps>', BUMP)
        .replace('#include <opaque_fragment>', DIM);
    };
    material.customProgramCacheKey = () => `structures-${name}`;
    return material;
  }

  private mesh(material: MeshStandardMaterial): Mesh<BufferGeometry, MeshStandardMaterial> {
    const mesh = new Mesh(new BufferGeometry(), material);
    mesh.receiveShadow = true;
    mesh.visible = false;
    this.object.add(mesh);
    return mesh;
  }

  private cellOf(b: Yard): number {
    return Math.floor(b.z / CELL) * 1000 + Math.floor(b.x / CELL);
  }

  private change(b: Yard): void {
    this.stale.add(this.cellOf(b));
    const [w, d] = [b.w / 2 + WORN.reach, b.d / 2 + WORN.reach];
    this.wearOff(b.x - w, b.z - d, b.x + w, b.z + d);
  }

  /** The worn ground here is out of date. */
  private wearOff(x0: number, z0: number, x1: number, z1: number): void {
    for (let j = Math.floor(z0 / WORN_CELL); j <= Math.floor(z1 / WORN_CELL); j++) for (let i = Math.floor(x0 / WORN_CELL); i <= Math.floor(x1 / WORN_CELL); i++) this.wornStale.add(j * 1000 + i);
  }

  begin(): void {
    this.frameNo++;
  }

  /** Keep this yard's earthworks for another frame, whether the camera sees it or not. */
  keep(b: Yard, frame: Frame): void {
    if (afloat(b.type)) return;
    let s = this.sites.get(b.id);
    if (!s) {
      s = { yard: b, heap: new Heap(), dim: shadeOf(b), seen: 0, looked: -LOOK_AGAIN, sign: NaN, y: b.y };
      this.sites.set(b.id, s);
      this.change(b);
    }
    s.seen = this.frameNo;
    const dim = shadeOf(b);
    if (s.dim !== dim) {
      s.dim = dim;
      this.change(b);
    }
    if (this.frameNo - s.looked >= LOOK_AGAIN || s.y !== b.y) {
      s.y = b.y;
      // Neighbours that appeared together are looked at in different frames from then on.
      s.looked = this.frameNo - (s.looked < 0 ? b.id % (LOOK_AGAIN >> 1) : 0);
      this.shape(b, s, frame);
    }
  }

  end(): void {
    for (const [id, s] of this.sites) {
      if (s.seen === this.frameNo) continue;
      this.sites.delete(id);
      this.change(s.yard);
    }
    const { env, terrain } = this.ctx;
    this.uniforms.uSnowy.value = env.snow;
    this.uniforms.uWet.value = env.wet;
    this.uniforms.uPicture.value = terrain.picture ?? null;
    this.uniforms.uPictured.value = terrain.picture ? 1 : 0;
    for (const cell of this.stale) this.pour(cell);
    this.stale.clear();
    for (const m of terrain.moved) this.wearOff(m.x0 - FEEL, m.z0 - FEEL, m.x1 + FEEL, m.z1 + FEEL);
    for (const cell of this.wornStale) this.wear(cell);
    this.wornStale.clear();
  }

  // -------------------------------------------------------------------------
  // One yard
  // -------------------------------------------------------------------------

  private shape(b: Yard, s: Site, frame: Frame): void {
    const { structureGrid, width, height } = frame.state;
    const built = (x: number, z: number) => {
      const [i, j] = [Math.floor(x), Math.floor(z)];
      return i < 0 || j < 0 || i >= width || j >= height || structureGrid[j * width + i] !== 0;
    };
    const top = b.y + deckOf(b.type) - 0.004;
    const ramps: Ramp[] = [];
    for (const [x, w] of RAMPS[b.type] ?? []) {
      const [px, pz] = [b.x + x, b.z + b.d / 2 - 0.03];
      if (built(px, pz + 0.5)) continue;
      let low = Infinity;
      for (const t of [-0.42, 0, 0.42]) low = Math.min(low, this.soil(px + t * w, pz + 0.5));
      const fall = top - low;
      if (fall > RAMP.least && fall < RAMP.most) ramps.push({ x: px, z: pz, w, fall, reach: Math.min(RAMP.reach, Math.max(0.24, fall * RAMP.run)), top });
    }
    const ring = this.survey(b, top, built, ramps);
    let sign = top * 7;
    ring.forEach((p, i) => (sign += (p.fall * 13 + (p.next === 'works' ? 1 : 0)) * (1 + i * 0.37)));
    if (Math.abs(sign - s.sign) < 1e-3) return;
    s.sign = sign;
    s.heap = new Heap();
    this.change(b);
    const worst = Math.max(...ring.map((p) => (p.next === 'works' ? p.fall : 0)));
    for (const w of ramps) this.ramp(w, s.heap);
    if (worst < FALL.least) return;
    const terraced = worst > (b.look.seed < 0.5 ? FALL.terrace : FALL.always);
    if (terraced) {
      this.stairs(b, ring, top, s.heap);
      this.terraces(ring, top, s.heap);
    }
    this.banks(ring, top, terraced, s.heap);
    this.plant(ring, top, terraced, s.heap);
  }

  /** Rolled earth between stone cheeks. */
  private ramp({ x, z, w, fall, reach, top }: Ramp, h: Heap): void {
    const ROWS = 4;
    const p = (across: number, k: number, y: number): P3 => [x + across, y, z + (reach * k) / ROWS];
    const down = (k: number) => {
      const t = k / ROWS;
      return Math.max(top + 0.004 - (fall + 0.03) * t, Math.min(this.soil(x - w / 2, z + reach * t), this.soil(x + w / 2, z + reach * t)) + 0.012 * (1 - t));
    };
    const half = w / 2;
    const foot = top - fall - BURIED;
    for (let k = 0; k < ROWS; k++) {
      const [y0, y1] = [down(k), down(k + 1)];
      for (const [l, m] of [[-half, 0], [0, half]]) {
        const lane = (v: number): Tint => [v, 0, 0];
        h.quadTinted(p(l, k + 1, y1), p(m, k + 1, y1), p(m, k, y0), p(l, k, y0), lane(l), lane(m), LAYER.gravel, KIND.track);
      }
      h.quad(p(half, k + 1, foot), p(half, k, foot), p(half, k, y0), p(half, k + 1, y1), STONE, LAYER.concrete, KIND.stone, 0.65, 1);
      h.quad(p(-half, k, foot), p(-half, k + 1, foot), p(-half, k + 1, y1), p(-half, k, y0), STONE, LAYER.concrete, KIND.stone, 0.65, 1);
    }
  }

  private soil(x: number, z: number): number {
    return this.ctx.terrain.heightAt(x, z);
  }

  /** The yard's edge as a ring of stations, clockwise from above, round corners included. */
  private survey(b: Yard, top: number, built: (x: number, z: number) => boolean, ramps: Ramp[]): Station[] {
    const ring: Station[] = [];
    const add = (x: number, z: number, ox: number, oz: number, next: Station['next']) => {
      let low = Infinity;
      for (const r of [0.1, 0.25, 0.42]) low = Math.min(low, this.soil(x + ox * r, z + oz * r));
      ring.push({ x, z, ox, oz, next, fall: top - low });
    };
    for (let side = 0; side < 4; side++) {
      // Facing +Z, -X, -Z, +X; each side runs from its right end to its left, seen from outside.
      const a = (side * Math.PI) / 2;
      const [ox, oz] = [Math.round(-Math.sin(a)), Math.round(Math.cos(a))];
      const [rx, rz] = [-oz, ox];
      const [length, out] = side % 2 ? [b.d, b.w / 2 - 0.02] : [b.w, b.d / 2 - 0.02];
      const half = length / 2 - 0.02;
      const cuts = new Set<number>();
      for (let t = -length / 2; t <= length / 2 + 1e-6; t += SECTION) cuts.add(Math.max(-half, Math.min(half, t)));
      const gaps = side === 0 ? ramps.map((r) => [b.x - r.x - r.w / 2 - 0.02, b.x - r.x + r.w / 2 + 0.02] as const) : [];
      for (const g of gaps) for (const t of g) if (Math.abs(t) < half) cuts.add(t);
      const at = [...cuts].sort((p, q) => p - q);
      for (let i = 0; i < at.length; i++) {
        const [x, z] = [b.x + ox * out + rx * at[i], b.z + oz * out + rz * at[i]];
        if (i === at.length - 1) {
          // The corner: open when both sides and the tile across it are.
          const [nx, nz] = [rx, rz];
          const free = !built(x + ox * 0.5 - rx * 0.2, z + oz * 0.5 - rz * 0.2) && !built(x + nx * 0.5 - ox * 0.2, z + nz * 0.5 - oz * 0.2) && !built(x + ox * 0.5 + nx * 0.5, z + oz * 0.5 + nz * 0.5);
          for (let k = 0; k < CORNER_STEPS; k++) {
            const t = (k / CORNER_STEPS) * (Math.PI / 2);
            add(x, z, ox * Math.cos(t) + nx * Math.sin(t), oz * Math.cos(t) + nz * Math.sin(t), free ? 'works' : 'none');
          }
          continue;
        }
        const mid = (at[i] + at[i + 1]) / 2;
        const blocked = built(b.x + ox * (out + 0.5) + rx * mid, b.z + oz * (out + 0.5) + rz * mid) || gaps.some(([p, q]) => mid > p && mid < q);
        add(x, z, ox, oz, blocked ? 'none' : 'works');
      }
    }
    return ring;
  }

  /** A flight along the first side that has room for it, from the deck down to the soil. */
  private stairs(b: Yard, ring: Station[], top: number, h: Heap): void {
    const n = ring.length;
    let best: { from: number; steps: number; to: number } | null = null;
    for (let i = 0; i < n && !best; i++) {
      const a = ring[i];
      if (a.fall < FALL.terrace * 0.8) continue;
      let length = 0;
      let fall = a.fall;
      for (let k = i; k - i < n; k++) {
        const [p, q] = [ring[k % n], ring[(k + 1) % n]];
        if (p.next !== 'works' || q.ox !== a.ox || q.oz !== a.oz) break;
        length += Math.hypot(q.x - p.x, q.z - p.z);
        fall = Math.max(fall, q.fall);
        const steps = Math.ceil(fall / STAIR.rise);
        // A quarter of a tile to spare for the landing.
        if (length < steps * STAIR.run + SECTION * 0.6) continue;
        best = { from: i, to: k, steps };
        break;
      }
    }
    if (!best) return;
    const a = ring[best.from];
    const end = ring[(best.to + 1) % n];
    const length = Math.hypot(end.x - a.x, end.z - a.z);
    const [rx, rz] = [(end.x - a.x) / length, (end.z - a.z) / length];
    for (let k = best.from; k <= best.to; k++) ring[k % n].next = 'stairs';
    const landing = length - best.steps * STAIR.run;
    const point = (t: number, r: number, y: number): P3 => [a.x + rx * t + a.ox * r, y, a.z + rz * t + a.oz * r];
    for (let i = 0; i <= best.steps; i++) {
      const [t0, t1] = i === 0 ? [0, landing] : [landing + (i - 1) * STAIR.run, landing + i * STAIR.run];
      const y = top - i * STAIR.rise;
      const foot = Math.min(this.soil(...this.flat(point(t0, STAIR.width, 0))), this.soil(...this.flat(point(t1, STAIR.width, 0)))) - BURIED;
      if (y < foot) break;
      h.quad(point(t1, STAIR.width, y), point(t0, STAIR.width, y), point(t0, 0, y), point(t1, 0, y), STEP, LAYER.concrete, KIND.plain, 1, 0.75);
      h.quad(point(t1, STAIR.width, foot), point(t0, STAIR.width, foot), point(t0, STAIR.width, y), point(t1, STAIR.width, y), STONE, LAYER.concrete, KIND.stone, 0.6, 1);
      h.quad(point(t1, 0, y - STAIR.rise), point(t1, STAIR.width, y - STAIR.rise), point(t1, STAIR.width, y), point(t1, 0, y), STEP, LAYER.concrete, KIND.plain, 0.55, 0.85);
      if (i === 0) h.quad(point(0, STAIR.width, foot), point(0, 0, foot), point(0, 0, y), point(0, STAIR.width, y), STONE, LAYER.concrete, KIND.stone, 0.6, 1);
    }
    // Hand rail on the open side.
    const bar = (p: P3, q: P3) => {
      const w = 0.007;
      const [ux, uz] = [a.ox * w, a.oz * w];
      const low = (v: P3, s: number, y: number): P3 => [v[0] + ux * s, v[1] + y, v[2] + uz * s];
      const upright = Math.abs(p[1] - q[1]) > 0.1 && Math.hypot(p[0] - q[0], p[2] - q[2]) < 0.001;
      const side = (v: P3, s: number, t: number): P3 => (upright ? [v[0] + ux * s + rx * w * t, v[1], v[2] + uz * s + rz * w * t] : low(v, s, w * t));
      for (const [s0, t0, s1, t1] of [[1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1], [-1, -1, 1, -1]]) {
        h.quad(side(p, s0, t0), side(q, s0, t0), side(q, s1, t1), side(p, s1, t1), RAIL, LAYER.paint, KIND.plain);
        h.quad(side(q, s0, t0), side(p, s0, t0), side(p, s1, t1), side(q, s1, t1), RAIL, LAYER.paint, KIND.plain);
      }
    };
    const r = STAIR.width - 0.012;
    const drop = best.steps * STAIR.rise;
    const posts = Math.max(2, Math.round((length - landing) / 0.2));
    bar(point(0.01, r, top + 0.13), point(landing, r, top + 0.13));
    bar(point(landing, r, top + 0.13), point(length, r, top + 0.13 - drop));
    bar(point(0.01, r, top), point(0.01, r, top + 0.13));
    for (let i = 0; i <= posts; i++) {
      const k = i / posts;
      const t = Math.min(length - 0.01, landing + (length - landing) * k);
      bar(point(t, r, top - drop * k - STAIR.rise), point(t, r, top + 0.13 - drop * k));
    }
  }

  private flat([x, , z]: P3): [number, number] {
    return [x, z];
  }

  /** Dry stone walls one below the other, each with a coping and a ledge of soil. */
  private terraces(ring: readonly Station[], top: number, h: Heap): void {
    const n = ring.length;
    const at = (p: Station, r: number, y: number): P3 => [p.x + p.ox * r, y, p.z + p.oz * r];
    const lowest = (p: Station) => top - p.fall - BURIED;
    for (let i = 0; i < n; i++) {
      const p = ring[i];
      const q = ring[(i + 1) % n];
      if (p.next === 'none') continue;
      const foot = Math.min(lowest(p), lowest(q));
      const fall = Math.max(p.fall, q.fall);
      // Facing of the yard's own footing, under its kerb.
      if (fall > FALL.least) h.quad(at(q, 0.014, foot), at(p, 0.014, foot), at(p, 0.008, top - 0.04), at(q, 0.008, top - 0.04), STONE, LAYER.concrete, KIND.stone, 0.62, 1);
      if (p.next === 'stairs') continue;
      let inner: { drop: number; out: number } = { drop: 0.04, out: 0.01 };
      for (const tier of TIERS) {
        if (fall < tier.drop + 0.05) break;
        const y = top - tier.drop;
        const lip = tier.out - 0.035;
        h.quad(at(q, tier.out + 0.02, foot), at(p, tier.out + 0.02, foot), at(p, tier.out, y), at(q, tier.out, y), STONE, LAYER.concrete, KIND.stone, 0.62, 1);
        h.quad(at(q, tier.out, y), at(p, tier.out, y), at(p, lip, y + 0.004), at(q, lip, y + 0.004), COPING, LAYER.concrete, KIND.stone);
        h.quad(at(q, lip, y - 0.004), at(p, lip, y - 0.004), at(p, inner.out, y + 0.05), at(q, inner.out, y + 0.05), SOIL, LAYER.gravel, KIND.soil, 0.95, 0.6);
        inner = tier;
      }
      // Ends that would show the hollow behind them.
      for (const [s, beyond] of [[p, ring[(i + n - 1) % n]], [q, q]]) {
        if (beyond.next === 'works') continue;
        let from = 0;
        for (const tier of TIERS) {
          if (s.fall < tier.drop + 0.05) break;
          const y = top - tier.drop;
          const face = [at(s, tier.out + 0.02, foot), at(s, from, foot), at(s, from, y + 0.05), at(s, tier.out, y)] as const;
          h.quad(...face, STONE, LAYER.concrete, KIND.stone, 0.65, 1);
          h.quad(face[1], face[0], face[3], face[2], STONE, LAYER.concrete, KIND.stone, 0.65, 1);
          from = tier.out;
        }
      }
    }
  }

  /** How far out the last wall stands at a station. */
  private wallOf(p: Station, terraced: boolean): number {
    let out = 0.008;
    if (terraced) for (const t of TIERS) if (p.fall >= t.drop + 0.05) out = t.out + 0.01;
    return out;
  }

  /** Earth heaped against the foot of the yard, running out into the ground. */
  private banks(ring: readonly Station[], top: number, terraced: boolean, h: Heap): void {
    const ROWS = 4;
    const n = ring.length;
    const row = (p: Station, wall: number, k: number): P3 => {
      const t = k / ROWS;
      const room = REACH - wall;
      const reach = Math.min(room, terraced ? 0.16 : 0.14 + p.fall * 1.1);
      const r = wall + reach * t;
      const [x, z] = [p.x + p.ox * r, p.z + p.oz * r];
      const soil = this.soil(x, z);
      if (k === ROWS) return [x, soil - 0.03, z];
      const head = terraced ? Math.min(top - 0.045, this.soil(p.x + p.ox * wall, p.z + p.oz * wall) + 0.075) : top - 0.035;
      const uneven = k ? (hash(x * 3.1, z * 2.7) - 0.5) * 0.035 : 0;
      return [x, Math.max(soil - 0.02, head + (soil - head) * smooth(-0.15, 1.05, t) + uneven), z];
    };
    for (let i = 0; i < n; i++) {
      const p = ring[i];
      const q = ring[(i + 1) % n];
      if (p.next !== 'works' || Math.max(p.fall, q.fall) < FALL.least) continue;
      const wall = Math.max(this.wallOf(p, terraced), this.wallOf(q, terraced));
      for (let k = 0; k < ROWS; k++) h.quad(row(q, wall, k + 1), row(p, wall, k + 1), row(p, wall, k), row(q, wall, k), SOIL, LAYER.gravel, KIND.soil, 1, k ? 1 : 0.72);
    }
  }

  /** Shrubs in clumps on the ledges and at the foot of the banks. */
  private plant(ring: readonly Station[], top: number, terraced: boolean, h: Heap): void {
    const n = ring.length;
    for (let i = 0; i < n; i++) {
      const p = ring[i];
      const q = ring[(i + 1) % n];
      if (p.next !== 'works' || p.fall < 0.12) continue;
      const places: { r: number; y: number | null }[] = [];
      if (terraced) {
        let inner = 0.01;
        for (const t of TIERS) {
          if (p.fall < t.drop + 0.09) break;
          places.push({ r: (inner + t.out - 0.02) / 2, y: top - t.drop + 0.015 });
          inner = t.out;
        }
      } else places.push({ r: 0.1 + p.fall * 0.45, y: null });
      for (let k = 0; k < places.length; k++) {
        const luck = hash(p.x * 1.3 + k * 5.1, p.z * 1.7);
        // Clumps with bare stretches between them.
        if (luck + 0.35 * Math.sin((p.x + p.z) * 2.1 + k * 2) < 0.5) continue;
        for (let m = 0; m < 3; m++) {
          const f = (m + 0.2 + 0.5 * hash(luck * 91, m)) / 3;
          const { r, y } = places[k];
          const [ox, oz] = [p.ox + (q.ox - p.ox) * f, p.oz + (q.oz - p.oz) * f];
          const [x, z] = [p.x + (q.x - p.x) * f + ox * r, p.z + (q.z - p.z) * f + oz * r];
          const size = 0.026 + 0.034 * hash(x * 17, z * 13) ** 2;
          this.shrub(h, x, y ?? this.soil(x, z) + (top - this.soil(x, z)) * 0.3, z, size, luck);
        }
      }
    }
  }

  private shrub(h: Heap, x: number, y: number, z: number, size: number, luck: number): void {
    const SIDES = 6;
    const ring = (k: number, r: number, up: number): P3 => {
      const a = (k / SIDES) * Math.PI * 2 + luck * 9;
      const w = size * r * (0.8 + 0.45 * hash(k % SIDES, luck * 50 + up));
      return [x + Math.cos(a) * w, y + size * up, z + Math.sin(a) * w];
    };
    const tint: Tint = [0.85 + 0.4 * luck, 0.9 + 0.25 * luck, 0.9];
    const crown: P3 = [x, y + size * 1.35, z];
    for (let k = 0; k < SIDES; k++) {
      h.quad(ring(k + 1, 0.8, -0.2), ring(k, 0.8, -0.2), ring(k, 1.05, 0.6), ring(k + 1, 1.05, 0.6), tint, LAYER.flat, KIND.leaf, 0.45, 0.9);
      h.tri(ring(k + 1, 1.05, 0.6), ring(k, 1.05, 0.6), crown, tint, LAYER.flat, KIND.leaf, 0.9, 0.9, 1.2);
    }
  }

  // -------------------------------------------------------------------------
  // All yards together
  // -------------------------------------------------------------------------

  private fill(mesh: Mesh<BufferGeometry, MeshStandardMaterial>, corners: number, write: (at: Float32Array, normal: Int8Array, tint: Float32Array, kind: Float32Array) => void): void {
    mesh.geometry.dispose();
    const g = (mesh.geometry = new BufferGeometry());
    mesh.visible = corners > 0;
    const [at, normal, tint, kind] = [new Float32Array(corners * 3), new Int8Array(corners * 4), new Float32Array(corners * 3), new Float32Array(corners * 4)];
    write(at, normal, tint, kind);
    if (!corners) return;
    g.setAttribute('position', new BufferAttribute(at, 3));
    g.setAttribute('normal', new BufferAttribute(normal, 4, true));
    g.setAttribute('aTint', new BufferAttribute(tint, 3));
    g.setAttribute('aKind', new BufferAttribute(kind, 4));
    g.computeBoundingSphere();
  }

  private pour(cell: number): void {
    const sites = [...this.sites.values()].filter((s) => this.cellOf(s.yard) === cell);
    let mesh = this.works.get(cell);
    if (!mesh) this.works.set(cell, (mesh = this.mesh(this.built)));
    let corners = 0;
    for (const s of sites) corners += s.heap.at.length / 3;
    this.fill(mesh, corners, (at, normal, tint, kind) => {
      let o = 0;
      for (const { heap, dim } of sites) {
        const n = heap.at.length / 3;
        at.set(heap.at, o * 3);
        tint.set(heap.tint, o * 3);
        for (let i = 0; i < n; i++) {
          for (let c = 0; c < 3; c++) normal[(o + i) * 4 + c] = Math.round(heap.normal[i * 3 + c] * 127);
          for (let c = 0; c < 3; c++) kind[(o + i) * 4 + c] = heap.kind[i * 3 + c];
          kind[(o + i) * 4 + 3] = dim;
        }
        o += n;
      }
    });
  }

  /** Bare ground in one square: most between buildings that stand close together, less on the open side of one. */
  private wear(cell: number): void {
    const { width, height, terrain } = this.ctx;
    const { worn, dark, under, order } = WORN_NODES;
    const n = WORN_CELL * WORN.steps;
    const row = n + 1;
    const [fromI, fromJ] = [(cell % 1000) * n, Math.floor(cell / 1000) * n];
    worn.fill(0);
    dark.fill(1);
    under.fill(0);
    order.fill(-1);
    let count = 0;
    for (const { yard: b, dim } of this.sites.values()) {
      const [halfW, halfD] = [b.w / 2, b.d / 2];
      const i0 = Math.max(0, fromI, Math.ceil((b.x - halfW - WORN.reach) * WORN.steps));
      const i1 = Math.min(width * WORN.steps, fromI + n, Math.floor((b.x + halfW + WORN.reach) * WORN.steps));
      const j0 = Math.max(0, fromJ, Math.ceil((b.z - halfD - WORN.reach) * WORN.steps));
      const j1 = Math.min(height * WORN.steps, fromJ + n, Math.floor((b.z + halfD + WORN.reach) * WORN.steps));
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const off = Math.hypot(Math.max(0, Math.abs(i / WORN.steps - b.x) - halfW), Math.max(0, Math.abs(j / WORN.steps - b.z) - halfD));
          const share = 0.8 * (1 - smooth(0.1, WORN.reach, off));
          if (share <= 0) continue;
          const k = (j - fromJ) * row + i - fromI;
          if (order[k] < 0) order[k] = count++;
          worn[k] = Math.min(1, worn[k] + share);
          dark[k] = Math.min(dark[k], dim);
          if (off <= 0) under[k] = 1;
        }
    }
    let mesh = this.worn.get(cell);
    if (!mesh) {
      if (!count) return;
      this.worn.set(cell, (mesh = this.mesh(this.bare)));
    }
    const triangles: number[] = [];
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const k = j * row + i;
        const [a, b, c, d] = [order[k], order[k + 1], order[k + row], order[k + row + 1]];
        // Nothing shows under a yard.
        if (a < 0 || b < 0 || c < 0 || d < 0 || (under[k] && under[k + 1] && under[k + row] && under[k + row + 1])) continue;
        triangles.push(a, c, b, b, c, d);
      }
    this.fill(mesh, triangles.length ? count : 0, (place, normal, _tint, kind) => {
      if (!triangles.length) return;
      for (let k = 0; k < order.length; k++) {
        const o = order[k];
        if (o < 0) continue;
        const [x, z] = [(fromI + (k % row)) / WORN.steps, (fromJ + Math.floor(k / row)) / WORN.steps];
        place[o * 3] = x;
        place[o * 3 + 1] = terrain.heightAt(x, z) + 0.006;
        place[o * 3 + 2] = z;
        const [dx, dz] = [terrain.heightAt(x - FEEL, z) - terrain.heightAt(x + FEEL, z), terrain.heightAt(x, z - FEEL) - terrain.heightAt(x, z + FEEL)];
        const l = Math.hypot(dx, 2 * FEEL, dz);
        normal[o * 4] = (dx / l) * 127;
        normal[o * 4 + 1] = ((2 * FEEL) / l) * 127;
        normal[o * 4 + 2] = (dz / l) * 127;
        kind[o * 4] = worn[k];
        kind[o * 4 + 2] = 1;
        kind[o * 4 + 3] = dark[k];
      }
    });
    mesh.geometry.setIndex(triangles);
  }

  dispose(): void {
    for (const m of [...this.works.values(), ...this.worn.values()]) m.geometry.dispose();
    this.built.dispose();
    this.bare.dispose();
    this.sites.clear();
  }
}
