/**
 * GPU particles: one instanced draw. A particle is written once when it is born; the vertex shader works out
 * where it is from its age, so living particles cost no script time. The ring overwrites the oldest first.
 */

import {
  CustomBlending,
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
  Texture,
  type IUniform,
} from 'three';

const STRIDE = 28;
/** Eight billowing clouds and how each is lit from four sides (scripts/buildSmoke.ts). */
export const PUFFS_URL = '/fx/smoke.webp';

/** Billowing smoke, dust or fire. */
export const PUFF = 0;
/** A glowing streak along its flight. */
export const SPARK = 1;
/** A soft ball of light. */
export const GLOW = 2;
/** Foam, or a leaf, lying flat. */
export const FLAT = 3;
/** Clouds lit from below by something far away: as large as it likes, and the haze does not dim it. */
export const CLOUDLIT = 4;
/** Billows that are the event itself, as a big weapon's cloud: as a puff, but as thick from above as from the ground. */
export const PILLAR = 5;
/** Light lying on the ground, as a gun's flash throws it. */
export const SHEEN = 6;
/** A flat thing smaller than this (tiles) is a leaf or a flake: it tumbles as it falls and comes to rest on `ground`. */
export const LEAF = 0.06;

/** Share of its thickness that burnt-out smoke keeps when seen from above. */
const THIN = 0.28;
/** The same of haze, which is thin to begin with. */
const THIN_HAZE = 0.85;

/**
 * Clouds and flashes near the eye of whoever looks out of a unit: `least` of their thickness up to `from` tiles, all of it at
 * `to`, and no brighter than `bright` right at the eye, as bright as they are at `dazzles`.
 */
const CLOSE = { least: '0.06', from: '0.5', to: '2.6', bright: '0.7', dazzles: '4.0' } as const;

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
  /** Puffs: share of the sun that gets to it past the rest of its cloud, 0..1. */
  shade: number;
  /** Puffs: how much the fire inside its cloud lights it from below at birth. */
  warm: number;
  /** Puffs: how far it is eaten away by the end, 0..1. */
  wear: number;
  /** Puffs: 0 = a billow with a shape of its own, 1 = haze without edges that runs together with its neighbours. */
  soft: number;
}

const VERTEX = /* glsl */ `
attribute vec4 aPlace; attribute vec4 aMove; attribute vec4 aShape; attribute vec4 aTint; attribute vec4 aLook; attribute vec4 aMore; attribute vec4 aLit;
uniform float time;
uniform float above; uniform float inside;
uniform vec2 wind; uniform vec3 sunView; uniform mat4 lastView;
varying vec2 vUv; varying vec2 vTile; varying vec4 vTint; varying vec4 vState; varying float vAbove; varying float vDepth; varying vec3 vSun; varying vec2 vUp; varying vec4 vLit; varying vec4 vLast; varying vec4 vNow;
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
  bool stands = aLook.x == ${PILLAR}.0;
  float kind = stands ? 0.0 : aLook.x;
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
  } else if ( kind == 3.0 && size < ${LEAF} ) {
    float high = p.y - aLook.w;
    float loose = smoothstep( 0.0, 0.08, high );
    float turnover = aLook.y * 5.0 + age * ( 3.0 + abs( aLook.z ) );
    p.y = max( p.y, aLook.w );
    p.xz += vec2( sin( turnover * 0.45 ), cos( turnover * 0.37 ) ) * 0.07 * loose;
    float tilt = sin( turnover ) * 1.4 * loose;
    p += vec3( q.x, q.y * sin( tilt ), q.y * cos( tilt ) ) * size;
  } else if ( kind == 3.0 ) p += vec3( q.x, 0.0, q.y ) * size;
  // Towards the eye by some of its size, or the next rise of the ground would cut it off.
  else if ( kind == ${SHEEN}.0 ) p += vec3( q.x, 0.0, q.y ) * size + toEye / away * min( size * 0.45, away * 0.3 );
  else {
    // Light stands off the ground it glows over, so the ground does not cut it in half.
    if ( kind == 2.0 ) p += toEye / away * min( size * 0.8, away * 0.5 );
    p += ( right * q.x + up * q.y ) * size;
  }
  vAbove = kind == 0.0 ? ( p.y - aLook.w - aMore.y * run ) / ( 0.12 + size * 0.45 ) : 1.0;
  vUv = corner;
  float seed = floor( fract( aLook.y * 1.7 ) * 8.0 );
  vTile = vec2( mod( seed, 4.0 ), floor( seed * 0.25 ) );
  // The sun and the sky as the turned picture sees them.
  vSun = vec3( sunView.x * turn.x + sunView.y * turn.y, sunView.y * turn.x - sunView.x * turn.y, sunView.z );
  vUp = vec2( turn.y, turn.x );
  // A cloud that has done with billowing loses its outline and runs together with the others.
  vLit = vec4( aLit.x, aLit.y * exp( -age * 3.4 ), aLit.z, stands ? aLit.w : max( aLit.w, 0.75 * smoothstep( 0.15, 0.8, t ) ) );
  vLast = lastView * vec4( p, 1.0 );
  float fade = smoothstep( 0.0, max( aMore.w, 0.0001 ), t ) * ( kind == 0.0 || kind == 3.0 ? 1.0 - smoothstep( 0.5, 1.0, t ) : ( 1.0 - t ) * ( 1.0 - t * 0.5 ) );
  // Smoke right in front of the eye thins out rather than filling the screen.
  if ( kind == 0.0 ) fade *= smoothstep( size * 0.25, size * 1.1 + 0.3, away );
  if ( kind == 2.0 ) fade *= smoothstep( 0.3, 1.5, away );
  // Out of a unit's own eyes a burst on its hull is many bright clouds one behind the other: near ones hardly show, or they would be all there is.
  if ( inside > 0.0 && ( kind == 0.0 || kind == 2.0 || kind == ${SHEEN}.0 ) ) fade *= mix( ${CLOSE.least}, 1.0, smoothstep( ${CLOSE.from}, ${CLOSE.to}, away - size * 0.3 ) );
  if ( kind == 1.0 ) fade *= smoothstep( 0.25, 1.1, away );
  if ( kind == 3.0 && size < ${LEAF} ) fade *= smoothstep( 0.5, 1.6, away );
  if ( kind == 0.0 && ! stands && above > 0.0 ) {
    // Seen from above a cloud lies over the units it hides: once the fire in it is out it thins and goes early.
    float burning = smoothstep( 0.3, 0.6, aMore.x * ( 1.0 - t ) );
    float plain = above * ( 1.0 - burning );
    fade *= 1.0 - plain * ( 1.0 - mix( ${THIN}, ${THIN_HAZE}, aLit.w ) * ( 1.0 - smoothstep( 0.2, 0.75, t ) ) );
  }
  vTint = vec4( aTint.rgb, aTint.a * fade );
  vState = vec4( kind, t, aMore.x, size );
  vec4 mv = viewMatrix * vec4( p, 1.0 );
  vDepth = -mv.z;
  gl_Position = vNow = projectionMatrix * mv;
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D puffs; uniform sampler2D sceneDepth; uniform vec2 canvas;
uniform vec3 sunLight; uniform vec3 skyLight;
uniform vec3 fogColor; uniform float fogDensity;
uniform vec3 lastLens; uniform vec4 clearAt; uniform float clearing; uniform vec4 riderAt; uniform float inside;
varying vec2 vUv; varying vec2 vTile; varying vec4 vTint; varying vec4 vState; varying float vAbove; varying float vDepth; varying vec3 vSun; varying vec2 vUp; varying vec4 vLit; varying vec4 vLast; varying vec4 vNow;
vec3 glow( float h ) {
  // Black body from dull red through orange to yellow-white.
  return vec3( 5.2, 1.15, 0.1 ) * pow( h, 2.2 ) + vec3( 4.5, 5.6, 2.1 ) * pow( h, 6.0 );
}
/** Light from a direction on the picture's plane, out of what comes from the right, left, above and below. */
float from( vec2 way, vec4 sides ) {
  vec2 w = way * way;
  return w.x * ( way.x > 0.0 ? sides.x : sides.y ) + w.y * ( way.y > 0.0 ? sides.z : sides.w );
}
/** 1 in free air, 0 against a surface: cloud passes softly into walls and hulls. */
float free( float reach ) {
  if ( lastLens.z < 0.5 ) return 1.0;
  float z = texture2D( sceneDepth, vLast.xy / vLast.w * 0.5 + 0.5 ).r * 2.0 - 1.0;
  return clamp( ( lastLens.y / ( z + lastLens.x ) - vLast.w ) / reach, 0.0, 1.0 );
}
void main() {
  float kind = vState.x, t = vState.y;
  float haze = 1.0 - exp( -fogDensity * fogDensity * vDepth * vDepth );
  if ( kind == 1.0 ) {
    float across = 1.0 - vUv.y * vUv.y;
    // A sample past the edge of the quad would make a power of less than nothing.
    float along = pow( max( vUv.x * 0.5 + 0.5, 0.0 ), 2.2 ) * smoothstep( 1.0, 0.85, vUv.x );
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
  if ( kind == ${SHEEN}.0 ) {
    float g = 1.0 - r2;
    gl_FragColor = vec4( vTint.rgb * vTint.a * g * g * ( 0.25 + 0.75 * g * g ) * ( 1.0 - haze ), 0.0 );
    return;
  }
  if ( kind == 4.0 ) {
    vec2 cloud = ( vec2( vUv.x, -vUv.y ) * 0.49 + 0.5 + vTile ) * 0.25;
    float g = 1.0 - r2;
    gl_FragColor = vec4( vTint.rgb * vTint.a * g * g * ( 0.35 + 1.3 * texture2D( puffs, cloud + vec2( 0.0, 0.5 ) ).b ), 0.0 );
    return;
  }
  vec2 at = ( vec2( vUv.x, -vUv.y ) * 0.49 + 0.5 + vTile ) * vec2( 0.25, 0.25 );
  vec3 low = texture2D( puffs, at + vec2( 0.0, 0.5 ) ).rgb;
  float dense = low.g;
  float worn = t * t * vLit.z;
  float body = smoothstep( worn, worn + 0.32 + 0.4 * t, dense );
  // The picture may be dense up to the edge of its tile: the cloud is not.
  if ( kind == 0.0 ) body *= smoothstep( 1.0, 0.55, r2 );
  float even = ( 1.0 - r2 ) * ( 1.0 - r2 );
  if ( kind == 0.0 ) body = mix( body, even * ( 0.55 + 0.6 * low.b ), vLit.w );
  // Foam is a lace of bubbles that opens up as it spreads; leaves (tiny) stay whole.
  if ( kind == 3.0 ) body = vState.w > ${LEAF} ? smoothstep( 0.3 - 0.14 * t, 0.62 - 0.1 * t, low.b ) * ( 1.0 - r2 ) : 1.0 - smoothstep( 0.8, 1.0, abs( vUv.y ) / max( 0.02, 0.5 * ( 1.0 - vUv.x * vUv.x ) ) );
  float alpha = vTint.a * body * smoothstep( 0.0, 1.0, vAbove );
  if ( alpha < 0.004 ) discard;
  if ( kind == 0.0 ) {
    alpha *= free( min( vState.w * 0.7, 0.8 ) );
    vec2 place = ( vNow.xy / vNow.w * 0.5 + 0.5 ) * canvas;
    if ( clearing > 0.0 && vDepth < clearAt.w ) alpha *= mix( 1.0, 0.14 + 0.86 * smoothstep( 0.55, 1.5, length( ( place - clearAt.xy ) / clearAt.z ) ), clearing );
    // Dust and smoke never hide the unit the player drives, nor what lies right ahead of it.
    if ( riderAt.w > 0.0 && vDepth < riderAt.w ) alpha *= 0.12 + 0.88 * smoothstep( 0.7, 1.9, length( ( place - riderAt.xy ) / riderAt.z ) );
    if ( alpha < 0.004 ) discard;
  }
  vec3 color;
  if ( kind == 3.0 ) color = vTint.rgb * ( skyLight + sunLight * 0.8 );
  else {
    vec4 sides = vec4( texture2D( puffs, at ).rgb, low.r );
    float mean = dot( sides, vec4( 0.25 ) );
    sides = mix( sides, vec4( 0.35 + 0.35 * mean ), vLit.w );
    dense = mix( dense, 0.5, vLit.w );
    // Seen with the sun behind the viewer it is bright all over; against the sun only its thin rims glow.
    float ahead = vSun.z > 0.0 ? 0.3 + 0.75 * mean : ( 1.0 - dense ) * 1.5 + 0.1;
    float lit = from( vSun.xy, sides ) + vSun.z * vSun.z * ahead;
    color = vTint.rgb * ( skyLight * ( 0.3 + 0.8 * from( vUp, sides ) ) + sunLight * lit * lit * 1.25 * vLit.x );
    color += ( min( vTint.rgb, vec3( 0.2 ) ) + 0.05 ) * vec3( 3.1, 1.2, 0.3 ) * vLit.y * ( from( -vUp, sides ) * from( -vUp, sides ) + 0.35 * low.b );
  }
  color = mix( color, fogColor, haze );
  if ( vState.z > 0.0 ) {
    // The skin cools and turns to soot first; the cracks between the billows go on glowing.
    float left = vState.z * pow( 1.0 - t, 0.9 );
    // A big billow has finer cracks between its coarse ones.
    vec2 fine = abs( fract( vUv * 0.8 + vec2( 0.31, 0.17 ) ) * 2.0 - 1.0 ) * 0.9 + 0.05;
    float crack = mix( low.b, texture2D( puffs, ( fine + vTile ) * 0.25 + vec2( 0.0, 0.5 ) ).b, 0.3 * smoothstep( 0.6, 1.3, vState.w ) );
    crack = mix( crack, 0.58, 0.4 * smoothstep( 0.6, 1.3, vState.w ) );
    float h = left * ( 1.02 + 0.55 * crack ) - ( 1.0 - left ) * 1.5 * ( 0.75 - crack ) - 0.16 * dense * ( 1.0 - crack );
    h = clamp( h, 0.0, 1.05 );
    color = color * ( 1.0 - min( 1.0, h * 1.5 ) ) + glow( h ) * ( 1.0 - haze );
  }
  if ( inside > 0.0 ) color = min( color, vec3( mix( ${CLOSE.bright}, 12.0, smoothstep( 1.0, ${CLOSE.dazzles}, vDepth ) ) ) );
  gl_FragColor = vec4( color * alpha, alpha );
}`;

/** Light and air for everything the fx module shades itself; one set of values shared by its materials. */
export type AirUniforms = Record<'time' | 'wind' | 'sunView' | 'sunLight' | 'skyLight' | 'fogColor' | 'fogDensity', IUniform>;

/**
 * Where a cloud ends softly and where it opens. `sceneDepth` is the picture before this one: its depth is free to
 * read, and `lastView` finds the same place in it. `lastLens`: two terms of that picture's projection, and 1 when
 * the depth may be read. `clearAt`: a place on the canvas (pixels), radius and distance of what the player aims at;
 * `riderAt`: the same of the unit the player drives. `above`: 1 where the player looks down on the battle, 0 where he is in it;
 * `inside`: 1 while he looks out of a unit's own eyes.
 */
export type SightUniforms = Record<'canvas' | 'sceneDepth' | 'lastView' | 'lastLens' | 'clearAt' | 'clearing' | 'riderAt' | 'above' | 'inside', IUniform>;

export class Particles {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  /** Resolves once the clouds' picture is in. */
  readonly ready: Promise<void>;
  readonly next: Seed = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, delay: 0, life: 1, size: 1, grow: 1, drag: 0, lift: 0, r: 1, g: 1, b: 1, alpha: 1, kind: PUFF, spin: 0, ground: 0, heat: 0, stretch: 0, wind: 0, fadeIn: 0, shade: 1, warm: 0, wear: 0.6, soft: 0 };
  private readonly buffer: InstancedInterleavedBuffer;
  private readonly data: Float32Array;
  private readonly puffs = new Texture();
  private gone = false;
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
    sight: SightUniforms,
  ) {
    this.data = new Float32Array(capacity * STRIDE);
    for (let i = 0; i < capacity; i++) this.data[i * STRIDE + 3] = -1e6;
    this.buffer = new InstancedInterleavedBuffer(this.data, STRIDE);
    this.buffer.setUsage(DynamicDrawUsage);
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    for (const [i, name] of ['aPlace', 'aMove', 'aShape', 'aTint', 'aLook', 'aMore', 'aLit'].entries()) geometry.setAttribute(name, new InterleavedBufferAttribute(this.buffer, 4, i * 4));
    geometry.instanceCount = 0;
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        name: 'FxParticles',
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: { ...air, ...sight, puffs: { value: this.puffs } },
        transparent: true,
        side: DoubleSide,
        depthWrite: false,
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcAlphaFactor,
        // What it covers adds up in the alpha, for ModuleContext.cover.
        blendSrcAlpha: OneFactor,
        blendDstAlpha: OneFactor,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 20;
    this.puffs.flipY = false;
    this.puffs.magFilter = LinearFilter;
    this.puffs.minFilter = LinearMipmapLinearFilter;
    this.ready = this.load();
  }

  private async load(): Promise<void> {
    const response = await fetch(PUFFS_URL);
    if (!response.ok) throw new Error(`${PUFFS_URL}: HTTP ${response.status}`);
    const picture = await createImageBitmap(await response.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    if (this.gone) return picture.close();
    this.puffs.image = picture;
    this.puffs.needsUpdate = true;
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
    d[i + 24] = s.shade;
    d[i + 25] = s.warm;
    d[i + 26] = s.wear;
    d[i + 27] = s.soft;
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
    this.gone = true;
    (this.puffs.image as ImageBitmap | null)?.close?.();
    this.puffs.dispose();
  }
}
