/**
 * Mist that lies over country nobody has seen, for the views at eye level: a volume over the ground with a
 * billowing top, lit by the sun. It is drawn from the same tiles the ground is hidden by, and only in front of
 * what is hidden: a line of sight that comes out over seen country again is clear, however much mist it crossed.
 */

import {
  ClampToEdgeWrapping,
  Color,
  CustomBlending,
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  PlaneGeometry,
  RedFormat,
  ShaderMaterial,
  Vector2,
  Vector3,
  type Texture,
} from 'three';
import type { Frame, ModuleContext, Quality } from '../contract';
import { cloudVolume } from './noise';

const STEPS: Readonly<Record<Quality, number>> = { low: 14, medium: 24, high: 32 };
/** Seconds a tile takes from one state to the next, as on the ground. */
const REVEAL_S = 0.5;
/** Mist level of a tile that is unexplored, explored, visible. */
const SEEN = [0, 0.5, 1] as const;

/** Highest the mist stands above the ground, in tiles. */
const TOP = 2.7;

const FRAGMENT = /* glsl */ `
varying vec3 vFar;
uniform mat4 projectionMatrix;
uniform sampler2D uSeen;
uniform sampler2D uGround;
uniform sampler2D uNoise;
uniform mediump sampler3D uVolume;
uniform vec2 uSize;
uniform vec2 uDrift;
uniform vec2 uSpan; // lowest ground, highest top of the mist
uniform vec3 uSun;
uniform vec3 uLight;
uniform vec3 uHaze;
uniform float uDensity;
uniform float uAmount;
uniform int uSteps;
const float REACH = 130.0;
const float TOP = ${TOP.toFixed(1)};

// Blur is the mip level at which a step along the ray no longer jumps over what it should show.
float billow( vec2 p, float blur ) {
  vec2 q = p - uDrift;
  return textureLod( uNoise, q / 38.0, blur ).r * 0.7 + textureLod( uNoise, ( q + uDrift * 0.6 ) / 11.0 + 0.31, blur + 1.8 ).r * 0.3;
}
// Curls in all three directions, finer than the billows.
float wisp( vec3 p ) {
  return textureLod( uVolume, vec3( p.xz - uDrift * 1.4, p.y * 1.25 ) / 8.0, 0.0 ).r - 0.49;
}
float topAt( float n ) { return 0.35 + ( TOP - 0.35 ) * smoothstep( 0.3, 0.72, n ); }

void main() {
  vec3 dir = normalize( vFar - cameraPosition );
  float from = 0.4, to = REACH;
  if ( abs( dir.y ) > 1e-4 ) {
    float a = ( uSpan.x - cameraPosition.y ) / dir.y, b = ( uSpan.y - cameraPosition.y ) / dir.y;
    from = max( from, min( a, b ) );
    // Under the ground the mist goes on, so what hides there leaves no trace of its shape.
    to = min( to, dir.y < 0.0 ? max( a, b ) + 6.0 : max( a, b ) );
  }
  // Over seen country there is nothing to add up: begin where it ends.
  for ( int i = 0; i < 16 && from < to; i ++ ) {
    if ( textureLod( uSeen, ( cameraPosition.xz + dir.xz * ( from + 1.6 ) ) / uSize, 0.0 ).r < 0.47 ) break;
    from += 1.6;
  }
  if ( to <= from ) discard;
  // Uneven grain: a regular one weaves a pattern into the soft edges.
  vec3 g = fract( gl_FragCoord.xyx * 0.1031 );
  g += dot( g, g.yzx + 33.33 );
  float grain = 0.2 + 0.6 * fract( ( g.x + g.y ) * g.z );
  float toSun = max( dot( dir, uSun ), 0.0 );
  vec3 glow = uLight * ( 0.03 + 0.14 * pow( toSun, 5.0 ) + 0.5 * pow( toSun, 48.0 ) );
  vec4 sum = vec4( 0.0 );
  float entry = -1.0, last = from;
  bool under = false;
  for ( int i = 0; i < uSteps; i ++ ) {
    float k = ( float( i ) + grain ) / float( uSteps );
    float t = from + ( to - from ) * k * mix( 0.12, 1.0, k );
    float span = t - last;
    last = t;
    // From one sample to the next at this distance.
    float stride = ( to - from ) * mix( 0.12, 1.88, k ) / float( uSteps );
    float blur = max( 0.0, log2( stride * 6.7 ) - 0.7 );
    float fine = 0.95 / ( 1.0 + 0.16 * stride * stride );
    vec3 p = cameraPosition + dir * t;
    vec2 uv = p.xz / uSize;
    float ground = textureLod( uGround, uv, 0.0 ).r;
    float hidden = 1.0 - smoothstep( 0.08, 0.46, textureLod( uSeen, uv, 0.0 ).r );
    float up = p.y - ground;
    bool buried = under;
    under = under || up < -0.35;
    if ( hidden < 0.999 && up < 5.0 ) {
      if ( buried ) break;
      sum *= hidden;
      if ( hidden < 0.01 ) entry = -1.0;
      if ( under ) break;
    }
    // The land beyond the map stands clear behind the mist.
    vec2 off = max( max( -p.xz, p.xz - uSize ), 0.0 );
    hidden *= 1.0 - smoothstep( 1.0, 9.0, length( off ) );
    if ( hidden < 0.01 ) continue;
    float n = billow( p.xz, blur ) + fine * wisp( p );
    float top = topAt( n ) * ( 0.25 + 0.75 * hidden );
    float body = under ? 1.0 : smoothstep( top, top * mix( 0.62, 0.1, min( stride * 0.12, 1.0 ) ), up );
    float d = body * hidden * ( 0.55 + 0.9 * n );
    if ( d < 0.004 ) continue;
    if ( entry < 0.0 ) entry = t;
    // Lit from above and from the side the sun is on, dark in the hollows.
    vec3 q = p + uSun * 1.3;
    float lee = topAt( billow( q.xz, blur ) + fine * wisp( q ) ) - topAt( n );
    float sunk = max( top - max( up, 0.0 ), 0.0 ) * exp( -0.02 * t );
    float shine = clamp( 0.5 - 1.1 * lee, 0.0, 1.5 ) * exp( -0.55 * sunk );
    vec3 c = uHaze * mix( 0.5, 0.88, exp( -0.5 * sunk ) ) * clamp( 1.0 - 0.3 * lee, 0.7, 1.15 ) + ( uLight * 0.075 + glow ) * shine;
    c = mix( uHaze, c, exp( -uDensity * uDensity * t * t ) );
    float a = 1.0 - exp( -d * span * 0.85 );
    sum += ( 1.0 - sum.a ) * a * vec4( c, 1.0 );
    if ( sum.a > 0.985 ) break;
  }
  if ( entry < 0.0 || sum.a < 0.003 ) discard;
  vec4 clip = projectionMatrix * viewMatrix * vec4( cameraPosition + dir * entry, 1.0 );
  gl_FragDepth = clamp( clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0 );
  gl_FragColor = sum * uAmount;
}`;

const VERTEX = /* glsl */ `
varying vec3 vFar;
uniform mat4 uUnproject;
void main() {
  vec4 p = uUnproject * vec4( position.xy, 1.0, 1.0 );
  vFar = ( modelMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz + p.xyz / p.w;
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}`;

export class Mist {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  /** 0 unexplored, 0.5 explored, 1 visible, one texel a tile. */
  readonly seen: DataTexture;
  /** Height of the ground or the water over it, one texel a tile. */
  readonly ground: DataTexture;
  private readonly volume = cloudVolume();
  private readonly level: Float32Array;
  private readonly pixels: Uint8Array;
  private readonly drift = new Vector2();
  private readonly fullSteps: number;
  private tick = -2;
  private settled = false;
  private started = false;
  /** How far the view is at eye level, 0..1. */
  amount = 0;

  constructor(
    private readonly ctx: ModuleContext,
    noise: Texture,
  ) {
    const { width, height, terrain, quality } = ctx;
    this.level = new Float32Array(width * height);
    this.pixels = new Uint8Array(width * height);
    this.seen = new DataTexture(this.pixels, width, height, RedFormat);
    const heights = new Uint16Array(width * height);
    let low = Infinity;
    let high = -Infinity;
    for (let y = 0, i = 0; y < height; y++) {
      for (let x = 0; x < width; x++, i++) {
        const h = Math.max(terrain.heightAt(x + 0.5, y + 0.5), terrain.waterLevel);
        heights[i] = DataUtils.toHalfFloat(h);
        low = Math.min(low, h);
        high = Math.max(high, h);
      }
    }
    this.ground = new DataTexture(heights, width, height, RedFormat, HalfFloatType);
    for (const t of [this.seen, this.ground]) {
      t.magFilter = t.minFilter = LinearFilter;
      t.wrapS = t.wrapT = ClampToEdgeWrapping;
      t.needsUpdate = true;
    }
    this.fullSteps = STEPS[quality];
    this.mesh = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        fog: false,
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcAlphaFactor,
        uniforms: {
          uSeen: { value: this.seen },
          uGround: { value: this.ground },
          uNoise: { value: noise },
          uVolume: { value: this.volume },
          uSize: { value: new Vector2(width, height) },
          uDrift: { value: this.drift },
          uSpan: { value: new Vector2(low, high + TOP) },
          uSun: { value: new Vector3() },
          uLight: { value: new Color() },
          uHaze: { value: new Color() },
          uDensity: { value: 0 },
          uAmount: { value: 0 },
          uSteps: { value: this.fullSteps },
          uUnproject: { value: ctx.camera.projectionMatrixInverse.clone() },
        },
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    // After the ground and the water, before smoke, fire and marks.
    this.mesh.renderOrder = -5;
    this.mesh.visible = false;
  }

  lighten(level: 0 | 1 | 2): void {
    this.mesh.material.uniforms.uSteps.value = Math.min(this.fullSteps, [this.fullSteps, 20, 14][level]);
  }

  /** `light` is the sun's (or moon's) colour times its strength. */
  update(frame: Frame, haze: Color, density: number, light: Color, time: number): void {
    const { view, camera, dt } = frame;
    const riding = view.mode === 'third' || view.mode === 'first' ? 1 : 0;
    this.amount += (riding - this.amount) * (frame.reducedMotion ? 1 : 1 - Math.exp(-5 * dt));
    this.reveal(frame);
    this.mesh.visible = this.amount > 0.01 && view.globeBlend < 1;
    if (!this.mesh.visible) return;
    const u = this.mesh.material.uniforms;
    u.uAmount.value = this.amount;
    (u.uUnproject.value as typeof camera.matrixWorld).copy(camera.matrixWorld).setPosition(0, 0, 0).multiply(camera.projectionMatrixInverse);
    this.mesh.matrix.setPosition(camera.position);
    this.mesh.matrixWorldNeedsUpdate = true;
    u.uSun.value.copy(this.ctx.env.sunDirection);
    u.uHaze.value.copy(haze);
    u.uLight.value.copy(light);
    u.uDensity.value = density;
    this.drift.set(time * this.ctx.env.windX * 0.35, time * this.ctx.env.windZ * 0.35);
  }

  private reveal({ state, vis, dt }: Frame): void {
    if (state.tick !== this.tick) {
      this.tick = state.tick;
      this.settled = false;
    }
    if (this.settled) return;
    const step = this.started ? dt / REVEAL_S : 1;
    this.started = true;
    const { level, pixels } = this;
    let moving = false;
    let changed = false;
    for (let i = 0; i < level.length; i++) {
      const gap = SEEN[vis[i]] - level[i];
      if (gap === 0) continue;
      changed = true;
      if (Math.abs(gap) <= step) level[i] += gap;
      else {
        level[i] += gap > 0 ? step : -step;
        moving = true;
      }
      pixels[i] = Math.round(level[i] * 255);
    }
    this.settled = !moving;
    if (changed) this.seen.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.seen.dispose();
    this.ground.dispose();
    this.volume.dispose();
  }
}
