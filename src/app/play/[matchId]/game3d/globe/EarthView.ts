/**
 * The Earth on its own, for menus: drag to spin, scroll or pinch to zoom, click a country to pick it.
 * Owns a canvas inside `container` and draws only while it is on screen.
 */

import { AgXToneMapping, MathUtils, Matrix3, Matrix4, PerspectiveCamera, Quaternion, Scene, Vector3, WebGLRenderTarget, WebGLRenderer } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import type { PlayableCountryId } from '@/config/countries';
import type { EarthSeat, Quality } from '../contract';
import { LIGHT, ScenePass } from '../scenePass';
import { Earth } from './earth';
import { getMapCatalogEntry, type CountryMapId } from '@/config/maps/catalog';
import { tileToLonLat } from '@/config/maps/georef';
import { blendAt, handoverRange, wholeEarthDistance, type Stages } from './handover';
import { NATIONS, type Nation } from './nations';
import { geoDirection, localToGeo, lonLatOf, placeOf, type LonLat, type Place } from './place';

const RADIUS = 100;
const FOV = 35;
const HALF = Math.PI / 180;
/** The local frame stands on (0 E, 0 N): +Y is that point, -Z the north pole, +X longitude 90 east. */
const HOME: Place = { lon: 0, lat: 0, radius: RADIUS, tilesPerRadian: RADIUS, width: 2, height: 2 };
const WHOLE: Readonly<Stages> = { cover: 1, bend: 1, space: 1, clouds: 1 };
const MAX_LAT = 80;
const MAX_PIXEL_RATIO: Readonly<Record<Quality, number>> = { low: 1, medium: 1.5, high: 2 };
/** Up to this many pixels high, a 4096 wide picture of the ground has one point or more for each pixel of the globe. */
const CLOSE_PX = 1300;
/** A press that moves less than this is a click. */
const CLICK_PX = 5;
/** Degrees per second a flick can give the globe. */
const MAX_SPEED = 80;
/** Clicks this close to a capital pick its nation, so small countries are easy to hit. */
const PIN_REACH_PX = 22;
/** While it only turns by itself the globe is drawn at half the usual rate. */
const IDLE_FRAME_MS = 30;

/** A rectangle in the container, CSS pixels. */
export interface Frame {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface EarthViewOptions {
  container: HTMLElement;
  quality?: Quality;
  reducedMotion?: boolean;
  /** View centre at the start. */
  look?: LonLat;
  /** Centre distance in Earth radii: 1.35 (close) to 6. */
  distance?: number;
  /** Degrees per second the globe turns while nobody touches it (0 = still). */
  spin?: number;
  /** Where the sun stands overhead. Default: up and to the left of the viewer, moving with the view. */
  sun?: LonLat;
  /** A country was clicked, or null for a click on anything else. */
  onPick?: (id: PlayableCountryId | null, at: LonLat | null, x: number, y: number) => void;
  onHover?: (id: PlayableCountryId | null) => void;
  onError?: (error: unknown) => void;
  /** After every frame, to lay labels over the globe. */
  onFrame?: () => void;
  /** The globe fills this part of the container, and the rest shows space. Asked again on a resize. */
  frame?: () => Frame;
  /** The page scrolls: the wheel and vertical swipes belong to it. */
  scrolls?: boolean;
}

const MIN_DISTANCE = 1.35;
const MAX_DISTANCE = 6;

/** How far above the ground a match on this map opens, in Earth radii (null = a generated field). */
export function openingHeight(mapId: CountryMapId | null, aspect: number): number {
  const { width, height } = getMapCatalogEntry(mapId ?? 'random');
  const place = placeOf(width, height, mapId && ((x, y) => tileToLonLat(mapId, x, y)));
  const range = handoverRange(place);
  const radius = place.radius * range.swell;
  return wholeEarthDistance(radius, (a) => blendAt(range, a), aspect) / radius;
}

export class EarthView {
  readonly canvas: HTMLCanvasElement;
  readonly camera = new PerspectiveCamera(FOV, 1, 1, RADIUS * 20);
  /** Resolves once the textures are in; rejects when they cannot be loaded. */
  readonly ready: Promise<void>;

  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly composer: EffectComposer;
  private readonly earth: Earth;
  private readonly resizer: ResizeObserver;
  private readonly watcher: IntersectionObserver;
  private readonly quality: Quality;
  private readonly still: boolean;
  private readonly spin: number;
  private readonly fixedSun: Vector3 | null;
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private readonly v = new Vector3();
  private lon: number;
  private lat: number;
  private distance: number;
  private wanted: number;
  private speedLon = 0;
  private speedLat = 0;
  private flight: { lon: number; lat: number; distance: number; fromLon: number; fromLat: number; fromDistance: number; t: number; seconds: number } | null = null;
  private pressed: { x: number; y: number; moved: boolean } | null = null;
  private pinch = 0;
  private movedMs = 0;
  private chosen: PlayableCountryId | null = null;
  private hovered: PlayableCountryId | null = null;
  private rivals: readonly PlayableCountryId[] = [];
  private allies: readonly PlayableCountryId[] = [];
  private anyNation = false;
  private container: HTMLElement;
  private frameOf: (() => Frame) | null;
  private frame: Frame = { x: 0, y: 0, width: 1, height: 1 };
  private follow: Follow | null = null;
  private readonly pose = new Pose();
  private idleS = 0;
  private lastMs = -1;
  private raf = 0;
  private onScreen = true;
  private loaded = false;
  private disposed = false;
  private width = 1;
  private height = 1;

  constructor(private readonly opts: EarthViewOptions) {
    this.container = opts.container;
    this.frameOf = opts.frame ?? null;
    this.quality = opts.quality ?? 'high';
    this.still = opts.reducedMotion ?? false;
    this.spin = this.still ? 0 : (opts.spin ?? 1.5);
    [this.lon, this.lat] = opts.look ?? [48, 28];
    this.distance = this.wanted = MathUtils.clamp(opts.distance ?? 3.9, MIN_DISTANCE, MAX_DISTANCE);
    this.fixedSun = opts.sun ? toLocal(opts.sun[0], opts.sun[1], new Vector3()) : null;

    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'display:block;width:100%;height:100%;cursor:grab';
    this.canvas.style.touchAction = opts.scrolls ? 'pan-y' : 'none';
    this.renderer = new WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.toneMapping = AgXToneMapping;
    this.composer = new EffectComposer(this.renderer, new WebGLRenderTarget(1, 1, { ...LIGHT, depthBuffer: false }));
    // Two samples are enough where pixels are small already.
    this.composer.addPass(new ScenePass(this.scene, this.camera, this.quality === 'high' && window.devicePixelRatio < 1.5 ? 4 : 2));
    this.composer.addPass(new OutputPass());
    this.earth = new Earth(this.renderer, { place: HOME, mapId: null, quality: this.quality, quick: true, close: () => this.height * this.renderer.getPixelRatio() > CLOSE_PX });
    this.earth.object.position.set(0, RADIUS, 0);
    this.earth.object.visible = false;
    this.scene.add(this.earth.object);

    opts.container.appendChild(this.canvas);
    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(opts.container);
    this.watcher = new IntersectionObserver(([e]) => {
      this.onScreen = e.isIntersecting;
      this.wake();
    });
    this.watcher.observe(this.canvas);
    const c = this.canvas;
    c.addEventListener('pointerdown', this.onDown);
    c.addEventListener('pointermove', this.onMove);
    c.addEventListener('pointerup', this.onUp);
    c.addEventListener('pointercancel', this.onUp);
    c.addEventListener('pointerleave', this.onLeave);
    c.addEventListener('wheel', this.onWheel, { passive: false });
    this.resize();
    this.aim();
    this.ready = this.earth.ready.then(() => {
      if (this.disposed) return;
      this.loaded = true;
      this.earth.object.visible = true;
      this.wake();
    });
    this.ready.catch((e) => opts.onError?.(e));
  }

  /** Show a nation as chosen (gold), others as its rivals (red) and its allies (green). Does not move the view; see flyTo. */
  setChosen(id: PlayableCountryId | null, rivals: readonly PlayableCountryId[] = [], allies: readonly PlayableCountryId[] = []): void {
    this.chosen = id;
    this.rivals = rivals;
    this.allies = allies;
  }

  /** Whether every nation can be picked, or only those a player can lead. */
  setAnyNation(any: boolean): void {
    this.anyNation = any;
    this.earth.allNations = any;
  }

  /** Carry the globe over into another element, in the middle of a flight if need be. */
  moveTo(container: HTMLElement, frame: (() => Frame) | null): void {
    this.resizer.unobserve(this.container);
    this.container = container;
    this.frameOf = frame;
    container.appendChild(this.canvas);
    this.resizer.observe(container);
    this.resize();
  }

  /**
   * Fly to where another camera over the Earth stands and keep to it, filling the container on the way: from
   * then on both draw the same Earth, after `onArrive`. Called again on the way, it turns to the new camera.
   */
  followSeat(seat: (out: EarthSeat) => void, seconds: number, onArrive?: () => void): void {
    this.flight = null;
    this.pointers.clear();
    this.hover(null);
    this.follow = { seat, seconds, onArrive, startMs: -1, t: 0, from: this.pose.copyOf(this.camera, this.earth.sun), frame: { ...this.frame } };
  }

  /** Let go of the other camera: the globe is its own again. */
  unfollow(): void {
    this.follow = null;
    this.resize();
  }

  /** Turn to a place, and to a distance in Earth radii if given. */
  flyTo(at: LonLat, distance = this.wanted): void {
    const turn = ((((at[0] - this.lon + 180) % 360) + 360) % 360) - 180;
    const to = MathUtils.clamp(distance, MIN_DISTANCE, MAX_DISTANCE);
    this.speedLon = this.speedLat = 0;
    this.idleS = 0;
    const far = Math.hypot(turn, at[1] - this.lat) / 90 + Math.abs(to - this.distance) / 3;
    this.flight = {
      lon: this.lon + turn,
      lat: MathUtils.clamp(at[1], -MAX_LAT, MAX_LAT),
      distance: to,
      fromLon: this.lon,
      fromLat: this.lat,
      fromDistance: this.distance,
      t: 0,
      seconds: this.still ? 0 : MathUtils.clamp(0.6 + far, 0.6, 2.2),
    };
  }

  flyToNation(id: PlayableCountryId, distance = 2.6): void {
    const nation = NATIONS.find((n) => n.id === id);
    if (nation) this.flyTo(nation.capital, distance);
  }

  /** CSS pixels of a place in the canvas, for labels; false behind the Earth. `up`: its distance from the centre, in radii. */
  screenOf(at: LonLat, out: { x: number; y: number }, up = 1): boolean {
    const p = toLocal(at[0], at[1], this.v).multiplyScalar(RADIUS * up);
    const eye = this.camera.position;
    const over = eye.lengthSq() - RADIUS * RADIUS;
    // In sight from this side of the horizon, and beyond it where it clears the rim.
    const nearer = p.dot(eye) > RADIUS * RADIUS;
    const rim = (p.dot(eye) - RADIUS * RADIUS) ** 2 < over * (p.lengthSq() - RADIUS * RADIUS);
    const shown = nearer || rim;
    p.project(this.camera);
    out.x = ((p.x + 1) / 2) * this.width;
    out.y = ((1 - p.y) / 2) * this.height;
    return shown;
  }

  /** The place under a canvas position in CSS pixels, or null off the globe. */
  placeAt(x: number, y: number): LonLat | null {
    const eye = this.camera.position;
    const ray = this.v.set((x / this.width) * 2 - 1, 1 - (y / this.height) * 2, 0.5).unproject(this.camera).sub(eye).normalize();
    const b = eye.dot(ray);
    const hit = b * b - eye.lengthSq() + RADIUS * RADIUS;
    if (hit < 0) return null;
    ray.multiplyScalar(-b - Math.sqrt(hit)).add(eye).divideScalar(RADIUS);
    return lonLatOf(this.v.set(ray.y, -ray.z, -ray.x));
  }

  private open(n: Nation): boolean {
    return n.playable || this.anyNation;
  }

  /** The nation at a canvas position: its land, or else the nearest capital close by. */
  nationAt(x: number, y: number): PlayableCountryId | null {
    const at = this.placeAt(x, y);
    const land = at && this.earth.nations?.at(at[0], at[1]);
    if (land && this.open(land)) return land.id;
    let best: PlayableCountryId | null = null;
    let near = PIN_REACH_PX;
    const pin = { x: 0, y: 0 };
    for (const n of NATIONS) {
      if (!this.open(n)) continue;
      if (!this.screenOf(n.capital, pin)) continue;
      const d = Math.hypot(pin.x - x, pin.y - y);
      if (d < near) [near, best] = [d, n.id];
    }
    return best;
  }

  // -------------------------------------------------------------------------
  // Input
  // -------------------------------------------------------------------------

  private readonly onDown = (e: PointerEvent): void => {
    if (this.follow) return;
    this.canvas.setPointerCapture(e.pointerId);
    this.movedMs = e.timeStamp;
    this.pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    this.pressed = this.pointers.size === 1 ? { x: e.offsetX, y: e.offsetY, moved: false } : null;
    this.pinch = this.spreadOf();
    this.speedLon = this.speedLat = 0;
    this.flight = null;
    this.idleS = 0;
    this.canvas.style.cursor = 'grabbing';
  };

  private readonly onMove = (e: PointerEvent): void => {
    const p = this.pointers.get(e.pointerId);
    if (!p) {
      if (e.pointerType !== 'touch') this.hover(this.nationAt(e.offsetX, e.offsetY));
      return;
    }
    const from = { x: p.x, y: p.y };
    p.x = e.offsetX;
    p.y = e.offsetY;
    this.idleS = 0;
    if (this.pointers.size > 1) {
      const spread = this.spreadOf();
      if (this.pinch > 0 && spread > 0) this.zoomBy(this.pinch / spread);
      this.pinch = spread;
      return;
    }
    if (this.pressed && !this.pressed.moved) {
      if (Math.hypot(p.x - this.pressed.x, p.y - this.pressed.y) < CLICK_PX) return;
      this.pressed.moved = true;
      this.hover(null);
      this.canvas.style.cursor = 'grabbing';
    }
    const [lon, lat] = this.dragged(from, p);
    this.turn(lon, lat);
    const seconds = Math.max(0.004, (e.timeStamp - this.movedMs) / 1000);
    const speed = (degrees: number) => MathUtils.clamp(degrees / seconds, -MAX_SPEED, MAX_SPEED);
    this.speedLon = MathUtils.lerp(this.speedLon, speed(lon), 0.4);
    this.speedLat = MathUtils.lerp(this.speedLat, speed(lat), 0.4);
    this.movedMs = e.timeStamp;
  };

  private readonly onUp = (e: PointerEvent): void => {
    if (!this.pointers.delete(e.pointerId)) return;
    this.pinch = this.spreadOf();
    if (this.pointers.size > 0) return;
    this.canvas.style.cursor = this.hovered ? 'pointer' : 'grab';
    if (this.still || e.timeStamp - this.movedMs > 80) this.speedLon = this.speedLat = 0;
    if (this.pressed && !this.pressed.moved && e.type === 'pointerup') this.opts.onPick?.(this.nationAt(e.offsetX, e.offsetY), this.placeAt(e.offsetX, e.offsetY), e.offsetX, e.offsetY);
    this.pressed = null;
  };

  private readonly onLeave = (): void => this.hover(null);

  private readonly onWheel = (e: WheelEvent): void => {
    // A pinch on a trackpad arrives as a wheel with ctrl.
    if (this.follow || (this.opts.scrolls && !e.ctrlKey)) return;
    e.preventDefault();
    this.flight = null;
    this.idleS = 0;
    const px = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? e.deltaY * 16 : e.deltaY;
    this.zoomBy(Math.exp(MathUtils.clamp(px, -120, 120) * 0.0022));
  };

  /** Degrees to turn so the ground grabbed at `from` stays under the pointer; near the rim, an even pace. */
  private dragged(from: { x: number; y: number }, to: { x: number; y: number }): [lon: number, lat: number] {
    const perPx = (2 * Math.tan((this.camera.fov / 2) * HALF) * (this.distance - 1)) / this.frame.height / HALF;
    const even: [number, number] = [((from.x - to.x) * perPx) / Math.max(0.3, Math.cos(this.lat * HALF)), (to.y - from.y) * perPx];
    const [a, b] = [this.placeAt(from.x, from.y), this.placeAt(to.x, to.y)];
    if (!a || !b) return even;
    const lon = ((((a[0] - b[0] + 180) % 360) + 360) % 360) - 180;
    const lat = a[1] - b[1];
    return Math.hypot(lon, lat) > 2.5 * Math.hypot(...even) ? even : [lon, lat];
  }

  private spreadOf(): number {
    if (this.pointers.size < 2) return 0;
    const [a, b] = this.pointers.values();
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  /** Scale the height above the ground, not the distance from the centre. */
  private zoomBy(factor: number): void {
    this.wanted = MathUtils.clamp(1 + (this.wanted - 1) * factor, MIN_DISTANCE, MAX_DISTANCE);
  }

  private hover(id: PlayableCountryId | null): void {
    if (id === this.hovered) return;
    this.hovered = id;
    this.canvas.style.cursor = id ? 'pointer' : 'grab';
    this.opts.onHover?.(id);
  }

  private turn(lon: number, lat: number): void {
    this.lon = ((((this.lon + lon + 180) % 360) + 360) % 360) - 180;
    this.lat = MathUtils.clamp(this.lat + lat, -MAX_LAT, MAX_LAT);
    this.aim();
  }

  /** Stand the camera where lon, lat and distance say. */
  private aim(): void {
    const { camera } = this;
    toLocal(this.lon, this.lat, camera.position).multiplyScalar(this.distance * RADIUS);
    camera.up.set(0, 0, -1);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld();
  }

  // -------------------------------------------------------------------------
  // Frames
  // -------------------------------------------------------------------------

  private resize(): void {
    const { clientWidth, clientHeight } = this.container;
    this.width = Math.max(1, clientWidth);
    this.height = Math.max(1, clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO[this.quality]);
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(this.width, this.height);
    if (!this.follow) this.lens(FOV, this.frameOf?.() ?? { x: 0, y: 0, width: this.width, height: this.height });
    this.wake();
  }

  /** Frame the field of view on a part of the canvas. */
  private lens(fov: number, frame: Frame): void {
    this.frame = frame;
    this.camera.fov = fov;
    this.camera.setViewOffset(Math.max(1, frame.width), Math.max(1, frame.height), -frame.x, -frame.y, this.width, this.height);
  }

  private wake(): void {
    if (this.raf || this.disposed || !this.onScreen || !this.loaded) return;
    this.lastMs = -1;
    this.raf = requestAnimationFrame(this.draw);
  }

  private readonly draw = (now: number): void => {
    this.raf = this.onScreen && !this.disposed ? requestAnimationFrame(this.draw) : 0;
    if (this.lastMs >= 0 && now - this.lastMs < IDLE_FRAME_MS && this.resting) return;
    const dt = this.lastMs < 0 ? 0 : Math.min(0.1, (now - this.lastMs) / 1000);
    this.lastMs = now;
    const { camera } = this;
    if (this.follow) this.trail(this.follow, now);
    else {
      this.move(dt);
      this.aim();
      if (this.fixedSun) this.earth.sun.copy(this.fixedSun);
      else this.earth.sun.set(-0.72, 0.42, 0.62).normalize().transformDirection(camera.matrixWorld);
    }
    this.earth.highlight(this.chosen, this.hovered, this.rivals, this.allies);
    this.earth.update(camera, WHOLE, dt, this.still);
    this.composer.render(dt);
    this.opts.onFrame?.();
  };

  private get resting(): boolean {
    return !this.flight && !this.follow && this.pointers.size === 0 && Math.abs(this.wanted - this.distance) < 1e-3 && Math.hypot(this.speedLon, this.speedLat) < 2;
  }

  private trail(f: Follow, now: number): void {
    // By the clock, so that a page busy loading a battle does not fall behind it.
    if (f.startMs < 0) f.startMs = now;
    const arrived = f.t === 1;
    f.t = f.seconds > 0 ? Math.min(1, (now - f.startMs) / 1000 / f.seconds) : 1;
    const k = f.t * f.t * (3 - 2 * f.t);
    this.pose.between(f, k, this.camera, this.earth.sun);
    const { frame } = f;
    const { lerp } = MathUtils;
    this.lens(this.pose.fov, { x: lerp(frame.x, 0, k), y: lerp(frame.y, 0, k), width: lerp(frame.width, this.width, k), height: lerp(frame.height, this.height, k) });
    if (f.t === 1 && !arrived) f.onArrive?.();
  }

  private move(dt: number): void {
    const f = this.flight;
    if (f) {
      f.t = f.seconds > 0 ? Math.min(1, f.t + dt / f.seconds) : 1;
      const k = f.t * f.t * f.t * (f.t * (f.t * 6 - 15) + 10);
      this.lon = MathUtils.lerp(f.fromLon, f.lon, k);
      this.lat = MathUtils.lerp(f.fromLat, f.lat, k);
      this.distance = this.wanted = MathUtils.lerp(f.fromDistance, f.distance, k);
      if (f.t === 1) this.flight = null;
      return;
    }
    this.distance += (this.wanted - this.distance) * (this.still ? 1 : 1 - Math.exp(-9 * dt));
    if (this.pointers.size > 0) return;
    const drag = Math.exp(-3 * dt);
    this.speedLon *= drag;
    this.speedLat *= drag;
    this.idleS += dt;
    const spin = this.chosen || this.hovered ? 0 : this.spin * MathUtils.smoothstep(this.idleS, 1.5, 4);
    this.turn((this.speedLon + spin) * dt, this.speedLat * dt);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.resizer.disconnect();
    this.watcher.disconnect();
    this.earth.dispose();
    for (const p of this.composer.passes) p.dispose();
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}

/** Unit vector of a place in the view's own axes (HOME). */
function toLocal(lon: number, lat: number, out: Vector3): Vector3 {
  geoDirection(lon, lat, out);
  return out.set(-out.z, out.x, -out.y);
}

/** A camera over the Earth in the view's own axes, kept as its turn and the Earth's centre as it sees it. */
interface Stand {
  readonly turn: Quaternion;
  readonly centre: Vector3;
  readonly sun: Vector3;
  fov: number;
}

interface Follow {
  readonly seat: (out: EarthSeat) => void;
  readonly seconds: number;
  readonly onArrive?: () => void;
  startMs: number;
  t: number;
  readonly from: Stand;
  readonly frame: Frame;
}

/** Moves the camera between its own stand and one over another part of the Earth. */
class Pose {
  fov = FOV;
  private readonly seat: EarthSeat = { lon: 0, lat: 0, at: new Vector3(0, 3, 0), turn: new Quaternion(), fov: FOV, sun: new Vector3(0, 1, 0) };
  private readonly to: Stand = { turn: new Quaternion(), centre: new Vector3(), sun: new Vector3(), fov: FOV };
  private readonly rotation = new Matrix3();
  private readonly matrix = new Matrix4();
  private readonly axes = new Quaternion();
  private readonly unturn = new Quaternion();

  copyOf(camera: PerspectiveCamera, sun: Vector3): Stand {
    const turn = camera.quaternion.clone();
    return { turn, centre: camera.position.clone().negate().applyQuaternion(turn.clone().invert()), sun: sun.clone(), fov: camera.fov };
  }

  between({ seat: read, from }: Follow, k: number, camera: PerspectiveCamera, sun: Vector3): void {
    const { seat, to } = this;
    read(seat);
    // From the seat's axes to geographic ones, and on to the view's.
    this.rotation.copy(TO_VIEW).multiply(localToGeo(seat.lon, seat.lat));
    this.axes.setFromRotationMatrix(this.matrix.setFromMatrix3(this.rotation));
    to.turn.copy(this.axes).multiply(seat.turn);
    to.sun.copy(seat.sun).applyQuaternion(this.axes);
    to.centre.copy(seat.at).multiplyScalar(-RADIUS).applyQuaternion(this.unturn.copy(seat.turn).invert());
    // Turning about the Earth's centre keeps it where it is in the picture all the way.
    camera.quaternion.slerpQuaternions(from.turn, to.turn, k);
    camera.position.lerpVectors(from.centre, to.centre, k).applyQuaternion(camera.quaternion).negate();
    camera.updateMatrixWorld();
    sun.lerpVectors(from.sun, to.sun, k).normalize();
    this.fov = MathUtils.lerp(from.fov, seat.fov, k);
  }
}

const TO_VIEW = localToGeo(HOME.lon, HOME.lat).transpose();
