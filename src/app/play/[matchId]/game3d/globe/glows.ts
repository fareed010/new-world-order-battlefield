/** Points of light on and above the Earth: the lamps of bases, gunfire, blasts and rocket trails. */

import { AddEquation, BufferAttribute, CustomBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, ShaderMaterial, SrcAlphaFactor, Vector2, ZeroFactor, type Vector3 } from 'three';

const MOST = 900;

export class Glows {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly at = new InstancedBufferAttribute(new Float32Array(MOST * 4), 4).setUsage(DynamicDrawUsage);
  private readonly tint = new InstancedBufferAttribute(new Float32Array(MOST * 3), 3).setUsage(DynamicDrawUsage);
  private readonly viewport = new Vector2(1, 1);
  private count = 0;

  constructor(order: number) {
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('at', this.at);
    g.setAttribute('tint', this.tint);
    this.mesh = new Mesh(
      g,
      new ShaderMaterial({
        name: 'earth-glows',
        transparent: true,
        depthTest: false,
        depthWrite: false,
        fog: false,
        blending: CustomBlending,
        blendEquation: AddEquation,
        blendSrc: SrcAlphaFactor,
        blendDst: OneFactor,
        blendSrcAlpha: ZeroFactor,
        blendDstAlpha: OneFactor,
        uniforms: { viewport: { value: this.viewport } },
        vertexShader: /* glsl */ `
attribute vec4 at;      // world place, radius in CSS pixels
attribute vec3 tint;
uniform vec2 viewport;  // CSS pixels
varying vec2 vAt;
varying vec3 vTint;
void main() {
  vAt = position.xy;
  vTint = tint;
  gl_Position = projectionMatrix * viewMatrix * vec4( at.xyz, 1.0 );
  gl_Position.xy += position.xy * at.w / viewport * 2.0 * gl_Position.w;
}`,
        fragmentShader: /* glsl */ `
varying vec2 vAt;
varying vec3 vTint;
void main() {
  float r2 = dot( vAt, vAt );
  if ( r2 > 1.0 ) discard;
  float edge = 1.0 - r2;
  gl_FragColor = vec4( vTint * ( exp( -r2 * 26.0 ) * 1.6 + exp( -r2 * 6.0 ) * 0.35 ) * edge, 1.0 );
}`,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = order;
  }

  begin(viewW: number, viewH: number): void {
    this.count = 0;
    this.viewport.set(viewW, viewH);
  }

  /** `radius` in CSS pixels; colour is light, so more than 1 is brighter. */
  add(at: Readonly<Vector3>, radius: number, r: number, g: number, b: number): void {
    if (this.count >= MOST || r + g + b <= 0.003) return;
    this.at.setXYZW(this.count, at.x, at.y, at.z, radius);
    this.tint.setXYZ(this.count, r, g, b);
    this.count++;
  }

  end(): void {
    for (const a of [this.at, this.tint]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.count * a.itemSize);
      a.needsUpdate = this.count > 0;
    }
    this.mesh.geometry.instanceCount = this.count;
    this.mesh.visible = this.count > 0;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
