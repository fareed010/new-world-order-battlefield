/** Marks on the ground: scorches, shock and order rings (small meshes laid over the terrain) and track marks. */

import {
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  DynamicDrawUsage,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  ShaderMaterial,
  Vector2,
  type Texture,
} from 'three';
import type { Terrain } from '../contract';
import { OUT_OF_SIGHT, type FogUniforms } from '../outOfSight';
import type { AirUniforms } from './particles';

const STRIDE = 12;
/** Vertices along one side of a mark, and of a scar, which is smaller and stays longer. */
const GRID = 17;
const SCAR_GRID = 7;
/** Clearance over the ground, in tiles. */
const LIFT = 0.025;
/** A mark on the water has faded where the water is this shallow, in tiles. */
const SHORE = 0.25;

export const SCORCH = 0;
/** A shockwave racing outwards. */
export const WAVE = 1;
/** A ring that shrinks onto a point (orders) and fades. */
export const TARGET = 2;
/** A steady dashed circle around an area. It thins out close to the eye, where it would be a band across the picture. */
export const BORDER = 3;
/** A soft pool of light. */
export const POOL = 4;

const VERTEX = /* glsl */ `
attribute vec3 aAt; attribute vec4 aFace; attribute float aKind; attribute vec4 aTint;
uniform float time;
const float NEARER = 0.007;
const float NEAREST = 0.16;
varying vec2 vUv; varying float vKind; varying float vT; varying float vAge; varying vec4 vTint; varying float vDepth; varying vec2 vWorld;
#ifdef BARES
varying vec2 vLens;
#endif
void main() {
  float age = time - aFace.z;
  vT = age / aFace.w; vAge = age;
  gl_Position = vec4( 0.0, 0.0, 9.0, 1.0 );
  if ( age < 0.0 || vT >= 1.0 ) return;
  vUv = aFace.xy; vKind = aKind; vTint = aTint; vWorld = aAt.xz;
  vec4 mv = viewMatrix * vec4( aAt, 1.0 );
  vDepth = -mv.z;
  // Towards the eye along its own ray, which moves nothing on the screen: from afar the ground is drawn in coarser steps
  // than the marks are laid by, and would swallow them.
  gl_Position = projectionMatrix * vec4( mv.xyz * ( 1.0 - min( vDepth * NEARER, NEAREST ) / max( vDepth, 0.1 ) ), 1.0 );
  #ifdef BARES
  vLens = vec2( projectionMatrix[ 2 ][ 2 ], projectionMatrix[ 3 ][ 2 ] );
  #endif
}`;

const NOISE = /* glsl */ `
float hash( vec2 p ) { vec3 q = fract( vec3( p.xyx ) * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float noise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( hash( i ), hash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( hash( i + vec2( 0.0, 1.0 ) ), hash( i + 1.0 ), f.x ), f.y );
}`;

const FRAGMENT = /* glsl */ `
${NOISE}
uniform vec3 fogColor; uniform float fogDensity; uniform vec3 sunLight; uniform vec3 skyLight; uniform vec3 sunView;
varying vec2 vUv; varying float vKind; varying float vT; varying float vAge; varying vec4 vTint; varying float vDepth; varying vec2 vWorld;
#ifdef BARES
uniform sampler2D sceneDepth; uniform vec2 canvas; varying vec2 vLens;
#endif
#ifdef FOGGED
uniform sampler2D uTiles; uniform vec2 uSize; uniform float uDaylight; uniform float uAtEyeLevel; uniform float uMapped;
${OUT_OF_SIGHT}
#endif
void main() {
  float r = length( vUv );
  float haze = exp( -fogDensity * fogDensity * vDepth * vDepth );
  vec4 c = vec4( 0.0 );
  if ( vKind < 0.5 ) {
    float a = atan( vUv.y, vUv.x );
    // Crumbs of earth for whoever stands before it; from afar they would only flicker.
    float near = 1.0 - smoothstep( 4.0, 14.0, vDepth );
    float crumbs = near > 0.0 ? ( noise( vWorld * 31.0 ) * 0.55 + noise( vWorld * 83.0 ) * 0.45 - 0.5 ) * near : 0.0;
    float n = noise( vWorld * 3.1 ) * 0.6 + noise( vWorld * 9.0 ) * 0.4 + crumbs * 0.7;
    float rays = noise( vec2( a * 5.0 + vWorld.x, r * 1.5 ) );
    float edge = r + ( n - 0.5 ) * 0.42 + ( rays - 0.5 ) * 0.4 * r;
    float burnt = 1.0 - smoothstep( 0.35, 0.98, edge );
    float core = 1.0 - smoothstep( 0.12, 0.42, edge );
    float fade = 1.0 - smoothstep( 0.6, 1.0, vT );
    // The pit a shell has dug: a bowl, a raised lip of thrown earth, and clods lying round it, each lit as it leans.
    float pit = vTint.a;
    float lip = edge / 0.5;
    float inside = 1.0 - smoothstep( 0.8, 1.0, lip );
    float thrown = pit * smoothstep( 0.72, 1.0, lip ) * ( 1.0 - smoothstep( 1.0, 1.75, lip + ( rays - 0.5 ) * 0.9 ) );
    float slope = pit * ( 1.5 * lip * inside - 0.75 * thrown * smoothstep( 1.0, 1.25, lip ) );
    vec2 clod = ( vec2( noise( vWorld * 13.0 + 3.0 ), noise( vWorld * 13.0 + 71.0 ) ) - 0.5 ) * ( 0.5 + 0.9 * pit );
    if ( near > 0.0 ) clod += ( vec2( noise( vWorld * 47.0 + 9.0 ), noise( vWorld * 47.0 + 53.0 ) ) - 0.5 ) * 1.3 * near;
    vec3 up = normalize( vec3( -vUv / max( r, 0.001 ) * slope + clod, 1.0 ).xzy );
    float lit = max( dot( mat3( viewMatrix ) * up, sunView ), 0.0 );
    vec3 light = sunLight * lit * 1.15 + skyLight * mix( 1.0, 0.55 + 0.3 * lip, inside * pit );
    vec3 earth = mix( vec3( 1.0, 0.72, 0.43 ) * vTint.g, vec3( 0.62, 0.66, 0.72 ), vTint.b * 0.5 ) * ( 0.45 + 0.75 * n );
    vec3 soot = mix( vec3( 0.055, 0.045, 0.038 ), vec3( 0.022 ), core * ( 1.0 - 0.5 * pit ) ) * ( 0.7 + n * 0.8 );
    float cooling = vTint.r * exp( -vAge * 0.55 );
    // Embers lie in soot: nothing of the ground shows between them, or snow would turn them pink.
    float cover = max( burnt * mix( 0.88, 1.0, core ), thrown * 0.92 );
    c = vec4( mix( mix( soot, earth * 0.5, 0.45 * pit * inside ), earth, thrown * 0.85 ) * light, 1.0 ) * cover * fade * smoothstep( 1.0, 0.86, r );
    // They go out from their edges inwards, each from yellow in its middle to a dark red rim.
    float hot = core * smoothstep( 0.86 - 0.36 * cooling, 1.1 - 0.2 * cooling, noise( vWorld * 19.0 + vAge * 0.15 ) * 0.5 + noise( vWorld * 57.0 ) * 0.5 );
    c.rgb += ( vec3( 1.7, 0.3, 0.012 ) * hot + vec3( 2.2, 1.5, 0.2 ) * hot * hot ) * smoothstep( 0.0, 0.12, cooling );
    #ifdef FOGGED
    // Burnt ground goes into the fog with the ground it lies on.
    float known = texture2D( uTiles, vWorld / uSize ).r;
    c.rgb = mix( outOfSight( c.rgb ), c.rgb, smoothstep( 0.55, 0.95, known ) );
    c *= smoothstep( 0.08, 0.46, known );
    #endif
  } else if ( vKind < 1.5 ) {
    float front = 1.0 - ( 1.0 - vT ) * ( 1.0 - vT );
    float d = r - front * 0.94;
    float band = smoothstep( -0.2, 0.0, d ) * smoothstep( 0.03, 0.0, d );
    c = vec4( vTint.rgb * band * vTint.a, band * 0.12 ) * ( 1.0 - vT ) * ( 1.0 - vT );
  } else if ( vKind < 2.5 ) {
    float d = abs( r - mix( 0.9, 0.35, 1.0 - pow( 1.0 - vT, 3.0 ) ) );
    float w = max( fwidth( r ), 0.045 );
    c = vec4( vTint.rgb, 0.6 ) * ( smoothstep( w * 1.8, w * 0.7, d ) + smoothstep( 0.13, 0.08, r ) ) * vTint.a * ( 1.0 - vT );
  } else if ( vKind < 3.5 ) {
    float w = max( fwidth( r ) * 1.2, 0.008 );
    float dash = smoothstep( 0.0, 0.15, abs( fract( atan( vUv.y, vUv.x ) * 6.3662 + vAge * 0.2 ) - 0.5 ) - 0.1 );
    c = vec4( vTint.rgb, 0.5 ) * smoothstep( w * 2.0, w, abs( r - 0.96 ) ) * dash * vTint.a * sin( vT * 3.1416 ) * smoothstep( 1.5, 6.0, vDepth );
  } else {
    float g = max( 0.0, 1.0 - r );
    c = vec4( vTint.rgb * g * g * vTint.a * ( 1.0 - vT ), 0.0 );
  }
  #ifdef BARES
  // Not through what stands before it.
  float seen = vLens.y / ( texture2D( sceneDepth, gl_FragCoord.xy / canvas ).r * 2.0 - 1.0 + vLens.x );
  if ( seen < vDepth - 0.1 ) discard;
  #endif
  if ( c.a + c.r + c.g + c.b < 0.003 ) discard;
  c.rgb = mix( fogColor * c.a, c.rgb, haze );
  gl_FragColor = c;
}`;

const TRACK_FRAGMENT = /* glsl */ `
${NOISE}
uniform vec3 fogColor; uniform float fogDensity; uniform vec3 sunLight; uniform vec3 skyLight;
varying vec2 vUv; varying float vKind; varying float vT; varying float vAge; varying vec4 vTint; varying float vDepth; varying vec2 vWorld;
void main() {
  // Two bands; tracked vehicles leave cleats, wheeled ones a finer tread.
  float x = abs( vUv.x );
  float band = smoothstep( vTint.r - 0.05, vTint.r, x ) * smoothstep( 1.0, 0.94, x );
  float cleat = smoothstep( 0.2, 0.45, abs( fract( vUv.y * vTint.g ) - 0.5 ) );
  float far = clamp( fwidth( vUv.y * vTint.g ) * 1.5, 0.0, 1.0 );
  float a = band * mix( 0.45 + 0.55 * cleat, 0.72, far ) * ( 0.65 + 0.5 * noise( vWorld * 6.0 ) ) * vTint.a * ( 1.0 - smoothstep( 0.4, 1.0, vT ) );
  if ( a < 0.004 ) discard;
  float haze = exp( -fogDensity * fogDensity * vDepth * vDepth );
  gl_FragColor = vec4( mix( fogColor, vec3( 0.075, 0.058, 0.042 ) * ( sunLight + skyLight ), haze ) * a, a );
}`;

/** Vertices in a ring buffer; each shape is written once and fades by its age. */
class MarkMesh {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  protected readonly data: Float32Array;
  private readonly buffer: InterleavedBuffer;
  /** Indices per shape. */
  private readonly indices: number;
  private head = 0;
  private until = -1e6;
  private used = 0;

  constructor(
    private readonly shapes: number,
    private readonly verts: number,
    index: BufferAttribute,
    air: AirUniforms,
    fragmentShader: string,
    renderOrder: number,
  ) {
    this.indices = index.count / shapes;
    this.data = new Float32Array(shapes * verts * STRIDE);
    for (let i = 5; i < this.data.length; i += STRIDE) this.data[i] = -1e6;
    this.buffer = new InterleavedBuffer(this.data, STRIDE);
    this.buffer.setUsage(DynamicDrawUsage);
    const geometry = new BufferGeometry();
    geometry.setAttribute('aAt', new InterleavedBufferAttribute(this.buffer, 3, 0));
    geometry.setAttribute('aFace', new InterleavedBufferAttribute(this.buffer, 4, 3));
    geometry.setAttribute('aKind', new InterleavedBufferAttribute(this.buffer, 1, 7));
    geometry.setAttribute('aTint', new InterleavedBufferAttribute(this.buffer, 4, 8));
    geometry.setIndex(index);
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        vertexShader: VERTEX,
        fragmentShader,
        uniforms: { ...air },
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -4,
        blending: CustomBlending,
        blendSrc: OneFactor,
        blendDst: OneMinusSrcAlphaFactor,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
    this.mesh.visible = false;
  }

  /** Draw no more of the buffer than holds marks. */
  trim(now: number): void {
    if (now > this.until) this.head = this.used = 0;
    this.mesh.visible = this.used > 0;
    this.mesh.geometry.setDrawRange(0, this.used * this.indices);
  }

  /** Offset of the next shape's first float; it will be uploaded. */
  protected claim(now: number, life: number): number {
    this.until = Math.max(this.until, now + life);
    this.used = Math.max(this.used, this.head + 1);
    const size = this.verts * STRIDE;
    const at = this.head * size;
    this.head = (this.head + 1) % this.shapes;
    this.buffer.addUpdateRange(at, size);
    this.buffer.needsUpdate = true;
    return at;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

function gridIndex(count: number, GRID: number): BufferAttribute {
  const VERTS = GRID * GRID;
  const index = new Uint32Array(count * (GRID - 1) * (GRID - 1) * 6);
  let n = 0;
  for (let c = 0; c < count; c++) {
    for (let j = 0; j < GRID - 1; j++) {
      for (let i = 0; i < GRID - 1; i++) {
        const a = c * VERTS + j * GRID + i;
        index.set([a, a + GRID, a + 1, a + 1, a + GRID, a + GRID + 1], n);
        n += 6;
      }
    }
  }
  return new BufferAttribute(index, 1);
}

export class GroundMarks extends MarkMesh {
  constructor(
    count: number,
    air: AirUniforms,
    private readonly terrain: () => Terrain,
    private readonly grid = GRID,
    renderOrder = 6,
    fog?: FogUniforms,
  ) {
    super(count, grid * grid, gridIndex(count, grid), air, FRAGMENT, renderOrder);
    if (!fog) return;
    const { material } = this.mesh;
    material.defines = { FOGGED: '' };
    const { uTiles, uSize, uDaylight, uAtEyeLevel, uMapped } = fog;
    Object.assign(material.uniforms, { uTiles, uSize, uDaylight, uAtEyeLevel, uMapped });
  }

  /** `afloat`: it lies on the water and ends at the shore, whatever stands within it. */
  add(kind: number, now: number, x: number, z: number, radius: number, life: number, r: number, g: number, b: number, alpha: number, afloat = false): void {
    const terrain = this.terrain();
    const { data: d, grid } = this;
    // Wide rings span bumps between their vertices: they float a little higher.
    const lift = LIFT + (kind === SCORCH ? 0.012 : 0.09) * ((2 * radius) / (grid - 1));
    let o = this.claim(now, life);
    for (let j = 0; j < grid; j++) {
      for (let i = 0; i < grid; i++) {
        const u = (i / (grid - 1)) * 2 - 1;
        const v = (j / (grid - 1)) * 2 - 1;
        const px = x + u * radius;
        const pz = z + v * radius;
        const ground = terrain.heightAt(px, pz);
        d[o] = px;
        d[o + 1] = (afloat ? terrain.waterLevel : Math.max(ground, terrain.waterLevel)) + lift;
        d[o + 2] = pz;
        d[o + 3] = u;
        d[o + 4] = v;
        d[o + 5] = now;
        d[o + 6] = life;
        d[o + 7] = kind;
        d[o + 8] = r;
        d[o + 9] = g;
        d[o + 10] = b;
        d[o + 11] = afloat ? alpha * Math.min(1, Math.max(0, (terrain.waterLevel - ground) / SHORE)) : alpha;
        o += STRIDE;
      }
    }
  }
}

/** Scorches: many, for minutes. Where the ground is burnt already nothing is laid over it, so that a long fight does not use them up on one spot. */
export class Scars extends GroundMarks {
  /** Of each one laid: x, z, radius, and when it has faded by half. */
  private readonly laid: Float32Array;
  private next = 0;
  /** Drawn into the cover of the picture (ModuleContext.veils): the snow painted over the ground leaves burnt places bare. */
  readonly bare: Mesh<BufferGeometry, ShaderMaterial>;

  constructor(
    private readonly most: number,
    air: AirUniforms,
    terrain: () => Terrain,
    sceneDepth: Texture,
    fog?: FogUniforms,
  ) {
    super(most, air, terrain, SCAR_GRID, 5.5, fog);
    this.laid = new Float32Array(most * 4);
    const material = this.mesh.material.clone();
    material.defines = { ...material.defines, BARES: '' };
    material.uniforms = { ...this.mesh.material.uniforms, sceneDepth: { value: sceneDepth }, canvas: { value: new Vector2(1, 1) } };
    material.depthTest = false;
    this.bare = new Mesh(this.mesh.geometry, material);
    this.bare.frustumCulled = false;
    this.bare.visible = false;
    this.bare.onBeforeRender = (renderer) => {
      const target = renderer.getRenderTarget();
      if (target) material.uniforms.canvas.value.set(target.width, target.height);
    };
  }

  /** After `trim`; `snow` lies on the ground, 0..1. */
  thaw(snow: number): void {
    this.bare.visible = this.mesh.visible && snow > 0.01;
  }

  override dispose(): void {
    super.dispose();
    this.bare.material.dispose();
  }

  /** `pit` 0..1 = how deep the blast has dug; `earth` = brightness of what it has thrown up, `snow` = how much of that is snow. */
  burn(now: number, x: number, z: number, radius: number, life: number, ember: number, pit: number, earth: number, snow: number): void {
    const { laid } = this;
    for (let i = 0; i < laid.length; i += 4) if (laid[i + 3] > now && laid[i + 2] >= radius * 0.85 && Math.hypot(laid[i] - x, laid[i + 1] - z) < laid[i + 2] * 0.4) return;
    const o = this.next * 4;
    this.next = (this.next + 1) % this.most;
    laid[o] = x;
    laid[o + 1] = z;
    laid[o + 2] = radius;
    laid[o + 3] = now + life * 0.6;
    this.add(SCORCH, now, x, z, radius, life, ember, earth, snow, pit);
  }
}

function quadIndex(count: number): BufferAttribute {
  const index = new Uint32Array(count * 6);
  for (let c = 0; c < count; c++) index.set([c * 4, c * 4 + 1, c * 4 + 2, c * 4 + 2, c * 4 + 1, c * 4 + 3], c * 6);
  return new BufferAttribute(index, 1);
}

export class TrackMarks extends MarkMesh {
  constructor(
    count: number,
    air: AirUniforms,
    private readonly terrain: () => Terrain,
  ) {
    super(count, 4, quadIndex(count), air, TRACK_FRAGMENT, 5);
  }

  /** One stretch from (x0, z0) to (x1, z1). `inner` = where the bands start, 0..1 of the half width. */
  add(now: number, x0: number, z0: number, x1: number, z1: number, half: number, inner: number, cleats: number, along: number, life: number, alpha: number): void {
    const terrain = this.terrain();
    const length = Math.hypot(x1 - x0, z1 - z0) || 1;
    const sx = (-(z1 - z0) / length) * half;
    const sz = ((x1 - x0) / length) * half;
    const d = this.data;
    let o = this.claim(now, life);
    for (let k = 0; k < 4; k++) {
      const end = k >> 1;
      const side = (k & 1) * 2 - 1;
      const px = (end ? x1 : x0) + sx * side;
      const pz = (end ? z1 : z0) + sz * side;
      d[o] = px;
      d[o + 1] = terrain.heightAt(px, pz) + LIFT * 0.7;
      d[o + 2] = pz;
      d[o + 3] = side;
      d[o + 4] = along + end * length;
      d[o + 5] = now;
      d[o + 6] = life;
      d[o + 7] = 0;
      d[o + 8] = inner;
      d[o + 9] = cleats;
      d[o + 10] = 0;
      d[o + 11] = alpha;
      o += STRIDE;
    }
  }
}
