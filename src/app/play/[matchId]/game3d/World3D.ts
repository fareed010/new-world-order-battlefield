/**
 * The 3D battlefield: owns the canvas, WebGL renderer, scene, camera and post chain, and runs the render
 * modules. A module that fails to load or throws while drawing is switched off and listed in `failures`;
 * the others carry on.
 */

import {
  AgXToneMapping,
  Color,
  Mesh,
  PCFShadowMap,
  PerspectiveCamera,
  Scene,
  SRGBColorSpace,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
  type Material,
  type Object3D,
  type Texture,
} from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import {
  MODULE_NAMES,
  type DriveState,
  type Environment,
  type Frame,
  type MapState,
  type Module3D,
  type ModuleContext,
  type ModuleExports,
  type ModuleFactory,
  type ModuleName,
  type ModuleTypes,
  type Quality,
  type RayHit,
  type Terrain,
  type ViewState,
} from './contract';
import { FlatTerrain } from './flatTerrain';
import { FrameBuilder, type WorldInput } from './frame';
import { breathe } from './offthread';
import { SharpOutputPass } from './outputPass';
import { EFFORTS, type Effort } from './pacing';
import { LIGHT, ScenePass } from './scenePass';
import { Soundstage } from './soundstage';
import { lightenShadows } from './sunShade';
import { compileModule, warmUp } from './warmup';
import { Arrivals, PATIENCE_MS } from '../loading/arrivals';

type Loader<N extends ModuleName> = () => Promise<ModuleExports<N>>;
export type ModuleLoaders = { readonly [N in ModuleName]?: Loader<N> };

/** Every module behind its own dynamic import, so one that does not even compile cannot stop the rest. */
export const ALL_MODULES: { readonly [N in ModuleName]: Loader<N> } = {
  terrain: () => import('./terrain'),
  structures: () => import('./structures'),
  units: () => import('./units'),
  camera: () => import('./camera'),
  sky: () => import('./sky'),
  globe: () => import('./globe'),
  fx: () => import('./fx'),
};

export { hasWebGL2 } from './webgl';

export interface World3DOptions {
  /** The canvas is appended here and follows its size. */
  container: HTMLElement;
  mapId: string;
  /** Match seed, for the weather and the start hour. Without one: a clear day from nine o'clock. */
  seed?: number;
  state: MapState;
  quality: Quality;
  reducedMotion: boolean;
  modules?: ModuleLoaders;
  /** Module name -> showcase scene to load in its place (ModuleExports.scenes). */
  scenes?: Partial<Record<ModuleName, string>>;
  /** The graphics context is gone for good or cannot be created again: fall back to 2D. */
  onContextLost?: () => void;
}

export interface WorldStats {
  fps: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  /** Milliseconds of script per frame, smoothed. */
  cpuMs: number;
}

const MAX_PIXEL_RATIO: Readonly<Record<Quality, number>> = { low: 1, medium: 1.25, high: 1.5 };
/** However slow the machine: below this, edges fall apart into stairs. */
const MIN_PIXEL_RATIO = 0.75;
const MSAA_SAMPLES: Readonly<Record<Quality, number>> = { low: 0, medium: 2, high: 2 };

/** After this long, or once nothing has arrived for PATIENCE_MS, the battle goes on without what is missing. A slow line that still brings something is waited for. */
const MOST_PATIENCE_MS = 300_000;

/** A point nearer than this to the camera's plane (tiles) has no place on the screen. */
const IN_FRONT = 0.05;
/** Where a look above the horizon ends (tiles), and the slope from which a look down reaches the sea sooner. */
const HORIZON = 400;
const HORIZON_SLOPE = 1e-3;

export class World3D {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(45, 1, 0.1, 4000);
  readonly view: ViewState = { mode: 'command', followId: null, lookYaw: 0, lookPitch: 0, sight: 0, focusX: 0, focusZ: 0, altitude: 0, globeBlend: 0 };
  readonly env: Environment = { sunDirection: new Vector3(-0.5, 0.75, -0.4).normalize(), timeOfDay: 10, daylight: 1, windX: 0.6, windZ: 0.25, shut: 0, airTint: new Color(1, 1, 1), rain: 0, wet: 0, snow: 0, mist: new Color(0.6, 0.63, 0.66) };
  readonly modules: Partial<ModuleTypes> = {};
  readonly failures = new Map<ModuleName, unknown>();
  readonly stats: WorldStats = { fps: 0, drawCalls: 0, triangles: 0, geometries: 0, textures: 0, cpuMs: 0 };
  /** Resolves with the first whole picture: every module has loaded or failed, and render() has drawn it. Never rejects. */
  readonly ready: Promise<void>;

  private readonly frame: FrameBuilder;
  private readonly composer: EffectComposer;
  private readonly picture: ScenePass;
  private readonly output = new SharpOutputPass();
  private readonly fallbackTerrain: FlatTerrain;
  private readonly resizer: ResizeObserver;
  private sound: Soundstage | null;
  private readonly ctx: ModuleContext;
  private readonly rayHit: RayHit = { x: 0, y: 0, z: 0, distance: 0 };
  private readonly rayDir = new Vector3();
  private readonly projected = new Vector3();
  /** Pixels drawn per CSS pixel; the canvas itself keeps its full number. */
  private ratio = 0;
  private width = 0;
  private height = 0;
  private disposed = false;
  private effort: Effort = EFFORTS[0];
  /** Loading modules, then their first updates, one per frame; then warming the graphics card; then drawing. */
  private stage: 'loading' | 'waking' | 'warming' | 'drawing' = 'loading';
  private awake = 0;
  private readonly arrivals = new Arrivals();
  private shown: () => void = () => {};
  private fpsFrames = 0;
  private fpsSince = -1;

  constructor(private readonly opts: World3DOptions) {
    const { quality, state } = opts;
    lightenShadows();
    this.canvas = document.createElement('canvas');
    this.canvas.style.cssText = 'display:block;width:100%;height:100%';
    // The scene's own target is multisampled; the canvas only receives the finished picture.
    this.renderer = new WebGLRenderer({ canvas: this.canvas, antialias: false, depth: false, alpha: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = AgXToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
    this.renderer.info.autoReset = false;
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);

    this.composer = new EffectComposer(this.renderer, new WebGLRenderTarget(1, 1, { ...LIGHT, depthBuffer: false }));
    this.picture = new ScenePass(this.scene, this.camera, MSAA_SAMPLES[quality]);
    this.composer.addPass(this.picture);
    this.composer.addPass(this.output);

    this.frame = new FrameBuilder(this.camera, this.view, quality);
    this.fallbackTerrain = new FlatTerrain(state.width, state.height);
    this.view.focusX = state.width / 2;
    this.view.focusZ = state.height / 2;
    const terrain = () => this.terrain;
    this.ctx = {
      renderer: this.renderer,
      scene: this.scene,
      camera: this.camera,
      mapId: opts.mapId,
      seed: opts.seed ?? null,
      width: state.width,
      height: state.height,
      quality,
      reducedMotion: opts.reducedMotion,
      env: this.env,
      sceneDepth: this.picture.depth,
      veils: this.picture.veils,
      cover: this.picture.cover.texture,
      state,
      modules: this.modules,
      get terrain() {
        return terrain();
      },
    };

    opts.container.appendChild(this.canvas);
    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(opts.container);
    this.resize();
    this.sound = new Soundstage({
      modules: this.modules,
      groundAt: (x, z) => Math.max(this.terrain.heightAt(x, z), this.terrain.waterLevel),
      wind: this.env,
    });
    this.ready = new Promise((resolve) => {
      this.shown = resolve;
    });
    void this.ready.then(() => this.arrivals.stop());
    void this.load(opts.modules ?? ALL_MODULES).then(() => {
      if (this.stage === 'loading') this.stage = 'waking';
    });
  }

  /** How much of the loading is done, 0 to 1: every part built, then woken, then the graphics card warm. */
  get loaded(): number {
    if (this.stage === 'drawing') return 1;
    const there = MODULE_NAMES.filter((n) => this.modules[n] || this.failures.has(n)).length;
    return (there + this.awake) / (2 * MODULE_NAMES.length + 1);
  }

  get terrain(): Terrain {
    return this.modules.terrain ?? this.fallbackTerrain;
  }

  // -------------------------------------------------------------------------
  // Modules
  // -------------------------------------------------------------------------

  private async load(loaders: ModuleLoaders): Promise<void> {
    // Everything stands on the terrain, so it is built first; its assets may still be loading.
    const terrain = this.loadModule('terrain', loaders.terrain);
    // Their code and pictures meanwhile, the pictures into the browser's cache; a module that cannot be had reports it when its turn comes.
    for (const name of MODULE_NAMES)
      loaders[name]?.()
        .then((m) => Promise.all((m.pictures ?? []).map((url) => fetch(url).then((r) => r.blob()))))
        .catch(() => undefined);
    await terrain.built;
    const rest = MODULE_NAMES.filter((n) => n !== 'terrain').map((n) => this.loadModule(n, loaders[n] as Loader<ModuleName> | undefined));
    await Promise.all([terrain.ready, ...rest.map((r) => r.ready)]);
    const { sky } = this.modules;
    if (sky && !this.disposed) await compileModule(this.warmth(), sky.object).catch((e) => console.error('[world3d] compiling the sky:', e));
  }

  private loadModule<N extends ModuleName>(name: N, loader: Loader<N> | undefined): { built: Promise<void>; ready: Promise<void> } {
    const build = async () => {
      if (!loader) return;
      const exports = await loader();
      const sceneName = this.opts.scenes?.[name];
      const create: ModuleFactory<N> | undefined = sceneName ? exports.scenes?.[sceneName] : exports.create;
      if (!create) throw new Error(`${name} has no scene "${sceneName}" (it has: ${Object.keys(exports.scenes ?? {}).join(', ') || 'none'})`);
      // All of their code arrives at once: without this they would all be built in one go.
      await breathe();
      if (this.disposed) return;
      const part = await create(this.ctx);
      if (this.disposed) return part.dispose();
      (this.modules as Partial<Record<ModuleName, Module3D>>)[name] = part;
      part.object.name ||= name;
      this.scene.add(part.object);
      this.rebuildPasses();
      this.arrivals.came();
    };
    const built = build().catch((e) => this.fail(name, e));
    const ready = built.then(() => this.modules[name]?.ready).catch((e) => this.fail(name, e));
    return { built, ready };
  }

  private fail(name: ModuleName, error: unknown): void {
    if (this.disposed) return;
    this.failures.set(name, error);
    console.error(`[world3d] ${name} switched off:`, error);
    this.unload(name);
  }

  private unload(name: ModuleName): void {
    const part: Module3D | undefined = this.modules[name];
    if (!part) return;
    delete this.modules[name];
    this.scene.remove(part.object);
    this.rebuildPasses();
    try {
      part.dispose();
    } catch (e) {
      console.error(`[world3d] ${name} dispose:`, e);
    }
  }

  /** Scene, then each module's passes, then tone mapping. */
  private rebuildPasses(): void {
    const passes = this.composer.passes;
    const [render, output] = [passes[0], passes[passes.length - 1]];
    passes.length = 0;
    passes.push(render);
    for (const name of MODULE_NAMES) for (const p of this.modules[name]?.passes ?? []) this.composer.addPass(p);
    passes.push(output);
  }

  // -------------------------------------------------------------------------
  // Frames
  // -------------------------------------------------------------------------

  private resize(): void {
    const { clientWidth, clientHeight } = this.opts.container;
    const w = Math.max(1, clientWidth);
    const h = Math.max(1, clientHeight);
    const full = Math.min(window.devicePixelRatio || 1, MAX_PIXEL_RATIO[this.opts.quality]);
    const ratio = Math.max(Math.min(full, MIN_PIXEL_RATIO), full * this.effort.resolution);
    if (w === this.width && h === this.height && ratio === this.ratio && full === this.renderer.getPixelRatio()) return;
    this.width = w;
    this.height = h;
    this.ratio = ratio;
    this.renderer.setPixelRatio(full);
    this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    this.output.enlarge(full / ratio);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  /** Draw less than everything, so a slow machine keeps its frame rate. */
  setEffort(effort: Effort): void {
    this.effort = effort;
    for (const name of MODULE_NAMES) {
      this.modules[name]?.lighten?.(effort.lighten);
      this.modules[name]?.spare?.(effort.spare);
    }
    this.picture.smooth(effort.smooth);
    this.resize();
  }

  /** Draw one frame. `drive` is the unit under direct control, if any. */
  render(input: WorldInput, drive: DriveState | null = null): void {
    if (this.disposed) return;
    const t0 = performance.now();
    if ((window.devicePixelRatio || 1) !== this.lastDevicePixelRatio) {
      this.lastDevicePixelRatio = window.devicePixelRatio || 1;
      this.resize();
    }
    const frame: Frame = this.frame.fill(input, this.width, this.height, this.ratio, drive);
    if (this.stage !== 'drawing') {
      this.arrivals.watch(t0);
      if (this.arrivals.quietMs >= PATIENCE_MS || this.arrivals.waitedMs >= MOST_PATIENCE_MS) this.goWithout();
      return this.wake(frame);
    }
    for (let i = 0; i < MODULE_NAMES.length; i++) this.updateModule(MODULE_NAMES[i], frame);
    this.hearFrame(frame);
    this.renderer.info.reset();
    this.composer.render(frame.dt);
    this.measure(t0);
    this.shown();
  }

  private updateModule(name: ModuleName, frame: Frame): void {
    const part: Module3D | undefined = this.modules[name];
    if (!part) return;
    try {
      part.update(frame);
    } catch (e) {
      this.fail(name, e);
    }
  }

  private warmth(): Omit<Parameters<typeof warmUp>[0], 'passes' | 'veils'> {
    const { renderer, scene, camera } = this;
    return { renderer, scene, camera, target: this.picture.target, over: () => this.disposed || this.stage === 'drawing' };
  }

  /** Something will never come. Without ground there is no 3D battlefield: `ready` then sends the match to 2D. */
  private goWithout(): void {
    this.arrivals.came();
    if (!this.modules.terrain) {
      this.fail('terrain', new Error('its files stopped arriving'));
      this.stage = 'drawing';
      this.shown();
    } else this.stage = this.stage === 'loading' ? 'waking' : 'drawing';
  }

  /** A frame behind the loading screen: a module's first update is its longest, so each has a frame to itself. */
  private wake(frame: Frame): void {
    if (this.stage !== 'waking') return;
    if (this.awake < MODULE_NAMES.length) return this.updateModule(MODULE_NAMES[this.awake++], frame);
    this.stage = 'warming';
    warmUp({ ...this.warmth(), passes: this.composer.passes, veils: this.picture.veils })
      .catch((e) => console.error('[world3d] warming up:', e))
      .then(() => {
        this.stage = 'drawing';
      });
  }

  private hearFrame(frame: Frame): void {
    try {
      this.sound?.update(frame, this.modules.camera?.flying ?? false);
    } catch (e) {
      console.error('[world3d] sound switched off:', e);
      this.sound?.dispose();
      this.sound = null;
    }
  }

  private lastDevicePixelRatio = window.devicePixelRatio || 1;

  private measure(t0: number): void {
    const { stats } = this;
    const { render, memory } = this.renderer.info;
    stats.drawCalls = render.calls;
    stats.triangles = render.triangles;
    stats.geometries = memory.geometries;
    stats.textures = memory.textures;
    const now = performance.now();
    stats.cpuMs += (now - t0 - stats.cpuMs) * 0.1;
    if (this.fpsSince < 0) this.fpsSince = now;
    else this.fpsFrames++;
    if (now - this.fpsSince >= 500) {
      stats.fps = (this.fpsFrames * 1000) / (now - this.fpsSince);
      this.fpsFrames = 0;
      this.fpsSince = now;
    }
  }

  // -------------------------------------------------------------------------
  // Projection hook (picking, labels)
  // -------------------------------------------------------------------------

  /**
   * Grid point, `up` tiles above the ground, to CSS pixels in the canvas. False when it is behind the camera:
   * `out` then lies far off the screen, on the side where the point is.
   */
  gridToScreen(tx: number, ty: number, out: { x: number; y: number }, up = 0): boolean {
    const p = this.projected.set(tx, Math.max(this.terrain.heightAt(tx, ty), this.terrain.waterLevel) + up, ty).applyMatrix4(this.camera.matrixWorldInverse);
    const inFront = p.z < -IN_FRONT;
    p.z = Math.min(p.z, -IN_FRONT);
    p.applyMatrix4(this.camera.projectionMatrix);
    out.x = ((p.x + 1) / 2) * this.width;
    out.y = ((1 - p.y) / 2) * this.height;
    return inFront;
  }

  /** CSS pixels in the canvas to the ground point under them; above the horizon, the ground at the horizon. */
  screenToGrid(sx: number, sy: number, out: { x: number; y: number }): void {
    this.rayDir
      .set((sx / this.width) * 2 - 1, 1 - (sy / this.height) * 2, 0.5)
      .unproject(this.camera)
      .sub(this.camera.position)
      .normalize();
    const { waterLevel } = this.terrain;
    const { position } = this.camera;
    const land = this.terrain.raycast(position, this.rayDir, this.rayHit);
    if (land) {
      out.x = this.rayHit.x;
      out.y = this.rayHit.z;
    } else if (this.rayDir.y >= -HORIZON_SLOPE) {
      const k = HORIZON / Math.max(1e-6, Math.hypot(this.rayDir.x, this.rayDir.z));
      out.x = position.x + this.rayDir.x * k;
      out.y = position.z + this.rayDir.z * k;
      return;
    }
    if (position.y > waterLevel && (!land || this.rayHit.y < waterLevel)) {
      // The sea bed is what the ray hits; the player points at the water over it. Off the map it is all water.
      const t = (waterLevel - position.y) / this.rayDir.y;
      out.x = position.x + this.rayDir.x * t;
      out.y = position.z + this.rayDir.z * t;
    }
  }

  size(out: Vector2): Vector2 {
    return out.set(this.width, this.height);
  }

  // -------------------------------------------------------------------------
  // Teardown
  // -------------------------------------------------------------------------

  private readonly onContextLost = (e: Event): void => {
    e.preventDefault();
    if (!this.disposed) this.opts.onContextLost?.();
  };

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.arrivals.stop();
    this.resizer.disconnect();
    this.sound?.dispose();
    for (const name of [...MODULE_NAMES].reverse()) this.unload(name);
    this.fallbackTerrain.dispose();
    disposeTree(this.scene);
    this.scene.environment?.dispose();
    for (const p of this.composer.passes) p.dispose();
    this.composer.dispose();
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}

/** Free whatever a module left in the scene. */
function disposeTree(root: Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    o.geometry.dispose();
    for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as Material[]) {
      for (const v of Object.values(m)) if ((v as Texture | null)?.isTexture) (v as Texture).dispose();
      m.dispose();
    }
  });
}
