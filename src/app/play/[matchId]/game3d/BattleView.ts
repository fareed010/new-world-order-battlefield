/**
 * World3D as the match uses it: the ground projection behind picking and labels, the ray the crosshair
 * looks along, and a resolution that follows what the machine can do. GameController draws through it.
 */

import { Vector3 } from 'three';
import type { EntityId } from '@/shared/types';
import type { DrawnPlace, OwnedUnit } from './drawnAt';
import type { GroundProjection, Point } from '../game/iso';
import { commandDistance } from './commandCamera';
import type { DriveState, EarthSeat, GlobeMark, MapState, Quality, RayHit, UnitMotion, UnitPose, ViewState } from './contract';
import type { WorldInput } from './frame';
import { Pacer } from './pacing';
import { World3D } from './World3D';

export { hasWebGL2 } from './World3D';

export interface BattleViewOptions {
  container: HTMLElement;
  mapId: string;
  seed: number;
  state: MapState;
  quality: Quality;
  reducedMotion: boolean;
  /** The 3D view cannot be built (no terrain, no camera): draw in 2D instead. */
  onFailed: () => void;
  /** The browser took the graphics card away. This view is over; another one may work. */
  onContextLost: () => void;
}

/** Beyond this much of the Earth, the ground is a picture: nothing on it can be pointed at. */
const GLOBE_FROM = 0.4;
/** Below this the picture gives way. Whoever asks for High wants every frame the screen shows. */
const SLOW_FPS = 48;
/** Farthest ground point the crosshair looks for, in tiles. */
const AIM_REACH = 60;

export class BattleView implements GroundProjection {
  readonly world: World3D;
  readonly ready: Promise<void>;
  private readonly screen: Point = { x: 0, y: 0 };
  private readonly grid: Point = { x: 0, y: 0 };
  private readonly spot = new Vector3();
  private readonly pose: UnitPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };
  private readonly hit: RayHit = { x: 0, y: 0, z: 0, distance: 0 };
  private readonly size = { radius: 0, height: 0 };
  readonly eye = new Vector3();
  readonly look = new Vector3();
  /** Where the driven unit's gun points; the pilot writes it. */
  readonly aim = new Vector3();
  private readonly pacer: Pacer;
  /** The most frames a second the match asks for now (game/frameLimit.ts); null = all the screen shows. */
  frameCap: number | null = null;
  /** How long the scripts of the last frame took, ms: the match with everything it draws. */
  workMs = 0;
  private loaded = false;

  constructor(opts: BattleViewOptions) {
    this.world = new World3D(opts);
    this.pacer = new Pacer(SLOW_FPS, opts.quality === 'low' ? 2 : 0);
    this.ready = this.world.ready.then(() => {
      this.loaded = true;
      this.world.setEffort(this.pacer.effort);
      if (this.world.failures.has('terrain') || this.world.failures.has('camera')) opts.onFailed();
    });
  }

  get view(): ViewState {
    return this.world.view;
  }

  /** The camera is high enough that the Earth has taken over from the battlefield. */
  get overGlobe(): boolean {
    return this.world.view.globeBlend > GLOBE_FROM;
  }

  /** How far the view has left the battlefield for the map of a theatre, 0 to 1: that map may be moved about freely. */
  get aloft(): number {
    const { globe } = this.world.modules;
    return globe?.theatre ? Math.min(1, this.world.view.globeBlend / GLOBE_FROM) : 0;
  }

  /** Tiles once round the Earth, while a map of all of it is seen from orbit; else 0. */
  get tilesAround(): number {
    return this.overGlobe ? (this.world.modules.globe?.tilesAround ?? 0) : 0;
  }

  /** Over the globe: the place on the battlefield under a point of the canvas, or null. */
  placeOnGlobe(sx: number, sy: number, reach?: number): Point | null {
    return this.world.modules.globe?.placeAt(sx, sy, this.grid, reach) ? { x: this.grid.x, y: this.grid.y } : null;
  }

  /** What a mark of the war map stands for, or null beside every mark. */
  markOnGlobe(sx: number, sy: number, reach?: number): GlobeMark | null {
    return this.world.modules.globe?.markAt(sx, sy, reach) ?? null;
  }

  /** Over the globe: what is taken by names, marks and panels, four numbers (px) for each. */
  get writtenOnGlobe(): readonly number[] {
    return this.world.modules.globe?.written ?? [];
  }

  /** Where the camera stands over the Earth, for the globe of the home page to hand over to this one. */
  earthSeat(out: EarthSeat): void {
    this.world.modules.globe?.seat(this.world.camera, out);
  }

  /** How many times larger than the map the Earth is drawn now. */
  get swell(): number {
    return this.world.modules.globe?.swell ?? 1;
  }

  /** Zoom of the logical camera that frames the whole Earth in a view this large. */
  globeZoom(viewW: number, viewH: number): number {
    const distance = this.world.modules.globe?.wholeDistance(viewW / Math.max(1, viewH)) ?? 860;
    return commandDistance({ viewH, zoom: 1 }, Math.PI / 4) / distance;
  }

  /** Zoom of the logical camera from which a theatre of World Crisis is one map; null on any other map. */
  theatreZoom(free: { w: number; h: number }, viewH: number): number | null {
    const distance = this.world.modules.globe?.theatreDistance(free, viewH, Math.PI / 4) ?? null;
    return distance && commandDistance({ viewH, zoom: 1 }, Math.PI / 4) / distance;
  }

  /** Zoom of the logical camera nearest to the ground at which the Earth is a whole sphere. */
  roundZoom(viewW: number, viewH: number): number {
    const { globe } = this.world.modules;
    const whole = this.globeZoom(viewW, viewH);
    const height = commandDistance({ viewH, zoom: 1 }, Math.PI / 4);
    let zoom = whole;
    while (globe && zoom < whole * 8 && globe.blendAt(height / (zoom * 1.05)) >= 1) zoom *= 1.05;
    return zoom;
  }

  /** The camera is on its way from one view to another. */
  get flying(): boolean {
    return this.world.modules.camera?.flying ?? false;
  }

  snap(): void {
    this.world.modules.camera?.snap();
  }

  render(input: WorldInput, drive: DriveState | null): void {
    if (this.pacer.frame(input.nowMs, this.loaded && !this.flying, this.frameCap, this.workMs)) this.world.setEffort(this.pacer.effort);
    this.world.render(input, drive);
    this.eye.copy(this.world.camera.position);
    const { mode, lookYaw, lookPitch } = this.world.view;
    // On a unit the gun follows the hand, not the shaking of the picture.
    if (mode === 'third' || mode === 'first') this.look.set(Math.cos(lookYaw) * Math.cos(lookPitch), Math.sin(lookPitch), Math.sin(lookYaw) * Math.cos(lookPitch));
    else this.world.camera.getWorldDirection(this.look);
  }

  /** The steps by which this match had to give way (pacing.ts). */
  get effortStep(): number {
    return this.pacer.step;
  }

  /** Most of the match was more than this machine could draw. */
  get struggled(): boolean {
    return this.pacer.struggled;
  }

  // GroundProjection ---------------------------------------------------------

  toScreen(tx: number, ty: number, up = 0): Point {
    this.world.gridToScreen(tx, ty, this.screen, up);
    return { x: this.screen.x, y: this.screen.y };
  }

  toGrid(sx: number, sy: number): Point {
    this.world.screenToGrid(sx, sy, this.grid);
    return { x: this.grid.x, y: this.grid.y };
  }

  /** A mark `up` tiles over a ground point, written to `out`; false when it is behind the camera. */
  markAt(tx: number, ty: number, up: number, out: Point): boolean {
    return this.world.gridToScreen(tx, ty, out, up);
  }

  pxPerTile(tx: number, ty: number): number {
    const { camera, terrain } = this.world;
    const d = this.spot.set(tx, terrain.heightAt(tx, ty), ty).distanceTo(camera.position);
    return (this.world.canvas.clientHeight * camera.projectionMatrix.elements[5]) / (2 * Math.max(0.1, d));
  }

  unitAt(id: EntityId, out: DrawnPlace): boolean {
    // From orbit the armies on the globe stand for the units, which keep their last pose.
    if (this.overGlobe || !this.world.modules.units?.pose(id, this.pose)) return false;
    const { x, y, z } = this.pose;
    out.x = x;
    out.y = z;
    out.up = Math.max(0, y - this.heightAt(x, z));
    return true;
  }

  unitSize(unit: OwnedUnit): { radius: number; height: number } | null {
    const { units } = this.world.modules;
    const life = units?.sizeOf(unit);
    if (!life) return null;
    const grown = units?.growOf?.(unit) ?? 1;
    this.size.radius = life.radius * grown;
    this.size.height = life.height * grown;
    return this.size;
  }

  roofOf(typeId: string): number {
    return this.world.modules.structures?.heightOf(typeId) ?? 1;
  }

  houseAt(x: number, z: number): boolean {
    return this.world.terrain.houseAt?.(x, z) ?? false;
  }

  hasTurret(unit: OwnedUnit): boolean {
    return this.world.modules.units?.anchors(unit)?.hasTurret ?? false;
  }

  /** Its rider sits in a cabin that does not turn with him: behind him there is a wall. */
  cabinOf(unit: OwnedUnit): boolean {
    return this.world.modules.units?.anchors(unit)?.eyeOn === 'hull';
  }

  motionOf(unit: OwnedUnit): UnitMotion {
    return this.world.modules.units?.anchors(unit)?.motion ?? 'tracked';
  }

  // Aiming -------------------------------------------------------------------

  heightAt(x: number, z: number): number {
    const { terrain } = this.world;
    return Math.max(terrain.heightAt(x, z), terrain.waterLevel);
  }

  /** The ground (or water) the crosshair is on, as a distance along the look; null = sky. */
  groundAhead(): number | null {
    const { terrain } = this.world;
    const ground = terrain.raycast(this.eye, this.look, this.hit, AIM_REACH) ? this.hit.distance : null;
    const water = this.look.y < 0 && this.eye.y > terrain.waterLevel ? (terrain.waterLevel - this.eye.y) / this.look.y : null;
    if (water !== null && water < AIM_REACH && (ground === null || water < ground)) return water;
    return ground;
  }

  groundToward(dir: Readonly<{ x: number; y: number; z: number }>, most: number): number | null {
    this.spot.set(dir.x, dir.y, dir.z);
    return this.world.terrain.raycast(this.eye, this.spot, this.hit, most) ? this.hit.distance : null;
  }

  dispose(): void {
    this.world.dispose();
  }
}
