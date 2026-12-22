/**
 * GPU particles: one instanced draw. A particle is written once when it is born; the vertex shader works out
 * where it is from its age, so living particles cost no script time. The ring overwrites the oldest first.
 */

import {
  CustomBlending,
  DataTexture,
  DoubleSide,
  DynamicDrawUsage,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  BufferAttribute,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  type IUniform,
} from 'three';
import { fractal } from './random';

const STRIDE = 24;
const PUFF_SIZE = 256;

/** Billowing smoke, dust or fire. */
export const PUFF = 0;
/** A glowing streak along its flight. */
export const SPARK = 1;
/** A soft ball of light. */
export const GLOW = 2;
/** Foam, or a leaf, lying flat. */
export const FLAT = 3;

/** The next particle to be written; fill it in and call `emit`. */
export interface Seed {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Seconds. */
  delay: number;
  life: number;
  size: number;
  /** Size at the end of its life. */
  grow: number;
  drag: number;
  /** Upward acceleration; negative falls. */
  lift: number;
  r: number;
  g: number;
  b: number;
  alpha: number;
  kind: number;
  spin: number;
  /** Ground height below it: puffs fade into it instead of being cut off. */
  ground: number;
  /** 0 = smoke, 1 = white-hot; it cools with age. */
  heat: number;
  /** Streaks: seconds of flight they cover. Puffs: how fast the ground rises under them at birth. */
  stretch: number;
  /** How much the wind carries it, 0..1. */
  wind: number;
  /** Part of its life spent fading in. */
  fadeIn: number;
}

const VERTEX = /* glsl */ `
attribute vec4 aPlace; attribute vec4 aMove; attribute vec4 aShape; attribute vec4 aTint; attribute vec4 aLook; attribute vec4 aMore;
uniform float time;
uniform vec2 wind;
varying vec2 vUv; varying vec2 vTile; varying vec4 vTint; varying vec4 vState; varying float vAbove; varying float vDepth; varying vec2 vTurn;
void main() {
  float age = time - aPlace.w;
  float t = age / aMove.w;
  gl_Position = vec4( 0.0, 0.0, 9.0, 1.0 );
  if ( age < 0.0 || t >= 1.0 ) return;
  float k = max( aShape.z, 0.001 );
  float slow = exp( -k * age );
  float run = ( 1.0 - slow ) / k;
  vec3 p = aPlace.xyz + aMove.xyz * run;
  p.y += aShape.w * ( age - run ) / k;
  vec3 v = aMove.xyz * slow + vec3( 0.0, aShape.w * run, 0.0 );
  p.xz += wind * aMore.z * ( age - ( 1.0 - exp( -1.5 * age ) ) / 1.5 );
  float kind = aLook.x;
  float size = mix( aShape.x, aShape.y, kind == 1.0 ? t : 1.0 - ( 1.0 - t ) * ( 1.0 - t ) );
  if ( kind == 1.0 ) p.y = max( p.y, aLook.w + size );
  vec2 corner = position.xy;
  float angle = aLook.y + aLook.z * age;
  vec2 turn = vec2( cos( angle ), sin( angle ) );
  vec2 q = kind == 1.0 ? corner : vec2( corner.x * turn.x - corner.y * turn.y, corner.x * turn.y + corner.y * turn.x );
  vec3 right = vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] );
  vec3 up = vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] );
  vec3 toEye = cameraPosition - p;
  float away = length( toEye );
  // A flash is never larger than a seventh of the view, and one right at the eye does not blind.
  if ( kind == 2.0 ) size = min( size, away * 0.3 / projectionMatrix[ 1 ][ 1 ] );
  if ( kind == 1.0 ) {
    // Never thinner than about a pixel and a half, so distant streaks do not shimmer.
    size = max( size, away * 0.0011 );
    float fast = length( v );
    vec3 along = v / max( fast, 0.001 );
    vec3 side = normalize( cross( along, toEye ) + vec3( 0.0, 1e-5, 0.0 ) );
    p += along * corner.x * max( size, fast * aMore.y * 0.5 ) + side * corner.y * size;
  } else if ( kind == 3.0 ) p += vec3( q.x, 0.0, q.y ) * size;
  else {
    // Light stands off the ground it glows over, so the ground does not cut it in half.
    if ( kind == 2.0 ) p += toEye / away * min( size * 0.8, away * 0.5 );
    p += ( right * q.x + up * q.y ) * size;
  }
  vAbove = kind == 0.0 ? ( p.y - aLook.w - aMore.y * run ) / ( 0.12 + size * 0.45 ) : 1.0;
  vUv = corner;
  float seed = floor( fract( aLook.y * 1.7 ) * 4.0 );
  vTile = vec2( mod( seed, 2.0 ), floor( seed * 0.5 ) );
  vTurn = turn;
  float fade = smoothstep( 0.0, max( aMore.w, 0.0001 ), t ) * ( kind == 0.0 || kind == 3.0 ? 1.0 - smoothstep( 0.55, 1.0, t ) : ( 1.0 - t ) * ( 1.0 - t * 0.5 ) );
  // Smoke right in front of the eye thins out rather than filling the screen.
  if ( kind == 0.0 ) fade *= smoothstep( size * 0.25, size * 1.1 + 0.3, away );
  if ( kind == 2.0 ) fade *= smoothstep( 0.3, 1.5, away );
  if ( kind == 1.0 ) fade *= smoothstep( 0.25, 1.1, away );
  vTint = vec4( aTint.rgb, aTint.a * fade );
  vState = vec4( kind, t, aMore.x, size );
  vec4 mv = viewMatrix * vec4( p, 1.0 );
  vDepth = -mv.z;
  gl_Position = projectionMatrix * mv;
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D puffs;
uniform vec3 sunView; uniform vec3 sunLight; uniform vec3 skyLight;
uniform vec3 fogColor; uniform float fogDensity;
varying vec2 vUv; varying vec2 vTile; varying vec4 vTint; varying vec4 vState; varying float vAbove; varying float vDepth; varying vec2 vTurn;
vec3 glow( float h ) {
  // Black body from dull red through orange to yellow-white.
  return vec3( 9.0, 2.6, 0.32 ) * pow( h, 2.5 ) + vec3( 3.0, 7.0, 3.6 ) * pow( h, 5.0 );
}
void main() {
  float kind = vState.x, t = vState.y;
  float haze = 1.0 - exp( -fogDensity * fogDensity * vDepth * vDepth );
  if ( kind == 1.0 ) {
    float across = 1.0 - vUv.y * vUv.y;
    float along = smoothstep( -1.0, 0.7, vUv.x ) * smoothstep( 1.0, 0.8, vUv.x );
    gl_FragColor = vec4( vTint.rgb * vTint.a * across * across * along * ( 1.0 - haze ), 0.0 );
    return;
  }
  float r2 = dot( vUv, vUv );
  if ( r2 > 1.0 ) discard;
  if ( kind == 2.0 ) {
    float g = 1.0 - r2;
    gl_FragColor = vec4( vTint.rgb * vTint.a * ( g * g * g * 0.35 + pow( g, 14.0 ) ) * ( 1.0 - haze ), 0.0 );
    return;
  }
  vec4 s = texture2D( puffs, ( vUv * 0.49 + 0.5 + vTile ) * 0.5 );
  float worn = t * t * 0.62;
  float body = smoothstep( worn, worn + 0.42, s.r );
  // Foam is a lace of bubbles that opens up as it spreads; leaves (tiny) stay whole.
  if ( kind == 3.0 && vState.w > 0.06 ) body = smoothstep( 0.42 + 0.2 * t, 0.62 + 0.16 * t, s.a ) * ( 1.0 - r2 ) * ( 1.0 - r2 * 0.4 );
  float alpha = vTint.a * body * smoothstep( 0.0, 1.0, vAbove );
  if ( alpha < 0.004 ) discard;
  vec2 n = ( s.gb * 2.0 - 1.0 );
  n = vec2( n.x * vTurn.x - n.y * vTurn.y, n.x * vTurn.y + n.y * vTurn.x );
  float lit = kind == 3.0 ? 0.8 : clamp( dot( vec3( n, 0.45 ), sunView ) * 0.65 + 0.45, 0.0, 1.0 );
  vec3 color = vTint.rgb * ( skyLight * ( 0.75 + 0.25 * s.r ) + sunLight * lit * mix( 1.0, 0.72, s.r * body ) );
  color = mix( color, fogColor, haze );
  if ( vState.z > 0.0 ) {
    float h = vState.z * pow( 1.0 - t, 1.15 ) * ( 0.45 + 0.75 * s.a ) * ( 0.55 + 0.45 * s.r );
    h = max( 0.0, h * 1.14 - 0.14 );
    color = color * ( 1.0 - min( 1.0, h * 1.6 ) ) + glow( min( h, 1.15 ) ) * ( 1.0 - haze );
  }
  gl_FragColor = vec4( color * alpha, alpha );
}`;

/** Four smoke puffs: R density, GB surface normal, A finer density for flames. */
function puffTexture(): DataTexture {
  const n = PUFF_SIZE;
  const size = n * 2;
  const data = new Uint8Array(size * size * 4);
  const height = new Float32Array(n * n);
  for (let tile = 0; tile < 4; tile++) {
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const u = (x / n) * 2 - 1;
        const v = (y / n) * 2 - 1;
        const billow = 1 - Math.abs(fractal(u * 1.9 + tile * 17.3, v * 1.9 + 5, 5) * 2 - 1);
        const soft = fractal(u * 1.3 + tile * 31.1, v * 1.3 + 40, 3);
        const r = Math.hypot(u, v);
        height[y * n + x] = Math.max(0, Math.min(1, (1.02 - r) * 1.25 + (billow - 0.72) * 0.95 + (soft - 0.5) * 0.7)) * Math.min(1, Math.max(0, (0.98 - r) * 6));
      }
    }
    const ox = (tile % 2) * n;
    const oy = (tile >> 1) * n;
    const at = (x: number, y: number) => height[Math.max(0, Math.min(n - 1, y)) * n + Math.max(0, Math.min(n - 1, x))];
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const i = ((oy + y) * size + ox + x) * 4;
        const slope = 7;
        const nx = Math.max(-1, Math.min(1, (at(x - 3, y) - at(x + 3, y)) * slope * 0.5 + ((x / n) * 2 - 1) * 0.55));
        const ny = Math.max(-1, Math.min(1, (at(x, y - 3) - at(x, y + 3)) * slope * 0.5 + ((y / n) * 2 - 1) * 0.55));
        data[i] = at(x, y) * 255;
        data[i + 1] = (nx * 0.5 + 0.5) * 255;
        data[i + 2] = (ny * 0.5 + 0.5) * 255;
        data[i + 3] = fractal((x / n) * 7 + tile * 9, (y / n) * 7 + 90, 3) * 255;
      }
    }
  }
  const texture = new DataTexture(data, size, size);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** Light and air for everything the fx module shades itself; one set of values shared by its materials. */
export type AirUniforms = Record<'time' | 'wind' | 'sunView' | 'sunLight' | 'skyLight' | 'fogColor' | 'fogDensity', IUniform>;

export class Particles {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly next: Seed = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, delay: 0, life: 1, size: 1, grow: 1, drag: 0, lift: 0, r: 1, g: 1, b: 1, alpha: 1, kind: PUFF, spin: 0, ground: 0, heat: 0, stretch: 0, wind: 0, fadeIn: 0 };
  private readonly buffer: InstancedInterleavedBuffer;
  private readonly data: Float32Array;
  private readonly puffs = puffTexture();
  private readonly ranges = [
    { start: 0, count: 0 },
    { start: 0, count: 0 },
  ];
  private head = 0;
  /** Until when anything written so far lives; the ring is drawn from its start to the last slot in use. */
  private until = -1e6;
  private used = 0;
  private fresh = 0;
  private spin = 0.37;

  constructor(
    readonly capacity: number,
    air: AirUniforms,
  ) {
    this.data = new Float32Array(capacity * STRIDE);
    for (let i = 0; i < capacity; i++) this.data[i * STRIDE + 3] = -1e6;
    this.buffer = new InstancedInterleavedBuffer(this.data, STRIDE);
    this.buffer.setUsage(DynamicDrawUsage);
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    for (const [i, name] of ['aPlace', 'aMove', 'aShape', 'aTint', 'aLook', 'aMore'].entries()) geometry.setAttribute(name, new InterleavedBufferAttribute(this.buffer, 4, i * 4));
    geometry.instanceCount = 0;
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        name: 'FxParticles',
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: { ...air, puffs: { value: this.puffs } },
        transparent: true,
        side: DoubleSide,
        depthWrite: false,
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcAlphaFactor,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
  }

  /** Write `next` as born `next.delay` seconds after `now`. */
  emit(now: number): void {
    const s = this.next;
    const d = this.data;
    const i = this.head * STRIDE;
    this.spin = (this.spin * 7.13 + 1.618) % 6.2831;
    d[i] = s.x;
    d[i + 1] = s.y;
    d[i + 2] = s.z;
    d[i + 3] = now + s.delay;
    d[i + 4] = s.vx;
    d[i + 5] = s.vy;
    d[i + 6] = s.vz;
    d[i + 7] = s.life;
    d[i + 8] = s.size;
    d[i + 9] = s.grow;
    d[i + 10] = s.drag;
    d[i + 11] = s.lift;
    d[i + 12] = s.r;
    d[i + 13] = s.g;
    d[i + 14] = s.b;
    d[i + 15] = s.alpha;
    d[i + 16] = s.kind;
    d[i + 17] = this.spin;
    d[i + 18] = s.spin;
    d[i + 19] = s.ground;
    d[i + 20] = s.heat;
    d[i + 21] = s.stretch;
    d[i + 22] = s.wind;
    d[i + 23] = s.fadeIn;
    this.until = Math.max(this.until, d[i + 3] + s.life);
    this.used = Math.max(this.used, this.head + 1);
    this.head = (this.head + 1) % this.capacity;
    this.fresh = Math.min(this.capacity, this.fresh + 1);
  }

  /** Send this frame's births to the GPU: only the part of the ring that changed. */
  flush(now: number): void {
    if (now > this.until && this.fresh === 0) {
      // Everything has burnt out: start over at the front, so a quiet field draws nothing.
      this.head = this.used = 0;
    }
    this.mesh.geometry.instanceCount = this.used;
    this.mesh.visible = this.used > 0;
    if (this.fresh === 0) return;
    const start = this.head - this.fresh;
    const { updateRanges } = this.buffer;
    if (updateRanges.length > 6) {
      // Nothing was drawn for a while, so the ranges piled up: send it all once.
      updateRanges.length = 0;
      this.ranges[0].start = 0;
      this.ranges[0].count = this.capacity * STRIDE;
      updateRanges.push(this.ranges[0]);
    } else if (updateRanges.length > 0) this.buffer.addUpdateRange(Math.max(0, start) * STRIDE, (start < 0 ? this.capacity : this.fresh) * STRIDE);
    else {
      const [a, b] = this.ranges;
      a.start = Math.max(0, start) * STRIDE;
      a.count = (start < 0 ? this.head : this.fresh) * STRIDE;
      if (a.count > 0) updateRanges.push(a);
      if (start < 0) {
        b.start = (this.capacity + start) * STRIDE;
        b.count = -start * STRIDE;
        updateRanges.push(b);
      }
    }
    this.buffer.needsUpdate = true;
    this.fresh = 0;
  }

  /** Particles alive at `now` (for checks; walks the whole ring). */
  alive(now: number): number {
    let n = 0;
    for (let i = 0; i < this.data.length; i += STRIDE) {
      const age = now - this.data[i + 3];
      if (age >= 0 && age < this.data[i + 7]) n++;
    }
    return n;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.puffs.dispose();
  }
}
