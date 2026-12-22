/**
 * Decoy flares: burning magnesium that falls from an aircraft under fire, each at the head of its own string of smoke.
 * A flare is written once when it leaves the aircraft; the shader works out where it and its smoke are by now.
 */

import { CustomBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial } from 'three';
import type { UnitPose } from '../contract';

/** Flares that can burn at once, and puffs of smoke behind each. */
const FLARES = 64;
const PUFFS = 26;
const EACH = PUFFS + 1;
/** Seconds a flare burns, and its smoke hangs on after that. */
const BURNS = 1.9;
const HANGS = 1.6;
/** Pairs in one salvo. */
const PAIRS = 3;

const VERTEX = /* glsl */ `
attribute vec4 aFrom;
attribute vec4 aSpeed;
uniform float now;
varying vec2 vAt;
varying float vCore;
varying float vShare;
varying float vLife;
void main() {
  float age = now - aFrom.w;
  float n = float(gl_InstanceID % ${EACH});
  vCore = n < 0.5 ? 1.0 : 0.0;
  float left = vCore > 0.5 ? age : (n / ${EACH}.0) * ${BURNS.toFixed(2)};
  float old = age - left;
  float span = vCore > 0.5 ? ${BURNS.toFixed(2)} : ${HANGS.toFixed(2)};
  vLife = vCore > 0.5 ? age / span : old / span;
  vAt = position.xy * 2.0;
  vShare = n / ${EACH}.0;
  if (age < 0.0 || old < 0.0 || vLife >= 1.0) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  // Thrown clear, then slowed by the air and falling at a steady rate.
  float run = (1.0 - exp(-1.5 * left)) / 1.5;
  vec3 at = aFrom.xyz + aSpeed.xyz * run + vec3(0.0, -0.55 * (left - run), 0.0);
  at.y += (1.0 - vCore) * old * 0.05;
  float size = vCore > 0.5 ? 0.13 * (0.85 + 0.15 * sin(now * 70.0 + aSpeed.w * 40.0)) : 0.04 + 0.12 * sqrt(old);
  vec4 view = modelViewMatrix * vec4(at, 1.0);
  view.xy += position.xy * 2.0 * size;
  gl_Position = projectionMatrix * view;
}`;

const FRAGMENT = /* glsl */ `
uniform float day;
varying vec2 vAt;
varying float vCore;
varying float vShare;
varying float vLife;
void main() {
  float r = length(vAt);
  if (r >= 1.0) discard;
  if (vCore > 0.5) {
    float fade = smoothstep(1.0, 0.75, vLife);
    float glow = pow(1.0 - r, 3.0);
    float heart = smoothstep(0.3, 0.12, r);
    gl_FragColor = vec4((vec3(1.0, 0.55, 0.2) * glow * 2.2 + vec3(1.0, 0.92, 0.75) * heart * 9.0) * fade, heart * fade);
    return;
  }
  float a = (1.0 - r * r) * (1.0 - r * r) * 0.3 * (1.0 - vLife) * smoothstep(0.0, 0.06, vLife);
  vec3 lit = mix(vec3(0.05), vec3(0.78), day) + vec3(1.0, 0.5, 0.2) * exp(-vLife * 14.0) * 1.2;
  gl_FragColor = vec4(lit * a, a);
}`;

export class Flares {
  readonly object: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly from = new InstancedBufferAttribute(new Float32Array(FLARES * EACH * 4), 4).setUsage(DynamicDrawUsage);
  private readonly speed = new InstancedBufferAttribute(new Float32Array(FLARES * EACH * 4), 4).setUsage(DynamicDrawUsage);
  private next = 0;
  private lastBorn = -100;

  constructor() {
    const quad = new PlaneGeometry(1, 1);
    const g = new InstancedBufferGeometry();
    g.setIndex(quad.getIndex());
    g.setAttribute('position', quad.getAttribute('position'));
    for (let i = 0; i < FLARES * EACH; i++) this.from.setW(i, -100);
    g.setAttribute('aFrom', this.from);
    g.setAttribute('aSpeed', this.speed);
    g.instanceCount = FLARES * EACH;
    this.object = new Mesh(
      g,
      new ShaderMaterial({ name: 'Flares', vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms: { now: { value: 0 }, day: { value: 1 } }, transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor }),
    );
    this.object.frustumCulled = false;
    this.object.renderOrder = 4;
    this.object.visible = false;
  }

  /** A salvo to both sides of an aircraft moving at (vx, vz) tiles per second. */
  drop(p: Readonly<UnitPose>, vx: number, vz: number, seconds: number): void {
    const [c, s] = [Math.cos(p.yaw), Math.sin(p.yaw)];
    for (let i = 0; i < PAIRS * 2; i++) {
      const side = i % 2 ? 1 : -1;
      const born = seconds + Math.floor(i / 2) * 0.16;
      const out = side * (0.75 + 0.2 * Math.sin(born * 91 + i));
      const back = -0.55 + 0.15 * Math.cos(born * 57 + i);
      for (let k = 0; k < EACH; k++) {
        const j = this.next * EACH + k;
        this.from.setXYZW(j, p.x - c * 0.25 - s * side * 0.08, p.y + 0.1, p.z - s * 0.25 + c * side * 0.08, born);
        this.speed.setXYZW(j, vx * 0.7 + c * back - s * out, 0.12, vz * 0.7 + s * back + c * out, i / 6);
      }
      this.from.addUpdateRange(this.next * EACH * 4, EACH * 4);
      this.speed.addUpdateRange(this.next * EACH * 4, EACH * 4);
      this.next = (this.next + 1) % FLARES;
      this.lastBorn = born;
    }
    this.from.needsUpdate = this.speed.needsUpdate = true;
  }

  update(seconds: number, daylight: number): void {
    this.object.visible = seconds - this.lastBorn < BURNS + HANGS;
    this.object.material.uniforms.now.value = seconds;
    this.object.material.uniforms.day.value = daylight;
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}
