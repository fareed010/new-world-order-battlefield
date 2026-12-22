/** Post pass: the picture trembles in the hot air over fires. It runs only while there is one in sight. */

import { NoBlending, ShaderMaterial, Vector3, Vector4, type PerspectiveCamera, type Texture, type WebGLRenderer, type WebGLRenderTarget } from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';

const SLOTS = 6;
/** Farthest a place in the picture moves, as a share of its height: two pixels on a laptop, so a target stays where it is. */
export const MOST_SHIFT = 0.0024;
/** Smaller on the screen than this share of its height, nobody would see it. */
const LEAST = 0.012;

const FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tDiffuse; uniform sampler2D tDepth;
uniform vec4 fires[ ${SLOTS} ]; uniform float deep[ ${SLOTS} ]; uniform int count;
uniform vec4 keep; uniform vec2 lens; uniform float aspect; uniform float time;
void main() {
  float far = lens.y / ( texture2D( tDepth, vUv ).r * 2.0 - 1.0 + lens.x );
  float hot = 0.0;
  for ( int i = 0; i < ${SLOTS}; i ++ ) {
    if ( i >= count ) break;
    vec4 f = fires[ i ];
    // A column that leans on the flame and thins out above it.
    vec2 d = ( vUv - f.xy ) * vec2( aspect, 1.0 ) / f.z;
    float tall = d.y > 0.0 ? d.y / 3.2 : d.y * 1.6;
    float body = max( 0.0, 1.0 - d.x * d.x / ( 1.0 + max( d.y, 0.0 ) * 0.35 ) - tall * tall );
    hot += body * f.w * step( deep[ i ], far );
  }
  vec2 k = ( vUv - keep.xy ) * vec2( aspect, 1.0 ) / keep.z;
  hot = min( hot, 1.0 ) * ( 1.0 - keep.w * ( 1.0 - smoothstep( 0.8, 1.6, length( k ) ) ) );
  vec2 p = vUv * vec2( aspect, 1.0 );
  vec2 wave = vec2(
    sin( p.y * 150.0 - time * 11.0 + sin( p.x * 90.0 + time * 3.1 ) * 1.6 ) + 0.6 * sin( p.y * 310.0 - time * 17.0 + p.x * 120.0 ),
    0.6 * sin( p.y * 210.0 - time * 14.0 + p.x * 170.0 ) );
  gl_FragColor = texture2D( tDiffuse, vUv + wave / 1.6 * hot * ${MOST_SHIFT.toFixed(5)} * vec2( 1.0 / aspect, 1.0 ) );
}`;

export class Shimmer extends Pass {
  /** The aimed-at place that is left alone: canvas uv, radius as a share of the height, how much. */
  readonly keep = new Vector4(0, 0, 1, 0);
  /** Switched off for a slow machine. */
  allowed = true;
  private readonly fires = Array.from({ length: SLOTS }, () => new Vector4());
  private readonly deep = new Array<number>(SLOTS).fill(0);
  private readonly at = new Vector3();
  private count = 0;
  private readonly material: ShaderMaterial;
  private readonly quad: FullScreenQuad;

  constructor(
    private readonly camera: PerspectiveCamera,
    sceneDepth: Texture,
  ) {
    super();
    this.enabled = false;
    this.material = new ShaderMaterial({
      name: 'FxShimmer',
      depthTest: false,
      depthWrite: false,
      blending: NoBlending,
      vertexShader: 'varying vec2 vUv;\nvoid main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
      fragmentShader: FRAGMENT,
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: sceneDepth },
        fires: { value: this.fires },
        deep: { value: this.deep },
        count: { value: 0 },
        keep: { value: this.keep },
        lens: { value: [0, 0] },
        aspect: { value: 1 },
        time: { value: 0 },
      },
    });
    this.quad = new FullScreenQuad(this.material);
  }

  /** Forget the last frame's fires. */
  begin(): void {
    this.count = 0;
  }

  /** Something burns here, `size` tiles across, at 0..1 of its strength. The largest in the picture are kept. */
  offer(x: number, y: number, z: number, size: number, strength: number): void {
    if (!this.allowed) return;
    const { projectionMatrix: lens, matrixWorldInverse } = this.camera;
    const p = this.at.set(x, y, z).applyMatrix4(matrixWorldInverse);
    const away = -p.z;
    if (away < 0.5) return;
    const radius = Math.min(0.16, (size * lens.elements[5] * 0.5) / away);
    if (radius < LEAST) return;
    p.applyMatrix4(lens);
    if (Math.abs(p.x) > 1.2 || p.y > 1.1 || p.y < -1.6) return;
    let slot = this.count;
    if (slot === SLOTS) {
      slot = 0;
      for (let i = 1; i < SLOTS; i++) if (this.fires[i].z < this.fires[slot].z) slot = i;
      if (this.fires[slot].z >= radius) return;
    } else this.count++;
    this.fires[slot].set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5, radius, strength);
    // What stands before the fire is seen through cool air.
    this.deep[slot] = away - size;
  }

  end(now: number): void {
    this.enabled = this.allowed && this.count > 0;
    const u = this.material.uniforms;
    u.count.value = this.count;
    u.time.value = now % 1000;
    u.aspect.value = this.camera.aspect;
  }

  override render(renderer: WebGLRenderer, writeBuffer: WebGLRenderTarget, readBuffer: WebGLRenderTarget): void {
    const { elements } = this.camera.projectionMatrix;
    const u = this.material.uniforms;
    u.lens.value[0] = elements[10];
    u.lens.value[1] = elements[14];
    u.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  override dispose(): void {
    this.material.dispose();
    this.quad.dispose();
  }
}
