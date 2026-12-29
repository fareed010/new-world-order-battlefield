/**
 * Shared interfaces of the 3D battlefield (docs/loops/00-contract.md). A render module imports this file,
 * three, the shared helpers beside it (commandCamera.ts), and read-only game data (`@/engine`, `@/config`);
 * never another module's directory, and from the game's own code only types (__checks__/imports.ts).
 *
 * World space: 1 unit = 1 tile, X = tile x (east), Z = tile y (south), Y = up. Yaw 0 looks east (+X) and
 * grows clockwise seen from above, so a mesh modelled facing +X is turned with `rotation.y = -yaw`.
 */

import type { CrisisFrame } from './crisis';
import type { FogUniforms } from './outOfSight';
import type { Color, Object3D, PerspectiveCamera, Quaternion, Scene, Texture, Vector3, WebGLRenderer } from 'three';
import type { Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import type { Entity, PowerEvent, PowerZone, SimState, Simulation } from '@/engine';
import type { EntityId, PlayerId } from '@/shared/types';
import type { FogMemory, RememberedStructure } from '../game/fogMemory';
import type { Camera } from '../game/iso';
import type { OwnedUnit } from './drawnAt';
import type { Relation } from '../game/relations';
import type {
  CompleteFx,
  DeathFx,
  IncomeFx,
  Marker,
  OrderHover,
  PlacementGhost,
  PowerGhost,
  DroneFx,
  ShotFx,
  StrikeFx,
  ToolHover,
} from '../game/renderer';

export type { CompleteFx, DeathFx, DroneFx, IncomeFx, Marker, OrderHover, PlacementGhost, PowerGhost, ShotFx, StrikeFx, ToolHover };
export type { OwnedUnit, RememberedStructure, Relation };

// ---------------------------------------------------------------------------
// Views and camera
// ---------------------------------------------------------------------------

export const VIEW_MODES = ['globe', 'command', 'third', 'first'] as const;
export type ViewMode = (typeof VIEW_MODES)[number];
export function isViewMode(v: unknown): v is ViewMode {
  return (VIEW_MODES as readonly unknown[]).includes(v);
}

export const QUALITY_LEVELS = ['low', 'medium', 'high'] as const;
export type Quality = (typeof QUALITY_LEVELS)[number];
export function isQuality(v: unknown): v is Quality {
  return (QUALITY_LEVELS as readonly unknown[]).includes(v);
}

/** What the camera is doing. The caller of World3D.render sets `mode`, `followId`, the look and the sight; the camera module writes the rest. */
export interface ViewState {
  mode: ViewMode;
  /** The unit seen from in 'third' and 'first' (null otherwise). In 'first' the units module hides its hull. */
  followId: EntityId | null;
  /** Player's look direction in radians (yaw as in world space, pitch up positive), 'third' and 'first'. */
  lookYaw: number;
  lookPitch: number;
  /** Magnified sight, 'third' and 'first': 0 = plain eyes, 1 = full magnification. */
  sight: number;
  /** Circle this place instead of hanging over the logical camera, 'command' only: tiles, and radians from it to the camera. */
  orbit?: { x: number; z: number; yaw: number; reach: number; rise: number; /** How far the night is lifted meanwhile, as a share. */ light?: number; /** The place moves with something this high over the ground, in tiles: look at that. */ up?: number } | null;
  /** The camera is a drone's; `mode` is 'first' and `followId` the drone. */
  fpv?: FpvView | null;
  /** Ground point the camera looks at. */
  focusX: number;
  focusZ: number;
  /** Camera height above the ground at the focus, in tiles. */
  altitude: number;
  /** 0 = battlefield, 1 = globe; in between while one dissolves into the other. */
  globeBlend: number;
}

/** A drone flown by hand (game/dronePilot.ts): where the camera is and what moves it. Tiles, radians, seconds. */
export interface FpvView {
  x: number;
  z: number;
  /** The nose; the look may run ahead of it. */
  yaw: number;
  lookYaw: number;
  lookPitch: number;
  /** Tiles per second, and how fast the nose turns (radians per second, right positive). */
  speed: number;
  turn: number;
  boost: boolean;
  /** The building it flies at: this one it does not hop over. */
  over: EntityId | null;
  /** Committed: the point it dives at, in world coordinates, and the seconds until it is there. */
  dive: { x: number; y: number; z: number; s: number } | null;
}

/** The unit the player drives, with the client-side predicted pose the renderer must show for it. */
export interface DriveState {
  readonly unitId: EntityId;
  /** Predicted centre in tiles. */
  readonly x: number;
  readonly z: number;
  /** Hull yaw in radians. */
  readonly yaw: number;
  /** Point in the world the gun aims at. */
  readonly aim: Readonly<Vector3>;
}

// ---------------------------------------------------------------------------
// Frame: everything a module may read while drawing one frame
// ---------------------------------------------------------------------------

/** Map data without the entity list: visible entities come from Frame.units / structures / remembered. */
export type MapState = Omit<SimState, 'entities'>;

/** Read-only queries. `getEntity` ignores the fog: check `frame.sees(e)` before showing anything about its result. */
export type SimQueries = Pick<
  Simulation,
  'getEntity' | 'getUnitDef' | 'getStructureDef' | 'findPlayer' | 'getTerritory' | 'getPowerEvents' | 'passengersOf' | 'isHostile' | 'isTechStructure'
>;

/** Recent happenings, in the 2D renderer's own types (birth times are on the Frame.nowMs clock). */
export interface FxEvents {
  /**
   * Every shot, hidden shooters and targets included. Muzzle flash only when `seesShooter`, impact only
   * when `seesTarget`, anything between them only when both (Frame.shotSight).
   */
  shots: readonly ShotFx[];
  deaths: readonly DeathFx[];
  strikes: readonly StrikeFx[];
  completes: readonly CompleteFx[];
  /** FPV drones whose flight ended in sight. */
  drones: readonly DroneFx[];
  incomes: readonly IncomeFx[];
  /** Entity id -> when it was last hit / promoted. */
  hits: ReadonlyMap<EntityId, number>;
  promotes: ReadonlyMap<EntityId, number>;
  /** Active fields and recon circles the local nation may see. */
  zones: readonly PowerZone[];
  /** Powers fired in the last second that the local nation may see (superweapon strikes are in `strikes`). */
  powers: readonly PowerEvent[];
}

/** Command-view overlays. */
export interface OverlayState {
  placement: PlacementGhost | null;
  toolHover: ToolHover | null;
  orderHover: OrderHover | null;
  /** The point of the ground under the mouse, in tiles. */
  cursor: { x: number; y: number } | null;
  powerGhost: PowerGhost | null;
  dragRect: { x0: number; y0: number; x1: number; y1: number } | null;
  markers: readonly Marker[];
}

/** One instance is reused for every frame: never keep a reference to its arrays. */
export interface Frame {
  readonly sim: SimQueries;
  readonly state: MapState;
  /** 0..1 between the previous and the current tick, for prevX -> x. */
  readonly alpha: number;
  readonly nowMs: number;
  /** Seconds since the previous frame, at most 0.1. */
  readonly dt: number;

  readonly localNationId: PlayerId;
  /** Visibility per tile (0 unexplored, 1 explored, 2 visible), index = y * width + x. */
  readonly vis: Uint8Array;
  readonly memory: FogMemory;
  /** Units and structures the local nation sees right now, in id order. */
  readonly units: readonly Entity[];
  readonly structures: readonly Entity[];
  /** Enemy structures as last seen, under fog now: draw them dimmed and still. */
  readonly remembered: readonly RememberedStructure[];
  /** World Crisis as the local side knows it; null in any other match. */
  readonly theatre: CrisisFrame | null;
  /** Whether the local nation sees this live entity. */
  sees(e: Readonly<Entity>): boolean;
  /** Whether the tile under this world point is visible. */
  seesPoint(x: number, z: number): boolean;
  /** Which ends of a shot may be drawn: 0 none, 1 the shooter, 2 the target, 3 both and the flight between. */
  shotSight(shot: ShotFx): number;

  readonly selection: ReadonlySet<EntityId>;
  groupOf(id: EntityId): number | undefined;
  lockedOf(e: Entity): boolean;
  /** '#rrggbb' of a nation, already in the current colour mode. */
  colorOf(ownerId: PlayerId): string;
  relationOf(ownerId: PlayerId): Relation;
  readonly relationColors: boolean;

  readonly fx: FxEvents;
  readonly overlay: OverlayState;

  /** The 2D controller's logical camera; the command view derives from it. */
  readonly cam: Camera;
  readonly camera: PerspectiveCamera;
  readonly view: ViewState;
  readonly drive: DriveState | null;
  /** Canvas size in CSS pixels, and the pixel ratio rendered at. */
  readonly viewW: number;
  readonly viewH: number;
  readonly dpr: number;
  readonly quality: Quality;
  readonly reducedMotion: boolean;
}

// ---------------------------------------------------------------------------
// Modules
// ---------------------------------------------------------------------------

/** How much work the processor is spared (pacing.ts): 0 nothing, 2 the most. */
export type Spare = 0 | 1 | 2;

export interface Module3D {
  /** Added to the scene by World3D. */
  readonly object: Object3D;
  /** Resolves once textures and other assets are in (absent = ready at once). A rejection disables the module. */
  readonly ready?: Promise<void>;
  /** Post passes run between the scene and tone mapping, in module order. */
  readonly passes?: readonly Pass[];
  /** Leave costly extras out (1), and more of them (2), or bring them back (0): the machine cannot keep up. */
  lighten?(level: 0 | 1 | 2): void;
  /** Leave out work of the processor (1), and more of it (2), or do it all again (0): it cannot send off its frames in time. */
  spare?(level: Spare): void;
  /** Called once per rendered frame. Must not allocate in hot paths. */
  update(frame: Frame): void;
  /** Free every geometry, material, texture, target and listener the module created. */
  dispose(): void;
}

export interface RayHit {
  x: number;
  y: number;
  z: number;
  distance: number;
}

/** A rectangle of the ground, in tiles. */
export interface GroundArea {
  readonly x0: number;
  readonly z0: number;
  readonly x1: number;
  readonly z1: number;
}

export interface Terrain extends Module3D {
  /** Ground height; the only source of it. Points off the map clamp to its edge. */
  heightAt(x: number, z: number): number;
  /** Y of the top of what stands at a point (beds of rock, a house, a wall), the ground where nothing does: below it the camera would be inside. */
  solidAt?(x: number, z: number): number;
  /** A house of the country stands on the tile at a point; the simulation knows it as rock. */
  houseAt?(x: number, z: number): boolean;
  /** Unit ground normal, written to `out`. */
  normalAt(x: number, z: number, out: Vector3): Vector3;
  /** First ground hit along a unit direction, written to `out`; false when it misses. */
  raycast(origin: Readonly<Vector3>, direction: Readonly<Vector3>, out: RayHit, maxDistance?: number): boolean;
  /** Fire has been at the ground here: no grass stands on it any more. */
  singe?(x: number, z: number, radius: number): void;
  /** Where the ground has changed its height in this frame. */
  readonly moved: readonly GroundArea[];
  /** The ground of a building here is still to be levelled, within a few frames: until then it is not drawn. */
  moving(x: number, z: number, w: number, d: number): boolean;
  /** Y of the water surface. */
  readonly waterLevel: number;
  /** How dry, and so how pale, the country is on average, 0..1; absent = green. */
  readonly dryness?: number;
  /** The satellite picture lying over the map exactly, if there is one. */
  readonly picture?: Texture;
  /** The fog of war over the ground (outOfSight.ts); absent = all in sight. */
  readonly fog?: FogUniforms;
}

export type UnitMotion = 'tracked' | 'wheeled' | 'foot' | 'walker' | 'helicopter' | 'jet' | 'ship' | 'hover';

/** Fixed facts about one model: a unit type as one nation has it, in its local space (+X forward, Y up, origin on the ground). */
export interface UnitAnchors {
  readonly muzzles: readonly Readonly<Vector3>[];
  /** First-person eye: hatch, cockpit, bridge or helmet. */
  readonly eye: Readonly<Vector3>;
  /** Third-person camera distance and height above the unit. */
  readonly boomLength: number;
  readonly boomHeight: number;
  readonly hasTurret: boolean;
  /** How it gets about. */
  readonly motion: UnitMotion;
  /** What the eye turns with: the turret, the hull, or the wearer's own head. */
  readonly eyeOn: 'turret' | 'hull' | 'head';
  /** Turret pivot (muzzles turn with the turret about it when hasTurret); a head turns and nods about it. */
  readonly turretPivot: Readonly<Vector3>;
}

/** Where a unit is drawn this frame. */
export interface UnitPose {
  x: number;
  y: number;
  z: number;
  /** Radians: yaw as in world space; pitch nose up positive; roll right side down positive. */
  yaw: number;
  pitch: number;
  roll: number;
  /** Turret yaw relative to the hull, and barrel elevation. */
  /** Where the gun points. Whoever looks out of the turret sees it under his look instead: lookTurn() in unitPoint.ts. */
  turretYaw: number;
  barrelPitch: number;
  /** Times life size it is drawn, about its place on the ground; absent = life size. */
  scale?: number;
}

/**
 * What a dying unit does to the air round it, this frame. Lasting: `fire`, `jet` (ammunition burning off, straight up),
 * `trail` (smoke behind something falling), `founder` (water closing over a ship). Once: `blast`, `crash` (into the
 * ground), `rocket` (one of its own goes off wild), `thud` (dust under something heavy).
 */
export interface Aftermath {
  kind: 'fire' | 'jet' | 'trail' | 'founder' | 'blast' | 'crash' | 'rocket' | 'thud';
  x: number;
  y: number;
  z: number;
  /** Radius in tiles. */
  size: number;
}

export interface UnitVisuals extends Module3D {
  /** What the wrecks in sight are up to this frame. */
  readonly aftermath?: readonly Readonly<Aftermath>[];
  /** Whether this module shows the end of the unit that died there, so nobody else needs to. */
  mourns?(death: DeathFx): boolean;
  anchors(unit: OwnedUnit): UnitAnchors | undefined;
  /** Pose drawn this frame, written to `out`; false when the unit is not drawn. */
  pose(id: EntityId, out: UnitPose): boolean;
  /** Life-size bounding radius and height of a unit's model in tiles; times `growOf` for picking and rings on the ground. */
  sizeOf(unit: OwnedUnit): { readonly radius: number; readonly height: number } | undefined;
  /** Times life size it is drawn this frame: more than 1 from a height (drawnScale.ts). */
  growOf?(unit: OwnedUnit): number;
  /** Half the length and width of a unit's hull, and how far its middle lies before the unit's, in tiles. */
  bodyOf?(unit: OwnedUnit): { readonly long: number; readonly wide: number; readonly ahead: number };
}

/** Where a building shows a unit on its way out of it. */
export interface GuidedPose {
  x: number;
  z: number;
  yaw: number;
  /** Height of what it stands on; null = as the unit rests anywhere else. */
  y: number | null;
}

export interface StructureVisuals extends Module3D {
  /** World position of a defence's muzzle, written to `out`; false when it has none or is not drawn. */
  muzzle(id: EntityId, out: Vector3): boolean;
  /** Pose of a new unit still leaving the building that made it, written to `out`; false once it is on its own. */
  guide?(id: EntityId, out: GuidedPose): boolean;
  /** Roof height above the ground of a structure type, for bars, labels and hits. */
  heightOf(typeId: string): number;
}

/** A base, or the units of one flag or badge, on the map from above. */
export interface GlobeMark {
  /** Its tile. */
  readonly x: number;
  readonly y: number;
  readonly ids: readonly EntityId[];
}

export interface Globe extends Module3D {
  /** 0 at battlefield height, 1 where only the sphere shows. */
  blendAt(altitude: number): number;
  /** Camera distance from which the whole Earth is in a picture of this width to height. */
  wholeDistance(aspect: number): number;
  /** Camera distance from which a theatre of World Crisis fits `free`, the clear part of a view `viewH` high; null on any other map. */
  theatreDistance(free: { w: number; h: number }, viewH: number, fovY: number): number | null;
  /** The map is a theatre of World Crisis: it is run from above as much as on the ground. */
  readonly theatre: boolean;
  /** Blend at which north is up. */
  readonly northAt: number;
  /** Radius of the Earth in tiles at this map's scale. */
  readonly radius: number;
  /** Tiles once round the Earth on a map that goes all the way round; 0 on any other. */
  readonly tilesAround: number;
  /** How many times larger than the map the Earth is drawn now. */
  readonly swell: number;
  /** The battlefield tile drawn at a point of the canvas (CSS pixels), a mark's own place first; false = none. `reach`: a finger takes a mark at least this near, in pixels. */
  placeAt(sx: number, sy: number, out: { x: number; y: number }, reach?: number): boolean;
  /** What a mark drawn there stands for, or null: only what the picture shows can be found. */
  markAt(sx: number, sy: number, reach?: number): GlobeMark | null;
  /** The rectangles that names, marks and panels take, four numbers (px) for each. */
  readonly written: readonly number[];
  /** Where the camera stands over the Earth, so that another picture of it can take over unseen. */
  seat(camera: PerspectiveCamera, out: EarthSeat): void;
}

/** A camera over the Earth. Axes stand on the ground at (lon, lat): +X east, +Y up, +Z south; lengths in Earth radii. */
export interface EarthSeat {
  /** Radians. */
  lon: number;
  lat: number;
  /** From the Earth's centre. */
  readonly at: Vector3;
  readonly turn: Quaternion;
  /** Vertical, in degrees. */
  fov: number;
  readonly sun: Vector3;
}

export interface CameraRig extends Module3D {
  /** Move to the view's target with no transition (match start, screenshots, reduced motion). */
  snap(): void;
  /** On the way from one view to another. */
  readonly flying: boolean;
}

export interface ModuleTypes {
  terrain: Terrain;
  structures: StructureVisuals;
  units: UnitVisuals;
  camera: CameraRig;
  sky: Module3D;
  globe: Globe;
  fx: Module3D;
}
export type ModuleName = keyof ModuleTypes;
/** Update order. The camera follows the pose units had this frame; sky and fx follow the camera. */
export const MODULE_NAMES: readonly ModuleName[] = ['terrain', 'structures', 'units', 'camera', 'sky', 'globe', 'fx'];

/** Light and air shared between modules: the sky module writes it, others read it. */
export interface Environment {
  /** Unit vector from the ground to the sun (or moon at night). */
  readonly sunDirection: Vector3;
  /** Local hour, 0..24. */
  timeOfDay: number;
  /** 0 = night, 1 = full day. */
  daylight: number;
  /** Wind on the ground plane, tiles per second. */
  windX: number;
  windZ: number;
  /** How much of the sun or the moon the weather keeps back, 0..1. */
  shut: number;
  /** What the air makes of daylight: white, unless sand is blown about. For smoke, steam and whatever else takes its light from the air around it. */
  readonly airTint: Color;
  /** 0 = dry, 1 = heavy rain. */
  rain: number;
  /** 0 = dust flies, 1 = soaked or snowed-on ground binds it. */
  wet: number;
  /** Snow lying on the ground, 0..1. */
  snow: number;
  /** Colour of the mist over country nobody has seen, close by. */
  readonly mist: Color;
}

export interface ModuleContext {
  readonly renderer: WebGLRenderer;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  readonly mapId: string;
  /** The match's own number, the same for every player (null in a showcase). Weather and start hour follow from it. */
  readonly seed: number | null;
  /** Map size in tiles. */
  readonly width: number;
  readonly height: number;
  readonly quality: Quality;
  readonly reducedMotion: boolean;
  readonly env: Environment;
  /** Depth of the scene, for post passes. */
  readonly sceneDepth: Texture;
  /**
   * Smoke and dust: what a mesh put in here adds to the alpha it draws is how much of the picture it hides. Post passes
   * read the sum in the alpha of `cover`, to leave smoke alone where they paint the ground behind it. Empty at low quality.
   */
  readonly veils: Object3D[];
  readonly cover: Texture;
  /** Tiles at load time, for building geometry (Frame.state is the live one). */
  readonly state: MapState;
  /** Always there: a flat stand-in when the terrain module is missing or broken. */
  readonly terrain: Terrain;
  /** Modules loaded so far. Terrain loads before all others; look the rest up while drawing, not while loading. */
  readonly modules: Readonly<Partial<ModuleTypes>>;
}

export type ModuleFactory<N extends ModuleName> = (ctx: ModuleContext) => ModuleTypes[N] | Promise<ModuleTypes[N]>;

/**
 * What `<module>/index.ts` exports. `scenes` are named showcases for /dev3d (`?module=units&scene=lineup`):
 * a scene replaces the module and may show anything, such as every type in a row.
 */
export interface ModuleExports<N extends ModuleName> {
  create: ModuleFactory<N>;
  scenes?: Readonly<Record<string, ModuleFactory<N>>>;
  /** Pictures that `create` will ask for. They are fetched while the terrain is still being built. */
  pictures?: readonly string[];
}

/** Yaw in radians of an engine facing (0..7). */
export function facingYaw(facing: number): number {
  return (facing * Math.PI) / 4;
}
