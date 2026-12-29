/**
 * Smoke, steam and flames of structures: camera-facing puffs in one draw call. Every puff's place follows
 * from the clock and its number, so nothing is simulated or allocated per frame.
 */

import {
  Color,
  CustomBlending,
  DataTexture,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  RedFormat,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  Vector3,
  type Camera,
} from 'three';
import type { Environment, Quality } from '../contract';
import { Sight } from './sight';

const CAPACITY: Readonly<Record<Quality, number>> = { low: 500, medium: 1200, high: 2400 };
const PUFFS: Readonly<Record<Quality, number>> = { low: 7, medium: 11, high: 16 };
const NOISE_SIZE = 128;
/** Columns that may stand at full strength together; the more there are beyond this, the thinner each one is. */
export const MOST_COLUMNS = 10;
/** How strong each of `n` columns may be. */
export const crowded = (n: number): number => Math.min(1, MOST_COLUMNS / Math.max(1, n));

/** Four soft cauliflower sprites side by side, density in red. */
function puffTexture(): DataTexture {
  const n = NOISE_SIZE;
  const data = new Uint8Array(n * 4 * n);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let s = 0; s < 4; s++) {
    const blobs = Array.from({ length: 26 }, () => {
      const [a, d] = [random() * Math.PI * 2, Math.sqrt(random()) * 0.52];
      return [Math.cos(a) * d, Math.sin(a) * d, 0.16 + random() * 0.22, 0.35 + random() * 0.4];
    });
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const [u, v] = [(x / (n - 1)) * 2 - 1, (y / (n - 1)) * 2 - 1];
        let clear = 1;
        for (const [bx, by, r, k] of blobs) {
          const q = 1 - ((u - bx) ** 2 + (v - by) ** 2) / (r * r);
          if (q > 0) clear *= 1 - k * q * q;
        }
        const edge = Math.max(0, 1 - Math.hypot(u, v));
        data[y * n * 4 + s * n + x] = Math.min(255, (1 - clear) * Math.min(1, edge * 3.5) * 255);
      }
    }
  }
  const t = new DataTexture(data, n * 4, n, RedFormat);
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Colours of smoke that is not grey, and their number in the shader. */
const DYES = {
  dust: { id: -1, rgb: ['1.0', '0.72', '0.43'] },
  green: { id: -2, rgb: ['0.2', '0.62', '0.17'] },
  storm: { id: -3, rgb: ['0.5', '0.56', '0.75'] },
  red: { id: -4, rgb: ['1.0', '0.24', '0.16'] },
} as const;
export type Dye = keyof typeof DYES;
export const dyed = (d: Dye | null): number => (d ? DYES[d].id : 0);

const BY_NIGHT = new Color(0.07, 0.08, 0.1);
const BY_DAY = new Color(1.25, 1.2, 1.14);
/** The light smoke of structures is seen by. */
export const smokeLight = ({ daylight, airTint }: Pick<Environment, 'daylight' | 'airTint'>, out: Color): Color => out.copy(BY_NIGHT).lerp(BY_DAY, daylight).multiply(airTint);

const VERTEX = /* glsl */ `
attribute vec4 iPlace; // centre, size
attribute vec4 iLook;  // opacity, shade, heat (below 0: a dye), spin + sprite
varying vec2 vPuffUv;
varying vec2 vSide;
varying vec3 vLook;
#include <fog_pars_vertex>
void main() {
  float sprite = floor(iLook.w);
  float a = fract(iLook.w) * 6.2831853;
  vec2 c = position.xy * 2.0;
  vSide = c;
  vec2 r = vec2(cos(a) * c.x - sin(a) * c.y, sin(a) * c.x + cos(a) * c.y);
  vPuffUv = vec2((clamp(c.x * 0.5 + 0.5, 0.01, 0.99) + sprite) * 0.25, c.y * 0.5 + 0.5);
  vLook = iLook.xyz;
  vec4 mvPosition = modelViewMatrix * vec4(iPlace.xyz, 1.0);
  // Right in front of the eye it thins out rather than filling the screen.
  float away = length(mvPosition.xyz);
  vLook.x *= iLook.z > 0.0 ? smoothstep(iPlace.w * 0.8, iPlace.w * 3.0 + 0.5, away) : smoothstep(iPlace.w * 0.25, iPlace.w * 1.1 + 0.3, away);
  // Fire and dust hang on walls: they are drawn a little before them, so that no wall cuts a puff in half.
  if (iLook.z > 0.0 || (iLook.z < -0.5 && iLook.z > -1.5)) mvPosition.xyz *= 1.0 - min(iPlace.w * (iLook.z > 0.0 ? 0.2 : 0.6) / max(0.01, away), 0.3);
  mvPosition.xy += r * iPlace.w * (iLook.z > 0.0 ? vec2(0.75, 1.1) : vec2(1.0));
  vSide = r;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uPuff;
uniform vec3 uSunSide;
uniform vec3 uLight;
varying vec2 vPuffUv;
varying vec2 vSide;
varying vec3 vLook;
#include <common>
#include <fog_pars_fragment>
void main() {
  float d = texture2D(uPuff, vPuffUv).r;
  if (vLook.z > 0.0) {
    // A tongue, wide at the foot and pointed: white-hot core to deep red rim, added to what is behind it.
    float up = vSide.y * 0.5 + 0.5;
    float tongue = 1.0 - smoothstep(0.1, 1.0, abs(vSide.x + 0.3 * (d - 0.5)) / max(0.05, 1.0 - 0.75 * up * up));
    float t = clamp(d * d * 1.7 * tongue * vLook.x, 0.0, 1.0);
    vec3 fire = mix(vec3(1.0, 0.13, 0.01), vec3(1.0, 0.5, 0.09), smoothstep(0.3, 0.95, t)) * t * 1.5 * vLook.z;
    gl_FragColor = vec4(fire, t * 0.45);
  } else {
    float a = d * vLook.x;
    if (a < 0.004) discard;
    float lit = 0.62 + 0.38 * clamp(dot(vSide, uSunSide.xy) * 0.7 + 0.25 + (1.0 - d) * 0.3, 0.0, 1.0);
    vec3 dye = vLook.z > -0.5 ? vec3(1.0) : ${Object.entries(DYES).map(([, d]) => `vLook.z > ${(d.id - 0.5).toFixed(1)} ? vec3(${d.rgb.join(', ')}) : `).join('')}vec3(1.0);
    vec3 col = vec3(vLook.y) * dye * lit * uLight;
    gl_FragColor = vec4(col * a, a);
  }
  #ifdef USE_FOG
    #ifdef FOG_EXP2
      float f = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
    #else
      float f = smoothstep(fogNear, fogFar, vFogDepth);
    #endif
    gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor * gl_FragColor.a, f);
  #endif
}
`;

const fract = (x: number) => x - Math.floor(x);

export class Smoke {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly place: InstancedBufferAttribute;
  private readonly look: InstancedBufferAttribute;
  private readonly capacity: number;
  /** Puffs in a column; a measure of how much smoke this quality can afford. */
  readonly puffs: number;
  private readonly texture = puffTexture();
  private readonly sun = new Vector3();
  /** Where units are, for smoke to stand aside. */
  readonly sight = new Sight();
  private n = 0;
  private columns = 0;
  private share = 1;

  constructor(quality: Quality) {
    this.capacity = CAPACITY[quality];
    this.puffs = PUFFS[quality];
    const quad = new PlaneGeometry(1, 1);
    const g = new InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.attributes.position);
    this.place = new InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4).setUsage(DynamicDrawUsage);
    this.look = new InstancedBufferAttribute(new Float32Array(this.capacity * 4), 4).setUsage(DynamicDrawUsage);
    g.setAttribute('iPlace', this.place);
    g.setAttribute('iLook', this.look);
    const material = new ShaderMaterial({
      uniforms: UniformsUtils.merge([UniformsLib.fog, { uSunSide: { value: new Vector3() }, uLight: { value: new Color() }, uPuff: { value: null } }]),
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      transparent: true,
      depthWrite: false,
      fog: true,
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
    });
    material.uniforms.uPuff.value = this.texture;
    this.mesh = new Mesh(g, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  begin(eye: Readonly<Vector3>): void {
    this.n = 0;
    this.share = crowded(this.columns);
    this.columns = 0;
    this.sight.begin(eye);
  }

  /** One puff. `heat` above 0 makes it a flame; a dye goes there too (`dyed`). `turn`: sprite 0..3 plus a turn 0..1. */
  puff(x: number, y: number, z: number, size: number, alpha: number, shade: number, heat: number, turn: number): void {
    if (this.n === this.capacity) return;
    const i = this.n++ * 4;
    const p = this.place.array;
    const l = this.look.array;
    p[i] = x;
    p[i + 1] = y;
    p[i + 2] = z;
    p[i + 3] = size;
    l[i] = alpha;
    l[i + 1] = shade;
    l[i + 2] = heat;
    l[i + 3] = turn;
  }

  /**
   * A column rising from (x, y, z). `time` is its own clock in seconds, `strength` 0..1 its density,
   * `shade` the smoke's grey, `rise` its speed, `life` the seconds a puff lasts and `grow` how much wider it gets.
   */
  column(x: number, y: number, z: number, size: number, time: number, strength: number, shade: number, rise: number, life: number, windX: number, windZ: number, seed: number, grow = 3.1): void {
    const n = this.puffs;
    this.columns++;
    const lean = life * 0.55;
    strength *= this.share * this.sight.through(x, y, z, x + windX * lean, y + rise * life * 0.7, z + windZ * lean, size * (0.5 + grow * 0.35));
    for (let k = 0; k < n; k++) {
      const phase = time / life + k / n + seed;
      const age = fract(phase);
      const id = Math.floor(phase) * 7.31 + k * 3.17 + seed * 57;
      const [a, b] = [fract(Math.sin(id * 12.9898) * 43758.5453), fract(Math.sin(id * 78.233) * 12543.123)];
      const t = age * life;
      // The plume leans further into the wind as it slows.
      const drift = t * (0.25 + 0.75 * age);
      const spread = size * (0.25 + age * 0.9);
      const alpha = strength * Math.min(1, age * 9) * (1 - age) ** 1.4;
      this.puff(
        x + windX * drift + (a - 0.5) * spread,
        y + rise * t * (1 - 0.3 * age) + size * 0.2,
        z + windZ * drift + (b - 0.5) * spread,
        size * (0.75 + age * grow),
        alpha,
        shade * (1 + age * 0.35),
        0,
        Math.floor(a * 4) + fract(b + age * (a > 0.5 ? 0.12 : -0.12)) * 0.999,
      );
    }
  }

  /** A cloud thrown out over the ground from (x, y, z), `t` seconds ago; gone after `life`. */
  billow(x: number, y: number, z: number, t: number, reach: number, life: number, windX: number, windZ: number, seed: number, dye: Dye | null = null): void {
    const n = this.puffs * 1.5;
    const gone = Math.max(0, 1 - t / life);
    if (!gone || t <= 0) return;
    for (let k = 0; k < n; k++) {
      const [a, b] = [fract(Math.sin((k * 2 + seed) * 12.9898) * 43758.5453), fract(Math.sin((k * 2 + seed) * 78.233) * 12543.123)];
      const turn = (k / n) * Math.PI * 2 * 5 + a;
      const size = 0.4 + Math.min(1.1, t * 0.5);
      const out = reach * (0.25 + 0.75 * b) * (1 - Math.exp(-t * (1.1 + a)));
      this.puff(x + Math.cos(turn) * out + windX * t * 0.5, y + 0.06 + (0.12 + 0.3 * a) * t * 0.7 + size * 0.36, z + Math.sin(turn) * out + windZ * t * 0.5, size, 0.6 * Math.min(1, t * 6) * gone ** 2.4, 0.5 + 0.35 * b, dyed(dye), Math.floor(a * 4) + b * 0.999);
    }
  }

  /** The one column over a damaged building: thin and quick to rise, it marks the place and hides nothing. `r` = radius of the hole. */
  mark(x: number, y: number, z: number, r: number, hurt: number, time: number, windX: number, windZ: number, seed: number): void {
    this.column(x, y, z, 0.1 + r * 0.45, time, 0.45 + hurt * 0.35, 0.1, 0.95, 3.4, windX * 0.7, windZ * 0.7, seed, 2.2);
  }

  /** Dust and grit running down a wall from a hole at height `drop` over the ground, out along (ox, oz). */
  crumble(x: number, y: number, z: number, ox: number, oz: number, drop: number, size: number, time: number, strength: number, seed: number): void {
    const n = 7;
    for (let k = 0; k < n; k++) {
      const phase = time / 1.1 + k / n + seed;
      const age = fract(phase);
      const id = Math.floor(phase) * 5.3 + k * 4.7 + seed * 43;
      const [a, b] = [fract(Math.sin(id * 12.9898) * 43758.5453), fract(Math.sin(id * 78.233) * 12543.123)];
      const out = size * (0.15 + age * age * 1.5);
      const aside = (a - 0.5) * size * (1 + age);
      this.puff(x + ox * out - oz * aside, y - drop * Math.min(1, age * age * 1.6) + size * age * 0.5, z + oz * out + ox * aside, size * (0.35 + age * 1.1), strength * Math.min(1, age * 7) * (1 - age), 0.62 + b * 0.2, dyed('dust'), Math.floor(a * 4) + b * 0.999);
    }
  }

  /** Licking flames around a point. */
  flames(x: number, y: number, z: number, size: number, time: number, strength: number, seed: number): void {
    const n = 11;
    for (let k = 0; k < n; k++) {
      const phase = time * (1.3 + (k % 3) * 0.22) + k / n + seed;
      const age = fract(phase);
      const id = Math.floor(phase) * 3.7 + k * 9.1 + seed * 31;
      const [a, b] = [fract(Math.sin(id * 12.9898) * 43758.5453), fract(Math.sin(id * 78.233) * 12543.123)];
      this.puff(
        x + (a - 0.5) * size * 1.5 * (1 - age * 0.5),
        y + size * (0.15 + age * (0.8 + b)),
        z + (b - 0.5) * size * 1.5 * (1 - age * 0.5),
        size * (0.95 - age * 0.55) * (0.6 + 0.8 * fract(a * 7.7)),
        strength * Math.sin(Math.PI * Math.sqrt(age)),
        1,
        1,
        Math.floor(a * 4) + fract(b * 0.12 + 0.94) * 0.999,
      );
    }
  }

  /** Puffs drawn this frame. */
  get count(): number {
    return this.n;
  }

  end(env: Environment, camera: Camera): void {
    const g = this.mesh.geometry;
    g.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    for (const a of [this.place, this.look]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * 4);
      a.needsUpdate = true;
    }
    const u = this.mesh.material.uniforms;
    (u.uSunSide.value as Vector3).copy(this.sun.copy(env.sunDirection).transformDirection(camera.matrixWorldInverse));
    smokeLight(env, u.uLight.value as Color);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.texture.dispose();
  }
}
