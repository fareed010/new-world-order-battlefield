/** What comes down or blows past: rain, snow and sand in a box of air that travels with the eye. */

import { Color, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, NormalBlending, PlaneGeometry, ShaderMaterial, Vector3 } from 'three';
import type { Frame, ModuleContext, Quality } from '../contract';
import type { Weather } from './weather';

const COUNT: Readonly<Record<Quality, number>> = { low: 1600, medium: 4000, high: 7000 };

type Kind = 'rain' | 'snow' | 'dust';

interface Style {
  /** Tiles per second. */
  velocity: readonly [number, number, number];
  /** Length and least width in tiles of one of them. */
  length: number;
  width: number;
  /** Tiles it swings to the side. */
  sway: number;
  alpha: number;
  /** Colour against the haze behind it. */
  tint: readonly [number, number, number];
}

const STYLES: Readonly<Record<Kind, Style>> = {
  rain: { velocity: [1.5, -11, 1.1], length: 0.4, width: 0.0052, sway: 0, alpha: 0.33, tint: [1.6, 1.66, 1.72] },
  snow: { velocity: [0.5, -0.95, 0.36], length: 0, width: 0.013, sway: 0.16, alpha: 0.85, tint: [1.75, 1.8, 1.9] },
  dust: { velocity: [7.4, -0.15, 5.35], length: 0.1, width: 0.007, sway: 0.16, alpha: 0.5, tint: [1.35, 1.2, 0.95] },
};

const VERTEX = /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uBox;
uniform vec3 uShift;
uniform vec3 uCentre;
uniform vec3 uWay;
uniform float uLength;
uniform float uWidth;
uniform float uSway;
uniform float uPixel;
uniform float uScale;
uniform float uGrain;
varying vec2 vAcross;
varying float vShow;
void main() {
  vec3 from = uCentre - uBox * 0.5;
  vec3 at = aSeed.xyz * uBox + uShift * ( 0.82 + 0.36 * aSeed.w );
  at.xz += uSway * uScale * sin( vec2( 0.9, 1.1 ) * uShift.y * ( 0.7 + aSeed.w ) + aSeed.yx * 40.0 );
  at = mod( at - from, uBox ) + from;
  vec3 out3 = at - cameraPosition;
  float far = length( out3 );
  vec3 edge = abs( at - uCentre ) / ( uBox * 0.5 );
  vShow = smoothstep( 0.8, 3.0, far / uScale ) * ( 1.0 - smoothstep( 0.7, 1.0, max( edge.x, max( edge.y, edge.z ) ) ) );
  vec3 along = uLength > 0.0 ? uWay : normalize( vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] ) );
  vec3 side = normalize( cross( along, out3 ) );
  // Never thinner than a pixel, only fainter: thin lines would break up into dots.
  float size = uWidth * uGrain * ( 0.7 + 0.6 * aSeed.w );
  float wide = max( size, far * uPixel * 0.7 );
  vShow *= size / wide;
  float tall = uLength > 0.0 ? uLength * uGrain * ( 0.6 + 0.8 * aSeed.x ) * 0.5 : wide;
  vAcross = position.xy * 2.0;
  gl_Position = projectionMatrix * viewMatrix * vec4( at + side * vAcross.x * wide + along * vAcross.y * tall, 1.0 );
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
uniform float uAlpha;
uniform float uLength;
varying vec2 vAcross;
varying float vShow;
void main() {
  float a = uLength > 0.0 ? ( 1.0 - vAcross.x * vAcross.x ) * ( 1.0 - vAcross.y * vAcross.y ) : smoothstep( 1.0, 0.25, length( vAcross ) );
  gl_FragColor = vec4( uColor, a * vShow * uAlpha );
}`;

export class Fall {
  readonly object = new Group();
  private readonly parts: { kind: Kind; mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>; shift: Vector3 }[] = [];
  private readonly ahead = new Vector3();
  private readonly count: number;
  private share = 1;

  constructor(private readonly ctx: ModuleContext) {
    this.count = COUNT[ctx.quality];
    const plane = new PlaneGeometry(1, 1);
    const seeds = new Float32Array(this.count * 4);
    for (let i = 0, h = 0x9e3779b9; i < seeds.length; i++) {
      h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) + 0x6d2b79f5;
      seeds[i] = ((h ^ (h >>> 14)) >>> 0) / 4294967296;
    }
    for (const kind of ['rain', 'snow', 'dust'] as const) {
      const s = STYLES[kind];
      const geometry = new InstancedBufferGeometry();
      geometry.setIndex(plane.index);
      geometry.setAttribute('position', plane.attributes.position);
      geometry.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4));
      const mesh = new Mesh(
        geometry,
        new ShaderMaterial({
          vertexShader: VERTEX,
          fragmentShader: FRAGMENT,
          transparent: true,
          depthWrite: false,
          side: DoubleSide,
          fog: false,
          blending: NormalBlending,
          uniforms: {
            uBox: { value: new Vector3() },
            uShift: { value: new Vector3() },
            uCentre: { value: new Vector3() },
            uWay: { value: new Vector3(...s.velocity).normalize() },
            uLength: { value: s.length },
            uWidth: { value: s.width },
            uSway: { value: s.sway },
            uPixel: { value: 0.001 },
            uScale: { value: 1 },
            uGrain: { value: 1 },
            uColor: { value: new Color() },
            uAlpha: { value: s.alpha },
          },
        }),
      );
      mesh.frustumCulled = false;
      mesh.renderOrder = 20;
      mesh.visible = false;
      this.parts.push({ kind, mesh, shift: mesh.material.uniforms.uShift.value });
      this.object.add(mesh);
    }
  }

  lighten(level: 0 | 1 | 2): void {
    this.share = [1, 0.65, 0.4][level];
  }

  update(frame: Frame, weather: Readonly<Weather>, haze: Readonly<Color>, amount: number): void {
    const { camera, dt, viewH, dpr } = frame;
    const height = Math.max(0, camera.position.y - this.ctx.terrain.heightAt(camera.position.x, camera.position.z));
    // From above the same drops fill a larger box; so high up that they would be specks, there are none.
    const scale = Math.max(1, height / 5);
    const near = 1 - Math.min(1, Math.max(0, (height - 45) / 30));
    camera.getWorldDirection(this.ahead);
    for (const { kind, mesh, shift } of this.parts) {
      // Seen from above, sand on the wind would pass for rain; the streamers on the ground show it there.
      const strength = weather[kind] * near * amount * (kind === 'dust' ? 1 - Math.min(1, Math.max(0, (height - 6) / 6)) : 1);
      mesh.visible = strength > 0.02 && !frame.reducedMotion;
      if (!mesh.visible) continue;
      const u = mesh.material.uniforms;
      const s = STYLES[kind];
      const v = s.velocity;
      shift.x += v[0] * dt * scale;
      shift.y += v[1] * dt * scale;
      shift.z += v[2] * dt * scale;
      const box = (kind === 'rain' ? 15 : 11) * scale;
      u.uBox.value.set(box, box * 0.7, box);
      u.uCentre.value.copy(camera.position).addScaledVector(this.ahead, box * 0.38);
      u.uPixel.value = 2 / (camera.projectionMatrix.elements[5] * viewH * dpr);
      u.uScale.value = scale;
      u.uGrain.value = Math.sqrt(scale);
      u.uColor.value.setRGB(haze.r * s.tint[0], haze.g * s.tint[1], haze.b * s.tint[2]);
      mesh.geometry.instanceCount = Math.ceil(this.count * this.share * strength);
    }
  }

  dispose(): void {
    for (const { mesh } of this.parts) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  }
}
