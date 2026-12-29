/**
 * Sky module: scattering sky with drifting clouds, sun and moon through the day, matching image-based light,
 * cascaded shadows, distance haze, cloud shadows, ambient occlusion and bloom, and the weather and start hour of
 * the match. Writes ctx.env.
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
import type { Frame, Module3D, ModuleContext, ModuleFactory, Spare } from '../contract';
import { SUN_EDGE } from '../sunShade';
import { TICK_RATE_HZ } from '@/shared/types';
import { AirPass } from './airPass';
import { Fall } from './fall';
import { meter, unseenGain, type Metered } from './grade';
import { Lamps } from './lamps';
import { Mist } from './mist';
import { cloudNoise } from './noise';
import { hideGroundFirst } from './order';
import { FittedSunShadow, shadowTurns } from './shadow';
import { airColor, airTint, FIRST_HOUR, hourAt, sunAt, sunColor, type Air } from './sun';
import type { WeatherKind } from '@/config/conditions';
import { hazeOf, settled, startHour, weatherAt, type Weather } from './weather';

const SHADOW_MAP: Readonly<Record<ModuleContext['quality'], number>> = { low: 1024, medium: 1536, high: 2048 };
/** The light moves in steps this small (radians), and the light from the sky follows in larger ones. */
const SUN_STEP = 0.002;
const PROBE_STEP = 0.03;
/** The same for a change of weather. */
const CAST_STEP = 0.008;
const CAST_PROBE_STEP = 0.07;
const AIR: Air = { rayleigh: 1.4, mie: 0.0045, mieG: 0.8 };
const WIND = { x: 0.55, z: 0.4 };
const GROUND_BOUNCE = 0.2;
/** Strength of the sun on a clear day, against a sky of its own strength: the less of the light is sky, the deeper the shade. */
const SUN = 5.2;
/** Brightest a clear sky gets, so noon does not wash out next to sunlit ground. */
const SKY_LEVEL = 0.34;
/** How strongly the white glare near the horizon is held back, and where the glow round the sun levels off. */
const SOFTEN = 0.55;
const SHOULDER = 0.6;
const SHOULDER_BEND = 1.3;
/** Brightness of the sun's own disc in a clear sky. */
const DISC = 7;
/** Without a step anywhere, or the glow of a low sun would show an edge. The dome does the same (DOME_END). */
function soften(peak: number): number {
  const shown = peak / (1 + SOFTEN * peak);
  const over = Math.max(0, shown - SHOULDER);
  return Math.min(shown, SHOULDER) + over / (1 + SHOULDER_BEND * over);
}
const MOON = new Color(0.42, 0.6, 1);
/** Low quality has no grade that takes the colour out of the night, so there the moon is bluer. */
const MOON_PLAIN = new Color(0.2, 0.46, 1);
const WHITE = new Color(1, 1, 1);
/** A closed sky and blown sand at noon. */
const OVERCAST = new Color(0.5, 0.54, 0.6);
const SAND = new Color(0.44, 0.235, 0.07);
/** What is left of either at midnight: the moon behind it. */
const CLOSED_NIGHT = new Color(0.025, 0.038, 0.074);
/** Sunlight that has come through blown sand. */
const SANDY_SUN = new Color(1, 0.6, 0.28);
/** Lightning: one chance in every slot of this many seconds, and how fast a flash dies away. */
const STORM_S = 13;
const FLASH_S = 0.22;

/** How much brighter the light of the sky is at midnight in the view from above. */
const NIGHT_LIFT = 0.25;
/** Exposure of a snowy night at low quality, as a share of that of a bare one. */
const SNOW_LENS = 0.55;

const DOME_HEAD = /* glsl */ `
uniform float fade;
uniform sampler2D tBands;
uniform vec4 lowHaze; // colour, and how far the view is at eye level
uniform vec3 lowGlow;
uniform vec4 shut; // closed sky: colour, and how closed
uniform float lowDrift;
uniform vec3 warm; // colour of the sunlight, its strongest part 1`;
/** The film-friendly sky, and bands of haze low in it, so land and sky meet in depth and not on a line. */
const DOME_END = /* glsl */ `
  vec3 c = max( gl_FragColor.rgb, 0.0 );
  // Only the disc is ever this bright. Cloud before it dims it step by step until it is gone.
  float disc = smoothstep( 9.0, 15.0, log2( 1.0 + max( c.r, max( c.g, c.b ) ) ) );
  c *= fade;
  float peak = max( c.r, max( c.g, c.b ) );
  float shown = peak / ( 1.0 + ${SOFTEN.toFixed(3)} * peak ), over = max( shown - ${SHOULDER.toFixed(3)}, 0.0 );
  c *= ( min( shown, ${SHOULDER.toFixed(3)} ) + over / ( 1.0 + ${SHOULDER_BEND.toFixed(3)} * over ) ) / max( peak, 1e-5 );
  c *= mix( vec3( 1.0 ), warm, 0.75 * smoothstep( 0.0, 0.8, over ) );
  c += warm * ${DISC.toFixed(1)} * disc * disc * min( fade * 4.0, 1.0 );
  vec3 way = normalize( vWorldPosition - cameraPosition );
  float up = max( way.y, 0.0 );
  if ( shut.a > 0.0 ) {
    vec2 q = way.xz / ( up + 0.22 ) * 0.16 + lowDrift * 2.0;
    float bulk = textureLod( tBands, q, 0.0 ).r * 0.62 + textureLod( tBands, q * 3.3 + 0.4, 0.0 ).r * 0.38;
    c = mix( c, shut.rgb * fade * mix( 1.0, 0.5 + bulk, smoothstep( 0.0, 0.25, up ) ), shut.a );
  }
  if ( lowHaze.a > 0.0 ) {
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
uniform vec3 cold;
float hash( vec3 p ) { p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yzx + 33.33 ); return fract( ( p.x + p.y ) * p.z ); }
void main() {
  vec3 d = normalize( vDirection );
  float up = clamp( d.y, 0.0, 1.0 );
  vec3 c = mix( vec3( 0.040, 0.058, 0.095 ), vec3( 0.010, 0.017, 0.042 ), sqrt( up ) ) * mix( 1.0, 0.45, stars ) * cold;
  vec3 cell = d * 160.0, id = floor( cell );
  float seed = hash( id );
  float star = seed > 0.985 ? smoothstep( 0.42, 0.0, length( fract( cell ) - 0.5 ) ) * pow( ( seed - 0.985 ) / 0.015, 3.0 ) : 0.0;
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
  private readonly fall: Fall;
  private readonly lamps: Lamps;
  private readonly bloom: UnrealBloomPass | null;
  private readonly fade = { value: 1 };
  private readonly low = { fade: this.fade, tBands: { value: this.noise }, lowHaze: { value: new Vector4() }, lowGlow: { value: new Color() }, lowDrift: { value: 0 }, warm: { value: new Color(1, 1, 1) }, shut: { value: new Vector4() } };
  private readonly sunDir = new Vector3();
  private readonly lit = new Vector3();
  private readonly probed = new Vector3();
  private readonly look = new Vector3();
  private readonly tint = new Color();
  private probe: WebGLRenderTarget | null = null;
  private readonly closed = new Color();
  private readonly zenith = new Color();
  private readonly open = new Color();
  private readonly metered: Metered = { exposure: 1, sky: 1 };
  private readonly weather: Weather = { cloud: 0, rain: 0, snow: 0, dust: 0, wet: 0, lying: 0 };
  private readonly firstHour: number;
  private castLit = -1;
  private castProbed = -1;
  private skyScale = 1;
  private time = 0;
  /** How far the night is lifted for the view from above, 0..1. */
  private lift = 0;
  /** How far the night is lifted for a strike that is watched. */
  private watched = 0;
  private turn = 0;
  /** The machine is slow: small shadow maps, every other frame. */
  private lean = false;
  private sparing: Spare = 0;
  private light: 0 | 1 | 2 = 0;

  constructor(
    private readonly ctx: ModuleContext,
    private fixedHour: number | null,
    private fixedWeather: WeatherKind | null = null,
    /** Snow that lies whatever the weather, 0..1. */
    private readonly lying = 0,
  ) {
    const { scene, quality, renderer, camera, env } = ctx;
    env.windX = WIND.x;
    env.windZ = WIND.z;
    hideGroundFirst(renderer);

    this.sun.shadow.dispose();
    this.sun.shadow = this.shadow;
    this.sun.castShadow = true;
    this.shadow.resize(Math.min(SHADOW_MAP[quality], renderer.capabilities.maxTextureSize / 2), renderer);
    this.shadow.camera.near = 0.1;
    this.shadow.bias = -0.0002;
    this.shadow.normalBias = SUN_EDGE.lift;
    this.shadow.radius = SUN_EDGE.soft;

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
        uniforms: { moon: { value: new Vector3() }, amount: { value: 0 }, stars: { value: 1 }, cold: { value: quality === 'low' ? new Vector3(0.55, 0.9, 1.35) : new Vector3(1, 1, 1) } },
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
    this.lamps = new Lamps(ctx);
    this.fall = new Fall(ctx);
    this.firstHour = ctx.seed === null ? FIRST_HOUR : startHour(ctx.seed);
    this.air = quality === 'low' ? null : new AirPass(camera, ctx.sceneDepth, ctx.cover, this.noise, this.mist.seen, this.mist.ground, new Vector2(ctx.width, ctx.height), this.lamps, quality === 'high');
    this.bloom = quality === 'low' ? null : new UnrealBloomPass(new Vector2(256, 256), 0.26, 0.55, 1.8);
    this.object.add(this.mist.mesh, this.fall.object);
    this.passes = [this.air, this.bloom].filter((p) => p !== null);
    this.followWeather(Math.max(0, ctx.state.tick) / TICK_RATE_HZ);
    // The first update bakes its light.
    this.setSun(this.fixedHour ?? hourAt(Math.max(0, ctx.state.tick) / TICK_RATE_HZ, this.firstHour), false);
  }

  lighten(level: 0 | 1 | 2): void {
    this.light = level;
    this.glow();
    this.air?.occlude(level < 1);
    this.lean = level > 1;
    this.mist.lighten(level);
    this.fall.lighten(level);
    this.lamps.lighten(level);
    const size = Math.min(SHADOW_MAP[this.ctx.quality], this.ctx.renderer.capabilities.maxTextureSize / 2) / (this.lean ? 2 : 1);
    this.shadow.resize(size, this.ctx.renderer);
  }

  spare(level: Spare): void {
    this.sparing = level;
    this.glow();
  }

  /** Bloom draws a dozen pictures for one. */
  private glow(): void {
    if (this.bloom) this.bloom.enabled = this.light < 1 && this.sparing < 2;
  }

  /** Hold the clock at a local hour (null lets it run with the match again). */
  setHour(hour: number | null): void {
    this.fixedHour = hour;
  }

  /** Hold one kind of weather (null lets the match have its own again). */
  setWeather(kind: WeatherKind | null): void {
    this.fixedWeather = kind;
  }

  private followWeather(seconds: number): void {
    const { ctx, weather } = this;
    if (this.fixedWeather || ctx.seed === null) settled(this.fixedWeather ?? 'clear', weather);
    else weatherAt(ctx.mapId, ctx.seed, seconds, weather);
    weather.lying = Math.max(weather.lying, this.lying);
    ctx.env.rain = weather.rain;
    ctx.env.wet = Math.max(weather.wet, weather.lying);
    ctx.env.snow = weather.lying;
  }

  /** How much of the sun the weather keeps back. */
  private get shut(): number {
    return Math.max(this.weather.cloud, this.weather.dust * 0.62);
  }

  /** `bake` = also the light from the sky, if the sun has moved far enough. */
  private setSun(hour: number, bake = true): void {
    const { env } = this.ctx;
    env.timeOfDay = hour;
    const sun = sunAt(hour, this.sunDir);
    const { shut } = this;
    if (sun.angleTo(this.lit) >= SUN_STEP || Math.abs(shut - this.castLit) >= CAST_STEP) {
      this.lit.copy(sun);
      this.castLit = shut;
      const up = sun.y;
      const day = MathUtils.smoothstep(up, -0.1, 0.22);
      env.daylight = day;
      env.shut = shut;
      airTint(this.weather.dust, day, env.airTint);
      const sunlight = MathUtils.smoothstep(up, -0.03, 0.12);
      const moonlight = MathUtils.smoothstep(-up, 0.03, 0.2);
      // One light: it is dark when the sun hands over to the moon opposite.
      if (up > -0.03) {
        env.sunDirection.copy(sun);
        sunColor(up, this.sun.color).lerp(this.tint.copy(SANDY_SUN).multiplyScalar(this.sun.color.r), 0.75 * this.weather.dust);
        this.sun.intensity = SUN * sunlight * (1 - 0.8 * shut);
      } else {
        env.sunDirection.copy(sun).negate();
        env.sunDirection.y = Math.max(0.25, env.sunDirection.y);
        env.sunDirection.normalize();
        this.sun.color.copy(this.air ? MOON : MOON_PLAIN);
        this.sun.intensity = 1.9 * moonlight * (1 - 0.4 * shut);
      }
      sunColor(up, this.low.warm.value);
      this.low.warm.value.multiplyScalar(1 / this.low.warm.value.r);
      airColor(AIR, up, 0.35, 0.3 * up, this.tint);
      this.skyScale = Math.min(1, SKY_LEVEL / (this.tint.r * 0.3 + this.tint.g * 0.5 + this.tint.b * 0.2));
      this.sun.position.copy(env.sunDirection);
      this.dome.material.uniforms.sunPosition.value.copy(sun);
      this.night.material.uniforms.moon.value.copy(sun).negate();
      this.night.material.uniforms.amount.value = 1 - MathUtils.smoothstep(up, -0.16, 0.05);
      this.night.visible = this.night.material.uniforms.amount.value > 0;
      this.air?.setSun(env.sunDirection);
      if (this.air) this.air.clouds.z = 0.75 * Math.max(sunlight, 0.3 * moonlight) * (1 - 0.8 * shut);
      const { cloud, dust } = this.weather;
      this.closed.copy(OVERCAST).lerp(SAND, (dust / Math.max(1e-3, dust + cloud)) * (0.35 + 0.65 * day)).multiply(this.tint.copy(CLOSED_NIGHT).lerp(WHITE, day));
      this.low.shut.value.set(this.closed.r / this.skyScale, this.closed.g / this.skyScale, this.closed.b / this.skyScale, Math.min(0.97, Math.max(cloud, dust * 0.97)));
    }
    if (bake && (sun.angleTo(this.probed) >= PROBE_STEP || Math.abs(shut - this.castProbed) >= CAST_PROBE_STEP)) this.bakeLight();
  }

  /** Light from the whole sky and off the ground, for every surface. */
  private bakeLight(): void {
    this.probed.copy(this.sunDir);
    this.castProbed = this.shut;
    const { scene } = this.ctx;
    const u = this.dome.material.uniforms;
    airColor(AIR, this.sunDir.y, 0.5, this.sunDir.y * 0.5, this.tint).multiplyScalar(this.skyScale).lerp(this.closed, this.low.shut.value.w);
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
    this.probe?.dispose();
    this.probe = next;
  }

  update(frame: Frame): void {
    const { view, camera, dt, state } = frame;
    const seconds = (Math.max(0, state.tick) + frame.alpha) / TICK_RATE_HZ;
    this.followWeather(seconds);
    this.setSun(this.fixedHour ?? hourAt(seconds, this.firstHour));
    const { weather } = this;
    if (!frame.reducedMotion) this.time += dt;
    // A commander reads the whole field at a glance, by night too: the light from above is lifted.
    const { env } = this.ctx;
    const extra = view.mode === 'command' ? (view.orbit?.light ?? 0) * (1 - env.daylight) : 0;
    this.watched += (extra - this.watched) * (frame.reducedMotion ? 1 : 1 - Math.exp(-3 * dt));
    this.lift += ((view.mode === 'command' ? 1 - env.daylight : 0) - this.lift) * (frame.reducedMotion ? 1 : 1 - Math.exp(-3 * dt));

    const space = MathUtils.clamp(view.globeBlend, 0, 1);
    this.fade.value = (1 - space) * this.skyScale;
    this.dome.visible = space < 1;
    this.night.material.uniforms.stars.value = (1 - space) * (1 - 0.95 * this.low.shut.value.w);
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
    const glare = Math.max(1e-5, this.haze.color.r, this.haze.color.g, this.haze.color.b);
    this.haze.color.multiplyScalar(soften(glare) / glare);
    const night = this.night.material.uniforms.amount.value as number;
    this.haze.color.lerp(this.tint.copy(this.closed).multiplyScalar(0.92), Math.max(0.9, this.weather.dust) * this.low.shut.value.w);
    // The night sky shines on through cloud and dust, so land in the haze must have its light too.
    this.haze.color.r += 0.014 * night;
    this.haze.color.g += 0.022 * night;
    this.haze.color.b += 0.042 * night;
    this.haze.density = (1 - space) * (hazeOf(weather) / (1 + view.altitude * 0.06));
    const flash = frame.reducedMotion || weather.rain < 0.6 ? 0 : this.lightning(seconds) * (1 - space);
    this.ctx.scene.environmentIntensity = MathUtils.lerp(2.5, 0.8, env.daylight) * (1 + NIGHT_LIFT * this.lift);
    this.openLight(night);
    // Metered before the lightning, which is there to be seen.
    const { exposure, sky } = meter(this.open, env.daylight, this.shut, 1 - this.mist.amount, space, this.metered);
    // Snow throws back all the light there is. The air pass dims it by moonlight; without that pass the lens has to.
    this.ctx.renderer.toneMappingExposure = this.air ? exposure : exposure * MathUtils.lerp(1, SNOW_LENS, weather.lying * (1 - env.daylight) * (1 - space));
    this.ctx.renderer.toneMappingExposure *= 1 + this.watched;
    if (sky > 1) {
      this.ctx.scene.environmentIntensity *= sky;
      this.openLight(night);
    }
    if (this.air) unseenGain(this.open, env.daylight, this.air.unseen);
    if (flash > 0) {
      this.ctx.scene.environmentIntensity *= 1 + flash * MathUtils.lerp(7, 0.5, env.daylight);
      this.haze.color.addScalar(flash * 0.2);
      this.openLight(night);
    }
    this.mist.update(frame, this.haze.color, this.open, this.tint.copy(this.sun.color).multiplyScalar(this.sun.intensity), this.time);
    const eyeLevel = this.mist.amount * (1 - space);
    this.low.lowHaze.value.set(this.haze.color.r, this.haze.color.g, this.haze.color.b, eyeLevel);
    this.low.lowGlow.value.copy(this.tint);
    this.low.lowDrift.value = this.time * 0.0006;
    if (this.air) {
      this.air.haze.copy(this.haze.color);
      this.air.glow.copy(this.sun.color).multiplyScalar(this.sun.intensity * 0.11);
      this.air.layer.x = this.ctx.terrain.waterLevel;
      this.air.layer.w = eyeLevel;
      const { air } = this;
      air.weather.set(weather.wet, weather.lying, weather.rain, weather.dust).multiplyScalar(1 - space);
      air.night.value = (1 - env.daylight) * (1 - space);
      air.time.value = this.time % 600;
    }
    this.lamps.update(frame, (1 - MathUtils.smoothstep(this.ctx.env.daylight, 0.12, 0.6)) * (1 - space), this.time);
    this.fall.update(frame, weather, this.haze.color, 1 - space);

    // Ground nearest to the eye is straight below; shadows end where a wide view gets too coarse for them.
    const height = Math.max(0.3, camera.position.y - this.ctx.terrain.heightAt(camera.position.x, camera.position.z));
    this.shadow.from = height < 6 ? 0.1 : height * 0.55;
    this.shadow.to = Math.min(420, Math.max(45, height * 4.5));
    const turns = shadowTurns(height, this.lean, this.sparing);
    this.shadow.autoUpdate = turns === 1;
    this.shadow.needsUpdate = ++this.turn % turns === 0 && space < 1;
  }

  /** The sky overhead, and what a white sheet in the open looks like now. */
  private openLight(night: number): void {
    const { zenith, open, sun } = this;
    airColor(AIR, this.sunDir.y, 0.9, this.sunDir.y, zenith).multiplyScalar(this.skyScale).lerp(this.closed, this.low.shut.value.w);
    zenith.r += 0.012 * night;
    zenith.g += 0.018 * night;
    zenith.b += 0.04 * night;
    open.copy(zenith).add(this.haze.color).multiplyScalar(0.5 * this.ctx.scene.environmentIntensity);
    const direct = (sun.intensity * Math.max(0, this.ctx.env.sunDirection.y)) / Math.PI;
    open.r += sun.color.r * direct;
    open.g += sun.color.g * direct;
    open.b += sun.color.b * direct;
    this.air?.zenith.copy(zenith);
    this.air?.lit.copy(open);
  }

  /** Brightness of the sheet lightning now, 0..1: the same flashes for everyone. */
  private lightning(seconds: number): number {
    const slot = Math.floor(seconds / STORM_S);
    const chance = Math.abs(Math.sin(slot * 78.233 + (this.ctx.seed ?? 0) * 0.0137) * 43758.5453) % 1;
    const age = seconds - (slot + 0.1 + chance * 0.7) * STORM_S;
    return chance < 0.5 && age >= 0 ? Math.exp(-age / FLASH_S) : 0;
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
    this.fall.dispose();
    this.noise.dispose();
    for (const p of this.passes) p.dispose();
  }
}

export function create(ctx: ModuleContext): Module3D {
  return new DaySky(ctx, null);
}

/** A sky that stands still at one hour, in one kind of weather, over snow that lies or none: for showcases and the main menu. */
export const at =
  (hour: number, weather: WeatherKind | null = null, lying = 0): ModuleFactory<'sky'> =>
  (ctx) =>
    new DaySky(ctx, hour, weather, lying);

/** The same sky with the clock held: `?module=sky,terrain,structures,units&scene=dusk`. */
export const scenes: Readonly<Record<string, ModuleFactory<'sky'>>> = { dawn: at(6.1), morning: at(8.5), noon: at(12), dusk: at(18), night: at(23), overcast: at(11, 'overcast'), rain: at(14, 'rain'), snow: at(10, 'snow'), dust: at(15, 'dust'), rainy_night: at(23, 'rain') };
