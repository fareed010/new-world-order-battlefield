/** Lightning bolts and the beam from orbit: glowing ribbons that always face the eye. */

import { AdditiveBlending, BufferAttribute, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, ShaderMaterial } from 'three';
import type { AirUniforms } from './particles';

const SEGMENTS = 24;

const VERTEX = /* glsl */ `
attribute vec4 aFrom; attribute vec4 aTo; attribute vec4 aTint; attribute vec2 aForm;
uniform float time;
varying float vSide; varying float vT; varying float vAlong; varying vec4 vTint; varying float vJag;
float hash( float n ) { return fract( sin( n * 127.1 ) * 43758.5453 ) * 2.0 - 1.0; }
void main() {
  float age = time - aFrom.w;
  vT = age / aTo.w;
  gl_Position = vec4( 0.0, 0.0, 9.0, 1.0 );
  if ( age < 0.0 || vT >= 1.0 ) return;
  vec3 axis = aTo.xyz - aFrom.xyz;
  vec3 p = mix( aFrom.xyz, aTo.xyz, position.x );
  float i = floor( position.x * ${SEGMENTS}.0 + 0.5 ), seed = aForm.y;
  float loose = sin( position.x * 3.1416 );
  p += ( vec3( hash( i + seed ), hash( i * 1.7 + seed + 9.0 ) * 0.3, hash( i * 2.3 + seed + 31.0 ) ) * 0.5
       + vec3( hash( floor( i / 5.0 ) + seed + 50.0 ), 0.0, hash( floor( i / 5.0 ) + seed + 70.0 ) ) ) * aTint.w * loose;
  vec3 side = normalize( cross( axis, cameraPosition - p ) );
  float away = length( cameraPosition - p );
  p += side * position.y * max( aForm.x, away * 0.0016 );
  vSide = position.y; vAlong = position.x; vTint = aTint; vJag = aTint.w;
  gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
}`;

const FRAGMENT = /* glsl */ `
uniform float time;
varying float vSide; varying float vT; varying float vAlong; varying vec4 vTint; varying float vJag;
void main() {
  float s = 1.0 - abs( vSide );
  float core = smoothstep( 0.72, 0.95, s );
  float life = vJag > 0.0 ? ( 1.0 - vT ) * step( 0.25, fract( vT * 3.0 + 0.3 ) ) : smoothstep( 0.0, 0.06, vT ) * pow( 1.0 - vT, 1.4 ) * ( 0.9 + 0.1 * sin( vAlong * 90.0 + time * 60.0 ) );
  gl_FragColor = vec4( ( vTint.rgb * s * s * s + vec3( 1.0 ) * core * 6.0 ) * life, 1.0 );
}`;

export class Beams {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly from: InstancedBufferAttribute;
  private readonly to: InstancedBufferAttribute;
  private readonly tint: InstancedBufferAttribute;
  private readonly form: InstancedBufferAttribute;
  private head = 0;

  constructor(
    private readonly count: number,
    air: AirUniforms,
  ) {
    const strip = new Float32Array((SEGMENTS + 1) * 6);
    const index: number[] = [];
    for (let i = 0; i <= SEGMENTS; i++) {
      strip.set([i / SEGMENTS, -1, 0, i / SEGMENTS, 1, 0], i * 6);
      if (i < SEGMENTS) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    }
    const geometry = new InstancedBufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(strip, 3));
    geometry.setIndex(index);
    const make = (name: string, size: number) => {
      const a = new InstancedBufferAttribute(new Float32Array(count * size), size);
      a.setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, a);
      return a;
    };
    this.from = make('aFrom', 4);
    this.to = make('aTo', 4);
    this.tint = make('aTint', 4);
    this.form = make('aForm', 2);
    for (let i = 0; i < count; i++) this.from.setW(i, -1e6);
    geometry.instanceCount = count;
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({ vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { time: air.time }, transparent: true, depthWrite: false, side: 2, blending: AdditiveBlending }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 21;
  }

  /** `jag` = how far a bolt strays from the straight line in tiles; 0 = a steady beam. */
  add(now: number, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, life: number, width: number, jag: number, r: number, g: number, b: number): void {
    const i = this.head;
    this.head = (i + 1) % this.count;
    this.from.setXYZW(i, x0, y0, z0, now);
    this.to.setXYZW(i, x1, y1, z1, life);
    this.tint.setXYZW(i, r, g, b, jag);
    this.form.setXY(i, width, (now * 13.7 + i * 3.1) % 97);
    this.from.needsUpdate = this.to.needsUpdate = this.tint.needsUpdate = this.form.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}
