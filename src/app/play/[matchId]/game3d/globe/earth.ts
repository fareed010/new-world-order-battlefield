/** The Earth itself: ground, clouds, capitals, space behind and air in front. Shared by the battle and EarthView. */

import {
  AddEquation,
  BufferAttribute,
  BufferGeometry,
  Color,
  CustomBlending,
  DataTexture,
  FrontSide,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  MathUtils,
  type Matrix3,
  Matrix4,
  Mesh,
  OneFactor,
  ShaderMaterial,
  SrcAlphaFactor,
  Vector2,
  Vector3,
  Vector4,
  ZeroFactor,
  type IUniform,
  type PerspectiveCamera,
  type Texture,
  type WebGLRenderer,
} from 'three';
import type { PlayableCountryId } from '@/config/countries';
import type { Quality } from '../contract';
import { breathe } from '../offthread';
import { loadEarth, loadMapPicture, loadNations, type EarthTextures } from './assets';
import type { Stages } from './handover';
import { MAX_LENSES } from './shaders';
import { enlargedAt } from './project';
import { BORDER_REACH_KM, MAX_NATIONS, NATIONS, type NationField } from './nations';
import { geoDirection, localToGeo, spansEarth, type LonLat, type Place } from './place';
import {
  AIR_FRAGMENT,
  AIR_VERTEX,
  CLOUD_FRAGMENT,
  EARTH_VERTEX,
  PIN_FRAGMENT,
  PIN_VERTEX,
  SPACE_FRAGMENT,
  SPACE_VERTEX,
  SURFACE_FRAGMENT,
} from './shaders';

/** Irradiance of the sun, matching the battlefield's sunlight. */
const SUN_POWER = 4.8;
/** In Earth radii. The air is about three times too deep, so its rim reads at screen size. */
const CLOUD_HEIGHT = 0.0035;
const AIR_SCALE = 0.0036;
const AIR_TOP = 7;
/** One turn of the cloud layer over the ground, seconds. */
const CLOUD_TURN_S = 5400;
const SPOKES: Readonly<Record<Quality, number>> = { low: 96, medium: 144, high: 192 };
const PIN_PX = 26;
/** Drawn after everything on the battlefield, in this order. */
const ORDER = { space: 900, ground: 901, clouds: 902, pins: 903, air: 904 };

const NATION_TINT = new Color(0x4cc0ff);
const CHOSEN_TINT = new Color(0xffb038);
const RIVAL_TINT = new Color(0xff5238);
const ALLY_TINT = new Color(0x46e08c);
const REST = 0.42;
/** At war the frontiers speak louder than the borders of peacetime. */
const REST_AT_WAR = 0.16;
const D = Math.PI / 180;
/** Marks the battlefield itself, in the glow table after the nations. */
const BATTLE_TINT = new Color(0xff4a2e);

export interface EarthOptions {
  place: Place;
  /** Fetch this map's own satellite picture for its patch. */
  mapId: string | null;
  /** That picture, if it is loaded already. Stays its owner's. */
  picture?: Texture;
  quality: Quality;
  /** The frontiers of a war to draw on the ground. */
  claims?: Claims;
  /** For a menu, which has its own marks and is opened on any connection: small pictures first, the borders and the sharp ones as they arrive. */
  quick?: boolean;
  /** Is the globe drawn so large that the finest picture of the ground shows? Asked when the sharp ones are fetched. */
  close?: () => boolean;
}

export interface Claims {
  /** Territory code per tile (war.ts), and a colour for each code. */
  readonly codes: Texture;
  readonly tints: readonly Color[];
  /** Round stretches of the map drawn larger than life: middle, radius, zoom. */
  readonly lenses: readonly { readonly x: number; readonly y: number; readonly radius: number; readonly zoom: number }[];
}

type Uniforms = Record<string, IUniform>;

export class Earth {
  readonly object = new Group();
  /** Direction to the sun in the local frame. Set before update(). */
  readonly sun = new Vector3(0, 1, 0);
  readonly ready: Promise<void>;
  nations: NationField | null = null;

  private readonly abort = new AbortController();
  private readonly shared: Uniforms;
  private readonly surface: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly cloudLayer: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly pins: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly space: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly air: Mesh<BufferGeometry, ShaderMaterial>;
  private readonly placeholder = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  private readonly owned: Texture[] = [];
  private pictures: Texture[] = [];
  private readonly glow = Array.from({ length: MAX_NATIONS + 1 }, (_, i) =>
    i === MAX_NATIONS ? new Vector4(BATTLE_TINT.r, BATTLE_TINT.g, BATTLE_TINT.b, 1.6) : new Vector4(NATION_TINT.r, NATION_TINT.g, NATION_TINT.b, NATIONS[i]?.playable ? REST : 0),
  );
  private readonly unproject = new Matrix4();
  private readonly viewport = new Vector2(1, 1);
  private readonly eye = new Vector3();
  private readonly tint = new Color();
  private patched = false;
  /** What faces the camera, in radians. */
  lon: number;
  lat: number;
  private readonly spansEarth: boolean;
  private time = 0;
  private chosen: PlayableCountryId | null = null;
  private hovered: PlayableCountryId | null = null;
  private rivals: readonly PlayableCountryId[] = [];
  private allies: readonly PlayableCountryId[] = [];
  /** Outline every nation at rest, not only the playable ones. */
  allNations = false;

  constructor(
    private readonly renderer: WebGLRenderer,
    private readonly opts: EarthOptions,
  ) {
    const { place, quality } = opts;
    this.lon = place.lon;
    this.lat = place.lat;
    const u = <T>(value: T): IUniform<T> => ({ value });
    this.placeholder.needsUpdate = true;
    this.spansEarth = spansEarth(place);
    this.shared = {
      toGeo: u(localToGeo(place.lon, place.lat)),
      centre: u(new Vector2(place.lon, Math.asinh(Math.tan(place.lat)))),
      halfMap: u(new Vector2(place.width / 2, place.height / 2)),
      radius: u(place.radius),
      tilesPerRadian: u(place.tilesPerRadian),
      bend: u(1),
      sun: u(this.sun),
      sunPower: u(SUN_POWER),
      clouds: u<Texture>(this.placeholder),
      drift: u(0),
      cloudAmount: u(1),
      glow: u(this.glow),
      borders: u(1),
      time: u(0),
      viewport: u(this.viewport),
      unproject: u(this.unproject),
    };

    const sheet = sheetGeometry(place, SPOKES[quality]);
    const layer = { transparent: true, depthTest: false, depthWrite: false, fog: false, side: FrontSide } as const;
    this.surface = new Mesh(
      sheet,
      new ShaderMaterial({
        ...layer,
        name: 'earth-ground',
        vertexShader: EARTH_VERTEX,
        fragmentShader: SURFACE_FRAGMENT,
        uniforms: {
          ...this.shared,
          lift: u(0),
          day: u<Texture>(this.placeholder),
          night: u<Texture>(this.placeholder),
          normals: u<Texture>(this.placeholder),
          ocean: u<Texture>(this.placeholder),
          patchMap: u<Texture>(this.placeholder),
          borderDistance: u<Texture>(this.placeholder),
          borderOwner: u<Texture>(this.placeholder),
          hasPatch: u(0),
          turned: u(new Vector2()),
          matchTone: u(1),
          cover: u(1),
          reachKm: u(BORDER_REACH_KM),
          claims: u<Texture>(opts.claims?.codes ?? this.placeholder),
          claimTints: u(opts.claims?.tints ?? Array.from({ length: 9 }, () => new Color(0, 0, 0))),
          claimed: u(opts.claims ? 1 : 0),
          enlarged: u(1),
          lenses: u(Array.from({ length: MAX_LENSES }, (_, i) => {
            const l = opts.claims?.lenses[i];
            return l ? new Vector4(l.x, l.y, l.radius, l.zoom) : new Vector4(0, 0, 0, 1);
          })),
        },
      }),
    );
    this.cloudLayer = new Mesh(
      sheet,
      new ShaderMaterial({
        ...layer,
        name: 'earth-clouds',
        vertexShader: EARTH_VERTEX,
        fragmentShader: CLOUD_FRAGMENT,
        uniforms: { ...this.shared, lift: u(place.radius * CLOUD_HEIGHT) },
      }),
    );
    this.pins = new Mesh(
      pinGeometry(opts.mapId === null || this.spansEarth ? null : [place.lon / D, place.lat / D]),
      new ShaderMaterial({ ...layer, name: 'earth-capitals', vertexShader: PIN_VERTEX, fragmentShader: PIN_FRAGMENT, uniforms: { ...this.shared, pinSize: u(PIN_PX) } }),
    );
    const screen = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.space = new Mesh(
      screen,
      new ShaderMaterial({
        ...layer,
        name: 'earth-space',
        vertexShader: SPACE_VERTEX,
        fragmentShader: SPACE_FRAGMENT,
        uniforms: { ...this.shared, amount: u(1), pixel: u(0.001), eye: u(new Vector3()), overGround: u(1), ground: u(1), cover: u(1) },
      }),
    );
    this.air = new Mesh(
      screen,
      new ShaderMaterial({
        ...layer,
        name: 'earth-air',
        // What lies behind dims by the air's transparency, and the light the air scatters adds to it.
        blending: CustomBlending,
        blendEquation: AddEquation,
        blendSrc: OneFactor,
        blendDst: SrcAlphaFactor,
        // The picture itself stays opaque, or the page behind the canvas would show through the air.
        blendSrcAlpha: ZeroFactor,
        blendDstAlpha: OneFactor,
        vertexShader: AIR_VERTEX,
        fragmentShader: AIR_FRAGMENT,
        uniforms: { ...this.shared, eye: u(this.eye), clearance: u(new Vector2()), ground: u(1), scale: u(place.radius * AIR_SCALE), amount: u(1) },
      }),
    );
    for (const name of ['space', 'surface', 'cloudLayer', 'pins', 'air'] as const) {
      const mesh = this[name];
      mesh.renderOrder = { space: ORDER.space, surface: ORDER.ground, cloudLayer: ORDER.clouds, pins: ORDER.pins, air: ORDER.air }[name];
      mesh.frustumCulled = false;
      this.object.add(mesh);
    }
    this.object.position.set(place.width / 2, 0, place.height / 2);
    this.pins.visible = false;
    this.ready = this.load();
  }

  private async load(): Promise<void> {
    const { signal } = this.abort;
    const { mapId, picture, quality } = this.opts;
    if (this.opts.quick) {
      await this.setPictures(await loadEarth(this.renderer, quality, signal, 'small'));
      void this.sharpen();
      return;
    }
    if (picture) this.showPatch(picture);
    try {
      const [pictures, nations] = await Promise.all([
        // The battle waits for these: on a phone they are 150 KB in place of 2.2 MB, and its globe is no wider than they are.
        loadEarth(this.renderer, quality, signal, quality === 'low' ? 'small' : 'whole'),
        loadNations(signal),
        mapId === null || picture ? null : loadMapPicture(this.renderer, mapId, quality, signal).then((t) => this.setPatch(t)),
      ]);
      if (signal.aborted) {
        for (const t of Object.values(pictures) as Texture[]) t.dispose();
        nations.dispose();
        return;
      }
      this.setNations(nations);
      await this.setPictures(pictures);
    } catch (e) {
      if (!signal.aborted) throw e;
    }
  }

  /** The rest, after the first picture. The globe stays as it is if any of it fails to load. */
  private async sharpen(): Promise<void> {
    const { signal } = this.abort;
    try {
      this.setNations(await loadNations(signal));
      await this.setPictures(await loadEarth(this.renderer, this.opts.quality, signal, this.opts.close?.() ? 'close' : 'whole'));
    } catch (e) {
      if (!signal.aborted) console.warn('The globe keeps its first pictures', e);
    }
  }

  private setNations(nations: NationField): void {
    if (this.abort.signal.aborted) return nations.dispose();
    this.nations = nations;
    const u = this.surface.material.uniforms;
    u.borderDistance.value = nations.distance;
    u.borderOwner.value = nations.owner;
  }

  private setPatch(t: Texture): void {
    if (this.abort.signal.aborted) return t.dispose();
    this.owned.push(t);
    this.renderer.initTexture(t);
    this.showPatch(t);
  }

  private showPatch(t: Texture): void {
    this.surface.material.uniforms.patchMap.value = t;
    this.patched = true;
  }

  private async setPictures(t: EarthTextures): Promise<void> {
    if (this.abort.signal.aborted) return void Object.values(t).forEach((p: Texture) => p.dispose());
    // Drawn until the new ones are all there.
    const before = this.pictures;
    this.pictures = [...before, ...Object.values(t)];
    // On the graphics card now, not in the frame that first climbs to the globe.
    for (const picture of Object.values(t)) {
      await breathe();
      if (this.abort.signal.aborted) return;
      this.renderer.initTexture(picture);
    }
    const u = this.surface.material.uniforms;
    u.day.value = t.day;
    u.night.value = t.night;
    u.normals.value = t.normals;
    u.ocean.value = t.ocean;
    this.shared.clouds.value = t.clouds;
    for (const old of before) old.dispose();
    this.pictures = Object.values(t);
  }

  /** Light nations up: the chosen one in gold, its rivals in red, its allies in green, the one under the pointer brighter. */
  highlight(chosen: PlayableCountryId | null, hovered: PlayableCountryId | null = null, rivals: readonly PlayableCountryId[] = [], allies: readonly PlayableCountryId[] = []): void {
    this.rivals = rivals;
    this.allies = allies;
    this.chosen = chosen;
    this.hovered = hovered;
  }

  /**
   * On the world map, centre the Earth on the tile under the camera, so that the side being fought over faces
   * it. The flat sheet lies exactly where it did: only what it curls around moves. North and south follow once
   * the sheet has nearly closed, because it is cut along a meridian through the poles.
   */
  turnTo(x: number, z: number, bend: number, swell: number): void {
    this.object.scale.setScalar(swell);
    if (!this.spansEarth) return;
    const { place } = this.opts;
    const turned = this.surface.material.uniforms.turned.value as Vector2;
    turned.x = x - place.width / 2;
    turned.y = (MathUtils.clamp(z, 0, place.height) - place.height / 2) * MathUtils.smoothstep(bend, 0.6, 0.97);
    this.lon = place.lon + turned.x / place.tilesPerRadian;
    const mercator = Math.asinh(Math.tan(place.lat)) - turned.y / place.tilesPerRadian;
    this.lat = Math.atan(Math.sinh(mercator));
    (this.shared.toGeo.value as Matrix3).copy(localToGeo(this.lon, this.lat));
    (this.shared.centre.value as Vector2).set(this.lon, mercator);
    this.object.position.x = place.width / 2 + turned.x;
    this.object.position.z = place.height / 2 + turned.y;
  }

  /** Height of the ground the flat picture lies on. */
  setGround(y: number): void {
    this.object.position.y = y;
  }

  update(camera: PerspectiveCamera, stages: Readonly<Stages>, dt: number, still: boolean): void {
    const { place } = this.opts;
    const s = this.shared;
    if (!still) this.time += dt;
    s.time.value = this.time % 1000;
    s.drift.value = ((this.time / CLOUD_TURN_S) % 1) * Math.PI * 2;
    s.bend.value = stages.bend;
    // Thinner over a war: its frontiers must be read through them.
    s.cloudAmount.value = stages.clouds * (this.opts.claims ? 0.72 : 1);
    s.borders.value = stages.space;
    this.renderer.getDrawingBufferSize(this.viewport);
    // Rays from the eye in world axes; the camera's own position drops out.
    this.unproject.copy(camera.matrixWorld).setPosition(0, 0, 0).multiply(camera.projectionMatrixInverse);

    const ground = this.surface.material.uniforms;
    ground.cover.value = stages.cover;
    ground.matchTone.value = stages.bend;
    ground.enlarged.value = enlargedAt(stages.bend);
    // A picture of the whole Earth is coarser than the globe's own, and enlarges small countries.
    if (this.patched) ground.hasPatch.value = this.spansEarth ? enlargedAt(stages.bend) : 1;
    this.surface.visible = stages.cover > 0;
    this.cloudLayer.visible = stages.clouds > 0;
    this.pins.visible = this.nations !== null && stages.space > 0 && !this.opts.quick;
    const behind = this.space.material.uniforms;
    this.space.visible = stages.cover > 0;
    // A menu writes over its sky.
    behind.amount.value = stages.space * (this.opts.quick ? 0.6 : 1);
    // A sheet that is still flat ends in a horizon far enough away to look it.
    const sea = place.radius / Math.max(stages.bend, 0.02);
    this.eyeFrom(camera, sea, behind.eye.value as Vector3);
    const out = (behind.eye.value as Vector3).length();
    behind.ground.value = sea;
    behind.overGround.value = (out - sea) * (out + sea);
    behind.cover.value = MathUtils.smoothstep(stages.cover, 0.2, 1);
    this.space.material.uniforms.pixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / (this.viewport.y * lensShare(camera));

    this.air.visible = stages.bend > 0.01;
    if (this.air.visible) {
      const a = this.air.material.uniforms;
      const r = place.radius / stages.bend;
      const scale = place.radius * AIR_SCALE;
      const top = r + scale * AIR_TOP;
      const d = this.eyeFrom(camera, r, this.eye).length();
      a.ground.value = r;
      a.amount.value = Math.min(1, stages.bend * 3);
      // The factored form keeps its digits when the sphere is still nearly flat.
      (a.clearance.value as Vector2).set((d - r) * (d + r), (d - top) * (d + top));
    }

    const ease = still ? 1 : 1 - Math.exp(-8 * dt);
    const rest = this.opts.claims ? REST_AT_WAR : REST;
    for (let i = 0; i < NATIONS.length; i++) {
      const { id, playable } = NATIONS[i];
      const g = this.glow[i];
      const chosen = id === this.chosen;
      const rival = this.rivals.includes(id);
      const ally = this.allies.includes(id);
      this.tint.copy(chosen ? CHOSEN_TINT : rival ? RIVAL_TINT : ally ? ALLY_TINT : NATION_TINT);
      g.x += (this.tint.r - g.x) * ease;
      g.y += (this.tint.g - g.y) * ease;
      g.z += (this.tint.b - g.z) * ease;
      g.w += ((chosen ? 1 : id === this.hovered ? 0.95 : rival || ally ? 0.8 : playable || this.allNations ? rest : 0) - g.w) * ease;
    }
  }

  /** The camera as seen from the centre of a sphere that touches the map centre, in the Earth's own measure. */
  private eyeFrom(camera: PerspectiveCamera, radius: number, out: Vector3): Vector3 {
    out.copy(camera.position).sub(this.object.position).divideScalar(this.object.scale.x);
    out.y += radius;
    return out;
  }

  dispose(): void {
    this.abort.abort();
    this.surface.geometry.dispose();
    this.pins.geometry.dispose();
    this.space.geometry.dispose();
    for (const m of [this.surface, this.cloudLayer, this.pins, this.space, this.air]) m.material.dispose();
    for (const t of [...this.owned, ...this.pictures]) t.dispose();
    this.nations?.dispose();
    this.placeholder.dispose();
  }
}

/** Share of the canvas's height that the camera's field of view spans: less than 1 where a view offset frames a part of it. */
const lensShare = ({ view }: PerspectiveCamera): number => (view?.enabled ? view.fullHeight / view.height : 1);

/** Directions from the Earth's centre in rings around the map centre: a tile apart on the map, wider beyond. */
function sheetGeometry(place: Place, spokes: number): BufferGeometry {
  const corner = Math.min(2.2, (Math.hypot(place.width, place.height) * 0.55) / place.tilesPerRadian);
  const fine = Math.max(1.6, (Math.PI * 2 * place.width * 0.5) / spokes / 2) / place.radius;
  const coarse = Math.PI / 110;
  const angles: number[] = [];
  for (let a = Math.min(fine, coarse), step = a; a < Math.PI; a += step) {
    angles.push(a);
    if (a > corner) step = Math.min(coarse, step * 1.12);
  }
  angles.push(Math.PI);
  const position = [0, 1, 0];
  const faces: number[] = [];
  for (let r = 0; r < angles.length; r++) {
    for (let s = 0; s < spokes; s++) {
      const way = (s / spokes) * Math.PI * 2;
      position.push(Math.sin(angles[r]) * Math.cos(way), Math.cos(angles[r]), Math.sin(angles[r]) * Math.sin(way));
      const i = 1 + r * spokes + s;
      const next = 1 + r * spokes + ((s + 1) % spokes);
      if (r === 0) faces.push(0, next, i);
      else faces.push(i - spokes, next, i, i - spokes, next - spokes, next);
    }
  }

  // Faces across the meridian opposite the map are drawn once for each end of the flat sheet.
  const toGeo = localToGeo(place.lon, place.lat);
  const at = new Vector3();
  const turns: number[] = [];
  for (let i = 0; i < position.length; i += 3) {
    at.fromArray(position, i).applyMatrix3(toGeo);
    const turn = Math.atan2(-at.z, at.x) - place.lon;
    turns.push(turn - Math.PI * 2 * Math.round(turn / (Math.PI * 2)));
  }
  const side: number[] = turns.map(() => 0);
  const index: number[] = [];
  for (let f = 0; f < faces.length; f += 3) {
    const corners = faces.slice(f, f + 3);
    const t = corners.map((i) => turns[i]);
    if (Math.max(...t) - Math.min(...t) <= Math.PI) {
      index.push(...corners);
      continue;
    }
    for (const end of [-1, 1]) {
      for (const i of corners) {
        index.push(side.length);
        side.push(end);
        position.push(position[i * 3], position[i * 3 + 1], position[i * 3 + 2]);
      }
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  g.setAttribute('side', new BufferAttribute(new Float32Array(side), 1));
  g.setIndex(index);
  return g;
}

/** Every capital, and the battlefield. */
function pinGeometry(battle: LonLat | null): InstancedBufferGeometry {
  const g = new InstancedBufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const places = [...NATIONS.map((n) => n.capital), ...(battle ? [battle] : [])];
  const geo = new Float32Array(places.length * 3);
  const at = new Vector3();
  places.forEach(([lon, lat], i) => geoDirection(lon, lat, at).toArray(geo, i * 3));
  g.setAttribute('geo', new InstancedBufferAttribute(geo, 3));
  g.setAttribute('nation', new InstancedBufferAttribute(Float32Array.from(places, (_, i) => (i < NATIONS.length ? i : MAX_NATIONS)), 1));
  g.instanceCount = places.length;
  return g;
}
