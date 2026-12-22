/**
 * Sky module: scattering sky with drifting clouds, sun and moon through the day, matching image-based light,
 * cascaded shadows, distance haze, cloud shadows, ambient occlusion and bloom. Writes ctx.env.
 */

import {
  AdditiveBlending,
  BackSide,
  Color,
  FogExp2,
  Group,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  Vector4,
  type WebGLRenderTarget,
} from 'three';
import { SunLight } from 'three/examples/jsm/lights/SunLight.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import type { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { Frame, Module3D, ModuleContext, ModuleFactory } from '../contract';
import { TICK_RATE_HZ } from '@/shared/types';
import { AirPass } from './airPass';
import { Mist } from './mist';
import { cloudNoise } from './noise';
import { FittedSunShadow } from './shadow';
import { airColor, hourAt, sunAt, sunColor, type Air } from './sun';

const SHADOW_MAP: Readonly<Record<ModuleContext['quality'], number>> = { low: 1024, medium: 1536, high: 2048 };
/** From this height on (tiles), shadows are drawn every other frame: nothing there moves far in between. */
const CALM_HEIGHT = 9;
/** The light moves in steps this small (radians), and the light from the sky follows in larger ones. */
const SUN_STEP = 0.002;
const PROBE_STEP = 0.03;
const AIR: Air = { rayleigh: 1.4, mie: 0.0045, mieG: 0.8 };
const WIND = { x: 0.55, z: 0.4 };
const GROUND_BOUNCE = 0.2;
/** Brightest a clear sky gets, so noon does not wash out next to sunlit ground. */
const SKY_LEVEL = 0.34;
/** How strongly the white glare near the horizon is held back. */
const SOFTEN = 0.55;
const MOON = new Color(0.5, 0.64, 1);

const DOME_HEAD = /* glsl */ `
uniform float fade;
uniform sampler2D tBands;
uniform vec4 lowHaze; // colour, and how far the view is at eye level
uniform vec3 lowGlow;
uniform float lowDrift;`;
/** The film-friendly sky, and bands of haze low in it, so land and sky meet in depth and not on a line. */
const DOME_END = /* glsl */ `
  vec3 c = min( gl_FragColor.rgb, vec3( 40.0 ) ) * fade;
  float peak = max( c.r, max( c.g, c.b ) );
  if ( peak < 8.0 ) c /= 1.0 + ${SOFTEN.toFixed(3)} * peak;
  if ( lowHaze.a > 0.0 ) {
    vec3 way = normalize( vWorldPosition - cameraPosition );
    float up = max( way.y, 0.0 );
    float band = textureLod( tBands, vec2( way.x * 0.7 + way.z * 0.4 + lowDrift, up * 6.0 ), 1.0 ).r;
    float s = max( dot( way, normalize( vSunDirection ) ), 0.0 );
    c = mix( c, lowHaze.rgb + lowGlow * ( 0.12 * pow( s, 4.0 ) + 0.3 * pow( s, 32.0 ) ), clamp( exp( -up * 13.0 ) * ( 0.35 + 1.1 * band ), 0.0, 0.9 ) * lowHaze.a );
  }
  gl_FragColor.rgb = c;`;

const NIGHT_FRAGMENT = /* glsl */ `
varying vec3 vDirection;
uniform vec3 moon;
uniform float amount;
uniform float stars;
float hash( vec3 p ) { p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yzx + 33.33 ); return fract( ( p.x + p.y ) * p.z ); }
void main() {
  vec3 d = normalize( vDirection );
  float up = clamp( d.y, 0.0, 1.0 );
  vec3 c = mix( vec3( 0.040, 0.058, 0.095 ), vec3( 0.010, 0.017, 0.042 ), sqrt( up ) );
  vec3 cell = d * 160.0, id = floor( cell );
  float seed = hash( id );
  float star = seed > 0.985 ? smoothstep( 0.32, 0.0, length( fract( cell ) - 0.5 ) ) * pow( ( seed - 0.985 ) / 0.015, 3.0 ) : 0.0;
  c += star * vec3( 0.9, 0.95, 1.0 ) * stars * smoothstep( 0.0, 0.25, d.y );
  float m = dot( d, moon );
  c += stars * ( vec3( 2.2, 2.3, 2.4 ) * smoothstep( 0.99985, 0.9999, m ) + vec3( 0.10, 0.13, 0.2 ) * pow( max( m, 0.0 ), 90.0 ) );
  gl_FragColor = vec4( c * amount, 1.0 );
}`;

class DaySky implements Module3D {
  readonly object = new Group();
  readonly passes: readonly Pass[];
  private readonly sun = new SunLight(0xffffff, 3);
  private readonly shadow = new FittedSunShadow();
  private readonly dome = new Sky();
  private readonly night: Mesh<SphereGeometry, ShaderMaterial>;
  private readonly ground: Mesh<SphereGeometry, MeshBasicMaterial>;
  private readonly haze = new FogExp2(0xffffff, 0.004);
  private readonly probeScene = new Scene();
  private readonly pmrem: PMREMGenerator;
  private readonly noise = cloudNoise();
  private readonly mist: Mist;
  private readonly air: AirPass | null;
  private readonly bloom: UnrealBloomPass | null;
  private readonly fade = { value: 1 };
  private readonly low = { fade: this.fade, tBands: { value: this.noise }, lowHaze: { value: new Vector4() }, lowGlow: { value: new Color() }, lowDrift: { value: 0 } };
  private readonly sunDir = new Vector3();
  private readonly lit = new Vector3();
  private readonly probed = new Vector3();
  private readonly look = new Vector3();
  private readonly tint = new Color();
  private probe: WebGLRenderTarget | null = null;
  private skyScale = 1;
  private time = 0;
  private turn = false;
  /** The machine is slow: small shadow maps, every other frame. */
  private lean = false;

  constructor(
    private readonly ctx: ModuleContext,
    private fixedHour: number | null,
  ) {
    const { scene, quality, renderer, camera, env } = ctx;
    env.windX = WIND.x;
    env.windZ = WIND.z;

    this.sun.shadow.dispose();
    this.sun.shadow = this.shadow;
    this.sun.castShadow = true;
    this.shadow.mapSize.setScalar(Math.min(SHADOW_MAP[quality], renderer.capabilities.maxTextureSize / 2));
    this.shadow.camera.near = 0.1;
    this.shadow.bias = -0.0002;
    this.shadow.normalBias = 0.012;
    this.shadow.radius = 1.6;

    const u = this.dome.material.uniforms;
    u.rayleigh.value = AIR.rayleigh;
    u.mieCoefficient.value = AIR.mie;
    u.mieDirectionalG.value = AIR.mieG;
    u.cloudCoverage.value = 0.42;
    u.cloudDensity.value = 0.5;
    u.cloudSpeed.value = 0.00001;
    this.dome.material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.low);
      shader.fragmentShader = `${DOME_HEAD}\n${shader.fragmentShader.replace(/}\s*$/, `${DOME_END}\n}`)}`;
    };
    this.dome.scale.setScalar(1000);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -1000;

    this.night = new Mesh(
      new SphereGeometry(500, 32, 16),
      new ShaderMaterial({
        side: BackSide,
        blending: AdditiveBlending,
        depthWrite: false,
        fog: false,
        uniforms: { moon: { value: new Vector3() }, amount: { value: 0 }, stars: { value: 1 } },
        vertexShader: 'varying vec3 vDirection;\nvoid main() { vDirection = position; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); gl_Position.z = gl_Position.w; }',
        fragmentShader: NIGHT_FRAGMENT,
      }),
    );
    this.night.frustumCulled = false;
    this.night.renderOrder = -999;

    this.ground = new Mesh(new SphereGeometry(400, 24, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), new MeshBasicMaterial({ side: BackSide, fog: false }));
    this.object.add(this.sun, this.dome, this.night);
    scene.background = null;
    scene.fog = this.haze;

    this.pmrem = new PMREMGenerator(renderer);
    this.mist = new Mist(ctx, this.noise);
    this.air = quality === 'low' ? null : new AirPass(camera, ctx.sceneDepth, this.noise, this.mist.seen, new Vector2(ctx.width, ctx.height), quality === 'high');
    this.bloom = quality === 'low' ? null : new UnrealBloomPass(new Vector2(256, 256), 0.2, 0.5, 2.2);
    this.object.add(this.mist.mesh);
    this.passes = [this.air, this.bloom].filter((p) => p !== null);
    this.setSun(this.fixedHour ?? hourAt(Math.max(0, ctx.state.tick) / TICK_RATE_HZ));
  }

  lighten(level: 0 | 1 | 2): void {
    if (this.bloom) this.bloom.enabled = level < 1;
    this.air?.occlude(level < 1);
    this.lean = level > 1;
    this.mist.lighten(level);
    const size = Math.min(SHADOW_MAP[this.ctx.quality], this.ctx.renderer.capabilities.maxTextureSize / 2) / (this.lean ? 2 : 1);
    if (this.shadow.mapSize.x === size) return;
    this.shadow.mapSize.setScalar(size);
    // Made again at the new size on its next use.
    this.shadow.map?.dispose();
    this.shadow.map = null;
  }

  /** Hold the clock at a local hour (null lets it run with the match again). */
  setHour(hour: number | null): void {
    this.fixedHour = hour;
  }

  private setSun(hour: number): void {
    const { env } = this.ctx;
    env.timeOfDay = hour;
    const sun = sunAt(hour, this.sunDir);
    if (sun.angleTo(this.lit) >= SUN_STEP) {
      this.lit.copy(sun);
      const up = sun.y;
      const day = MathUtils.smoothstep(up, -0.1, 0.22);
      env.daylight = day;
      const sunlight = MathUtils.smoothstep(up, -0.03, 0.12);
      const moonlight = MathUtils.smoothstep(-up, 0.03, 0.2);
      // One light: it is dark when the sun hands over to the moon opposite.
      if (up > -0.03) {
        env.sunDirection.copy(sun);
        sunColor(up, this.sun.color);
        this.sun.intensity = 4.6 * sunlight;
      } else {
        env.sunDirection.copy(sun).negate();
        env.sunDirection.y = Math.max(0.25, env.sunDirection.y);
        env.sunDirection.normalize();
        this.sun.color.copy(MOON);
        this.sun.intensity = 1.5 * moonlight;
      }
      airColor(AIR, up, 0.35, 0.3 * up, this.tint);
      this.skyScale = Math.min(1, SKY_LEVEL / (this.tint.r * 0.3 + this.tint.g * 0.5 + this.tint.b * 0.2));
      this.sun.position.copy(env.sunDirection);
      this.dome.material.uniforms.sunPosition.value.copy(sun);
      this.night.material.uniforms.moon.value.copy(sun).negate();
      this.night.material.uniforms.amount.value = 1 - MathUtils.smoothstep(up, -0.16, 0.05);
      this.night.visible = this.night.material.uniforms.amount.value > 0;
      this.air?.setSun(env.sunDirection);
      if (this.air) this.air.clouds.z = 0.75 * Math.max(sunlight, 0.3 * moonlight);
      this.ctx.renderer.toneMappingExposure = MathUtils.lerp(1.75, 0.95, day);
    }
    if (sun.angleTo(this.probed) >= PROBE_STEP) this.bakeLight();
  }

  /** Light from the whole sky and off the ground, for every surface. */
  private bakeLight(): void {
    this.probed.copy(this.sunDir);
    const { scene } = this.ctx;
    const u = this.dome.material.uniforms;
    airColor(AIR, this.sunDir.y, 0.5, this.sunDir.y * 0.5, this.tint).multiplyScalar(this.skyScale);
    this.ground.material.color
      .copy(this.sun.color)
      .multiplyScalar((this.sun.intensity * Math.max(0, this.ctx.env.sunDirection.y)) / Math.PI)
      .add(this.tint)
      .multiply(this.tint.setRGB(1, 0.88, 0.7))
      .multiplyScalar(GROUND_BOUNCE);
    const fade = this.fade.value;
    const stars = this.night.material.uniforms.stars;
    const low = this.low.lowHaze.value;
    const eyeLevel = low.w;
    low.w = 0;
    this.fade.value = this.skyScale;
    u.showSunDisc.value = stars.value = 0;
    this.probeScene.add(this.dome, this.night, this.ground);
    this.dome.position.set(0, 0, 0);
    this.night.position.set(0, 0, 0);
    const next = this.pmrem.fromScene(this.probeScene, 0, 1, 3000);
    this.object.add(this.dome, this.night);
    this.fade.value = fade;
    low.w = eyeLevel;
    u.showSunDisc.value = stars.value = 1;
    scene.environment = next.texture;
    scene.environmentIntensity = MathUtils.lerp(1.5, 0.8, this.ctx.env.daylight);
    this.probe?.dispose();
    this.probe = next;
  }

  update(frame: Frame): void {
    const { view, camera, dt, state } = frame;
    this.setSun(this.fixedHour ?? hourAt((Math.max(0, state.tick) + frame.alpha) / TICK_RATE_HZ));
    if (!frame.reducedMotion) this.time += dt;

    const space = MathUtils.clamp(view.globeBlend, 0, 1);
    this.fade.value = (1 - space) * this.skyScale;
    this.dome.visible = space < 1;
    this.night.material.uniforms.stars.value = 1 - space;
    this.dome.position.copy(camera.position);
    this.night.position.copy(camera.position);
    this.dome.material.uniforms.time.value = this.time * 12;
    if (this.air) {
      this.air.clouds.x = this.time * WIND.x * 1.6;
      this.air.clouds.y = this.time * WIND.z * 1.6;
      this.air.enabled = space < 1;
    }

    // Haze takes the sky's own colour in the direction of view, and thins as the camera climbs.
    camera.getWorldDirection(this.look);
    this.look.y = 0;
    this.look.normalize();
    airColor(AIR, this.sunDir.y, 0.05, this.look.dot(this.sunDir) * 0.8, this.haze.color).multiplyScalar(this.skyScale);
    const { r, g, b } = this.haze.color;
    this.haze.color.multiplyScalar(1 / (1 + SOFTEN * Math.max(r, g, b)));
    const night = this.night.material.uniforms.amount.value as number;
    this.haze.color.r += 0.03 * night;
    this.haze.color.g += 0.045 * night;
    this.haze.color.b += 0.075 * night;
    this.haze.density = (1 - space) * (0.0052 / (1 + view.altitude * 0.06));

    this.mist.update(frame, this.haze.color, this.haze.density, this.tint.copy(this.sun.color).multiplyScalar(this.sun.intensity), this.time);
    const eyeLevel = this.mist.amount * (1 - space);
    this.low.lowHaze.value.set(this.haze.color.r, this.haze.color.g, this.haze.color.b, eyeLevel);
    this.low.lowGlow.value.copy(this.tint);
    this.low.lowDrift.value = this.time * 0.0006;
    if (this.air) {
      this.air.haze.copy(this.haze.color);
      this.air.glow.copy(this.sun.color).multiplyScalar(this.sun.intensity * 0.11);
      this.air.layer.x = this.ctx.terrain.waterLevel;
      this.air.layer.w = eyeLevel;
    }

    // Ground nearest to the eye is straight below; shadows end where a wide view gets too coarse for them.
    const height = Math.max(0.3, camera.position.y - this.ctx.terrain.heightAt(camera.position.x, camera.position.z));
    this.shadow.from = height < 6 ? 0.1 : height * 0.55;
    this.shadow.to = Math.min(420, Math.max(45, height * 4.5));
    this.shadow.autoUpdate = height < (this.lean ? 0 : CALM_HEIGHT);
    this.shadow.needsUpdate = (this.turn = !this.turn) && space < 1;
  }

  dispose(): void {
    const { scene } = this.ctx;
    scene.fog = null;
    scene.environment = null;
    this.sun.dispose();
    this.dome.dispose();
    this.night.geometry.dispose();
    this.night.material.dispose();
    this.ground.geometry.dispose();
    this.ground.material.dispose();
    this.probe?.dispose();
    this.pmrem.dispose();
    this.mist.dispose();
    this.noise.dispose();
    for (const p of this.passes) p.dispose();
  }
}

export function create(ctx: ModuleContext): Module3D {
  return new DaySky(ctx, null);
}

const at =
  (hour: number): ModuleFactory<'sky'> =>
  (ctx) =>
    new DaySky(ctx, hour);

/** The same sky with the clock held: `?module=sky,terrain,structures,units&scene=dusk`. */
export const scenes: Readonly<Record<string, ModuleFactory<'sky'>>> = { dawn: at(6.1), morning: at(8.5), noon: at(12), dusk: at(18), night: at(23) };
