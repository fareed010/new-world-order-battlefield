/** Post pass over the finished scene: drifting cloud shadows and, at high quality, ambient occlusion. */

import {
  DepthTexture,
  HalfFloatType,
  LinearFilter,
  Matrix4,
  NoBlending,
  RedFormat,
  ShaderMaterial,
  UnsignedIntType,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type PerspectiveCamera,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

const VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }`;

const VIEW_POSITION = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tDepth;
uniform mat4 unproject;
vec3 viewAt( vec2 uv ) {
  vec4 p = unproject * vec4( vec3( uv, textureLod( tDepth, uv, 0.0 ).r ) * 2.0 - 1.0, 1.0 );
  return p.xyz / p.w;
}`;

const OCCLUSION = /* glsl */ `
${VIEW_POSITION}
uniform vec2 texel;
uniform float focal;
uniform float radius;
const int TAPS = 14;
void main() {
  vec3 p = viewAt( vUv );
  gl_FragColor = vec4( 1.0 );
  if ( p.z < -260.0 ) return;
  vec3 r = viewAt( vUv + vec2( texel.x, 0.0 ) ) - p, l = p - viewAt( vUv - vec2( texel.x, 0.0 ) );
  vec3 u = viewAt( vUv + vec2( 0.0, texel.y ) ) - p, d = p - viewAt( vUv - vec2( 0.0, texel.y ) );
  vec3 n = normalize( cross( abs( r.z ) < abs( l.z ) ? r : l, abs( u.z ) < abs( d.z ) ? u : d ) );
  float reach = min( focal * radius / -p.z, 0.14 );
  if ( reach < texel.y * 1.5 ) return;
  float turn = 6.2831 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
  float sum = 0.0;
  for ( int i = 0; i < TAPS; i ++ ) {
    float k = ( float( i ) + 0.5 ) / float( TAPS );
    float a = turn + float( i ) * 2.39996;
    vec3 v = viewAt( vUv + vec2( cos( a ) * texel.x / texel.y, sin( a ) ) * reach * k ) - p;
    float d2 = dot( v, v );
    float near = max( 0.0, 1.0 - d2 / ( radius * radius ) );
    sum += near * near * max( 0.0, dot( v, n ) - 0.004 * -p.z ) / ( sqrt( d2 ) + 0.01 );
  }
  gl_FragColor.r = clamp( 1.0 - 2.6 * sum / float( TAPS ), 0.0, 1.0 );
}`;

const COMPOSITE = /* glsl */ `
${VIEW_POSITION}
uniform sampler2D tDiffuse;
uniform sampler2D tNoise;
uniform mat4 cameraWorld;
uniform vec4 clouds; // drift x, drift z, strength, cover
uniform vec2 slant;
#ifdef OCCLUSION
uniform sampler2D tOcclusion;
uniform vec2 texel;
float occlusion( float z ) {
  float sum = 0.0, weight = 0.0;
  for ( int y = -2; y <= 2; y ++ ) for ( int x = -2; x <= 2; x ++ ) {
    vec2 uv = vUv + vec2( x, y ) * texel;
    float w = 1.0 / ( 0.02 + abs( viewAt( uv ).z - z ) / -z * 12.0 );
    sum += w * textureLod( tOcclusion, uv, 0.0 ).r;
    weight += w;
  }
  return sum / weight;
}
#endif
void main() {
  vec4 color = texture2D( tDiffuse, vUv );
  float depth = textureLod( tDepth, vUv, 0.0 ).r;
  if ( depth < 0.999999 ) {
    vec3 p = viewAt( vUv );
    vec3 w = ( cameraWorld * vec4( p, 1.0 ) ).xyz;
    // Fire and glints shine through.
    float dim = 1.0 - smoothstep( 1.2, 3.0, max( color.r, max( color.g, color.b ) ) );
    vec2 q = ( w.xz + slant * w.y - clouds.xy ) / 150.0;
    float c = texture2D( tNoise, q ).r * 0.8 + texture2D( tNoise, q * 3.1 + 0.37 ).r * 0.2;
    float shade = smoothstep( clouds.w, clouds.w + 0.16, c ) * clouds.z * dim;
    color.rgb *= mix( vec3( 1.0 ), vec3( 0.42, 0.48, 0.58 ), shade );
    #ifdef OCCLUSION
    float o = mix( 1.0, occlusion( p.z ), dim * smoothstep( 260.0, 120.0, -p.z ) );
    color.rgb *= mix( vec3( o ), vec3( 1.0 ), 0.12 * ( 1.0 - o ) );
    #endif
  }
  // Grade: a little more contrast about mid grey and richer colour, ahead of the soft film curve.
  color.rgb = 0.18 * pow( max( color.rgb, 0.0 ) / 0.18, vec3( 1.13 ) );
  color.rgb = max( vec3( 0.0 ), mix( vec3( dot( color.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) ), color.rgb, 1.14 ) );
  gl_FragColor = color;
}`;

const NO_FILTER = { depthTest: false, depthWrite: false, blending: NoBlending } as const;

export class AirPass extends Pass {
  /** Cloud drift x, z in tiles; shadow strength 0..1; noise level above which there is cloud. */
  readonly clouds = new Vector4(0, 0, 0.6, 0.55);
  private readonly slant = new Vector2();
  private readonly inverse = new Matrix4();
  private readonly texel = new Vector2();
  private readonly target: WebGLRenderTarget | null;
  private readonly occlusion: ShaderMaterial | null;
  private readonly composite: ShaderMaterial;
  private readonly quad: FullScreenQuad;

  constructor(
    private readonly camera: PerspectiveCamera,
    noise: Texture,
    withOcclusion: boolean,
  ) {
    super();
    const depth = { tDepth: { value: null }, unproject: { value: this.inverse } };
    this.target = withOcclusion ? new WebGLRenderTarget(1, 1, { type: HalfFloatType, format: RedFormat, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }) : null;
    this.occlusion = withOcclusion
      ? new ShaderMaterial({ ...NO_FILTER, vertexShader: VERTEX, fragmentShader: OCCLUSION, uniforms: { ...depth, texel: { value: this.texel }, focal: { value: 1 }, radius: { value: 0.55 } } })
      : null;
    this.composite = new ShaderMaterial({
      ...NO_FILTER,
      defines: withOcclusion ? { OCCLUSION: '' } : {},
      vertexShader: VERTEX,
      fragmentShader: COMPOSITE,
      uniforms: {
        tDepth: { value: null },
        unproject: { value: this.inverse },
        tDiffuse: { value: null },
        tNoise: { value: noise },
        cameraWorld: { value: camera.matrixWorld },
        clouds: { value: this.clouds },
        slant: { value: this.slant },
        tOcclusion: { value: this.target?.texture ?? null },
        texel: { value: this.texel },
      },
    });
    this.quad = new FullScreenQuad(this.composite);
  }

  /** Clouds stand high along the sun's direction, so shadows shift with height on the ground. */
  setSun(sun: Readonly<Vector3>): void {
    const up = Math.max(0.2, sun.y);
    this.slant.set(-sun.x / up, -sun.z / up);
  }

  override setSize(width: number, height: number): void {
    const w = Math.max(1, Math.ceil(width / 2));
    const h = Math.max(1, Math.ceil(height / 2));
    this.target?.setSize(w, h);
    this.texel.set(1 / w, 1 / h);
  }

  override render(renderer: WebGLRenderer, writeBuffer: WebGLRenderTarget, readBuffer: WebGLRenderTarget): void {
    // The composer's buffers come without a readable depth; give both one the first time they pass through.
    keepDepth(writeBuffer);
    keepDepth(readBuffer);
    this.inverse.copy(this.camera.projectionMatrixInverse);
    if (this.occlusion && this.target) {
      const u = this.occlusion.uniforms;
      u.tDepth.value = readBuffer.depthTexture;
      u.focal.value = this.camera.projectionMatrix.elements[5] / 2;
      this.quad.material = this.occlusion;
      renderer.setRenderTarget(this.target);
      this.quad.render(renderer);
    }
    const u = this.composite.uniforms;
    u.tDepth.value = readBuffer.depthTexture;
    u.tDiffuse.value = readBuffer.texture;
    this.quad.material = this.composite;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  override dispose(): void {
    this.target?.dispose();
    this.occlusion?.dispose();
    this.composite.dispose();
    this.quad.dispose();
  }
}

function keepDepth(target: WebGLRenderTarget): void {
  if (target.depthTexture) return;
  target.depthTexture = new DepthTexture(target.width, target.height, UnsignedIntType);
  // Rebuilds the framebuffer on its next use, with the depth texture attached.
  target.dispose();
}
