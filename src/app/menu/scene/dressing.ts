/** What the battle has no use for: flags with the nation's own mark in the wind, and guns that light up the sky beyond the horizon. */

import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Points,
  ShaderMaterial,
  SpotLight,
  SRGBColorSpace,
  Vector2,
  Vector3,
} from 'three';
import { nationAccent } from '@/app/theme/nations';
import { pointOnUnit } from '@/app/play/[matchId]/game3d/unitPoint';
import type { Environment, Terrain, UnitPose, UnitVisuals } from '@/app/play/[matchId]/game3d/contract';
import { actorId, placer } from './cast';
import type { Poster } from './poster';
import { emblemUrl } from './stills';
import type { MenuNation } from './posters';

const CLOTH = { long: 0.36, tall: 0.22, across: 22, down: 8 } as const;
const TEXELS = [512, 314] as const;
/** Tiles to the flashes. */
const FAR = 120;
const FLASHES = 3;
/**
 * What drifts before the lens: how much, the box it fills (tiles ahead, across, up), its size in pixels at one tile on a screen 1000 high,
 * how fast it goes (boxes a second), its colour and how bright it is.
 */
const MOTES = {
  dust: { count: 90, box: [2.6, 2.8, 0.34], size: 4, drift: [0.011, 0.019, 0.004], colour: [1, 0.66, 0.36], light: 0.4 },
  snow: { count: 900, box: [4.5, 5, 2.2], size: 7, drift: [-0.012, 0.03, -0.1], colour: [0.86, 0.92, 1], light: 0.55 },
} as const;
/** Head lamps of the machines that stand with theirs on, in tiles on the model (forward, up, and to each side). */
const HEAD_LAMPS: Readonly<Record<string, readonly [number, number, number]>> = {
  volna_battery: [0.578, 0.106, 0.127],
  zagros_battery: [0.481, 0.099, 0.119],
  heavy_tank: [0.36, 0.137, 0.152],
};
/** Width of the light round a lamp seen from straight ahead, in tiles. */
const HALO = 0.34;
/** Seconds between two salvos, at least and at most. */
const REST = [1.6, 6] as const;

/** Heavy cloth in the nation's colour, darkened by weather, with its mark. */
async function clothTexture(nation: MenuNation): Promise<CanvasTexture> {
  const mark = new Image();
  mark.src = emblemUrl(nation);
  await mark.decode();
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = TEXELS;
  const c = canvas.getContext('2d')!;
  const [w, h] = TEXELS;
  const base = new Color(nationAccent(nation));
  const hsl = base.getHSL({ h: 0, s: 0, l: 0 });
  c.fillStyle = `#${base.setHSL(hsl.h, Math.min(0.62, hsl.s), 0.2).getHexString()}`;
  c.fillRect(0, 0, w, h);
  c.fillStyle = 'rgba(0,0,0,0.28)';
  c.fillRect(0, h * 0.86, w, h * 0.14);
  c.fillRect(0, 0, w, h * 0.05);
  const size = h * 0.62;
  c.drawImage(mark, (w - size) / 2, (h * 0.91 - size) / 2 + h * 0.02, size, size);
  // The weave.
  c.fillStyle = 'rgba(255,255,255,0.035)';
  for (let x = 0; x < w; x += 3) c.fillRect(x, 0, 1, h);
  c.fillStyle = 'rgba(0,0,0,0.09)';
  for (let y = 0; y < h; y += 3) c.fillRect(0, y, w, 1);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

function haloMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: 'varying vec2 vAt;\nvoid main() { vAt = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
    // A hot middle, a soft ring, and the streak a wide film lens draws.
    fragmentShader: `varying vec2 vAt;
void main() {
  float d = length( vAt );
  float edge = smoothstep( 1.0, 0.5, max( abs( vAt.x ), abs( vAt.y ) ) );
  float g = 2.6 * exp( -d * d * 160.0 ) + 0.2 * exp( -d * 5.5 ) + 0.42 * exp( -abs( vAt.y ) * 60.0 ) * exp( -abs( vAt.x ) * 4.5 );
  gl_FragColor = vec4( vec3( 1.0, 0.86, 0.64 ) * g * edge, 1.0 );
}`,
    blending: AdditiveBlending,
    depthWrite: false,
    transparent: true,
    fog: false,
  });
}

function moteCloud(kind: keyof typeof MOTES): Points<BufferGeometry, ShaderMaterial> {
  const { count, box, size, colour, light } = MOTES[kind];
  const seeds = new Float32Array(count * 3).map(() => Math.random());
  const points = new Points(
    new BufferGeometry().setAttribute('position', new BufferAttribute(seeds, 3)),
    new ShaderMaterial({
      uniforms: { origin: { value: new Vector3() }, box: { value: new Vector3(...box) }, drift: { value: new Vector3() }, axis: { value: new Vector2(1, 0) }, high: { value: 1000 }, colour: { value: new Color(...colour) } },
      vertexShader: `
uniform vec3 origin, box, drift;
uniform vec2 axis;
uniform float high;
varying float vShow;
void main() {
  vec3 at = fract( position + drift * ( 0.6 + 0.8 * position.yzx ) + vec3( 0.0, 0.03, 0.0 ) * sin( drift.z * 40.0 + position.x * 60.0 ) );
  vec3 edge = smoothstep( vec3( 0.0 ), vec3( 0.18 ), at ) * smoothstep( vec3( 0.0 ), vec3( 0.18 ), 1.0 - at );
  float ahead = 0.25 + at.x * box.x, right = ( at.y - 0.5 ) * box.y;
  vec4 seen = viewMatrix * vec4( origin.x + axis.x * ahead - axis.y * right, origin.y + at.z * box.z, origin.z + axis.y * ahead + axis.x * right, 1.0 );
  vShow = edge.x * edge.y * edge.z * ( 0.35 + 0.65 * fract( position.x * 91.7 ) );
  gl_Position = projectionMatrix * seen;
  gl_PointSize = clamp( ${size.toFixed(1)} * high / 1000.0 * ( 0.4 + position.z ) / max( 0.2, -seen.z ), 1.0, 26.0 );
}`,
      fragmentShader: `uniform vec3 colour;\nvarying float vShow;\nvoid main() { float d = length( gl_PointCoord - 0.5 ) * 2.0; gl_FragColor = vec4( colour * vShow * ${light.toFixed(2)} * smoothstep( 1.0, 0.25, d ), 1.0 ); }`,
      blending: AdditiveBlending,
      depthWrite: false,
      transparent: true,
      fog: false,
    }),
  );
  points.frustumCulled = false;
  return points;
}

export class Dressing {
  readonly object = new Group();
  readonly ready: Promise<void>;
  private readonly cloth = new PlaneGeometry(CLOTH.long, CLOTH.tall, CLOTH.across, CLOTH.down).translate(CLOTH.long / 2, -CLOTH.tall / 2, 0);
  private readonly fabric = new MeshStandardMaterial({ roughness: 0.92, side: DoubleSide });
  private readonly steel = new MeshStandardMaterial({ color: 0x55585a, metalness: 0.7, roughness: 0.45 });
  private readonly pole = new CylinderGeometry(0.0035, 0.006, 1, 10).translate(0, 0.5, 0);
  private readonly glow = new PlaneGeometry(1, 1);
  private readonly lamp: SpotLight;
  private readonly motes: Points<BufferGeometry, ShaderMaterial>;
  private readonly sky: { mesh: Mesh<PlaneGeometry, ShaderMaterial>; next: number; born: number; double: number }[] = [];
  private readonly place: ReturnType<typeof placer>;
  private readonly halos: { mesh: Mesh<PlaneGeometry, ShaderMaterial>; id: number; at: Vector3 }[] = [];
  private readonly halo = haloMaterial();
  private readonly pose: UnitPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };
  private readonly masts: { pole: Mesh; cloth: Mesh }[] = [];
  private readonly toEye = new Vector3();
  private planted = false;
  private time = 0;

  constructor(
    nation: MenuNation,
    private readonly poster: Poster,
    private readonly terrain: Terrain,
    private readonly env: Environment,
    private readonly still: boolean,
    private readonly units: () => UnitVisuals | undefined,
  ) {
    this.place = placer(poster);
    this.ready = clothTexture(nation).then((texture) => {
      this.fabric.map = texture;
      this.fabric.needsUpdate = true;
    });
    this.lamp = new SpotLight(poster.key.color, poster.key.power, 9, 0.7, 1, 1.4);
    this.object.add(this.lamp, this.lamp.target);
    this.motes = moteCloud(poster.air);
    this.motes.visible = !still;
    this.object.add(this.motes);
    for (const { high } of poster.flags) {
      const pole = new Mesh(this.pole, this.steel);
      pole.scale.y = high;
      const cloth = new Mesh(this.cloth, this.fabric);
      for (const m of [pole, cloth]) m.castShadow = m.receiveShadow = true;
      this.object.add(pole, cloth);
      this.masts.push({ pole, cloth });
    }
    poster.actors.forEach(({ type, route }, i) => {
      const lamps = route ? undefined : HEAD_LAMPS[type];
      if (!lamps) return;
      for (const side of [-1, 1]) {
        const mesh = new Mesh(this.glow, this.halo);
        this.halos.push({ mesh, id: actorId(poster, i), at: new Vector3(lamps[0], lamps[1], lamps[2] * side) });
        this.object.add(mesh);
      }
    });
    for (let i = 0; i < FLASHES; i++) {
      const mesh = new Mesh(
        this.glow,
        new ShaderMaterial({
          uniforms: { power: { value: 0 } },
          vertexShader: 'varying vec2 vAt;\nvoid main() { vAt = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }',
          fragmentShader: 'uniform float power;\nvarying vec2 vAt;\nvoid main() { float d = length( vAt ); float g = pow( max( 0.0, 1.0 - d ), 2.4 ); gl_FragColor = vec4( vec3( 1.0, 0.62, 0.3 ) * g * power, 1.0 ); }',
          blending: AdditiveBlending,
          depthWrite: false,
          transparent: true,
          fog: false,
        }),
      );
      mesh.visible = false;
      this.object.add(mesh);
      this.sky.push({ mesh, next: 1 + i * 2.3, born: -10, double: 0 });
    }
  }

  /** `high`: the picture's height in pixels. */
  update(dt: number, eye: Vector3, high: number): void {
    if (!this.planted) this.plant();
    this.shine(eye);
    if (this.still) return;
    this.time += dt;
    this.wave();
    const { drift, high: tall } = this.motes.material.uniforms;
    tall.value = high;
    const [ahead, right, up] = MOTES[this.poster.air].drift;
    drift.value.set(this.time * ahead, this.time * right, this.time * up);
    for (const f of this.sky) this.flash(f, eye);
  }

  /** Lamps dazzle whoever stands before them. */
  private shine(eye: Vector3): void {
    const { pose } = this;
    const units = this.units();
    for (const { mesh, id, at } of this.halos) {
      mesh.visible = !!units?.pose(id, pose);
      if (!mesh.visible) continue;
      pointOnUnit(at, null, 0, 0, pose, mesh.position);
      const [dx, dz] = [eye.x - mesh.position.x, eye.z - mesh.position.z];
      const facing = (Math.cos(pose.yaw) * dx + Math.sin(pose.yaw) * dz) / Math.max(0.01, Math.hypot(dx, dz));
      mesh.scale.setScalar(HALO * Math.max(0.001, facing) ** 0.7);
      mesh.lookAt(eye);
      // Out of the glass, or half of it would be inside the hull.
      mesh.position.addScaledVector(this.toEye.subVectors(eye, mesh.position).normalize(), 0.03);
    }
  }

  /** Once the buildings have levelled the ground. */
  private plant(): void {
    this.planted = true;
    this.poster.flags.forEach(({ at, high }, i) => {
      const { x, z } = this.place(at);
      const { pole, cloth } = this.masts[i];
      pole.position.set(x, this.terrain.heightAt(x, z), z);
      cloth.position.set(x, pole.position.y + high * 0.985, z);
    });
    const ground = this.terrain.heightAt(this.poster.origin[0], this.poster.origin[1]);
    const [ahead, right, up] = this.poster.key.at;
    const from = this.place([ahead, right]);
    this.lamp.position.set(from.x, ground + up, from.z);
    const yaw = (this.poster.yaw * Math.PI) / 180;
    const { origin, axis } = this.motes.material.uniforms;
    origin.value.set(this.poster.origin[0], ground, this.poster.origin[1]);
    axis.value.set(Math.cos(yaw), Math.sin(yaw));
    const hero = this.place(this.poster.actors[0].at);
    this.lamp.target.position.set(hero.x, ground + 0.2, hero.z);
    this.wave();
  }

  /** The cloth streams down the wind, looser towards its end, and hangs a little. */
  private wave(): void {
    const { env, time: t } = this;
    const at = this.cloth.attributes.position;
    for (let i = 0; i < at.count; i++) {
      const u = (i % (CLOTH.across + 1)) / CLOTH.across;
      const v = Math.floor(i / (CLOTH.across + 1)) / CLOTH.down;
      const x = u * CLOTH.long;
      const loose = u * (0.35 + 0.65 * u);
      const wave = Math.sin(u * 8.5 - t * 6.4 + v * 1.1) * 0.075 + Math.sin(u * 15 - t * 9.7 + v * 2.3) * 0.02;
      at.setXYZ(i, x * (0.93 + 0.015 * Math.sin(t * 2.1)), -v * CLOTH.tall - loose * 0.05 - 0.008 * Math.sin(u * 7 - t * 5) * u, wave * loose);
    }
    at.needsUpdate = true;
    this.cloth.computeVertexNormals();
    const yaw = -Math.atan2(env.windZ, env.windX) + Math.sin(t * 0.7) * 0.08;
    for (const { cloth } of this.masts) cloth.rotation.y = yaw;
  }

  private flash(f: Dressing['sky'][number], eye: Vector3): void {
    if (this.time >= f.next) {
      const [from, to] = this.poster.flashes;
      const a = ((from + (to - from) * Math.random()) * Math.PI) / 180;
      const { x, z } = this.place([Math.cos(a) * FAR, Math.sin(a) * FAR]);
      const size = 14 + Math.random() * 22;
      f.mesh.position.set(x, eye.y + 1.5, z);
      f.mesh.scale.set(size * 1.7, size, 1);
      f.mesh.lookAt(eye);
      f.born = this.time;
      f.double = 0.09 + Math.random() * 0.12;
      f.next = this.time + REST[0] + Math.random() * (REST[1] - REST[0]);
    }
    const age = this.time - f.born;
    const beat = (s: number) => (s < 0 ? 0 : Math.exp(-s / 0.11));
    const power = 0.75 * Math.max(beat(age), 0.7 * beat(age - f.double));
    f.mesh.visible = power > 0.01;
    f.mesh.material.uniforms.power.value = power;
  }

  dispose(): void {
    this.lamp.dispose();
    this.fabric.map?.dispose();
    this.motes.geometry.dispose();
    for (const m of [this.fabric, this.steel, this.motes.material, this.halo, ...this.sky.map((f) => f.mesh.material)]) m.dispose();
    for (const g of [this.cloth, this.pole, this.glow]) g.dispose();
  }
}
