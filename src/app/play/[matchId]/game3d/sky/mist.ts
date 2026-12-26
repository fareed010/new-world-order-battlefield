/**
 * Country nobody has seen, for the views at eye level: the lie of the land, which every map tells, and nothing that
 * stands on it. Hills and plains are drawn bare, in the colours the satellite sees and behind a haze that thickens with distance, with
 * thin mist lying in the hollows. Each line of sight is followed to where it meets the land; where the player has seen
 * that land, the scene stays as it is. Everything here is made before the first tick: heights at the start of the match, the satellite
 * picture and the tiles the player has explored. So no crater, clearing or building there can show.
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
  RGFormat,
  ShaderMaterial,
  Vector2,
  Vector3,
  type Texture,
} from 'three';
import type { Frame, ModuleContext, Quality } from '../contract';
import { farLand, LAND_PER_TILE } from './farLand';

/** Most steps along one line of sight; it takes long ones high over the land. */
const STEPS: Readonly<Record<Quality, number>> = { low: 48, medium: 64, high: 80 };
/** Seconds a tile takes from one state to the next, as on the ground. */
const REVEAL_S = 0.5;
/** Level of a tile that is unexplored, explored, visible. */
const SEEN = [0, 0.5, 1] as const;

/** The haze close by is never brighter than this share of a white sheet lying in the open. */
const LIT_SHARE = 0.5;
/** What the ground's own shader makes of env.mist where only part of a tile is seen. */
const GROUND_SHARE = 0.72;
const grey = (c: Readonly<Color>): number => c.r * 0.2126 + c.g * 0.7152 + c.b * 0.0722;

const FRAGMENT = /* glsl */ `
varying vec3 vFar;
uniform mat4 projectionMatrix;
uniform sampler2D uSeen;
uniform sampler2D uLand; // height, and how deep it lies below the land round it
uniform sampler2D uNoise;
uniform sampler2D uPicture;
uniform float uPictured;
uniform vec2 uSize;
uniform vec2 uDrift;
uniform vec2 uSpan; // lowest and highest land
uniform float uWater;
uniform float uSnow;
uniform vec3 uSun;
uniform vec3 uLight; // on a sheet that faces the sun
uniform vec3 uShade; // from the whole sky on a level sheet
uniform vec3 uHaze;
uniform vec3 uBody; // the haze close by, in the light of the ground
uniform vec3 uGlow;
uniform float uAmount;
uniform int uSteps;
const float REACH = 220.0;

vec2 landAt( vec2 p ) { return textureLod( uLand, p / uSize, 0.0 ).rg; }

void main() {
  vec3 dir = normalize( vFar - cameraPosition );
  float t = 0.4, to = REACH;
  if ( cameraPosition.y > uSpan.y ) {
    if ( dir.y >= 0.0 ) discard;
    t = max( t, ( uSpan.y - cameraPosition.y ) / dir.y );
  } else if ( dir.y > 1e-4 ) to = min( to, ( uSpan.y - cameraPosition.y ) / dir.y );
  // Land in sight is drawn already: begin where it ends.
  for ( int i = 0; i < 24 && t < to; i ++ ) {
    if ( textureLod( uSeen, ( cameraPosition.xz + dir.xz * ( t + 1.4 ) ) / uSize, 0.0 ).r < 0.47 ) break;
    t += 1.4;
  }
  // Under it already: what lies here is hidden by the land before it.
  if ( cameraPosition.y + dir.y * t < landAt( cameraPosition.xz + dir.xz * t ).r - 0.4 ) discard;
  float before = t, over = 1.0;
  for ( int i = 0; i < uSteps && t < to; i ++ ) {
    vec3 p = cameraPosition + dir * t;
    over = p.y - landAt( p.xz ).r;
    if ( over < 0.0 ) break;
    before = t;
    t += max( 0.1 + 0.018 * t, over * 1.1 );
  }
  // A line of sight that skims the land for that long ends on it.
  if ( t >= to || over > 0.03 * t ) discard;
  for ( int i = 0; i < 5; i ++ ) {
    float mid = ( before + t ) * 0.5;
    vec3 p = cameraPosition + dir * mid;
    if ( p.y < landAt( p.xz ).r ) t = mid;
    else before = mid;
  }
  vec3 p = cameraPosition + dir * t;
  // The land beyond the map is drawn by itself.
  float hidden = ( 1.0 - smoothstep( 0.08, 0.46, textureLod( uSeen, p.xz / uSize, 0.0 ).r ) )
    * ( 1.0 - smoothstep( 0.0, 6.0, length( max( max( -p.xz, p.xz - uSize ), 0.0 ) ) ) );
  if ( hidden < 0.004 ) discard;

  vec2 land = landAt( p.xz );
  float sea = 1.0 - smoothstep( uWater + 0.005, uWater + 0.05, land.r );
  const float E = 0.45;
  vec2 rise = vec2( landAt( p.xz + vec2( E, 0.0 ) ).r - landAt( p.xz - vec2( E, 0.0 ) ).r, landAt( p.xz + vec2( 0.0, E ) ).r - landAt( p.xz - vec2( 0.0, E ) ).r ) / ( 2.0 * E );
  // Folds and patches too small for the heights.
  float blur = max( 0.0, log2( 0.02 * t ) );
  float broad = textureLod( uNoise, p.xz / 31.0 + 0.2, blur ).r;
  float rough = textureLod( uNoise, p.xz / 7.3, blur + 1.0 ).r;
  float east = textureLod( uNoise, ( p.xz + vec2( 0.16, 0.0 ) ) / 7.3, blur + 1.0 ).r, south = textureLod( uNoise, ( p.xz + vec2( 0.0, 0.16 ) ) / 7.3, blur + 1.0 ).r;
  rise += ( vec2( east, south ) - rough ) * 2.6 * ( 1.0 - sea );
  vec3 n = normalize( vec3( -rise.x, 0.72, -rise.y ) );

  vec3 soil = mix( vec3( 0.15, 0.145, 0.115 ), min( textureLod( uPicture, p.xz / uSize, 2.0 ).rgb, vec3( 0.32 ) ), uPictured );
  soil = max( mix( vec3( dot( soil, vec3( 0.2126, 0.7152, 0.0722 ) ) ), soil, mix( 1.0, 1.35, uPictured ) ), 0.0 ) * ( 0.6 + 0.5 * broad + 0.45 * rough );
  // Bare rock where it is steep, in beds; snow lies on its ledges too, only thinner.
  float bed = textureLod( uNoise, vec2( land.r * 0.23, ( p.x + p.z ) / 60.0 ), blur ).r;
  soil = mix( soil, vec3( 0.17, 0.163, 0.152 ) * ( 0.55 + 0.5 * rough + 0.5 * bed ), 0.85 * smoothstep( 0.72, 0.45, n.y ) * ( 1.0 - sea ) );
  soil = mix( soil, vec3( 0.55, 0.58, 0.63 ), uSnow * 0.85 * smoothstep( 0.42, 0.78, n.y + 0.9 * ( rough - 0.5 ) + 0.5 * ( bed - 0.5 ) ) );
  soil = mix( soil, vec3( 0.045, 0.06, 0.07 ), sea );
  float open = clamp( 1.0 - 0.3 * land.g, 0.5, 1.15 );
  vec3 c = soil * ( uShade * open * ( 0.6 + 0.4 * n.y ) + uLight * max( dot( n, uSun ), 0.0 ) );
  // The sea shows the sky, the more the flatter one looks along it.
  c = mix( c, uHaze * 0.8, sea * ( 0.12 + 0.6 * pow( 1.0 - abs( dir.y ), 5.0 ) ) );

  float toSun = max( dot( dir, uSun ), 0.0 );
  vec3 glow = uGlow * ( 0.25 * pow( toSun, 5.0 ) + 0.6 * pow( toSun, 32.0 ) );
  // Mist lies where the land lies low, its edge drifting: the flatter one looks along it, the thicker it stands.
  float puff = textureLod( uNoise, ( p.xz - uDrift ) / 23.0, blur ).r * 0.65 + textureLod( uNoise, ( p.xz - uDrift * 1.6 ) / 8.7 + 0.31, blur + 0.5 ).r * 0.35;
  float deep = clamp( land.g * 0.8 + ( puff - 0.56 ) * 1.3, 0.0, 1.1 );
  float mist = 0.62 * ( 1.0 - exp( -0.34 * deep / max( -dir.y, 0.14 ) ) ) * smoothstep( 2.0, 14.0, t ) * ( 1.0 - 0.5 * sea );
  vec3 body = mix( uBody, uHaze, sea * 0.6 );
  c = mix( c, body * ( 0.86 + 0.2 * puff ) + glow * 0.5, mist );
  // Air: some from where the known land ends, and range after range paler.
  float air = 1.0 - 0.96 * exp( -t / 150.0 );
  c = mix( c, mix( body, uHaze, smoothstep( 25.0, 130.0, t ) ) + glow, air );

  // Just before the ground that is drawn there, and behind whatever stands on ground in sight.
  float near = t - min( 0.3 + 0.02 * t, t * 0.5 );
  vec4 clip = projectionMatrix * viewMatrix * vec4( cameraPosition + dir * near, 1.0 );
  gl_FragDepth = clamp( clip.z / clip.w * 0.5 + 0.5, 0.0, 1.0 );
  float a = hidden * uAmount;
  gl_FragColor = vec4( c * a, a );
}`;

const VERTEX = /* glsl */ `
varying vec3 vFar;
uniform mat4 uUnproject;
void main() {
  vec4 p = uUnproject * vec4( position.xy, 1.0, 1.0 );
  vFar = cameraPosition + p.xyz / p.w;
  gl_Position = vec4( position.xy, 0.0, 1.0 );
}`;

export class Mist {
  readonly mesh: Mesh<PlaneGeometry, ShaderMaterial>;
  /** 0 unexplored, 0.5 explored, 1 visible, one texel a tile. */
  readonly seen: DataTexture;
  /** Height of the ground or the water over it, one texel a tile. */
  readonly ground: DataTexture;
  private readonly land: DataTexture;
  private readonly level: Float32Array;
  private readonly pixels: Uint8Array;
  private readonly drift = new Vector2();
  private readonly plain = new Color();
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
    const top = (x: number, z: number) => Math.max(terrain.heightAt(x, z), terrain.waterLevel);
    const heights = new Uint16Array(width * height);
    for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) heights[i] = DataUtils.toHalfFloat(top(x + 0.5, y + 0.5));
    this.ground = new DataTexture(heights, width, height, RedFormat, HalfFloatType);
    const far = farLand(width, height, top);
    this.land = new DataTexture(far.pixels, width * LAND_PER_TILE, height * LAND_PER_TILE, RGFormat, HalfFloatType);
    for (const t of [this.seen, this.ground, this.land]) {
      t.magFilter = t.minFilter = LinearFilter;
      t.wrapS = t.wrapT = ClampToEdgeWrapping;
      t.needsUpdate = true;
    }
    this.fullSteps = STEPS[quality];
    this.mesh = new Mesh(
      new PlaneGeometry(2, 2),
      new ShaderMaterial({
        name: 'Mist',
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
          uLand: { value: this.land },
          uNoise: { value: noise },
          uPicture: { value: terrain.picture ?? noise },
          uPictured: { value: terrain.picture ? 1 : 0 },
          uSize: { value: new Vector2(width, height) },
          uDrift: { value: this.drift },
          uSpan: { value: new Vector2(far.low, far.high) },
          uWater: { value: terrain.waterLevel },
          uSnow: { value: 0 },
          uSun: { value: new Vector3() },
          uLight: { value: new Color() },
          uShade: { value: new Color() },
          uHaze: { value: new Color() },
          uBody: { value: new Color() },
          uGlow: { value: new Color() },
          uSteps: { value: this.fullSteps },
          uAmount: { value: 0 },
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
    this.mesh.material.uniforms.uSteps.value = Math.min(this.fullSteps, [this.fullSteps, 64, 48][level]);
  }

  /** `light` is the sun's (or moon's) colour times its strength, `open` what a white sheet in the open looks like. */
  update(frame: Frame, haze: Color, open: Color, light: Color, time: number): void {
    const { view, camera, dt } = frame;
    const { env } = this.ctx;
    const riding = view.mode === 'third' || view.mode === 'first' ? 1 : 0;
    this.amount += (riding - this.amount) * (frame.reducedMotion ? 1 : 1 - Math.exp(-5 * dt));
    this.reveal(frame);
    this.mesh.visible = this.amount > 0.01 && view.globeBlend < 1;
    if (!this.mesh.visible) return;
    const u = this.mesh.material.uniforms;
    u.uAmount.value = this.amount;
    (u.uUnproject.value as typeof camera.matrixWorld).copy(camera.matrixWorld).setPosition(0, 0, 0).multiply(camera.projectionMatrixInverse);
    const sun = u.uSun.value.copy(env.sunDirection) as Vector3;
    const lit = u.uLight.value.copy(light).multiplyScalar(1 / Math.PI) as Color;
    const level = Math.max(0, sun.y);
    const shade = u.uShade.value as Color;
    shade.setRGB(Math.max(0, open.r - lit.r * level), Math.max(0, open.g - lit.g * level), Math.max(0, open.b - lit.b * level));
    u.uGlow.value.copy(light).multiplyScalar(0.11);
    u.uHaze.value.copy(haze);
    const body = u.uBody.value as Color;
    // Blue as it is by day it would pass for a lake this near.
    const pale = grey(haze);
    body.copy(haze).lerp(this.plain.setRGB(pale, pale, pale), 0.4).multiplyScalar(Math.min(1, (LIT_SHARE * grey(open)) / Math.max(1e-4, pale)));
    // Bare soil with the first of the air before it: the ground fades to this under the edge of what is seen.
    env.mist.copy(open).multiplyScalar(0.085).lerp(body, 0.42).multiplyScalar(1 / GROUND_SHARE);
    u.uSnow.value = env.snow;
    this.drift.set(time * env.windX * 0.35, time * env.windZ * 0.35);
  }

  private reveal({ state, vis, dt, theatre }: Frame): void {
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
      // The land of a theatre is on every map: nothing of it is unexplored.
      const gap = SEEN[theatre && !vis[i] ? 1 : vis[i]] - level[i];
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
    this.land.dispose();
  }
}
