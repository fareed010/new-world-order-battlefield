/**
 * Plain 2D-canvas isometric renderer. Reads the simulation state directly every frame;
 * never mutates it. Lives outside src/engine because it is browser/rendering code.
 */

import {
  MCV_UNIT_ID,
  MUZZLE_REVEAL_ID,
  NEUTRAL_OWNER_ID,
  SUBTILES_PER_TILE,
  Terrain,
  Visibility,
  lerpPosition,
  type Entity,
  type PowerZone,
  type Simulation,
  type SimState,
  type FlightEnd,
} from '@/engine';
import type { EntityId, PlayerId, TilePos } from '@/shared/types';
import { setFont, unitSpot } from './hudInk';
import { drawTheatreGround, drawTheatreSky, drawTheatreSmall, mappedVision } from './theatre2d';
import { siteGlyph } from '../game3d/siteGlyph';
import { FOG_COLORS, TERRAIN_COLORS, hpColor, initials, shade } from './colors';
import type { FogMemory } from './fogMemory';
import { MinimapGround, hex } from './minimapGround';
import { MEDIUM_ORE_TRIP_TILES, SHORT_ORE_TRIP_TILES } from '@/engine/placementHint';
import { ALLY_RING_COLOR, LEAVING_RING_COLOR, RELATION_COLORS, RELATION_MARKS, drawsBorder, leavingFraction, leavingTicksLeft, relationOf, seesAsOwn, structurePip, territoryFriendship, type Relation } from './relations';
import { flatUp, flightUp, type DrawnPlace } from '../game3d/drawnAt';
import { PX_PER_TILE, commandPitch, stretchY, facingScreenAngle, gridToScreen, gridTransform, type Camera, type GroundProjection, type Point } from './iso';
import { strokeDashed } from './dashedRoute';
import { computeViewArea, gridBoxInView, screenBoxInView, type ViewArea } from './viewCulling';
import { firstSprite, getSprite, manifestReady, prewarmSprites, spriteMeta, spritePending, unitArtFallback, type Sprite, type SpriteMeta } from './sprites';
import type { AttackEffect } from './matchup';
import type { DamageClass, WarheadId } from '@/config/units';

export interface PlacementGhost {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Whole placement is valid. */
  ok: boolean;
  /** Why not, when !ok. */
  reason: string | null;
  /** Row-major w*h: 1 = tile free, 0 = blocked/occupied. */
  tiles: Uint8Array;
  /** width*height proximity zone (1 = inside the build area), for the overlay. */
  zone: Uint8Array;
  /** Refinery only: the nearest ore tile and the harvester trip to it (null: no ore in reach). */
  ore?: { ore: { x: number; y: number }; steps: number } | null;
  /** The suggested spot (a refinery's ore-ward spot, or a structure's spot by the yard), outlined while the ghost is elsewhere. */
  suggest?: { x: number; y: number };
  /** The structure being placed (its height, in 3D). */
  typeId?: string;
}

/** Harvester trip grading for the refinery ghost (polish loop 43). */
function oreTripLabel(steps: number | null): { text: string; color: string } {
  if (steps === null) return { text: 'No ore in reach: slow income', color: '#f87171' };
  if (steps <= SHORT_ORE_TRIP_TILES) return { text: 'Short trip', color: '#4ade80' };
  if (steps <= MEDIUM_ORE_TRIP_TILES) return { text: `Trip: ${steps} tiles`, color: '#f2b544' };
  return { text: 'Long trip: slower income', color: '#f87171' };
}

/** Support power / superweapon aiming circle under the cursor. */
export interface PowerGhost {
  x: number;
  y: number;
  radiusTiles: number;
  kind: string;
  valid: boolean;
  /** Why not, in a few words. */
  why?: string;
  /** Own buildings or units are inside the blast (a damaging power): the ring turns amber and firing asks twice. */
  friendly?: boolean;
  /** The amber ring's label (default 'YOUR BASE IN BLAST'). */
  friendlyLabel?: string;
}

/** Repair/sell tool hover: which own structure a click would affect. */
export interface ToolHover {
  id: EntityId;
  kind: 'repair' | 'sell';
  valid: boolean;
  label: string;
}

/**
 * What a left-click (Simple controls) or right-click under the cursor would order the selected units
 * to do in normal mode: attack this entity, capture this tech building, or move to this tile.
 */
export interface OrderHover {
  kind: 'attack' | 'capture' | 'move';
  /** The target entity (attack / capture), or null (move). */
  id: EntityId | null;
  /** The ground tile (move), or null. */
  tile: { x: number; y: number } | null;
  /** Attack only: how well the selected units' weapons do against the target (matchup.ts). */
  effect?: AttackEffect;
  /** Said in place of that: how a drone would fare. */
  says?: { text: string; color: string };
}

const ORDER_HOVER_COLOR: Readonly<Record<OrderHover['kind'], string>> = { attack: '#f87171', capture: '#38bdf8', move: '#86efac' };
const ORDER_HOVER_LABEL: Readonly<Record<OrderHover['kind'], string>> = { attack: 'Attack', capture: 'Capture', move: '' };
const ATTACK_EFFECT_COLOR: Readonly<Record<AttackEffect, string>> = { strong: '#4ade80', ok: ORDER_HOVER_COLOR.attack, weak: '#fbbf24' };
const ATTACK_EFFECT_SUFFIX: Readonly<Record<AttackEffect, string>> = { strong: ' · strong', ok: '', weak: ' · weak' };

/** The hover label and its colour: 'Attack · strong' (green), 'Attack' (red) or 'Attack · weak' (amber). */
export function orderHoverLabel(order: OrderHover): { text: string; color: string } {
  if (order.says) return order.says;
  if (order.kind === 'attack' && order.effect) return { text: ORDER_HOVER_LABEL.attack + ATTACK_EFFECT_SUFFIX[order.effect], color: ATTACK_EFFECT_COLOR[order.effect] };
  return { text: ORDER_HOVER_LABEL[order.kind], color: ORDER_HOVER_COLOR[order.kind] };
}

export interface Marker {
  tx: number;
  ty: number;
  color: string;
  bornMs: number;
}

/** An FPV drone whose flight ended in sight (client-only presentation; subtiles). */
export interface DroneFx {
  x: number;
  y: number;
  /** Tiles over the ground at which it was drawn. */
  up: number;
  /** Its way, a unit vector. */
  way: { x: number; y: number };
  why: FlightEnd['why'];
  bornMs: number;
}
export const DRONE_FX_MS = 900;

export const MARKER_LIFETIME_MS = 650;

/** A destroyed unit / structure (client-only presentation; subtile centre, like entityCenter). */
export interface DeathFx {
  x: number;
  y: number;
  size: 'small' | 'large';
  tileW: number;
  tileH: number;
  air: boolean;
  /** Tiles over the ground at which it was drawn. */
  up: number;
  bornMs: number;
}
/** One blast's life; structures stagger three of them. */
export const DEATH_BLAST_MS = 700;
const LARGE_BLAST_STAGGER_MS = 150;
/** How long a structure's scorch mark stays on the ground (fading). */
export const SCORCH_MS = 20_000;
/**
 * A superweapon strike that just landed (polish loop 47: it only got the 1 s ring of an airstrike):
 * a screen flash, a shockwave, a cluster of blasts and a lasting scorch. Wall-clock, client-only.
 */
export interface StrikeFx {
  /** Target tile. */
  x: number;
  y: number;
  radiusTiles: number;
  bornMs: number;
}
/** How long a strike's crater stays on the ground (fading). */
export const STRIKE_FX_MS = 30_000;
const STRIKE_FLASH_MS = 250;
const STRIKE_WAVE_MS = 900;
const STRIKE_BLASTS = 8;
const STRIKE_BLAST_SPREAD_MS = 450;

/** White hit flash on a unit / structure that just lost hp. */
export const HIT_FLASH_MS = 120;
/** An own structure that just finished building: a ring expands from its footprint (client-only). */
export interface CompleteFx {
  /** Footprint centre in subtiles (like entityCenter). */
  x: number;
  y: number;
  tileW: number;
  tileH: number;
  bornMs: number;
}
export const COMPLETE_FX_MS = 1100;
/** A harvester payout: '+$amount' over the refinery (subtile centre; client-only). */
export interface IncomeFx {
  x: number;
  y: number;
  amount: number;
  bornMs: number;
}
export const INCOME_FX_MS = 900;
/**
 * One shot (client-only, from the matchAudio diff): ends in subtiles at fire time, lifted `up` world px
 * (air units, defence turrets, building tops), and the weapon's warhead / splash for its look.
 */
export interface ShotFx {
  shooterId: EntityId;
  targetId: EntityId;
  fromX: number;
  fromY: number;
  fromUp: number;
  toX: number;
  toY: number;
  toUp: number;
  /** As it is seen and heard: a second weapon has its own (Arms.at). */
  warhead: WarheadId;
  /** The class of what it was fired at; null or absent: the ground. */
  at?: DamageClass | null;
  splashTiles: number;
  damage: number;
  bornMs: number;
}
interface ShotStyle {
  /** Projectile flight (0 = an instant tracer). */
  travelMs: number;
  tracerMs: number;
  /** Tracer streak length as a fraction of the distance. */
  tracerLen: number;
  tracerWidth: number;
  tracerColor: string;
  /** Arc height as a fraction of the distance (0 = straight). */
  arc: number;
  trail: boolean;
  projectileR: number;
  projectileColor: string;
  muzzleScale: number;
  impactMs: number;
  /** Explosion sprite scale at impact (0 = a small spark). */
  blastScale: number;
}
const SHOT_STYLE: Readonly<Record<WarheadId, ShotStyle>> = {
  small_arms: { travelMs: 0, tracerMs: 110, tracerLen: 0.35, tracerWidth: 1, tracerColor: 'rgba(255,236,170,0.9)', arc: 0, trail: false, projectileR: 0, projectileColor: '', muzzleScale: 0.3, impactMs: 160, blastScale: 0 },
  ap_rocket: { travelMs: 150, tracerMs: 0, tracerLen: 0, tracerWidth: 0, tracerColor: '', arc: 0.04, trail: true, projectileR: 2.2, projectileColor: '#fde68a', muzzleScale: 0.4, impactMs: 380, blastScale: 0.6 },
  cannon: { travelMs: 0, tracerMs: 70, tracerLen: 0.5, tracerWidth: 2, tracerColor: 'rgba(255,210,120,0.9)', arc: 0, trail: false, projectileR: 0, projectileColor: '', muzzleScale: 0.55, impactMs: 380, blastScale: 0.6 },
  he_shell: { travelMs: 300, tracerMs: 0, tracerLen: 0, tracerWidth: 0, tracerColor: '', arc: 0.28, trail: false, projectileR: 2.6, projectileColor: '#e2e8f0', muzzleScale: 0.6, impactMs: 480, blastScale: 1.05 },
};
/** How long a ShotFx is drawn (the controller prunes after this). */
export const shotFxLifetime = (f: Pick<ShotFx, 'warhead'>, reduced = false): number => {
  const st = SHOT_STYLE[f.warhead];
  return (reduced ? 0 : st.travelMs) + Math.max(st.impactMs, st.tracerMs, 90);
};
/** An own unit just ranked up: gold chevrons rise over it and fade (client-only). */
export const PROMOTE_FX_MS = 600;
/** Lifetime of a DeathFx entry (the controller prunes after this). */
export const deathFxLifetime = (f: DeathFx): number =>
  f.size === 'large' ? SCORCH_MS : DEATH_BLAST_MS;

export interface RenderInput {
  ctx: CanvasRenderingContext2D;
  dpr: number;
  cam: Camera;
  sim: Simulation;
  localNationId: PlayerId;
  vis: Uint8Array;
  /** Last-seen enemy structures; the only source for enemy structures outside current vision. */
  memory: FogMemory;
  alpha: number;
  selection: ReadonlySet<EntityId>;
  /** Control-group number of an entity (own entities only), for the badge. */
  groupOf?: (id: EntityId) => number | undefined;
  /** Own unit the local seat may not command (role gating): a selected one gets a lock icon. */
  lockedOf?: (e: Entity) => boolean;
  colorOf: (ownerId: PlayerId) => string;
  /** Own / ally / enemy colour mode (C): every unit also stands on a disc in its relation colour. */
  relationColors?: boolean;
  placement: PlacementGhost | null;
  toolHover?: ToolHover | null;
  /** Normal mode: the order a click on the hovered target / tile would give (cursor feedback). */
  orderHover?: OrderHover | null;
  /** The point of the ground under the mouse, in tiles; null without one. */
  cursor?: { x: number; y: number } | null;
  powerGhost?: PowerGhost | null;
  /** The Airlift is aimed: 1 for each tile it can land on, and the nearest such tile when the aim is on none. */
  landing?: { tiles: Uint8Array; width: number; nearest: { x: number; y: number } | null } | null;
  dragRect: { x0: number; y0: number; x1: number; y1: number } | null;
  markers: readonly Marker[];
  /** Recent destructions (explosions; scorch marks for structures). */
  deathFx?: readonly DeathFx[];
  /** Entity id -> when it was last hit (performance.now ms). */
  hitFlash?: ReadonlyMap<EntityId, number>;
  /** Own structures that just completed (construction-complete ring). */
  completeFx?: readonly CompleteFx[];
  /** Own unit id -> when it was promoted (performance.now ms): the rising chevron burst. */
  promoteFx?: ReadonlyMap<EntityId, number>;
  /** Recent shots (weapon fx by warhead). */
  shotFx?: readonly ShotFx[];
  /** Recent harvester payouts ('+$N' floaters). */
  droneFx?: readonly DroneFx[];
  incomeFx?: readonly IncomeFx[];
  /** Superweapon strikes that landed (flash, shockwave, blasts, crater). */
  strikeFx?: readonly StrikeFx[];
  /** Settings / OS reduced motion: no travel or rise, impacts and fades only. */
  reducedMotion?: boolean;
  nowMs: number;
}

/** Structure box height (world px at zoom 1) by role. */
const ROLE_HEIGHT: Record<string, number> = {
  construction: 30,
  power: 26,
  production: 22,
  refinery: 20,
  support: 34,
  superweapon: 40,
  tech: 28,
  defense: 18,
};

/** Screen height (px at zoom 1) of a base defence's gun / launcher above its footprint centre (muzzle origin). */
const DEFENCE_MUZZLE_UP: Readonly<Record<number, number>> = { 1: 12, 2: 17 };

/** Pixels at zoom 1 by which a unit is painted over the ground point under it, and those of a shot that leaves it or meets it. */
const liftOf = (e: Readonly<Entity>): number => flatUp(flightUp(e));
export const muzzleUp = (shooter: Readonly<Entity>, up: number): number => (shooter.kind === 'structure' ? (DEFENCE_MUZZLE_UP[shooter.tileW] ?? 12) : flatUp(up) + 4);
export const hitUp = (target: Readonly<Entity>, up: number): number => (target.kind === 'structure' ? 12 : flatUp(up) + 2);

interface DrawItem {
  /** null = decor (tree / bush / boulder) at grid point (gx, gy). */
  e: Readonly<Entity> | null;
  key: number;
  /** Remembered (last-seen) enemy structure under fog: draw dimmed, no bars. Decor: explored, not visible. */
  dim: boolean;
  decor: number;
  gx: number;
  gy: number;
}

const drawList: DrawItem[] = [];
/** Culling area of the frame being drawn (set at the top of renderFrame). */
let frameView: ViewArea | null = null;
/** How far sprites may rise above their footprint (world px at zoom 1): roofs, aircraft, bars. */
const STRUCTURE_UP_PX = 160;
const UNIT_UP_PX = 50;
const DECOR_UP_PX = 90;
const liveStructureIds = new Set<EntityId>();
const airList: DrawItem[] = [];

function tileHash(x: number, y: number): number {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function terrainBucket(st: SimState, i: number, x: number, y: number): number {
  switch (st.tiles[i]) {
    case Terrain.Rock:
      return (tileHash(x, y) & 3) === 0 ? 4 : 3;
    case Terrain.Water:
      return (tileHash(x, y) & 7) === 0 ? 6 : 5;
    case Terrain.Ore: {
      const amt = st.ore[i];
      return amt < 35 ? 7 : amt < 60 ? 8 : 9;
    }
    case Terrain.Beach:
      return (tileHash(x, y) & 3) === 0 ? 11 : 10;
    case Terrain.River:
      return (tileHash(x, y) & 3) === 0 ? 13 : 12;
    case Terrain.Ford:
      return 14;
    default:
      return tileHash(x, y) % 3;
  }
}

/** terrain/<name>.svg per bucket (same order as BUCKET_COLORS); each texture spans 2x2 tiles. */
const TERRAIN_TEXTURES: readonly string[] = [
  'grass_a',
  'grass_b',
  'grass_c',
  'rock',
  'rock_dark',
  'water',
  'water_deep',
  'ore_low',
  'ore_mid',
  'ore_high',
  'beach',
  'beach_light',
  'river',
  'river_dark',
  'ford',
];
const ORE_BUCKETS = [7, 8, 9] as const;

/**
 * Terrain patterns per (context, bucket, mip level), each created once when its texture has loaded.
 * Mip levels are pre-halved copies of the texture: a 128 px texture squeezed into a few dozen
 * device px at low zoom would otherwise alias into high-frequency noise (canvas patterns have no
 * mipmaps). Level L is 128 / 2^L px; the pattern transform always maps the texture to 2x2 tiles.
 */
const TERRAIN_MIP_LEVELS = 4;
let terrainPatterns = new WeakMap<CanvasRenderingContext2D, (CanvasPattern | null)[]>();
const terrainMips = new Map<number, HTMLCanvasElement[]>();
/**
 * Drop the canvases and patterns built from sprite art (playtest 11: lost GPU canvases drew black
 * forever). Call with sprites.dropRasterCache(); everything is rebuilt as the art comes back.
 */
export function dropRenderCaches(): void {
  terrainMips.clear();
  terrainPatterns = new WeakMap();
  lastUnitSprite.clear();
}
/** Mip level used by the frame being drawn (set in drawTerrainAndFog). */
let terrainMip = 0;

/**
 * Playtest 8: true when the last frame left something out because its art was still loading (the
 * first frames after a load or reload). The HUD keeps a cover up until a frame draws everything.
 */
let artPending = false;
export function lastFrameArtPending(): boolean {
  return artPending;
}

function terrainMipCanvas(b: number, level: number, base: HTMLCanvasElement): HTMLCanvasElement {
  let mips = terrainMips.get(b);
  if (!mips) {
    mips = [base];
    terrainMips.set(b, mips);
  }
  while (mips.length <= level) {
    const prev = mips[mips.length - 1];
    const c = document.createElement('canvas');
    c.width = Math.max(1, prev.width >> 1);
    c.height = Math.max(1, prev.height >> 1);
    const g = c.getContext('2d');
    if (!g) return prev;
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(prev, 0, 0, c.width, c.height);
    mips.push(c);
  }
  return mips[level];
}

/** Mip level for a zoom: keep roughly <= 1.5 texture px per device px. */
function terrainMipFor(zoom: number, dpr: number): number {
  // 2 tiles (one texture) span ~72 world px along a tile edge at zoom 1.
  const texelsPerPx = 128 / (72 * zoom * dpr);
  let level = 0;
  while (level < TERRAIN_MIP_LEVELS - 1 && texelsPerPx / (1 << level) > 1.5) level++;
  return level;
}

function terrainPattern(ctx: CanvasRenderingContext2D, b: number): CanvasPattern | null {
  let arr = terrainPatterns.get(ctx);
  if (!arr) {
    arr = new Array<CanvasPattern | null>(TERRAIN_TEXTURES.length * TERRAIN_MIP_LEVELS).fill(null);
    terrainPatterns.set(ctx, arr);
  }
  const slot = b * TERRAIN_MIP_LEVELS + terrainMip;
  const hit = arr[slot];
  if (hit) return hit;
  const spr = getSprite(`terrain/${TERRAIN_TEXTURES[b]}`);
  if (!spr) return null;
  const src = terrainMipCanvas(b, terrainMip, spr.canvas);
  const p = ctx.createPattern(src, 'repeat');
  if (!p) return null;
  // Grid space: 1 unit = 1 tile. The texture covers 2x2 tiles; the grid transform makes it isometric.
  p.setTransform(new DOMMatrix().scale(2 / src.width, 2 / src.height));
  arr[slot] = p;
  return p;
}

const BUCKET_COLORS: readonly string[] = [
  TERRAIN_COLORS.grass[0],
  TERRAIN_COLORS.grass[1],
  TERRAIN_COLORS.grass[2],
  TERRAIN_COLORS.rock,
  TERRAIN_COLORS.rockDark,
  TERRAIN_COLORS.water,
  TERRAIN_COLORS.waterDeep,
  TERRAIN_COLORS.oreLow,
  TERRAIN_COLORS.oreMid,
  TERRAIN_COLORS.oreHigh,
  TERRAIN_COLORS.beach,
  TERRAIN_COLORS.beachLight,
  TERRAIN_COLORS.river,
  TERRAIN_COLORS.riverDark,
  TERRAIN_COLORS.ford,
];

/**
 * Terrain + fog in grid space: with gridTransform, fillRect(x, y, 1, 1) is tile (x, y)'s diamond.
 * Tiles of one color share one path so there are no seams inside a region.
 */
function drawTerrainAndFog(inp: RenderInput, r: ViewArea): void {
  const { ctx, sim, vis } = inp;
  const st = sim.state;
  ctx.save();
  ctx.setTransform(...gridTransform(inp.cam, inp.dpr));
  terrainMip = terrainMipFor(inp.cam.zoom, inp.dpr);
  // Base fill under everything hides anti-aliasing seams between buckets.
  const base = terrainPattern(ctx, 0);
  if (!base && spritePending(`terrain/${TERRAIN_TEXTURES[0]}`)) artPending = true;
  ctx.fillStyle = base ?? TERRAIN_COLORS.grass[0];
  if (r.x1 >= r.x0) ctx.fillRect(r.x0, r.y0, r.x1 - r.x0 + 1, r.y1 - r.y0 + 1);

  for (let b = 0; b < BUCKET_COLORS.length; b++) {
    if (b === 0) continue; // base already grass[0]
    ctx.beginPath();
    let any = false;
    for (let y = r.y0; y <= r.y1; y++) {
      for (let x = r.rowX0[y]; x <= r.rowX1[y]; x++) {
        const i = y * st.width + x;
        if (vis[i] === Visibility.Unexplored) continue;
        if (terrainBucket(st, i, x, y) !== b) continue;
        ctx.rect(x, y, 1, 1);
        any = true;
      }
    }
    if (any) {
      ctx.fillStyle = terrainPattern(ctx, b) ?? BUCKET_COLORS[b];
      ctx.fill();
    }
  }

  // Ore glints (small inner diamonds) on visible ore: only for the flat-colour fallback.
  if (!ORE_BUCKETS.every((b) => terrainPattern(ctx, b))) drawOreGlints(inp, r);

  drawTerritory(inp, r);
  drawFog(inp, r);
  ctx.restore();
}

/** Grid space (inside drawTerrainAndFog's transform). */
function drawOreGlints(inp: RenderInput, r: ViewArea): void {
  const { ctx, sim, vis } = inp;
  const st = sim.state;
  ctx.beginPath();
  for (let y = r.y0; y <= r.y1; y++) {
    for (let x = r.rowX0[y]; x <= r.rowX1[y]; x++) {
      const i = y * st.width + x;
      if (st.tiles[i] !== Terrain.Ore || vis[i] === Visibility.Unexplored) continue;
      const h = tileHash(x, y);
      const ox = 0.2 + ((h >>> 4) & 7) / 20;
      const oy = 0.2 + ((h >>> 8) & 7) / 20;
      ctx.rect(x + ox, y + oy, 0.18, 0.18);
    }
  }
  ctx.fillStyle = 'rgba(255,244,190,0.55)';
  ctx.fill();
}

function drawFog(inp: RenderInput, r: ViewArea): void {
  const { ctx, sim, vis } = inp;
  const st = sim.state;

  // Fog of war (draw order matters: mist, soft edges, then the opaque shroud on top).
  const W = st.width;
  const H = st.height;
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? -1 : vis[y * W + x]);
  const touches = (x: number, y: number, v: number) =>
    at(x + 1, y) === v || at(x - 1, y) === v || at(x, y + 1) === v || at(x, y - 1) === v;
  const fillTiles = (pred: (x: number, y: number, v: number) => boolean, style: string, pad = 0) => {
    ctx.beginPath();
    let any = false;
    for (let y = r.y0; y <= r.y1; y++) {
      for (let x = r.rowX0[y]; x <= r.rowX1[y]; x++) {
        if (!pred(x, y, vis[y * W + x])) continue;
        ctx.rect(x - pad, y - pad, 1 + 2 * pad, 1 + 2 * pad);
        any = true;
      }
    }
    if (any) {
      ctx.fillStyle = style;
      ctx.fill();
    }
  };
  // Gray mist: explored but not currently in any own unit's/structure's sight radius.
  fillTiles((_x, _y, v) => v === Visibility.Explored, FOG_COLORS.mist);
  // Soft vision edge: visible tiles next to mist get a light wash.
  fillTiles((x, y, v) => v === Visibility.Visible && touches(x, y, Visibility.Explored), FOG_COLORS.mistEdge);
  // Soft shroud edge: anything seen that borders never-seen ground is darkened.
  fillTiles((x, y, v) => v !== Visibility.Unexplored && touches(x, y, Visibility.Unexplored), FOG_COLORS.shroudEdge);
  // Black shroud. Slightly oversized so unexplored edges have no hairline gaps.
  fillTiles((_x, _y, v) => v === Visibility.Unexplored, FOG_COLORS.shroud, 0.02);
}

/**
 * Territory (grid space, called inside drawTerrainAndFog's grid transform): a faint tint over each
 * player's tiles and a solid border line on every edge where ownership changes. Fog drawn later
 * hides what the local player has not explored.
 */
function drawTerritory(inp: RenderInput, r: ViewArea): void {
  const { ctx, sim, vis } = inp;
  const st = sim.state;
  const W = st.width;
  const owners = sim.getTerritory().owners;
  if (!owners.length) return;
  const own = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= st.height ? 0 : owners[y * W + x]);
  // Border lines only between hostile nations (and on the outer edge); allies share an open frontier.
  const friends = territoryFriendship(sim);
  const edge = (k: number, x: number, y: number) => drawsBorder(friends, k, own(x, y));
  for (let k = 1; k <= st.players.length; k++) {
    const color = inp.colorOf(st.players[k - 1].id);
    const fill = new Path2D();
    const edges = new Path2D();
    let any = false;
    for (let y = r.y0; y <= r.y1; y++) {
      for (let x = r.rowX0[y]; x <= r.rowX1[y]; x++) {
        if (owners[y * W + x] !== k || vis[y * W + x] === Visibility.Unexplored) continue;
        any = true;
        fill.rect(x, y, 1, 1);
        if (edge(k, x + 1, y)) {
          edges.moveTo(x + 1, y);
          edges.lineTo(x + 1, y + 1);
        }
        if (edge(k, x - 1, y)) {
          edges.moveTo(x, y);
          edges.lineTo(x, y + 1);
        }
        if (edge(k, x, y + 1)) {
          edges.moveTo(x, y + 1);
          edges.lineTo(x + 1, y + 1);
        }
        if (edge(k, x, y - 1)) {
          edges.moveTo(x, y);
          edges.lineTo(x + 1, y);
        }
      }
    }
    if (!any) continue;
    ctx.save();
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = color;
    ctx.fill(fill);
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.09;
    ctx.lineCap = 'round';
    ctx.stroke(edges);
    ctx.restore();
  }
}

/** Ring above a border checkpoint showing who is taking it and how far along they are. */
function drawCaptureRing(inp: RenderInput, e: Entity, cx: number, cy: number): void {
  if (e.captureBy === null || e.captureProgress <= 0) return;
  const fx = inp.sim.getStructureDef(e)?.tech;
  if (!fx || fx.kind !== 'territory') return;
  const z = inp.cam.zoom;
  const frac = Math.min(1, e.captureProgress / fx.captureTicks);
  const { ctx } = inp;
  ctx.save();
  ctx.lineWidth = Math.max(2, 3 * z);
  ctx.strokeStyle = 'rgba(0,0,0,0.6)';
  ctx.beginPath();
  ctx.arc(cx, cy, 9 * z, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = inp.colorOf(e.captureBy);
  ctx.beginPath();
  ctx.arc(cx, cy, 9 * z, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** Whether the local player currently sees a live entity (own entities always). */
function entityVisible(inp: RenderInput, e: Entity): boolean {
  return isEntityVisibleTo(inp.sim, inp.vis, inp.localNationId, e);
}

/**
 * Whether the local nation sees a live entity. Own and vision-sharing allied entities always count as
 * seen (design (i): allied entities render like own ones for visibility).
 */
export function isEntityVisibleTo(sim: Simulation, vis: Uint8Array, localNationId: PlayerId, e: Readonly<Entity>): boolean {
  if (e.transportId !== null) return false; // riding inside a transport: not on the map
  if (seesAsOwn(sim, localNationId, e.ownerId)) return true;
  if (sim.isHiddenFrom(localNationId, e)) return false;
  const st = sim.state;
  if (e.kind === 'unit') {
    const tx = Math.floor(e.x / SUBTILES_PER_TILE);
    const ty = Math.floor(e.y / SUBTILES_PER_TILE);
    return tx >= 0 && ty >= 0 && tx < st.width && ty < st.height && vis[ty * st.width + tx] === Visibility.Visible;
  }
  const tx = Math.floor(e.x / SUBTILES_PER_TILE);
  const ty = Math.floor(e.y / SUBTILES_PER_TILE);
  for (let y = ty; y < ty + e.tileH; y++) {
    for (let x = tx; x < tx + e.tileW; x++) {
      if (x >= 0 && y >= 0 && x < st.width && y < st.height && vis[y * st.width + x] === Visibility.Visible) return true;
    }
  }
  return false;
}

function poly(ctx: CanvasRenderingContext2D, pts: readonly Point[]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
}

function up(p: Point, h: number): Point {
  return { x: p.x, y: p.y - h };
}

/** Selection highlight for own/inspected entities (classic RTS green). */
const SELECT_COLOR = '#4ade80';

export interface ScreenBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Corner-bracket bounding box around a selected entity (green), or an order target (its colour). */
function drawSelectionBox(ctx: CanvasRenderingContext2D, b: ScreenBox, z: number, color: string = SELECT_COLOR): void {
  const cx = Math.max(3, Math.min(b.w, b.h) * 0.3);
  const x0 = Math.round(b.x) + 0.5;
  const y0 = Math.round(b.y) + 0.5;
  const x1 = Math.round(b.x + b.w) - 0.5;
  const y1 = Math.round(b.y + b.h) - 0.5;
  ctx.save();
  ctx.lineWidth = Math.max(1, 1.5 * z);
  ctx.lineCap = 'square';
  // Dark under-stroke keeps the brackets readable on grass and ore.
  for (const [style, extra] of [['rgba(0,0,0,0.55)', 1.5], [color, 0]] as const) {
    ctx.strokeStyle = style;
    ctx.lineWidth = Math.max(1, 1.5 * z) + extra;
    ctx.beginPath();
    ctx.moveTo(x0, y0 + cx); ctx.lineTo(x0, y0); ctx.lineTo(x0 + cx, y0);
    ctx.moveTo(x1 - cx, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + cx);
    ctx.moveTo(x1, y1 - cx); ctx.lineTo(x1, y1); ctx.lineTo(x1 - cx, y1);
    ctx.moveTo(x0 + cx, y1); ctx.lineTo(x0, y1); ctx.lineTo(x0, y1 - cx);
    ctx.stroke();
  }
  ctx.restore();
}

/** Short label above a hovered order target ("Attack", "Capture"), with a dark drop shadow. */
function drawHoverLabel(ctx: CanvasRenderingContext2D, text: string, cx: number, bottom: number, color: string, z: number): void {
  if (!text) return;
  ctx.save();
  setFont(ctx, 'label', Math.max(16, Math.round(17 * z)));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  ctx.fillText(text, cx + 1, bottom + 1);
  ctx.fillStyle = color;
  ctx.fillText(text, cx, bottom);
  ctx.restore();
}

/** The order hover for entity e, if the cursor is on it. */
function orderHoverOf(inp: RenderInput, e: Entity): OrderHover | null {
  return inp.orderHover && inp.orderHover.id === e.id ? inp.orderHover : null;
}

// ---------------------------------------------------------------------------
// Unit sprites: units/<typeId>_<view>.svg, view in s / se / e / ne / n (west-facing = mirrored).
// ---------------------------------------------------------------------------

/** Engine facing (grid direction, see FACING_DIRS) -> [screen view, mirror horizontally]. */
const FACING_VIEW: readonly (readonly [string, boolean])[] = [
  ['se', false], // 0 (1,0)   screen down-right
  ['s', false], //  1 (1,1)   screen down
  ['se', true], //  2 (0,1)   screen down-left
  ['e', true], //   3 (-1,1)  screen left
  ['ne', true], //  4 (-1,0)  screen up-left
  ['n', false], //  5 (-1,-1) screen up
  ['ne', false], // 6 (0,-1)  screen up-right
  ['e', false], //  7 (1,-1)  screen right
];

interface UnitArt {
  key: string;
  mirror: boolean;
  meta: SpriteMeta;
}

/** typeId|facing -> resolved art (null = no file at all: primitive drawing). Filled once the manifest is in. */
const unitArtCache = new Map<string, UnitArt | null>();

function unitArt(typeId: string, facing: number): UnitArt | null {
  const f = ((facing % 8) + 8) % 8;
  const id = `${typeId}|${f}`;
  const hit = unitArtCache.get(id);
  if (hit !== undefined) return hit;
  if (!manifestReady()) return null;
  const [view, mirror] = FACING_VIEW[f];
  const fb = unitArtFallback(typeId);
  const keys = [`units/${typeId}_${view}`];
  if (fb) keys.push(`units/${fb}_${view}`);
  keys.push(`units/${typeId}_se`);
  if (fb) keys.push(`units/${fb}_se`);
  const key = firstSprite(keys);
  const meta = key ? spriteMeta(key) : null;
  const art = key && meta ? { key, mirror, meta } : null;
  unitArtCache.set(id, art);
  return art;
}

/** Unit types and colours waiting for the manifest before their sprites are queued (prewarmUnitArt). */
const unitPrewarmWaiting: { typeId: string; color: string }[] = [];

/**
 * Polish loop 59: rasterize every facing of these unit types in these colours ahead of first use
 * (match start, colour-mode switch), so a unit never vanishes the first time it turns or changes
 * colour. Earlier entries load first; waits for the manifest if it is not in yet.
 */
export function prewarmUnitArt(jobs: readonly { typeId: string; color: string }[]): void {
  unitPrewarmWaiting.push(...jobs);
  flushUnitPrewarm();
}

function flushUnitPrewarm(): void {
  if (unitPrewarmWaiting.length === 0 || !manifestReady()) return;
  const out: { key: string; color: string }[] = [];
  for (const j of unitPrewarmWaiting.splice(0)) {
    for (let f = 0; f < 8; f++) {
      const art = unitArt(j.typeId, f);
      if (art) out.push({ key: art.key, color: j.color });
    }
  }
  prewarmSprites(out);
}

/**
 * Last sprite drawn per unit type and owner (any facing or colour), drawn while the exact sprite is
 * still rasterizing (polish loop 59: units vanished on a first facing or after a colour switch).
 */
const lastUnitSprite = new Map<string, { spr: Sprite; mirror: boolean }>();

/** Screen box of a unit's sprite (sprite px * zoom around the ground anchor), tightened to the body. */
function spriteUnitBox(art: UnitArt, gx: number, gy: number, lift: number, z: number): ScreenBox {
  const m = art.meta;
  const left = art.mirror ? gx - (m.w - m.ax) * z : gx - m.ax * z;
  const w = m.w * z;
  const insetX = w * 0.14;
  const top = gy - m.ay * z + m.h * z * 0.06;
  // Air: the sprite's lower part is the ground shadow; the box wraps only the aircraft above it.
  const bottom = lift > 0 ? gy - (lift - 8) * z : Math.min(gy + (m.h - m.ay) * z, gy + 5 * z);
  return { x: left + insetX, y: top, w: w - 2 * insetX, h: Math.max(6 * z, bottom - top) };
}

/**
 * Screen-space hit/selection box of a unit whose ground position is (gx, gy) on screen.
 * Matches the sprite when there is one, else the primitive shape drawn by drawUnit.
 */
export function unitScreenBox(e: Readonly<Entity>, gx: number, gy: number, z: number): ScreenBox {
  const lift = liftOf(e);
  const art = unitArt(e.typeId, e.facing);
  if (art) return spriteUnitBox(art, gx, gy, lift, z);
  return primitiveUnitBox(e, gx, gy - lift * z, e.layer === 'air', z);
}

const UNKNOWN_SIZE = { radius: 0.4, height: 0.4 };

const drawn: DrawnPlace = { x: 0, y: 0, up: 0 };

/** A unit the simulation has at grid point (tx, ty): the ground under it as drawn, the middle of its body and the box around it. */
export function unitOnScreen(cam: Camera, e: Readonly<Entity>, tx: number, ty: number): { ground: Point; body: Point; box: ScreenBox } {
  const view = cam.projection;
  const air = e.layer === 'air';
  if (view?.unitAt?.(e.id, drawn)) [tx, ty] = [drawn.x, drawn.y];
  else drawn.up = flightUp(e);
  const ground = gridToScreen(cam, tx, ty);
  if (!view) return { ground, body: { x: ground.x, y: ground.y - liftOf(e) * cam.zoom }, box: unitScreenBox(e, ground.x, ground.y, cam.zoom) };
  const { radius, height } = view.unitSize(e) ?? UNKNOWN_SIZE;
  const px = view.pxPerTile(tx, ty);
  const base = air ? view.toScreen(tx, ty, drawn.up) : ground;
  const pitch = commandPitch(cam.zoom);
  const halfW = Math.max(6, radius * px * 0.8);
  const up = Math.max(6, (height * Math.cos(pitch) + radius * 0.55 * Math.sin(pitch)) * px);
  const down = Math.max(4, radius * 0.55 * Math.sin(pitch) * px);
  return { ground, body: { x: base.x, y: base.y - (up - down) / 2 }, box: { x: base.x - halfW, y: base.y - up, w: halfW * 2, h: up + down } };
}

/** Box that tightly wraps a primitive-drawn unit (fallback when there is no sprite). */
function primitiveUnitBox(e: Readonly<Entity>, sx: number, sy: number, air: boolean, z: number): ScreenBox {
  if (e.category === 'infantry') return { x: sx - 7 * z, y: sy - 11 * z, w: 14 * z, h: 15 * z };
  if (e.category === 'aircraft' || air) return { x: sx - 13 * z, y: sy - 12 * z, w: 26 * z, h: 24 * z };
  const big = e.typeId === MCV_UNIT_ID ? 26 : e.cargoCapacity > 0 ? 23 : 20;
  return { x: sx - (big / 2) * z, y: sy - (big * 0.4) * z, w: big * z, h: big * 0.8 * z };
}

const POWER_COLORS: Record<string, string> = {
  strike: '#f97316',
  damage_over_time: '#ef4444',
  spawn: '#a3e635',
  reveal: '#38bdf8',
  repair: '#4ade80',
};

/** A damaging power aimed over the player's own buildings (warning amber, unlike any power colour). */
const FRIENDLY_FIRE_COLOR = '#facc15';

function powerColor(kind: string): string {
  return POWER_COLORS[kind] ?? '#f472b6';
}

/** Isometric circle (a grid-space circle is an ellipse on screen) around tile (x, y). */
function drawPowerCircle(inp: RenderInput, x: number, y: number, radiusTiles: number, color: string, dashed: boolean, alpha = 1): void {
  const { ctx, cam } = inp;
  const c = gridToScreen(cam, x + 0.5, y + 0.5);
  const rx = radiusTiles * 32 * Math.SQRT2 * cam.zoom;
  const ry = radiusTiles * 16 * Math.SQRT2 * cam.zoom * stretchY(cam);
  if (frameView && !screenBoxInView(frameView, c.x - rx, c.y - ry, c.x + rx, c.y + ry, 2)) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.ellipse(c.x, c.y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = color + '22';
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  if (dashed) ctx.setLineDash([8, 6]);
  ctx.stroke();
  ctx.restore();
}

type FieldStyle = 'dust' | 'fire' | 'storm' | 'barrage' | 'generic';

/** Haze, cloud and accent colours of each damage-field look (render only). */
const FIELD_LOOK: Record<FieldStyle, { haze: string; cloud: [number, number, number]; accent: string }> = {
  dust: { haze: '168,128,72', cloud: [196, 158, 104], accent: '#f5deb3' },
  fire: { haze: '190,70,20', cloud: [70, 50, 40], accent: '#fb923c' },
  storm: { haze: '40,52,90', cloud: [70, 80, 110], accent: '#dbeafe' },
  barrage: { haze: '90,70,50', cloud: [110, 104, 96], accent: '#fdba74' },
  generic: { haze: '150,40,40', cloud: [120, 80, 70], accent: '#fca5a5' },
};

/** Stable pseudo-random in [0, 1) for render detail (never the simulation's PRNG). */
function fxRand(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

function fieldStyleOf(inp: RenderInput, z: Readonly<PowerZone>): FieldStyle {
  const sw = inp.sim.findPlayer(z.ownerId)?.techTree.superweapon;
  if (sw && sw.kind === 'damage_over_time' && sw.id === z.powerId) return sw.fieldStyle ?? 'generic';
  return 'generic';
}

/**
 * A damage-over-time field as weather over its area: a thick haze, billowing clouds drifting with the
 * wind and a style accent (grit streaks, embers, lightning, shell bursts). Clipped to the zone's
 * ellipse and faded out over its last second, so the payoff of a superweapon is unmistakable.
 */
function drawDamageField(inp: RenderInput, z: Readonly<PowerZone>): void {
  const { ctx, cam, nowMs } = inp;
  const c = gridToScreen(cam, z.x + 0.5, z.y + 0.5);
  const rx = z.radiusTiles * 32 * Math.SQRT2 * cam.zoom;
  const ry = z.radiusTiles * 16 * Math.SQRT2 * cam.zoom;
  if (frameView && !screenBoxInView(frameView, c.x - rx, c.y - ry * 2.2, c.x + rx, c.y + ry, 2)) return;
  const style = fieldStyleOf(inp, z);
  const look = FIELD_LOOK[style];
  const left = z.untilTick - inp.sim.state.tick;
  const fade = Math.max(0, Math.min(1, left / 20));
  const t = nowMs / 1000;
  const seed = z.x * 131 + z.y * 7919;
  ctx.save();
  ctx.globalAlpha = fade;
  // Haze: dense in the middle, thinning to the rim.
  ctx.save();
  ctx.translate(c.x, c.y);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
  g.addColorStop(0, `rgba(${look.haze},0.62)`);
  g.addColorStop(0.7, `rgba(${look.haze},0.42)`);
  g.addColorStop(1, `rgba(${look.haze},0.08)`);
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.restore();
  // Clouds: billowing puffs drifting with the wind (screen right / down), wrapping inside the field,
  // rising a little above the ground so they swallow the buildings caught in it.
  const puffs = 18 + z.radiusTiles * 10;
  const [cr, cg, cb] = look.cloud;
  for (let i = 0; i < puffs; i++) {
    const a = fxRand(seed, i * 3);
    const b = fxRand(seed, i * 3 + 1);
    const sp = 0.06 + 0.08 * fxRand(seed, i * 3 + 2);
    const u = (((a + t * sp) % 1) + 1) % 1; // along the wind, -1..1 after mapping
    const v = b * 2 - 1;
    const px = (u * 2 - 1) * rx;
    const py = v * ry * Math.sqrt(Math.max(0, 1 - (u * 2 - 1) ** 2));
    const edge = 1 - (u * 2 - 1) ** 2; // fade in / out at the upwind / downwind rim
    const r = (1 + 1.2 * fxRand(seed + 17, i)) * 32 * cam.zoom;
    const lift = (8 + 30 * fxRand(seed + 29, i)) * cam.zoom;
    const x = c.x + px;
    const y = c.y + py - lift - r * 0.2 * Math.sin(t * 1.3 + i);
    const pg = ctx.createRadialGradient(x, y, r * 0.15, x, y, r);
    const alpha = 0.55 * edge;
    pg.addColorStop(0, `rgba(${cr},${cg},${cb},${alpha.toFixed(3)})`);
    pg.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
    ctx.fillStyle = pg;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Accent.
  ctx.strokeStyle = look.accent;
  ctx.fillStyle = look.accent;
  if (style === 'dust' || style === 'generic') {
    // Wind-blown grit streaks.
    ctx.lineWidth = Math.max(1, 1.2 * cam.zoom);
    for (let i = 0; i < 26 + z.radiusTiles * 6; i++) {
      const u = (((fxRand(seed + 3, i) + t * (0.35 + 0.3 * fxRand(seed + 5, i))) % 1) + 1) % 1;
      const v = fxRand(seed + 7, i) * 2 - 1;
      const px = (u * 2 - 1) * rx;
      const py = v * ry * Math.sqrt(Math.max(0, 1 - (u * 2 - 1) ** 2)) - 10 * cam.zoom * fxRand(seed + 11, i);
      ctx.globalAlpha = fade * 0.55 * (1 - (u * 2 - 1) ** 2);
      ctx.beginPath();
      ctx.moveTo(c.x + px, c.y + py);
      ctx.lineTo(c.x + px + 14 * cam.zoom, c.y + py + 3 * cam.zoom);
      ctx.stroke();
    }
  } else if (style === 'fire') {
    // Rising embers.
    for (let i = 0; i < 40 + z.radiusTiles * 8; i++) {
      const life = (((fxRand(seed + 3, i) + t * (0.4 + 0.4 * fxRand(seed + 5, i))) % 1) + 1) % 1;
      const ang = fxRand(seed + 7, i) * Math.PI * 2;
      const rr = Math.sqrt(fxRand(seed + 9, i));
      const x = c.x + Math.cos(ang) * rx * rr;
      const y = c.y + Math.sin(ang) * ry * rr - life * 40 * cam.zoom;
      ctx.globalAlpha = fade * (1 - life);
      ctx.fillRect(x, y, Math.max(1.5, 2 * cam.zoom), Math.max(1.5, 2 * cam.zoom));
    }
  } else if (style === 'storm') {
    // A lightning strike every ~0.3 s somewhere in the field.
    const k = Math.floor(t / 0.3);
    const flash = 1 - (t / 0.3 - k);
    const ang = fxRand(seed, k) * Math.PI * 2;
    const rr = Math.sqrt(fxRand(seed + 1, k)) * 0.9;
    const gx = c.x + Math.cos(ang) * rx * rr;
    const gy = c.y + Math.sin(ang) * ry * rr;
    ctx.globalAlpha = fade * flash;
    ctx.lineWidth = Math.max(1.5, 2.5 * cam.zoom);
    ctx.beginPath();
    let x = gx + (fxRand(seed + 2, k) - 0.5) * 30 * cam.zoom;
    let y = gy - 120 * cam.zoom;
    ctx.moveTo(x, y);
    for (let s2 = 1; s2 <= 6; s2++) {
      x = gx + (fxRand(seed + 3 + s2, k) - 0.5) * 24 * cam.zoom * (1 - s2 / 6);
      y = gy - 120 * cam.zoom * (1 - s2 / 6);
      ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.globalAlpha = fade * flash * 0.35;
    ctx.beginPath();
    ctx.ellipse(gx, gy, 26 * cam.zoom, 13 * cam.zoom, 0, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Barrage: shell bursts popping across the field.
    for (let j = 0; j < 4; j++) {
      const k = Math.floor(t / 0.45 + j * 0.25);
      const p = t / 0.45 + j * 0.25 - k;
      const ang = fxRand(seed + j, k) * Math.PI * 2;
      const rr = Math.sqrt(fxRand(seed + 10 + j, k)) * 0.9;
      const x = c.x + Math.cos(ang) * rx * rr;
      const y = c.y + Math.sin(ang) * ry * rr;
      ctx.globalAlpha = fade * (1 - p);
      ctx.beginPath();
      ctx.ellipse(x, y - 6 * cam.zoom, (8 + 26 * p) * cam.zoom, (5 + 14 * p) * cam.zoom, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Active damage / recon zones and short flashes for powers that just fired. */
function drawPowerZones(inp: RenderInput): void {
  const { sim } = inp;
  const tick = sim.state.tick;
  for (const z of sim.getPowerZones()) {
    // Recon circles are only shown to their owner; damage zones to their owner (and vision-sharing
    // allies: a superweapon fired into fog must still show its payoff) and to anyone who sees the spot.
    if (z.kind === 'reveal' && z.ownerId !== inp.localNationId) continue;
    if (z.powerId === MUZZLE_REVEAL_ID) {
      // A shooter revealed by its muzzle flash (artillery out of the fog): a small red pulse marks it.
      drawPowerCircle(inp, z.x, z.y, 1, '#ef4444', false, 0.45 + 0.35 * Math.sin(inp.nowMs / 90));
      continue;
    }
    if (z.kind === 'damage_over_time' && !seesAsOwn(sim, inp.localNationId, z.ownerId) && inp.vis[z.y * sim.state.width + z.x] !== Visibility.Visible) continue;
    if (z.kind === 'damage_over_time') drawDamageField(inp, z);
    const pulse = z.kind === 'damage_over_time' ? 0.55 + 0.35 * Math.sin(inp.nowMs / 120) : 0.8;
    drawPowerCircle(inp, z.x, z.y, z.radiusTiles, powerColor(z.kind), z.kind === 'reveal', pulse);
  }
  for (const ev of sim.getPowerEvents(tick - 20)) {
    if (ev.kind === 'reveal' && ev.ownerId !== inp.localNationId) continue;
    // A superweapon strike gets its own impact (drawStrikeImpact, from inp.strikeFx).
    if (ev.kind === 'strike' && sim.findPlayer(ev.ownerId)?.techTree.superweapon.id === ev.powerId) continue;
    if (ev.ownerId !== inp.localNationId && inp.vis[ev.y * sim.state.width + ev.x] !== Visibility.Visible) continue;
    const age = (tick - ev.tick + inp.alpha) / 20;
    drawPowerCircle(inp, ev.x, ev.y, ev.radiusTiles * (0.6 + 0.6 * age), powerColor(ev.kind), false, Math.max(0, 1 - age));
  }
}

/** A strike's crater: a dark scorch over its area, fading over STRIKE_FX_MS (drawn under entities). */
function drawStrikeScorch(inp: RenderInput): void {
  const list = inp.strikeFx;
  if (!list?.length) return;
  const { ctx, cam } = inp;
  ctx.save();
  for (const f of list) {
    const age = inp.nowMs - f.bornMs;
    if (age < 0 || age >= STRIKE_FX_MS) continue;
    const c = gridToScreen(cam, f.x + 0.5, f.y + 0.5);
    const rx = f.radiusTiles * 32 * Math.SQRT2 * cam.zoom;
    const ry = rx / 2;
    if (frameView && !screenBoxInView(frameView, c.x - rx, c.y - ry, c.x + rx, c.y + ry, 2)) continue;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.scale(1, 0.5);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, 'rgba(10,8,6,0.9)');
    g.addColorStop(0.55, 'rgba(26,18,12,0.6)');
    g.addColorStop(1, 'rgba(26,18,12,0)');
    ctx.globalAlpha = 0.8 * (1 - age / STRIKE_FX_MS);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  ctx.restore();
}

/**
 * A strike landing: blasts scattered over its area, a shockwave growing to 1.6x the radius and a
 * white-orange flash over the whole screen. Reduced motion: a softer flash, no expansion.
 */
function drawStrikeImpact(inp: RenderInput): void {
  const list = inp.strikeFx;
  if (!list?.length) return;
  const { ctx, cam } = inp;
  const reduced = !!inp.reducedMotion;
  const blast = getSprite('fx/explosion');
  let flash = 0;
  ctx.save();
  for (const f of list) {
    const age = inp.nowMs - f.bornMs;
    if (age < 0 || age >= STRIKE_BLAST_SPREAD_MS + DEATH_BLAST_MS) continue;
    if (age < STRIKE_FLASH_MS) flash = Math.max(flash, (reduced ? 0.25 : 0.5) * (1 - age / STRIKE_FLASH_MS));
    const c = gridToScreen(cam, f.x + 0.5, f.y + 0.5);
    const rx = f.radiusTiles * 32 * Math.SQRT2 * cam.zoom;
    const ry = rx / 2;
    if (frameView && !screenBoxInView(frameView, c.x - rx * 1.6, c.y - ry * 1.6 - 60 * cam.zoom, c.x + rx * 1.6, c.y + ry * 1.6, 2)) continue;
    // Shockwave.
    if (age < STRIKE_WAVE_MS) {
      const t = age / STRIKE_WAVE_MS;
      const k = reduced ? 1 : 0.3 + 1.3 * t;
      ctx.globalAlpha = 0.9 * (1 - t);
      ctx.strokeStyle = '#fed7aa';
      ctx.lineWidth = Math.max(2, 5 * cam.zoom * (1 - t));
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, rx * k, ry * k, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Blasts across the area, staggered.
    const seed = f.x * 131 + f.y * 7919;
    for (let i = 0; i < STRIKE_BLASTS; i++) {
      const a = age - fxRand(seed, i) * STRIKE_BLAST_SPREAD_MS;
      if (a < 0 || a >= DEATH_BLAST_MS) continue;
      const t = a / DEATH_BLAST_MS;
      const ang = fxRand(seed + 1, i) * Math.PI * 2;
      const rr = i === 0 ? 0 : Math.sqrt(fxRand(seed + 2, i)) * 0.85;
      const x = c.x + Math.cos(ang) * rx * rr;
      const y = c.y + Math.sin(ang) * ry * rr - 4 * cam.zoom;
      const sc = (reduced ? 1.4 : 0.7 + 1.4 * t) * (i === 0 ? 2.2 : 1.4) * cam.zoom;
      ctx.globalAlpha = 1 - t * t;
      if (blast) drawFx(ctx, blast, x, y, sc);
      else {
        ctx.fillStyle = 'rgba(255,140,50,0.85)';
        ctx.beginPath();
        ctx.arc(x, y, 9 * sc, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  if (flash > 0) {
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = flash;
    ctx.fillStyle = '#ffedd5';
    ctx.fillRect(0, 0, cam.viewW, cam.viewH);
  }
  ctx.restore();
}

/** Pulsing green "+" badge on structures being repaired. */
function drawRepairIcon(ctx: CanvasRenderingContext2D, x: number, y: number, z: number, nowMs: number): void {
  const r = Math.max(5, 6 * z);
  ctx.save();
  ctx.globalAlpha = 0.65 + 0.35 * Math.sin(nowMs / 180);
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = '#166534';
  ctx.fill();
  ctx.strokeStyle = '#4ade80';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.strokeStyle = '#f0fdf4';
  ctx.lineWidth = Math.max(1.5, 2 * z);
  ctx.beginPath();
  ctx.moveTo(x - r * 0.5, y);
  ctx.lineTo(x + r * 0.5, y);
  ctx.moveTo(x, y - r * 0.5);
  ctx.lineTo(x, y + r * 0.5);
  ctx.stroke();
  ctx.restore();
}

/** Playtest 9: enemy health bars and the ground ring under enemy units (own and allied bars stay green). */
const ENEMY_RING_COLOR = '#ef4444';
const ENEMY_HP_COLOR = '#f87171';

function drawHpBar(ctx: CanvasRenderingContext2D, cx: number, top: number, w: number, frac: number, z: number, enemy = false): void {
  const h = Math.max(3, 4 * z);
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  ctx.fillRect(cx - w / 2 - 1, top - 1, w + 2, h + 2);
  ctx.fillStyle = enemy ? ENEMY_HP_COLOR : hpColor(frac);
  ctx.fillRect(cx - w / 2, top, w * Math.max(0, Math.min(1, frac)), h);
}

/** Structure art key; a structure whose file is missing (or still loading) uses the primitive box. */
function structureKey(typeId: string): string {
  return `structures/${THEATRE_ART[typeId]?.of ?? typeId}`;
}

/** The bases of World Crisis are drawn with the buildings of the same trade, `size` times as large to fill their own ground. */
const THEATRE_ART: Readonly<Record<string, { of: string; size: number }>> = {
  air_base: { of: 'airfield', size: 1.4 },
  forward_base: { of: 'airfield', size: 1 },
  naval_base: { of: 'naval_yard', size: 1 },
  fleet_anchorage: { of: 'naval_yard', size: 1 },
  army_base: { of: 'war_factory', size: 0.83 },
  missile_garrison: { of: 'superweapon_site', size: 0.83 },
  command_centre: { of: 'tech_center', size: 1.5 },
  early_radar: { of: 'radar_tower', size: 1 },
  oil_terminal: { of: 'oil_derrick', size: 1 },
  sea_post: { of: 'radar', size: 0.5 },
};

const sizedArt = new WeakMap<SpriteMeta, Map<number, SpriteMeta>>();

function structureMeta(typeId: string): SpriteMeta | null {
  const meta = spriteMeta(structureKey(typeId));
  const size = THEATRE_ART[typeId]?.size ?? 1;
  if (!meta || size === 1) return meta;
  let sizes = sizedArt.get(meta);
  if (!sizes) sizedArt.set(meta, (sizes = new Map()));
  let own = sizes.get(size);
  if (!own) sizes.set(size, (own = { ...meta, w: meta.w * size, h: meta.h * size, ax: meta.ax * size, ay: meta.ay * size }));
  return own;
}

const sizedSprites = new WeakMap<Sprite, Map<SpriteMeta, Sprite>>();

function structureSprite(typeId: string, color: string, variant: 'normal' | 'grey' = 'normal'): Sprite | null {
  const spr = getSprite(structureKey(typeId), color, variant);
  const meta = structureMeta(typeId);
  if (!spr || !meta || meta === spr.meta) return spr;
  let sizes = sizedSprites.get(spr);
  if (!sizes) sizedSprites.set(spr, (sizes = new Map()));
  let own = sizes.get(meta);
  if (!own) sizes.set(meta, (own = { canvas: spr.canvas, meta, scale: (spr.scale * spr.meta.w) / meta.w }));
  return own;
}

function drawStructure(inp: RenderInput, item: DrawItem): void {
  const { cam } = inp;
  const e = item.e!;
  const color = inp.colorOf(e.ownerId);
  const fx = e.x / SUBTILES_PER_TILE;
  const fy = e.y / SUBTILES_PER_TILE;
  const pT = gridToScreen(cam, fx, fy);
  const pR = gridToScreen(cam, fx + e.tileW, fy);
  const pB = gridToScreen(cam, fx + e.tileW, fy + e.tileH);
  const pL = gridToScreen(cam, fx, fy + e.tileH);
  const progress = e.complete ? 1 : e.buildTimeTicks > 0 ? e.constructionProgress / e.buildTimeTicks : 1;

  const key = structureKey(e.typeId);
  const meta = structureMeta(e.typeId);
  const spr = meta ? structureSprite(e.typeId, color, item.dim ? 'grey' : 'normal') : null;
  // Art still loading (first frames after a load or reload): draw nothing until it is ready, never the placeholder box.
  if (!spr && spritePending(key, color, item.dim ? 'grey' : 'normal')) {
    artPending = true;
    return;
  }
  const defence = !spr && inp.sim.getStructureDef(e)?.role === 'defense';
  if (spr) {
    drawStructureSprite(inp, item, spr, pT, pR, pB, pL, progress);
    if (THEATRE_ART[e.typeId] && e.complete) drawSiteSign(inp.ctx, e.typeId, (pL.x + pR.x) / 2, (pT.y + pB.y) / 2, Math.max(9, 15 * cam.zoom), color);
  } else if (defence) {
    drawDefence(inp, item, progress);
  } else {
    drawStructurePrimitive(inp, item, progress);
  }
  const box = structureBox(inp, e, pT, pR, pB, pL, progress, meta, !!spr);
  // Bars sit on the building's main roof, not above the sprite's empty sky, chimneys and cranes
  // (playtest 8: damaged buildings' bars hung 140-160 px up, over the beach and water).
  const roofY = spr && e.complete ? pB.y - spr.meta.ay * cam.zoom + spriteBodyRow(spr) * cam.zoom : null;
  drawStructureOverlay(inp, item, box, (pT.x + pB.x) / 2, (pR.x - pL.x) * 0.6, progress, roofY);
}

/** Selection / overlay box of a structure: the footprint's width, from the drawn roof to the bottom vertex. */
function structureBox(
  inp: Pick<RenderInput, 'cam' | 'sim'>,
  e: Readonly<Entity>,
  pT: Point,
  pR: Point,
  pB: Point,
  pL: Point,
  progress: number,
  meta: SpriteMeta | null | undefined,
  hasSprite: boolean,
): ScreenBox {
  const z = inp.cam.zoom;
  if (meta) {
    // Selection box spans the footprint horizontally and the sprite's visual height (roof to bottom vertex).
    let top = pB.y - meta.ay * z;
    // Under construction: anchor the box (and so the progress bar) at the footprint's top corner at every
    // progress, so each bar sits right on its own foundation instead of rising with the build line (tall
    // sprites with cranes put it 100-170 px above the site, over neighbours or under HUD chrome).
    if (!e.complete && hasSprite) top = pT.y;
    return { x: pL.x - 2 * z, y: top - 2 * z, w: pR.x - pL.x + 4 * z, h: pB.y - top + 4 * z };
  }
  const h = primitiveStructureHeight(inp, e, progress);
  return { x: pL.x - 2 * z, y: pT.y - h - 2 * z, w: pR.x - pL.x + 4 * z, h: pB.y - pT.y + h + 4 * z };
}

/**
 * Screen box of a structure as drawn (roof to bottom vertex, footprint wide), for hit-testing taps and
 * clicks on its body: the same box the selection bracket uses. `depth` is the bottom vertex's screen y
 * (larger = drawn later, in front).
 */
export function structureScreenBox(inp: Pick<RenderInput, 'cam' | 'sim'>, e: Readonly<Entity>): ScreenBox & { depth: number } {
  const { cam } = inp;
  const fx = e.x / SUBTILES_PER_TILE;
  const fy = e.y / SUBTILES_PER_TILE;
  const pT = gridToScreen(cam, fx, fy);
  const pR = gridToScreen(cam, fx + e.tileW, fy);
  const pB = gridToScreen(cam, fx + e.tileW, fy + e.tileH);
  const pL = gridToScreen(cam, fx, fy + e.tileH);
  if (cam.projection) {
    const pts = structureHull(cam.projection, e);
    if (!pts) return { x: 0, y: 0, w: -1, h: -1, depth: -Infinity };
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const p of pts) {
      x0 = Math.min(x0, p.x);
      x1 = Math.max(x1, p.x);
      y0 = Math.min(y0, p.y);
      y1 = Math.max(y1, p.y);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, depth: pB.y };
  }
  const progress = e.complete ? 1 : e.buildTimeTicks > 0 ? e.constructionProgress / e.buildTimeTicks : 1;
  const meta = structureMeta(e.typeId);
  return { ...structureBox(inp, e, pT, pR, pB, pL, progress, meta, !!meta), depth: pB.y };
}

/** Corners of a structure's block on screen: the footprint (clockwise from the north), then the roof above it. */
function structureCorners(view: GroundProjection, e: Readonly<Pick<Entity, 'x' | 'y' | 'tileW' | 'tileH' | 'typeId'>>): Point[] {
  const x = e.x / SUBTILES_PER_TILE;
  const y = e.y / SUBTILES_PER_TILE;
  const top = view.roofOf(e.typeId);
  const out: Point[] = [];
  for (const up of [0, top])
    for (const [dx, dy] of [[0, 0], [e.tileW, 0], [e.tileW, e.tileH], [0, e.tileH]]) out.push(view.toScreen(x + dx, y + dy, up));
  return out;
}

/** Outline of a structure's block on screen (convex, in order). */
function structureHull(view: GroundProjection, e: Readonly<Entity>): Point[] {
  const pts = structureCorners(view, e).sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (list: Point[]) => {
    const h: Point[] = [];
    for (const p of list) {
      while (h.length > 1 && (h[h.length - 1].x - h[h.length - 2].x) * (p.y - h[h.length - 2].y) - (h[h.length - 1].y - h[h.length - 2].y) * (p.x - h[h.length - 2].x) <= 0) h.pop();
      h.push(p);
    }
    h.pop();
    return h;
  };
  return [...half(pts), ...half([...pts].reverse())];
}

function insideHull(hull: readonly Point[], x: number, y: number): boolean {
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    if ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) < 0) return false;
  }
  return hull.length > 2;
}

/** Alpha channel of each rasterized sprite canvas (read once, for hit-testing). */
const spriteAlpha = new WeakMap<HTMLCanvasElement, Uint8ClampedArray | null>();
const spriteBody = new WeakMap<Sprite, number>();

/**
 * First sprite-px row (from the top) where the art is a building body: at least 40% of the sprite's
 * width drawn. Above it is empty sky with chimneys, masts and cranes. 0 when the pixels cannot be read.
 */
function spriteBodyRow(spr: Sprite): number {
  const c = spr.canvas;
  const known = spriteBody.get(spr);
  if (known !== undefined) return known;
  const a = alphaOf(c);
  let row = 0;
  if (a) {
    const W = c.width;
    for (let y = 0; y < c.height; y++) {
      let n = 0;
      for (let x = 0; x < W; x++) if (a[(y * W + x) * 4 + 3] > 40) n++;
      if (n > W * 0.4) {
        row = y / spr.scale;
        break;
      }
    }
  }
  spriteBody.set(spr, row);
  return row;
}

function alphaOf(c: HTMLCanvasElement): Uint8ClampedArray | null {
  let a = spriteAlpha.get(c);
  if (a !== undefined) return a;
  try {
    a = c.getContext('2d')?.getImageData(0, 0, c.width, c.height).data ?? null;
  } catch {
    a = null;
  }
  spriteAlpha.set(c, a);
  return a;
}

/**
 * Whether screen point (sx, sy) lies on the drawn pixels of a complete structure's sprite (within
 * `slackPx` screen pixels), or on its ground footprint. Null when that cannot be told (no sprite yet,
 * a construction site, primitive art): the caller falls back to the box. Playtest 8: the Construction
 * Yard's tall box (crane included) won clicks aimed at the Tech Center and turret drawn behind it.
 */
export function structureHitAt(inp: Pick<RenderInput, 'cam' | 'sim' | 'colorOf'>, e: Readonly<Entity>, sx: number, sy: number, slackPx = 3): boolean | null {
  if (inp.cam.projection) {
    const hull = structureHull(inp.cam.projection, e);
    return hull !== null && insideHull(hull, sx, sy);
  }
  const { cam } = inp;
  const fx = e.x / SUBTILES_PER_TILE;
  const fy = e.y / SUBTILES_PER_TILE;
  const pT = gridToScreen(cam, fx, fy);
  const pR = gridToScreen(cam, fx + e.tileW, fy);
  const pB = gridToScreen(cam, fx + e.tileW, fy + e.tileH);
  const pL = gridToScreen(cam, fx, fy + e.tileH);
  // Inside the footprint diamond (the ground the building stands on).
  const cx = (pL.x + pR.x) / 2;
  const cy = (pT.y + pB.y) / 2;
  const hw = (pR.x - pL.x) / 2;
  const hh = (pB.y - pT.y) / 2;
  if (hw > 0 && hh > 0 && Math.abs(sx - cx) / hw + Math.abs(sy - cy) / hh <= 1) return true;
  if (!e.complete) return null;
  if (!structureMeta(e.typeId)) return null;
  const color = inp.colorOf(e.ownerId);
  const spr = structureSprite(e.typeId, color) ?? structureSprite(e.typeId, color, 'grey');
  if (!spr) return null;
  const a = alphaOf(spr.canvas);
  if (!a) return null;
  const m = spr.meta;
  const z = cam.zoom;
  const x0 = pB.x - m.ax * z;
  const y0 = pB.y - m.ay * z;
  const W = spr.canvas.width;
  const H = spr.canvas.height;
  const kx = W / (m.w * z);
  const ky = H / (m.h * z);
  const step = Math.max(1, slackPx);
  for (let dy = -slackPx; dy <= slackPx; dy += step) {
    for (let dx = -slackPx; dx <= slackPx; dx += step) {
      const px = Math.floor((sx + dx - x0) * kx);
      const py = Math.floor((sy + dy - y0) * ky);
      if (px < 0 || py < 0 || px >= W || py >= H) continue;
      if (a[(py * W + px) * 4 + 3] > 40) return true;
    }
  }
  return false;
}

function drawStructureSprite(
  inp: RenderInput,
  item: DrawItem,
  spr: Sprite,
  pT: Point,
  pR: Point,
  pB: Point,
  pL: Point,
  progress: number,
): void {
  const { ctx, cam } = inp;
  const e = item.e!;
  const z = cam.zoom;
  const m = spr.meta;
  const x0 = pB.x - m.ax * z;
  const y0 = pB.y - m.ay * z;
  if (e.complete) {
    ctx.drawImage(spr.canvas, x0, y0, m.w * z, m.h * z);
  } else {
    // Construction site: tinted footprint, then the sprite revealed bottom-up by progress.
    poly(ctx, [pT, pR, pB, pL]);
    ctx.fillStyle = 'rgba(120,100,40,0.35)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(250,204,21,0.55)';
    ctx.lineWidth = Math.max(1, 1.5 * z);
    ctx.stroke();
    const frac = Math.max(0.06, Math.min(1, progress));
    const shown = m.h * frac;
    const cut = m.h - shown;
    ctx.save();
    ctx.globalAlpha = item.dim ? 0.8 : 0.88;
    ctx.drawImage(spr.canvas, 0, cut * spr.scale, spr.canvas.width, shown * spr.scale, x0, y0 + cut * z, m.w * z, shown * z);
    ctx.restore();
    // Scaffold: a yellow rail at the build line with poles down to the footprint corners.
    const railY = y0 + cut * z;
    ctx.save();
    ctx.strokeStyle = 'rgba(250,204,21,0.75)';
    ctx.lineWidth = Math.max(1, 1.2 * z);
    ctx.setLineDash([4 * z, 3 * z]);
    ctx.beginPath();
    ctx.moveTo(pL.x, Math.min(railY, pL.y));
    ctx.lineTo(pR.x, Math.min(railY, pR.y));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = 'rgba(214,160,40,0.6)';
    ctx.beginPath();
    for (const p of [pL, pB, pR]) {
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x, Math.min(railY, p.y));
    }
    ctx.stroke();
    ctx.restore();
  }
  // Heavy damage: smoke drifting up from the roof.
  if (e.complete && !item.dim && e.hp < e.maxHp * 0.5) {
    const smoke = getSprite('fx/smoke');
    if (smoke) {
      const sm = smoke.meta;
      const cx = (pL.x + pR.x) / 2;
      // Roughly the main roof: halfway between the footprint centre and the sprite top (the very
      // top of tall sprites is often a crane / chimney / mast with empty sky beside it).
      const midY = (pT.y + pB.y) / 2;
      const roofY = Math.max(midY - (midY - y0) * 0.5, y0 + spriteBodyRow(spr) * z);
      for (let k = 0; k < 2; k++) {
        const t = (inp.nowMs / 2200 + k * 0.5 + ((e.id * 0.37) % 1)) % 1;
        const s = (0.35 + 0.45 * t) * z;
        const px = cx + (k === 0 ? 0.12 : -0.1) * m.w * z + Math.sin(t * 5 + e.id) * 4 * z;
        const py = roofY - t * 34 * z;
        ctx.save();
        ctx.globalAlpha = 0.85 * (1 - t);
        ctx.drawImage(smoke.canvas, px - sm.ax * s, py - sm.ay * s, sm.w * s, sm.h * s);
        ctx.restore();
      }
    }
  }
}

function primitiveStructureHeight(inp: Pick<RenderInput, 'cam' | 'sim'>, e: Readonly<Entity>, progress: number): number {
  const def = inp.sim.getStructureDef(e);
  const fullH = (ROLE_HEIGHT[def?.role ?? 'support'] ?? 24) * inp.cam.zoom;
  return fullH * (e.complete ? 1 : Math.max(0.12, progress));
}

/**
 * Base defences (backlog F1), drawn in canvas (no sprite art): a concrete pad with a sandbag ring and
 * a low olive gun pit whose machine gun follows the engine facing (Gun Turret, 1x1), or a concrete
 * revetment with a rotating four-tube launcher (Missile Emplacement, 2x2). The owner's colour shows
 * as a band on the gun pit / launcher. Under construction: a ghosted body on a scaffolded pad.
 */
function drawDefence(inp: RenderInput, item: DrawItem, progress: number): void {
  const { ctx, cam } = inp;
  const e = item.e!;
  const z = cam.zoom;
  const color = inp.colorOf(e.ownerId);
  const fx = e.x / SUBTILES_PER_TILE;
  const fy = e.y / SUBTILES_PER_TILE;
  const pT = gridToScreen(cam, fx, fy);
  const pR = gridToScreen(cam, fx + e.tileW, fy);
  const pB = gridToScreen(cam, fx + e.tileW, fy + e.tileH);
  const pL = gridToScreen(cam, fx, fy + e.tileH);
  const c = gridToScreen(cam, fx + e.tileW / 2, fy + e.tileH / 2);
  const rx = (pR.x - pL.x) / 2;
  const ry = (pB.y - pT.y) / 2;
  const big = e.tileW >= 2;
  const ang = facingScreenAngle(e.facing);

  ctx.save();
  if (item.dim) ctx.globalAlpha = 0.65;
  // Concrete pad.
  poly(ctx, [pT, pR, pB, pL]);
  ctx.fillStyle = '#44474a';
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 1;
  ctx.stroke();
  if (!e.complete) {
    ctx.strokeStyle = 'rgba(250,204,21,0.6)';
    ctx.lineWidth = Math.max(1, 1.4 * z);
    ctx.setLineDash([4 * z, 3 * z]);
    poly(ctx, [pT, pR, pB, pL]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha *= 0.35 + 0.5 * Math.max(0, Math.min(1, progress));
  }

  if (!big) {
    // Sandbag ring: back half, gun pit, then the front half over it.
    const bags = (front: boolean) => {
      for (let k = 0; k < 14; k++) {
        const a = (k / 14) * Math.PI * 2;
        const by = Math.sin(a);
        if (front !== by >= 0) continue;
        const bx = c.x + Math.cos(a) * rx * 0.78;
        const byy = c.y + by * ry * 0.78 - 2 * z;
        ctx.beginPath();
        ctx.ellipse(bx, byy, 3.4 * z, 2.2 * z, a + Math.PI / 2, 0, Math.PI * 2);
        ctx.fillStyle = k % 2 ? '#a08d63' : '#8f7d55';
        ctx.fill();
        ctx.strokeStyle = 'rgba(40,32,18,0.7)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    };
    bags(false);
    const h = 7 * z;
    const rb = rx * 0.42;
    const rby = ry * 0.42;
    // Pit body: a short olive cylinder with the owner's band.
    ctx.beginPath();
    ctx.moveTo(c.x - rb, c.y);
    ctx.lineTo(c.x - rb, c.y - h);
    ctx.ellipse(c.x, c.y - h, rb, rby, 0, Math.PI, 0, true);
    ctx.lineTo(c.x + rb, c.y);
    ctx.ellipse(c.x, c.y, rb, rby, 0, 0, Math.PI, false);
    ctx.fillStyle = '#4a5233';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(c.x, c.y - h * 0.45, rb, rby, 0, 0, Math.PI, false);
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, 2.2 * z);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(c.x, c.y - h, rb, rby, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#5d6741';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.lineWidth = 1;
    ctx.stroke();
    if (e.complete) {
      // Machine gun on a pintle: shield plate and barrel along the facing.
      const gx = c.x;
      const gy = c.y - h - 2 * z;
      ctx.save();
      ctx.translate(gx, gy);
      ctx.rotate(ang);
      ctx.fillStyle = '#2b2f24';
      ctx.fillRect(-3 * z, -3.2 * z, 5 * z, 6.4 * z);
      ctx.strokeStyle = '#1b1d1f';
      ctx.lineWidth = 2.2 * z;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(1 * z, 0);
      ctx.lineTo(12 * z, 0);
      ctx.stroke();
      ctx.restore();
    }
    bags(true);
  } else {
    // Concrete revetment: an octagonal low wall.
    const wall = 5 * z;
    const ring: Point[] = [];
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + Math.PI / 8;
      ring.push({ x: c.x + Math.cos(a) * rx * 0.82, y: c.y + Math.sin(a) * ry * 0.82 });
    }
    for (let k = 0; k < 8; k++) {
      const a = ring[k];
      const b = ring[(k + 1) % 8];
      if (a.y + b.y < 2 * c.y) continue; // back faces hidden behind the top
      poly(ctx, [a, b, up(b, wall), up(a, wall)]);
      ctx.fillStyle = a.x < b.x ? '#6b6f73' : '#5a5e62';
      ctx.fill();
    }
    poly(ctx, ring.map((p) => up(p, wall)));
    ctx.fillStyle = '#7f8387';
    ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 1;
    ctx.stroke();
    poly(ctx, ring.map((p) => up({ x: c.x + (p.x - c.x) * 0.72, y: c.y + (p.y - c.y) * 0.72 }, wall)));
    ctx.fillStyle = '#3f4245';
    ctx.fill();
    // Turntable and launcher.
    const ty = c.y - wall - 2 * z;
    ctx.beginPath();
    ctx.ellipse(c.x, ty, rx * 0.3, ry * 0.3, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#2f3330';
    ctx.fill();
    if (e.complete) {
      ctx.save();
      ctx.translate(c.x, ty - 5 * z);
      ctx.rotate(ang);
      const L = 20 * z;
      const Wd = 12 * z;
      ctx.fillStyle = '#4d5a3c';
      ctx.fillRect(-L / 2, -Wd / 2, L, Wd);
      ctx.strokeStyle = 'rgba(0,0,0,0.7)';
      ctx.lineWidth = 1;
      ctx.strokeRect(-L / 2, -Wd / 2, L, Wd);
      ctx.fillStyle = color;
      ctx.fillRect(-L / 2 + 2 * z, -Wd / 2, 3 * z, Wd);
      // Four tube mouths on the front face.
      ctx.fillStyle = '#16181a';
      for (const oy of [-0.27, 0.27]) {
        for (const ox of [0.36, 0.46]) {
          ctx.beginPath();
          ctx.arc(L * ox, Wd * oy, 1.9 * z, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  }
  ctx.restore();
}

/** Flat-shaded box fallback (no sprite file, or still loading). */
function drawStructurePrimitive(inp: RenderInput, item: DrawItem, progress: number): void {
  const { ctx, cam, sim } = inp;
  const e = item.e!;
  const z = cam.zoom;
  const def = sim.getStructureDef(e);
  const color = inp.colorOf(e.ownerId);
  const fx = e.x / SUBTILES_PER_TILE;
  const fy = e.y / SUBTILES_PER_TILE;
  const inset = 0.08;
  const T = gridToScreen(cam, fx + inset, fy + inset);
  const R = gridToScreen(cam, fx + e.tileW - inset, fy + inset);
  const B = gridToScreen(cam, fx + e.tileW - inset, fy + e.tileH - inset);
  const L = gridToScreen(cam, fx + inset, fy + e.tileH - inset);
  const h = primitiveStructureHeight(inp, e, progress);

  ctx.save();
  if (item.dim) ctx.globalAlpha = 0.65;

  // Concrete pad.
  const pT = gridToScreen(cam, fx, fy);
  const pR = gridToScreen(cam, fx + e.tileW, fy);
  const pB = gridToScreen(cam, fx + e.tileW, fy + e.tileH);
  const pL = gridToScreen(cam, fx, fy + e.tileH);
  poly(ctx, [pT, pR, pB, pL]);
  ctx.fillStyle = '#3a3d40';
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 1;
  ctx.stroke();

  if (!e.complete) ctx.globalAlpha *= 0.7;
  // Left face (L-B), right face (B-R), top.
  poly(ctx, [L, B, up(B, h), up(L, h)]);
  ctx.fillStyle = shade(color, 0.45);
  ctx.fill();
  poly(ctx, [B, R, up(R, h), up(B, h)]);
  ctx.fillStyle = shade(color, 0.65);
  ctx.fill();
  poly(ctx, [up(T, h), up(R, h), up(B, h), up(L, h)]);
  ctx.fillStyle = e.complete ? shade(color, 0.95) : shade(color, 0.7);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.stroke();

  if (!e.complete) {
    // Scaffolding stripes on the top.
    ctx.save();
    poly(ctx, [up(T, h), up(R, h), up(B, h), up(L, h)]);
    ctx.clip();
    ctx.strokeStyle = 'rgba(250,204,21,0.6)';
    ctx.lineWidth = 2 * z;
    const cx = (T.x + B.x) / 2;
    const cy = (T.y + B.y) / 2 - h;
    for (let i = -6; i <= 6; i++) {
      ctx.beginPath();
      ctx.moveTo(cx + i * 10 * z - 60 * z, cy - 60 * z);
      ctx.lineTo(cx + i * 10 * z + 60 * z, cy + 60 * z);
      ctx.stroke();
    }
    ctx.restore();
  }

  const topCx = (T.x + B.x) / 2;
  const topCy = (T.y + B.y) / 2 - h;
  if (def && sim.config.theatre) drawSiteSign(ctx, e.typeId, topCx, topCy, 17 * z, null);
  else if (def && z >= 0.7) {
    setFont(ctx, 'label', Math.round(15 * z));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillText(initials(def.name), topCx + 1, topCy + 1);
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(initials(def.name), topCx, topCy);
  }
  ctx.restore();
}

/** What a base of World Crisis is for, over it; `ring` = whose it is, where the building itself is too small to show. */
function drawSiteSign(ctx: CanvasRenderingContext2D, typeId: string, x: number, y: number, r: number, ring: string | null): void {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(6,11,18,0.85)';
  ctx.fill();
  if (ring) {
    ctx.strokeStyle = ring;
    ctx.lineWidth = Math.max(1.5, r * 0.2);
    ctx.stroke();
  }
  ctx.fillStyle = '#f8fafc';
  siteGlyph(ctx, typeId, x, y, r * 0.6);
}

/** Selection box, construction/HP bars, capture ring, repair badge and tool hover for a structure. */
function drawStructureOverlay(inp: RenderInput, item: DrawItem, box: ScreenBox, topCx: number, footW: number, progress: number, roofY: number | null = null): void {
  const { ctx } = inp;
  const e = item.e!;
  const z = inp.cam.zoom;
  if (inp.selection.has(e.id) && !item.dim) drawSelectionBox(ctx, box, z);
  const order = item.dim ? null : orderHoverOf(inp, e);
  if (order) drawSelectionBox(ctx, box, z, ORDER_HOVER_COLOR[order.kind]);
  const barTop = Math.max(box.y, roofY ?? box.y) - 7 * z;
  drawStructureBars(inp, e, { roofX: topCx, barTop, barW: Math.max(24 * z, footW), badgeX: box.x + box.w - 6 * z, badgeY: box.y + 6 * z }, progress, item.dim);
  const hover = inp.toolHover && inp.toolHover.id === e.id ? inp.toolHover : null;
  if (!hover) return;
  ctx.save();
  ctx.strokeStyle = toolHoverColor(hover);
  ctx.lineWidth = Math.max(1.5, 2 * z);
  ctx.setLineDash([5 * z, 3 * z]);
  ctx.strokeRect(box.x, box.y, box.w, box.h);
  ctx.restore();
}

/** Nothing to repair is good news, not a refusal. */
export const FULL_HEALTH = 'Full health';
const toolHoverColor = (hover: ToolHover): string => (hover.label === FULL_HEALTH ? '#cfd6dd' : !hover.valid ? '#f87171' : hover.kind === 'repair' ? '#4ade80' : '#fbbf24');

/** Where a structure's bar row (middle of its top edge, width) and its repair badge go, in screen px. */
interface BarPlace {
  roofX: number;
  barTop: number;
  barW: number;
  badgeX: number;
  badgeY: number;
}

function drawStructureBars(inp: RenderInput, e: Readonly<Entity>, at: BarPlace, progress: number, dim: boolean): void {
  const { ctx } = inp;
  const z = inp.cam.zoom;
  const { roofX, barTop, barW } = at;
  if (!e.complete && !dim) {
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(roofX - barW / 2 - 1, barTop - 7 * z - 1, barW + 2, 4 * z + 2);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(roofX - barW / 2, barTop - 7 * z, barW * progress, 4 * z);
  }
  if (!dim) drawCaptureRing(inp, e as Entity, roofX, barTop - 16 * z);
  // At the left end of the bar row, over the roof: the sprite box's top-left corner can be far from
  // the drawn building, and enemy chevrons there floated in the shroud like hidden units (playtest 12).
  if (!dim) drawAllyPip(inp, e, roofX - barW / 2 - 6 * z, barTop + 2 * z);
  const hover = inp.toolHover && inp.toolHover.id === e.id ? inp.toolHover : null;
  const order = dim ? null : orderHoverOf(inp, e as Entity);
  if (!dim && (inp.selection.has(e.id) || hover || order || e.hp < e.maxHp || e.repairing))
    drawHpBar(ctx, roofX, barTop, barW, e.hp / e.maxHp, z, relationOf(inp.sim, inp.localNationId, e.ownerId) === 'enemy' && e.ownerId !== NEUTRAL_OWNER_ID);
  if (order && !hover) {
    const label = orderHoverLabel(order);
    drawHoverLabel(ctx, label.text, roofX, barTop - 9 * z, label.color, z);
  }
  if (e.repairing && !dim) drawRepairIcon(ctx, at.badgeX, at.badgeY, z, inp.nowMs);
  if (hover) drawHoverLabel(ctx, hover.label, roofX, barTop - 9 * z, toolHoverColor(hover), z);
}

function drawUnit(inp: RenderInput, e: Entity, air: boolean): void {
  const { ctx, cam } = inp;
  const z = cam.zoom;
  const p = lerpPosition(e, inp.alpha);
  const g = gridToScreen(cam, p.x / SUBTILES_PER_TILE, p.y / SUBTILES_PER_TILE);
  const color = inp.colorOf(e.ownerId);
  const selected = inp.selection.has(e.id);
  const lift = liftOf(e);
  const sx = g.x;
  const sy = g.y - lift * z;

  const art = unitArt(e.typeId, e.facing);
  const box = art ? spriteUnitBox(art, g.x, g.y, lift, z) : primitiveUnitBox(e, sx, sy, air, z);
  const spr = art ? getSprite(art.key, color) : null;
  const lastKey = `${e.typeId}|${e.ownerId}`;
  // Art still loading: draw this type's last sprite for this owner (another facing or the previous
  // colour); with none yet, draw nothing rather than the placeholder dot (playtest 5, reload flash).
  let shown: { spr: Sprite; mirror: boolean } | null = art && spr ? { spr, mirror: art.mirror } : null;
  if (!spr && (art ? spritePending(art.key, color) : !manifestReady())) {
    artPending = true;
    shown = lastUnitSprite.get(lastKey) ?? null;
    if (!shown) return;
  }
  const rel = relationOf(inp.sim, inp.localNationId, e.ownerId);
  drawAllyRing(inp, e, rel, g.x, g.y, box.w);
  if (shown) {
    // Sprite anchored at the ground point (air sprites already include the shadow + lifted aircraft).
    if (art && spr) lastUnitSprite.set(lastKey, shown);
    drawUnitSprite(ctx, shown.spr, shown.mirror, g.x, g.y, z);
    if (e.cargoCapacity > 0 && e.cargo > 0 && z >= 0.6) drawCargoPip(ctx, g.x, g.y, e.cargo / e.cargoCapacity, z);
  } else {
    drawUnitPrimitive(inp, e, air, g, sx, sy, color);
  }
  if (rel === 'enemy') drawEnemyFrontArc(inp, g.x, g.y, box.w);
  drawUnitOverlay(inp, e, box, sx, selected);
}

function drawUnitSprite(ctx: CanvasRenderingContext2D, spr: Sprite, mirror: boolean, gx: number, gy: number, z: number): void {
  const m = spr.meta;
  if (mirror) {
    ctx.save();
    ctx.translate(gx, gy);
    ctx.scale(-1, 1);
    ctx.drawImage(spr.canvas, -m.ax * z, -m.ay * z, m.w * z, m.h * z);
    ctx.restore();
  } else {
    ctx.drawImage(spr.canvas, gx - m.ax * z, gy - m.ay * z, m.w * z, m.h * z);
  }
}

/** Small ore load indicator under a harvester sprite. */
function drawCargoPip(ctx: CanvasRenderingContext2D, gx: number, gy: number, frac: number, z: number): void {
  const w = 14 * z;
  const h = Math.max(2, 2.5 * z);
  const y = gy + 7 * z;
  ctx.fillStyle = 'rgba(0,0,0,0.7)';
  ctx.fillRect(gx - w / 2 - 1, y - 1, w + 2, h + 2);
  ctx.fillStyle = TERRAIN_COLORS.oreHigh;
  ctx.fillRect(gx - w / 2, y, w * Math.min(1, frac), h);
}

function drawUnitPrimitive(inp: RenderInput, e: Entity, air: boolean, g: Point, sx: number, sy: number, color: string): void {
  const { ctx, cam, sim } = inp;
  const z = cam.zoom;
  const def = sim.getUnitDef(e);
  // Shadow at ground level.
  ctx.beginPath();
  ctx.ellipse(g.x, g.y, 9 * z, 4.5 * z, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fill();

  const ang = facingScreenAngle(e.facing);
  ctx.save();
  ctx.translate(sx, sy);
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(0,0,0,0.8)';
  if (e.category === 'infantry') {
    ctx.beginPath();
    ctx.arc(0, -3 * z, 4 * z, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.stroke();
    if (def?.weapon) {
      ctx.beginPath();
      ctx.moveTo(0, -3 * z);
      ctx.lineTo(Math.cos(ang) * 7 * z, -3 * z + Math.sin(ang) * 7 * z);
      ctx.strokeStyle = '#111';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  } else if (e.category === 'naval') {
    // Hull: pointed bow, flat stern, wake line; transports are wider and show a cargo deck.
    const transport = !!def?.transportCapacity;
    const len = (transport ? 20 : e.typeId === 'destroyer' ? 24 : 17) * z;
    const wid = (transport ? 12 : e.typeId === 'destroyer' ? 9 : 7) * z;
    ctx.rotate(ang);
    ctx.scale(1, 0.7);
    ctx.beginPath();
    ctx.moveTo(-len / 2 - 6 * z, 0);
    ctx.lineTo(-len / 2 - 1 * z, 0);
    ctx.strokeStyle = 'rgba(224,242,254,0.55)';
    ctx.lineWidth = 2 * z;
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.beginPath();
    ctx.moveTo(len / 2, 0);
    ctx.lineTo(len / 4, -wid / 2);
    ctx.lineTo(-len / 2, -wid / 2);
    ctx.lineTo(-len / 2, wid / 2);
    ctx.lineTo(len / 4, wid / 2);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = 'rgba(15,23,42,0.55)';
    if (transport) ctx.fillRect(-len / 2 + 2 * z, -wid / 4, len * 0.55, wid / 2);
    else ctx.fillRect(-3 * z, -wid / 4, 6 * z, wid / 2);
    if (def?.weapon) {
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2 * z;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(len / 2 - 2 * z, 0);
      ctx.stroke();
    }
  } else if (e.category === 'aircraft' || air) {
    ctx.rotate(ang);
    ctx.beginPath();
    ctx.moveTo(11 * z, 0);
    ctx.lineTo(-8 * z, -8 * z);
    ctx.lineTo(-4 * z, 0);
    ctx.lineTo(-8 * z, 8 * z);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.stroke();
  } else {
    const isMcv = e.typeId === MCV_UNIT_ID;
    const isHarvester = e.cargoCapacity > 0;
    const len = (isMcv ? 22 : isHarvester ? 19 : 16) * z;
    const wid = (isMcv ? 14 : isHarvester ? 12 : 10) * z;
    ctx.rotate(ang);
    ctx.scale(1, 0.7); // flatten for the isometric look
    ctx.fillStyle = shade(color, 0.75);
    ctx.fillRect(-len / 2, -wid / 2, len, wid);
    ctx.strokeRect(-len / 2, -wid / 2, len, wid);
    if (isMcv) {
      ctx.fillStyle = '#e5e7eb';
      ctx.fillRect(-len / 2 + 3 * z, -wid / 2 + 3 * z, len - 6 * z, wid - 6 * z);
    } else if (isHarvester) {
      const frac = e.cargoCapacity > 0 ? e.cargo / e.cargoCapacity : 0;
      ctx.fillStyle = '#1f2937';
      ctx.fillRect(-len / 2 + 2 * z, -wid / 2 + 2 * z, len * 0.55, wid - 4 * z);
      ctx.fillStyle = TERRAIN_COLORS.oreHigh;
      ctx.fillRect(-len / 2 + 2 * z, -wid / 2 + 2 * z, len * 0.55 * frac, wid - 4 * z);
    }
    if (def?.weapon) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(0, 0, wid * 0.38, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(len * 0.7, 0);
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.5 * z;
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Selection box, group badge, HP bar, veterancy chevrons and the enemy chevron around a unit's box (exported for checks). */
export function drawUnitOverlay(inp: RenderInput, e: Entity, box: ScreenBox, sx: number, selected: boolean, bracket = true): void {
  const { ctx } = inp;
  const z = inp.cam.zoom;
  if (selected && bracket) drawSelectionBox(ctx, box, z);
  if (selected && inp.lockedOf?.(e)) drawLock(ctx, box.x - 1, box.y - 1, z);
  const group = e.ownerId === inp.localNationId ? inp.groupOf?.(e.id) : undefined;
  if (group !== undefined && z >= 0.6) {
    ctx.save();
    setFont(ctx, 'label', Math.max(14, Math.round(14 * z)));
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillText(String(group), box.x + box.w + 2, box.y + box.h - 7 * z + 1);
    ctx.fillStyle = selected ? SELECT_COLOR : '#e5e7eb';
    ctx.fillText(String(group), box.x + box.w + 1, box.y + box.h - 7 * z);
    ctx.restore();
  }
  const order = orderHoverOf(inp, e);
  if (order) drawSelectionBox(ctx, box, z, ORDER_HOVER_COLOR[order.kind]);
  const enemy = relationOf(inp.sim, inp.localNationId, e.ownerId) === 'enemy';
  const barShown = selected || !!order || e.hp < e.maxHp;
  const barW = Math.max(16 * z, box.w);
  if (barShown) drawHpBar(ctx, sx, box.y - 6 * z, barW, e.hp / e.maxHp, z, enemy);
  if (order) {
    const label = orderHoverLabel(order);
    drawHoverLabel(ctx, label.text, sx, box.y - 9 * z, label.color, z);
  }
  if (e.rank > 0) drawChevrons(ctx, box.x + box.w + 1, box.y - 4 * z, e.rank, z);
  // Polish loop 59: enemy units get the structures' red downward chevron above the box, a shape as
  // well as a colour (red is also a team colour). Playtest 12: stacked above the HP bar it landed on
  // the bar of the unit behind in a bunched group, so with a bar it sits at the bar's left end, in
  // the same row.
  if (enemy && e.ownerId !== NEUTRAL_OWNER_ID) {
    const s = Math.max(0.8, z);
    if (barShown) drawEnemyChevron(ctx, sx - barW / 2 - 2 - 4.5 * s, box.y - 6 * z + Math.max(3, 4 * z) / 2, s);
    else drawEnemyChevron(ctx, sx, box.y - 1 - 4 * s, s);
  }
  // Home repair (SIM_VERSION 64): the structures' green '+' badge on a unit healing at its base.
  if (e.repairing && !enemy) drawRepairIcon(ctx, box.x + box.w, box.y, z, inp.nowMs);
}

/**
 * Ally ring (design (i)): a light-blue ellipse on the ground under every allied unit. A leaving ally's
 * ring is orange and runs down with its leave notice (full at the start, empty when it turns hostile).
 * Playtest 9 (phone): enemy riflemen looked just like your own (same uniforms, same green bars), so
 * enemy units stand on a solid red ring (ENEMY_RING_COLOR); own units get nothing. The ring is as
 * wide as the unit (`unitW`, its screen box width): playtest 11: a fixed infantry-sized ring hid under
 * tank sprites, so enemy tanks looked like your own.
 */
function drawAllyRing(inp: RenderInput, e: Entity, rel: Relation, gx: number, gy: number, unitW: number): void {
  const { ctx } = inp;
  const z = inp.cam.zoom;
  const rx = allyRingRx(unitW, z);
  const ry = rx / 2;
  // Own / ally / enemy colour mode (C): a foot disc in the relation colour under every nation's unit,
  // so the toggle shows on units too (their sprites carry only a little team colour).
  if (inp.relationColors && e.ownerId !== NEUTRAL_OWNER_ID) {
    ctx.save();
    ctx.globalAlpha = 0.35;
    ctx.fillStyle = RELATION_COLORS[rel];
    ctx.beginPath();
    ctx.ellipse(gx, gy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  if (rel === 'self') return;
  ctx.save();
  ctx.lineWidth = Math.max(1, 1.5 * z);
  if (rel === 'enemy') {
    // Back half only: drawEnemyFrontArc strokes the front half over the sprite (polish loop 59: the
    // hull of a tank covered nearly the whole ring).
    ctx.beginPath();
    ctx.ellipse(gx, gy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(239,68,68,0.22)';
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(gx, gy, rx, ry, 0, Math.PI, Math.PI * 2);
    ctx.strokeStyle = ENEMY_RING_COLOR;
    ctx.lineWidth = Math.max(1.5, 2 * z);
    ctx.globalAlpha = 0.9;
    ctx.stroke();
  } else if (rel === 'ally') {
    ctx.strokeStyle = ALLY_RING_COLOR;
    ctx.globalAlpha = 0.75;
    ctx.beginPath();
    ctx.ellipse(gx, gy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    const frac = leavingFraction(leavingTicksLeft(inp.sim, inp.localNationId, e.ownerId) ?? 0);
    ctx.strokeStyle = 'rgba(0,0,0,0.55)';
    ctx.beginPath();
    ctx.ellipse(gx, gy, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = LEAVING_RING_COLOR;
    ctx.lineWidth = Math.max(1.5, 2 * z);
    ctx.beginPath();
    ctx.ellipse(gx, gy, rx, ry, 0, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function allyRingRx(unitW: number, z: number): number {
  return Math.max(13 * z, unitW * 0.6);
}

/** Front half of an enemy unit's ring, stroked after the sprite so it always shows in front of the hull. */
function drawEnemyFrontArc(inp: RenderInput, gx: number, gy: number, unitW: number): void {
  const { ctx } = inp;
  const z = inp.cam.zoom;
  const rx = allyRingRx(unitW, z);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(gx, gy, rx, rx / 2, 0, 0, Math.PI);
  ctx.strokeStyle = ENEMY_RING_COLOR;
  ctx.lineWidth = Math.max(1.5, 2 * z);
  ctx.globalAlpha = 0.9;
  ctx.stroke();
  ctx.restore();
}

/**
 * The enemy glyph shared by units and structures: a red downward chevron with a dark outline,
 * centred on (x, y); `s` is the scale (at least 0.8, so it stays about 7 px wide at any zoom).
 */
export function drawEnemyChevron(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  const r = 3.5 * s;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x - r * 1.2, y - r);
  ctx.lineTo(x + r * 1.2, y - r);
  ctx.lineTo(x, y + r * 1.1);
  ctx.closePath();
  ctx.fillStyle = ENEMY_RING_COLOR;
  ctx.fill();
  ctx.lineWidth = 1 * s;
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.stroke();
  ctx.restore();
}

/**
 * Relation pip on another nation's structure (left of its bar row, over the roof; structurePip): a light-blue dot for
 * an ally, an orange countdown ring for a leaving ally (same timing as the unit ring); a red
 * downward chevron for an enemy (polish loop 58), a shape as well as a colour.
 */
function drawAllyPip(inp: RenderInput, e: Readonly<Entity>, x: number, y: number): void {
  const rel = structurePip(inp.sim, inp.localNationId, e.ownerId);
  if (!rel) return;
  const { ctx } = inp;
  const s = Math.max(0.8, inp.cam.zoom);
  if (rel === 'enemy') {
    drawEnemyChevron(ctx, x, y, s);
    return;
  }
  const r = 3.5 * s;
  ctx.save();
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = rel === 'ally' ? ALLY_RING_COLOR : 'rgba(124,45,18,0.9)';
  ctx.fill();
  ctx.lineWidth = 1 * s;
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.stroke();
  if (rel === 'leaving') {
    const frac = leavingFraction(leavingTicksLeft(inp.sim, inp.localNationId, e.ownerId) ?? 0);
    ctx.lineWidth = 2 * s;
    ctx.strokeStyle = LEAVING_RING_COLOR;
    ctx.beginPath();
    ctx.arc(x, y, r + 2.5 * s, -Math.PI / 2, -Math.PI / 2 + frac * Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Padlock badge at the top-left corner of a selected own unit another seat commands (selected for
 * info only; role gating, backlog M3.2).
 */
function drawLock(ctx: CanvasRenderingContext2D, x: number, y: number, z: number): void {
  const s = Math.max(0.8, z);
  const w = 7 * s;
  const h = 5 * s;
  const bx = x - w;
  const by = y - h;
  ctx.save();
  ctx.lineWidth = 1.4 * s;
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.fillStyle = '#fbbf24';
  // Shackle
  ctx.beginPath();
  ctx.arc(bx + w / 2, by, w * 0.3, Math.PI, 0);
  ctx.stroke();
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 1 * s;
  ctx.stroke();
  // Body
  ctx.fillRect(bx, by, w, h);
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.lineWidth = 1 * s;
  ctx.strokeRect(bx, by, w, h);
  ctx.fillStyle = 'rgba(0,0,0,0.8)';
  ctx.fillRect(bx + w / 2 - 0.6 * s, by + h * 0.3, 1.2 * s, h * 0.4);
  ctx.restore();
}

/** Veterancy badge: one silver chevron for Veteran, two gold ones for Elite (stacked, pointing up). */
function drawChevrons(ctx: CanvasRenderingContext2D, x: number, y: number, rank: number, z: number): void {
  const s = Math.max(0.7, z);
  const w = 6 * s;
  const h = 3 * s;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (let i = 0; i < rank; i++) {
    const cy = y + i * (h + 1.5 * s);
    ctx.beginPath();
    ctx.moveTo(x, cy + h);
    ctx.lineTo(x + w / 2, cy);
    ctx.lineTo(x + w, cy + h);
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.lineWidth = 3.2 * s;
    ctx.stroke();
    ctx.strokeStyle = rank >= 2 ? '#facc15' : '#e2e8f0';
    ctx.lineWidth = 1.6 * s;
    ctx.stroke();
  }
  ctx.restore();
}

/** Centre-anchored effect sprite at screen (x, y), scaled by s (sprite px -> CSS px). */
function drawFx(ctx: CanvasRenderingContext2D, spr: Sprite, x: number, y: number, s: number): void {
  const m = spr.meta;
  ctx.drawImage(spr.canvas, x - m.ax * s, y - m.ay * s, m.w * s, m.h * s);
}

/**
 * Which parts of a shot are drawn, from whether the shooter (`vs`) and target (`vt`) are visible:
 * the tracer only when both are (a hidden end must not be pointed at), the muzzle flash with a
 * visible shooter, the impact with a visible target.
 */
export function shotParts(vs: boolean, vt: boolean): { tracer: boolean; muzzle: boolean; impact: boolean } {
  return { tracer: vs && vt, muzzle: vs, impact: vt };
}

/** Visible-tile test for a point whose entity is gone (an fx outliving its shooter or target). */
function pointVisible(inp: RenderInput, subX: number, subY: number): boolean {
  const st = inp.sim.state;
  const tx = Math.floor(subX / SUBTILES_PER_TILE);
  const ty = Math.floor(subY / SUBTILES_PER_TILE);
  return tx >= 0 && ty >= 0 && tx < st.width && ty < st.height && inp.vis[ty * st.width + tx] === Visibility.Visible;
}

/** Screen point of a shot end: subtile position, lifted `up` world px (air / turret / building top). */
function shotPoint(cam: Camera, subX: number, subY: number, up: number): Point {
  const p = gridToScreen(cam, subX / SUBTILES_PER_TILE, subY / SUBTILES_PER_TILE);
  p.y -= up * cam.zoom;
  return p;
}

function drawBlast(ctx: CanvasRenderingContext2D, blast: Sprite | null, x: number, y: number, t: number, scale: number, z: number): void {
  const s = (0.45 + 0.7 * t) * scale * z;
  ctx.globalAlpha = 1 - t * t;
  if (blast) drawFx(ctx, blast, x, y, s);
  else {
    ctx.fillStyle = 'rgba(255,140,50,0.85)';
    ctx.beginPath();
    ctx.arc(x, y, 9 * s, 0, Math.PI * 2);
    ctx.fill();
  }
}

/**
 * Weapon fire by warhead (polish loop 44): small arms a short tracer and a spark, rockets a projectile
 * with a smoke trail then a medium blast, cannons a muzzle flash and a medium blast, HE shells an arcing
 * shell then a large blast and a ground ring of the splash radius. Wall-clock lifetimes, so fast game
 * speeds no longer flicker. Reduced motion: no travel, the impact only. Visibility per shotParts.
 */
/** A drone that hit or was shot bursts; one without a signal goes down in a wisp of smoke. */
function drawDroneEnds(inp: RenderInput): void {
  const { ctx, cam } = inp;
  const blast = getSprite('fx/explosion');
  for (const d of inp.droneFx ?? []) {
    const t = (inp.nowMs - d.bornMs) / DRONE_FX_MS;
    if (t < 0 || t >= 1) continue;
    const burst = d.why === 'hit' || d.why === 'stopped' || d.why === 'shot' || d.why === 'slipped';
    const p = shotPoint(cam, d.x, d.y, burst ? d.up : d.up * (1 - t));
    ctx.save();
    if (burst) drawBlast(ctx, blast, p.x, p.y, t, d.why === 'hit' ? 0.8 : 0.45, cam.zoom);
    else {
      ctx.globalAlpha = 0.7 * (1 - t);
      ctx.fillStyle = '#475569';
      ctx.beginPath();
      ctx.arc(p.x, p.y, (3 + 5 * t) * cam.zoom, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawShots(inp: RenderInput): void {
  const list = inp.shotFx;
  if (!list?.length) return;
  const { ctx, cam, sim } = inp;
  const z = cam.zoom;
  const reduced = !!inp.reducedMotion;
  const muzzle = getSprite('fx/muzzle');
  const blast = getSprite('fx/explosion');
  ctx.save();
  ctx.lineCap = 'round';
  for (const f of list) {
    const style = SHOT_STYLE[f.warhead];
    const age = inp.nowMs - f.bornMs;
    if (age < 0 || age >= shotFxLifetime(f, reduced)) continue;
    const shooter = sim.getEntity(f.shooterId);
    const target = sim.getEntity(f.targetId);
    const vs = shooter && shooter.hp > 0 ? entityVisible(inp, shooter) : pointVisible(inp, f.fromX, f.fromY);
    const vt = target && target.hp > 0 ? entityVisible(inp, target) : pointVisible(inp, f.toX, f.toY);
    const parts = shotParts(vs, vt);
    if (!parts.muzzle && !parts.impact) continue;
    const a = shotPoint(cam, f.fromX, f.fromY, f.fromUp);
    const b = shotPoint(cam, f.toX, f.toY, f.toUp);
    // Splash ring half-width on screen: one grid step (+r, -r) is purely horizontal in the iso view.
    const ringR = f.splashTiles > 0 ? Math.abs(shotPoint(cam, f.toX + f.splashTiles * SUBTILES_PER_TILE, f.toY - f.splashTiles * SUBTILES_PER_TILE, 0).x - b.x) : 0;
    if (frameView && !screenBoxInView(frameView, Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y), 40 * z + ringR)) continue;
    const travel = reduced ? 0 : style.travelMs;
    // Muzzle flash (every warhead) for the first 90 ms at a visible shooter.
    if (parts.muzzle && !reduced && age < 90) {
      ctx.globalAlpha = 1 - age / 90;
      if (muzzle) drawFx(ctx, muzzle, a.x, a.y - 2 * z, style.muzzleScale * z);
      else {
        ctx.fillStyle = 'rgba(255,200,80,0.9)';
        ctx.beginPath();
        ctx.arc(a.x, a.y, 3 * z, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // In flight: a tracer (instant) or a projectile (rocket / shell). Needs both ends visible.
    if (parts.tracer && !reduced) {
      if (travel === 0) {
        if (age < style.tracerMs) {
          ctx.globalAlpha = 1 - age / style.tracerMs;
          ctx.strokeStyle = style.tracerColor;
          ctx.lineWidth = style.tracerWidth * z;
          ctx.beginPath();
          // A short streak towards the target, not a laser across the map.
          const k0 = Math.min(1, age / style.tracerMs);
          const k1 = Math.min(1, k0 + style.tracerLen);
          ctx.moveTo(a.x + (b.x - a.x) * k0, a.y + (b.y - a.y) * k0);
          ctx.lineTo(a.x + (b.x - a.x) * k1, a.y + (b.y - a.y) * k1);
          ctx.stroke();
        }
      } else if (age < travel) {
        const k = age / travel;
        const arc = style.arc * Math.hypot(b.x - a.x, b.y - a.y);
        const at = (u: number) => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u - arc * 4 * u * (1 - u) });
        const p = at(k);
        if (style.trail) {
          ctx.strokeStyle = 'rgba(203,213,225,0.55)';
          ctx.lineWidth = 2.2 * z;
          ctx.globalAlpha = 0.8;
          ctx.beginPath();
          const tail = at(Math.max(0, k - 0.35));
          ctx.moveTo(tail.x, tail.y);
          for (let u = Math.max(0, k - 0.35); u <= k; u += 0.07) {
            const q = at(u);
            ctx.lineTo(q.x, q.y);
          }
          ctx.lineTo(p.x, p.y);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = style.projectileColor;
        ctx.beginPath();
        ctx.arc(p.x, p.y, style.projectileR * Math.max(0.8, z), 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Impact at a visible target, once the projectile lands.
    if (!parts.impact || age < travel) continue;
    const t = (age - travel) / style.impactMs;
    if (t >= 1) continue;
    if (style.blastScale > 0) drawBlast(ctx, blast, b.x, b.y, t, style.blastScale, z);
    else {
      // Small arms: a tiny spark, no explosion sprite.
      ctx.globalAlpha = 1 - t;
      ctx.fillStyle = 'rgba(255,236,170,0.95)';
      ctx.beginPath();
      ctx.arc(b.x, b.y, (1.5 + 1.5 * t) * Math.max(0.8, z), 0, Math.PI * 2);
      ctx.fill();
    }
    if (ringR > 0) {
      // Splash radius on the ground (an iso ellipse, 2:1).
      const g = shotPoint(cam, f.toX, f.toY, 0);
      ctx.globalAlpha = 0.7 * (1 - t);
      ctx.strokeStyle = 'rgba(251,146,60,0.9)';
      ctx.lineWidth = Math.max(1, 1.5 * z);
      ctx.beginPath();
      ctx.ellipse(g.x, g.y, ringR * (0.6 + 0.4 * t), (ringR / 2) * (0.6 + 0.4 * t), 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** '+$N' over a refinery when a harvester pays out (polish loop 44): gold, rises ~24 px and fades. */
function drawIncomeFx(inp: RenderInput): void {
  const list = inp.incomeFx;
  if (!list?.length) return;
  const { ctx, cam } = inp;
  const z = cam.zoom;
  ctx.save();
  setFont(ctx, 'figure', Math.max(17, Math.round(19 * z)));
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  for (const f of list) {
    const age = inp.nowMs - f.bornMs;
    if (age < 0 || age >= INCOME_FX_MS) continue;
    const t = age / INCOME_FX_MS;
    const p = gridToScreen(cam, f.x / SUBTILES_PER_TILE, f.y / SUBTILES_PER_TILE);
    const y = p.y - 26 * z - (inp.reducedMotion ? 0 : 24 * t);
    if (frameView && !screenBoxInView(frameView, p.x - 40, y - 20, p.x + 40, y, 4)) continue;
    ctx.globalAlpha = t < 0.15 ? t / 0.15 : 1 - (t - 0.15) / 0.85;
    const text = `+$${f.amount}`;
    ctx.fillStyle = 'rgba(0,0,0,0.8)';
    ctx.fillText(text, p.x + 1, y + 1);
    ctx.fillStyle = '#facc15';
    ctx.fillText(text, p.x, y);
  }
  ctx.restore();
}

/** Scorch marks under destroyed structures (ground layer, before entities). */
function drawScorch(inp: RenderInput): void {
  const list = inp.deathFx;
  if (!list?.length) return;
  const { ctx, cam } = inp;
  ctx.save();
  for (const f of list) {
    if (f.size !== 'large') continue;
    const age = inp.nowMs - f.bornMs;
    if (age < 0 || age >= SCORCH_MS) continue;
    const x0 = f.x / SUBTILES_PER_TILE - f.tileW / 2;
    const y0 = f.y / SUBTILES_PER_TILE - f.tileH / 2;
    const left = gridToScreen(cam, x0, y0 + f.tileH);
    const right = gridToScreen(cam, x0 + f.tileW, y0);
    const c = gridToScreen(cam, f.x / SUBTILES_PER_TILE, f.y / SUBTILES_PER_TILE);
    const rx = Math.max(4, ((right.x - left.x) / 2) * 0.7);
    if (frameView && !screenBoxInView(frameView, c.x - rx, c.y - rx, c.x + rx, c.y + rx, 0)) continue;
    const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, rx);
    g.addColorStop(0, 'rgba(12,10,8,0.85)');
    g.addColorStop(0.6, 'rgba(24,18,14,0.5)');
    g.addColorStop(1, 'rgba(24,18,14,0)');
    ctx.globalAlpha = 0.75 * (1 - age / SCORCH_MS);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, rx, rx * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** Blasts of destroyed units (one) and structures (three, staggered across the footprint). */
const LARGE_BLASTS: ReadonlyArray<readonly [number, number]> = [
  [-0.25, -0.2],
  [0.2, 0.1],
  [0, 0.3],
];
function drawDeathFx(inp: RenderInput): void {
  const list = inp.deathFx;
  if (!list?.length) return;
  const { ctx, cam } = inp;
  const blast = getSprite('fx/explosion');
  ctx.save();
  const one = (gx: number, gy: number, up: number, age: number, scale: number) => {
    if (age < 0 || age >= DEATH_BLAST_MS) return;
    const t = age / DEATH_BLAST_MS;
    const p = gridToScreen(cam, gx, gy);
    p.y -= flatUp(up) * cam.zoom;
    const s = (0.5 + 0.9 * t) * scale * cam.zoom;
    if (frameView && !screenBoxInView(frameView, p.x, p.y, p.x, p.y, 40 * s)) return;
    ctx.globalAlpha = 1 - t * t;
    if (blast) drawFx(ctx, blast, p.x, p.y - 4 * cam.zoom, s);
    else {
      ctx.fillStyle = 'rgba(255,140,50,0.85)';
      ctx.beginPath();
      ctx.arc(p.x, p.y - 4 * cam.zoom, 9 * s, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  for (const f of list) {
    const age = inp.nowMs - f.bornMs;
    const gx = f.x / SUBTILES_PER_TILE;
    const gy = f.y / SUBTILES_PER_TILE;
    if (f.size === 'small') one(gx, gy, f.up, age, 0.8);
    else
      LARGE_BLASTS.forEach(([ox, oy], k) => one(gx + ox * f.tileW, gy + oy * f.tileH, 0, age - k * LARGE_BLAST_STAGGER_MS, 1.3));
  }
  ctx.restore();
}

/** Construction complete: two teal outlines grow out of the footprint and fade. */
function drawCompleteFx(inp: RenderInput): void {
  const list = inp.completeFx;
  if (!list?.length) return;
  const { ctx, cam } = inp;
  ctx.save();
  ctx.strokeStyle = '#2dd4bf';
  for (const f of list) {
    const age = inp.nowMs - f.bornMs;
    if (age < 0 || age >= COMPLETE_FX_MS) continue;
    const cx = f.x / SUBTILES_PER_TILE;
    const cy = f.y / SUBTILES_PER_TILE;
    for (const delay of [0, 250]) {
      const t = (age - delay) / (COMPLETE_FX_MS - 250);
      if (t < 0 || t >= 1) continue;
      const grow = 1 + 0.6 * t;
      const hw = (f.tileW / 2) * grow;
      const hh = (f.tileH / 2) * grow;
      const pts = [gridToScreen(cam, cx - hw, cy - hh), gridToScreen(cam, cx + hw, cy - hh), gridToScreen(cam, cx + hw, cy + hh), gridToScreen(cam, cx - hw, cy + hh)];
      if (frameView) {
        const xs = pts.map((p) => p.x);
        const ys = pts.map((p) => p.y);
        if (!screenBoxInView(frameView, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), 4)) continue;
      }
      ctx.globalAlpha = 0.9 * (1 - t);
      ctx.lineWidth = Math.max(1, 2.5 * cam.zoom * (1 - t * 0.5));
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Promotion (polish loop 36): three gold chevrons rise over the unit and fade. */
function drawPromoteFx(inp: RenderInput): void {
  const list = inp.promoteFx;
  if (!list?.size) return;
  const { ctx, cam, sim } = inp;
  const z = cam.zoom;
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const [id, at] of list) {
    const age = inp.nowMs - at;
    if (age < 0 || age >= PROMOTE_FX_MS) continue;
    const e = sim.getEntity(id);
    if (!e || e.hp <= 0 || e.transportId !== null || !entityVisible(inp, e)) continue;
    const t = age / PROMOTE_FX_MS;
    const lp = lerpPosition(e, inp.alpha);
    const { ground: p, body } = unitOnScreen(cam, e, lp.x / SUBTILES_PER_TILE, lp.y / SUBTILES_PER_TILE);
    if (e.layer === 'air') [p.x, p.y] = [body.x, body.y];
    const s = Math.max(0.8, z);
    const w = 10 * s;
    const h = 5 * s;
    const baseY = p.y - (18 + 22 * t) * z;
    if (frameView && !screenBoxInView(frameView, p.x - w, baseY - 3 * h, p.x + w, baseY + h, 4)) continue;
    ctx.globalAlpha = t < 0.2 ? t / 0.2 : 1 - (t - 0.2) / 0.8;
    for (let i = 0; i < 3; i++) {
      const cy = baseY - i * (h + 2 * s);
      ctx.beginPath();
      ctx.moveTo(p.x - w / 2, cy + h);
      ctx.lineTo(p.x, cy);
      ctx.lineTo(p.x + w / 2, cy + h);
      ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      ctx.lineWidth = 3.6 * s;
      ctx.stroke();
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2 * s;
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** A short white flash on visible entities that just lost hp. */
function drawHitFlash(inp: RenderInput): void {
  const flashes = inp.hitFlash;
  if (!flashes?.size) return;
  const { ctx, cam, sim } = inp;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const [id, at] of flashes) {
    const age = inp.nowMs - at;
    if (age < 0 || age >= HIT_FLASH_MS) continue;
    const e = sim.getEntity(id);
    if (!e || e.hp <= 0 || !entityVisible(inp, e)) continue;
    let p: Point;
    let r: number;
    if (e.kind === 'structure') {
      p = gridToScreen(cam, e.x / SUBTILES_PER_TILE + e.tileW / 2, e.y / SUBTILES_PER_TILE + e.tileH / 2);
      p.y -= 12 * cam.zoom;
      r = 14 * Math.max(e.tileW, e.tileH) * cam.zoom;
    } else {
      const lp = lerpPosition(e, inp.alpha);
      p = gridToScreen(cam, lp.x / SUBTILES_PER_TILE, lp.y / SUBTILES_PER_TILE);
      p.y -= (liftOf(e) + 6) * cam.zoom;
      r = 12 * cam.zoom;
    }
    if (frameView && !screenBoxInView(frameView, p.x, p.y, p.x, p.y, r)) continue;
    const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.7)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.globalAlpha = 1 - age / HIT_FLASH_MS;
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

const ORDER_DASH = [4, 4] as const;

function drawOrderLines(inp: RenderInput): void {
  const { ctx, cam, sim } = inp;
  ctx.save();
  ctx.lineWidth = 1;
  for (const id of inp.selection) {
    const e = sim.getEntity(id);
    if (!e || e.kind !== 'unit' || e.ownerId !== inp.localNationId) continue;
    const p = lerpPosition(e, inp.alpha);
    const from = () => unitOnScreen(cam, e, p.x / SUBTILES_PER_TILE, p.y / SUBTILES_PER_TILE).ground;
    if (e.order === 'attack' && e.targetId !== null && !e.autoTarget) {
      const t = sim.getEntity(e.targetId);
      if (!t || !isEntityVisibleTo(sim, inp.vis, inp.localNationId, t)) continue;
      const to =
        t.kind === 'structure'
          ? gridToScreen(cam, t.x / SUBTILES_PER_TILE + t.tileW / 2, t.y / SUBTILES_PER_TILE + t.tileH / 2)
          : unitOnScreen(cam, t, t.x / SUBTILES_PER_TILE, t.y / SUBTILES_PER_TILE).ground;
      ctx.strokeStyle = 'rgba(248,113,113,0.7)';
      strokeDashed(ctx, cam, [[from(), to]], ORDER_DASH);
      continue;
    }
    if (e.order !== 'move' || !e.moveTarget) continue;
    // Attack-move legs are amber (units fight on the way); plain moves stay green.
    ctx.strokeStyle = e.attackMove ? 'rgba(251,146,60,0.8)' : 'rgba(134,239,172,0.55)';
    const stops = [from(), ...[e.moveTarget, ...e.waypoints].map((w) => gridToScreen(cam, w.x + 0.5, w.y + 0.5))];
    strokeDashed(ctx, cam, stops.slice(1).map((to, i) => [stops[i], to] as const), ORDER_DASH);
  }
  ctx.restore();
}

const GHOST_OK_FILL = 'rgba(74,222,128,0.38)';
const GHOST_BAD_FILL = 'rgba(248,113,113,0.5)';
const GHOST_OK_STROKE = 'rgba(74,222,128,0.95)';
const GHOST_BAD_STROKE = 'rgba(248,113,113,0.95)';

type GridLine = readonly [x0: number, y0: number, x1: number, y1: number];

/** Path drawing in grid coordinates; `unit` = one tile in the units line widths and dashes take. */
interface GroundPen {
  rect(x: number, y: number, w: number, h: number): void;
  /** Strokes lines [x0, y0, x1, y1] with dashes and gaps this long (tiles). */
  dashed(lines: readonly GridLine[], dash: number, gap: number): void;
  unit: number;
}

function groundPen(ctx: CanvasRenderingContext2D, cam: Camera, dpr: number): GroundPen {
  if (!cam.projection) {
    ctx.setTransform(...gridTransform(cam, dpr));
    return {
      rect: (x, y, w, h) => ctx.rect(x, y, w, h),
      dashed: (lines, dash, gap) => {
        ctx.setLineDash([dash, gap]);
        ctx.beginPath();
        for (const [x0, y0, x1, y1] of lines) {
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      },
      unit: 1,
    };
  }
  const to = (x: number, y: number) => gridToScreen(cam, x, y);
  const unit = PX_PER_TILE * cam.zoom;
  return {
    rect: (x, y, w, h) => {
      const pts = [to(x, y), to(x + w, y), to(x + w, y + h), to(x, y + h)];
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < 4; i++) ctx.lineTo(pts[i].x, pts[i].y);
      ctx.closePath();
    },
    dashed: (lines, dash, gap) => strokeDashed(ctx, cam, lines.map(([x0, y0, x1, y1]) => [to(x0, y0), to(x1, y1)] as const), [dash * unit, gap * unit]),
    unit,
  };
}

/** Placement ghost: build-zone overlay, per-tile green/red footprint, outline and reason. */
function drawPlacement(inp: RenderInput, g: PlacementGhost, r: ViewArea): void {
  const { ctx, cam, sim, vis } = inp;
  const W = sim.state.width;
  const H = sim.state.height;
  ctx.save();
  const pen = groundPen(ctx, cam, inp.dpr);

  // Build zone (proximity to the Construction Yard / own structures) on explored ground.
  const inZone = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && g.zone[y * W + x] === 1;
  ctx.beginPath();
  for (let y = r.y0; y <= r.y1; y++) {
    for (let x = r.rowX0[y]; x <= r.rowX1[y]; x++) {
      if (inZone(x, y) && vis[y * W + x] !== Visibility.Unexplored) pen.rect(x, y, 1, 1);
    }
  }
  // Playtest 9: the faint zone (0.07 fill, 0.45 dashed edge) was hard to see; refusals piled up.
  ctx.fillStyle = 'rgba(74,222,128,0.13)';
  ctx.fill();
  const border: GridLine[] = [];
  for (let y = r.y0; y <= r.y1; y++) {
    for (let x = r.rowX0[y]; x <= r.rowX1[y]; x++) {
      if (!inZone(x, y)) continue;
      if (!inZone(x, y - 1)) border.push([x, y, x + 1, y]);
      if (!inZone(x, y + 1)) border.push([x, y + 1, x + 1, y + 1]);
      if (!inZone(x - 1, y)) border.push([x, y, x, y + 1]);
      if (!inZone(x + 1, y)) border.push([x + 1, y, x + 1, y + 1]);
    }
  }
  ctx.strokeStyle = 'rgba(74,222,128,0.8)';
  ctx.lineWidth = 0.06 * pen.unit;
  pen.dashed(border, 0.18, 0.12);

  // Footprint: each tile green (free) or red (blocked terrain / structure / visible enemy unit).
  for (const [want, fill] of [[1, GHOST_OK_FILL], [0, GHOST_BAD_FILL]] as const) {
    ctx.beginPath();
    let any = false;
    for (let dy = 0; dy < g.h; dy++) {
      for (let dx = 0; dx < g.w; dx++) {
        if (g.tiles[dy * g.w + dx] !== want) continue;
        pen.rect(g.x + dx, g.y + dy, 1, 1);
        any = true;
      }
    }
    if (any) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
  }
  ctx.beginPath();
  pen.rect(g.x, g.y, g.w, g.h);
  ctx.strokeStyle = g.ok ? GHOST_OK_STROKE : GHOST_BAD_STROKE;
  ctx.lineWidth = 0.07 * pen.unit;
  ctx.stroke();
  // Refinery: the suggested ore-ward spot (dashed), and the trip to the nearest ore tile, drawn
  // even under shroud (ore positions are public map data).
  if (g.suggest && (g.suggest.x !== g.x || g.suggest.y !== g.y)) {
    const { x, y } = g.suggest;
    ctx.strokeStyle = 'rgba(74,222,128,0.85)';
    ctx.lineWidth = 0.06 * pen.unit;
    pen.dashed([[x, y, x + g.w, y], [x + g.w, y, x + g.w, y + g.h], [x + g.w, y + g.h, x, y + g.h], [x, y + g.h, x, y]], 0.25, 0.15);
  }
  const trip = g.ore === undefined ? null : oreTripLabel(g.ore ? g.ore.steps : null);
  if (g.ore && trip) {
    ctx.strokeStyle = trip.color;
    ctx.lineWidth = 0.07 * pen.unit;
    pen.dashed([[g.x + g.w / 2, g.y + g.h / 2, g.ore.ore.x + 0.5, g.ore.ore.y + 0.5]], 0.3, 0.2);
    ctx.beginPath();
    pen.rect(g.ore.ore.x, g.ore.ore.y, 1, 1);
    ctx.fillStyle = 'rgba(250,204,21,0.35)';
    ctx.fill();
    ctx.strokeStyle = trip.color;
    ctx.lineWidth = 0.08 * pen.unit;
    ctx.stroke();
  }
  ctx.restore();

  if (trip && (g.ok || !g.reason)) {
    const p = gridToScreen(cam, g.x + g.w, g.y + g.h);
    ctx.save();
    setFont(ctx, 'label', Math.max(17, Math.round(17 * cam.zoom)));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    const half = ctx.measureText(trip.text).width / 2 + 4;
    const x = half * 2 >= cam.viewW ? cam.viewW / 2 : Math.min(cam.viewW - half, Math.max(half, p.x));
    const y = Math.min(cam.viewH - 24, Math.max(4, p.y + 6));
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillText(trip.text, x + 1, y + 1);
    ctx.fillStyle = trip.color;
    ctx.fillText(trip.text, x, y);
    ctx.restore();
  }

  if (!g.ok && g.reason) {
    const p = gridToScreen(cam, g.x + g.w, g.y + g.h);
    ctx.save();
    setFont(ctx, 'label', Math.max(17, Math.round(17 * cam.zoom)));
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    // Keep the whole reason on screen (a ghost near the edge of a phone screen would cut it off).
    const half = ctx.measureText(g.reason).width / 2 + 4;
    const x = half * 2 >= cam.viewW ? cam.viewW / 2 : Math.min(cam.viewW - half, Math.max(half, p.x));
    const y = Math.min(cam.viewH - 24, Math.max(4, p.y + 6));
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillText(g.reason, x + 1, y + 1);
    ctx.fillStyle = '#fca5a5';
    ctx.fillText(g.reason, x, y);
    ctx.restore();
  }
}

/** Rally line / flag colours: the producer's rally, and Mining Command's own one. */
export const RALLY_FLAG_COLOR = { main: '#facc15', mining: '#38bdf8' } as const;

export interface RallyFlag {
  kind: keyof typeof RALLY_FLAG_COLOR;
  tile: TilePos;
}

/** The flags a production structure shows: its rally, and Mining Command's when it is another tile. */
export function rallyFlags(e: Pick<Entity, 'rallyPoint' | 'miningRally'>): RallyFlag[] {
  const { rallyPoint: main, miningRally: mining } = e;
  const out: RallyFlag[] = [];
  if (main) out.push({ kind: 'main', tile: main });
  if (mining && !(main && main.x === mining.x && main.y === mining.y)) out.push({ kind: 'mining', tile: mining });
  return out;
}

/** Rally line + flag for each rally point of the selected own production structures; the mining one is labelled. */
export function drawRallyPoints(inp: RenderInput): void {
  const { ctx, cam, sim } = inp;
  const z = cam.zoom;
  for (const id of inp.selection) {
    const e = sim.getEntity(id);
    if (!e || e.kind !== 'structure' || e.ownerId !== inp.localNationId) continue;
    const from = gridToScreen(cam, e.x / SUBTILES_PER_TILE + e.tileW / 2, e.y / SUBTILES_PER_TILE + e.tileH / 2);
    for (const { kind, tile } of rallyFlags(e)) {
      const color = RALLY_FLAG_COLOR[kind];
      const to = gridToScreen(cam, tile.x + 0.5, tile.y + 0.5);
      if (frameView && !screenBoxInView(frameView, from.x, from.y, to.x, to.y, 20 * z)) continue;
      ctx.save();
      ctx.globalAlpha = 0.75;
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1, 1.5 * z);
      strokeDashed(ctx, cam, [[from, to]], [6 * z, 4 * z]);
      ctx.globalAlpha = 1;
      // Flag: pole + pennant in the owner's color, outlined in the rally's.
      const poleTop = to.y - 16 * z;
      ctx.strokeStyle = '#1f2937';
      ctx.lineWidth = Math.max(1, 2 * z);
      ctx.beginPath();
      ctx.moveTo(to.x, to.y);
      ctx.lineTo(to.x, poleTop);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(to.x, poleTop);
      ctx.lineTo(to.x + 10 * z, poleTop + 3.5 * z);
      ctx.lineTo(to.x, poleTop + 7 * z);
      ctx.closePath();
      ctx.fillStyle = inp.colorOf(e.ownerId);
      ctx.fill();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(to.x, to.y, 5 * z, 2.5 * z, 0, 0, Math.PI * 2);
      ctx.globalAlpha = 0.9;
      ctx.stroke();
      if (kind === 'mining') {
        ctx.globalAlpha = 1;
        setFont(ctx, 'label', Math.max(16, Math.round(17 * z)));
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillStyle = 'rgba(0,0,0,0.75)';
        ctx.fillText('Mining', to.x + 1, to.y + 4 * z + 1);
        ctx.fillStyle = color;
        ctx.fillText('Mining', to.x, to.y + 4 * z);
      }
      ctx.restore();
    }
  }
}

/** Simple controls: the faint tile a click would send the selected units to. */
function drawMoveHover(inp: RenderInput): void {
  const { ctx, cam } = inp;
  const mv = inp.orderHover?.kind === 'move' ? inp.orderHover.tile : null;
  if (mv) {
    const c = gridToScreen(cam, mv.x + 0.5, mv.y + 0.5);
    const z = cam.zoom;
    ctx.save();
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = ORDER_HOVER_COLOR.move;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const h = 14 * z * stretchY(cam);
    ctx.moveTo(c.x, c.y - h);
    ctx.lineTo(c.x + 28 * z, c.y);
    ctx.lineTo(c.x, c.y + h);
    ctx.lineTo(c.x - 28 * z, c.y);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }
}

function drawMarkers(inp: RenderInput): void {
  const { ctx, cam } = inp;
  drawMoveHover(inp);
  for (const m of inp.markers) {
    const age = (inp.nowMs - m.bornMs) / MARKER_LIFETIME_MS;
    if (age >= 1) continue;
    const c = gridToScreen(cam, m.tx + 0.5, m.ty + 0.5);
    const s = (1 - age) * cam.zoom;
    if (frameView && !screenBoxInView(frameView, c.x, c.y, c.x, c.y, 30 * s)) continue;
    ctx.save();
    ctx.globalAlpha = 1 - age;
    ctx.strokeStyle = m.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(c.x, c.y - 14 * s);
    ctx.lineTo(c.x + 28 * s, c.y);
    ctx.lineTo(c.x, c.y + 14 * s);
    ctx.lineTo(c.x - 28 * s, c.y);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }
}

const byDepth = (a: DrawItem, b: DrawItem): number => a.key - b.key || (a.e?.id ?? -1) - (b.e?.id ?? -1) || a.gx - b.gx;

// ---------------------------------------------------------------------------
// Decor: render-only trees / bushes / boulders scattered by tileHash (stable, never Math.random).
// ---------------------------------------------------------------------------

const DECOR_SPRITES: readonly string[] = [
  'decor/tree_conifer_1',
  'decor/tree_conifer_2',
  'decor/tree_broadleaf_1',
  'decor/tree_broadleaf_2',
  'decor/bush_1',
  'decor/bush_2',
  'decor/boulder_1',
  'decor/boulder_2',
];

/** Per map (keyed by its tile array): decor sprite index per tile, -1 = none. Terrain never changes. */
const decorMaps = new WeakMap<Uint8Array, Int8Array>();

function decorMap(st: SimState, desert: boolean): Int8Array {
  const tiles = st.tiles;
  const hit = decorMaps.get(tiles);
  if (hit) return hit;
  const W = st.width;
  const H = st.height;
  const out = new Int8Array(W * H).fill(-1);
  const t = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? -1 : st.tiles[y * W + x]);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (t(x, y) !== Terrain.Grass) continue;
      // Keep clear of anything that is not plain grass (ore fields, shores, rivers, fords).
      let border = false;
      let clear = true;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const n = t(x + dx, y + dy);
        if (n === Terrain.Rock) border = true;
        else if (n !== Terrain.Grass && n !== -1) clear = false;
      }
      const h = tileHash(x * 3 + 7919, y * 5 + 104729);
      const r = h % 1000;
      const pick = (h >>> 12) & 3;
      let idx = -1;
      if (border && r < 15) idx = 6 + (pick & 1); // boulders on rock/grass borders
      else if (!clear) continue;
      else if (r >= 15 && r < 40) idx = desert ? (r < 22 ? 4 + (pick & 1) : -1) : pick; // trees ~2.5%, a few bushes where none grow
      else if (r >= 40 && r < 80) idx = 4 + (pick & 1); // bushes ~4%
      out[y * W + x] = idx;
    }
  }
  decorMaps.set(tiles, out);
  return out;
}

function coveredByStructure(inp: RenderInput, x: number, y: number, visible: boolean): boolean {
  const st = inp.sim.state;
  if (visible) return st.structureGrid[y * st.width + x] !== 0;
  // Under fog only what the player remembers counts (live state would leak enemy buildings).
  for (const m of inp.memory.values()) {
    const mx = Math.floor(m.x / SUBTILES_PER_TILE);
    const my = Math.floor(m.y / SUBTILES_PER_TILE);
    if (x >= mx && y >= my && x < mx + m.tileW && y < my + m.tileH) return true;
  }
  return false;
}

function collectDecor(inp: RenderInput, r: ViewArea): void {
  if (!manifestReady()) return;
  const st = inp.sim.state;
  const map = decorMap(st, inp.sim.config.theatre !== undefined);
  const W = st.width;
  for (let y = r.y0; y <= r.y1; y++) {
    for (let x = r.rowX0[y]; x <= r.rowX1[y]; x++) {
      const i = y * W + x;
      const d = map[i];
      if (d < 0) continue;
      const v = inp.vis[i];
      if (v === Visibility.Unexplored) continue;
      if (!spriteMeta(DECOR_SPRITES[d])) continue;
      if (!gridBoxInView(r, x, y, 1, 1, DECOR_UP_PX)) continue;
      const visible = v === Visibility.Visible;
      if (coveredByStructure(inp, x, y, visible)) continue;
      const h = tileHash(x + 31, y + 977);
      const gx = x + 0.3 + ((h >>> 3) & 15) / 37;
      const gy = y + 0.3 + ((h >>> 9) & 15) / 37;
      drawList.push({ e: null, key: gx + gy, dim: !visible, decor: d, gx, gy });
    }
  }
}

function drawDecor(inp: RenderInput, item: DrawItem): void {
  const spr = getSprite(DECOR_SPRITES[item.decor], null, item.dim ? 'grey' : 'normal');
  if (!spr) return;
  const z = inp.cam.zoom;
  const p = gridToScreen(inp.cam, item.gx, item.gy);
  const m = spr.meta;
  inp.ctx.drawImage(spr.canvas, p.x - m.ax * z, p.y - m.ay * z, m.w * z, m.h * z);
}

const LANDING_COLOR = '#4ade80';
/** Tiles in one piece of the tint: short enough to lie on a slope. */
const TINT_RUN = 3;

/** Green ground where the Airlift can land, and the way to the nearest of it from an aim that cannot. */
function drawLandingGround(inp: RenderInput): void {
  const { landing, ctx, cam, powerGhost: aim } = inp;
  if (!landing) return;
  const { tiles, width, nearest } = landing;
  const shown = (p: { x: number; y: number }) => p.x > -80 && p.y > -80 && p.x < cam.viewW + 80 && p.y < cam.viewH + 80;
  ctx.save();
  ctx.fillStyle = 'rgba(74,222,128,0.26)';
  ctx.beginPath();
  for (let i = 0; i < tiles.length; ) {
    if (tiles[i] !== 1) {
      i++;
      continue;
    }
    const x = i % width;
    const y = Math.floor(i / width);
    let n = 1;
    while (n < TINT_RUN && x + n < width && tiles[i + n] === 1) n++;
    i += n;
    const a = gridToScreen(cam, x, y);
    if (!shown(a)) continue;
    const [b, c, d] = [gridToScreen(cam, x + n, y), gridToScreen(cam, x + n, y + 1), gridToScreen(cam, x, y + 1)];
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.lineTo(d.x, d.y);
    ctx.closePath();
  }
  ctx.fill();
  if (nearest && aim) {
    const from = gridToScreen(cam, aim.x + 0.5, aim.y + 0.5);
    const to = gridToScreen(cam, nearest.x + 0.5, nearest.y + 0.5);
    ctx.strokeStyle = LANDING_COLOR;
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 5]);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.restore();
    drawPowerCircle(inp, nearest.x, nearest.y, 1, LANDING_COLOR, false);
    return;
  }
  ctx.restore();
}

/** A word on a plate over a circle on the ground. */
function drawCircleLabel(inp: RenderInput, x: number, y: number, radiusTiles: number, label: string, color: string): void {
  const { ctx } = inp;
  const c = gridToScreen(inp.cam, x + 0.5, y + 0.5);
  const ry = radiusTiles * 16 * Math.SQRT2 * inp.cam.zoom * stretchY(inp.cam);
  ctx.save();
  setFont(ctx, 'label', 18);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  const w = ctx.measureText(label).width + 10;
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  ctx.fillRect(c.x - w / 2, c.y - ry - 25, w, 22);
  ctx.fillStyle = color;
  ctx.fillText(label, c.x, c.y - ry - 5);
  ctx.restore();
}

/** The aimed power's circle, amber with a warning over the player's own base, red with the reason where it cannot go. */
function drawPowerGhost(inp: RenderInput): void {
  drawLandingGround(inp);
  if (inp.powerGhost) {
    const pg = inp.powerGhost;
    const friendly = pg.valid && pg.friendly === true;
    drawPowerCircle(inp, pg.x, pg.y, pg.radiusTiles, friendly ? FRIENDLY_FIRE_COLOR : pg.valid ? powerColor(pg.kind) : '#f87171', !friendly);
    if (friendly) drawCircleLabel(inp, pg.x, pg.y, pg.radiusTiles, pg.friendlyLabel ?? 'YOUR BASE IN BLAST', FRIENDLY_FIRE_COLOR);
    else if (pg.why) drawCircleLabel(inp, pg.x, pg.y, pg.radiusTiles, pg.why, '#fca5a5');
  }
}

/** The selection box being dragged. */
function drawDragRect(inp: RenderInput): void {
  const { ctx } = inp;
  if (inp.dragRect) {
    const r = inp.dragRect;
    const x = Math.min(r.x0, r.x1);
    const y = Math.min(r.y0, r.y1);
    const w = Math.abs(r.x1 - r.x0);
    const h = Math.abs(r.y1 - r.y0);
    ctx.fillStyle = 'rgba(134,239,172,0.08)';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(134,239,172,0.9)';
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, w, h);
  }
}

/** Draw one frame. The context must be in CSS-pixel space (setTransform(dpr,0,0,dpr,0,0)). */
export function renderFrame(given: RenderInput): void {
  const inp = given.sim.config.theatre ? { ...given, vis: mappedVision(given.sim, given.vis) } : given;
  const { ctx, cam, sim } = inp;
  const put = (x: number, y: number, up = 0) => {
    const p = gridToScreen(cam, x, y);
    return { x: p.x, y: p.y - up * PX_PER_TILE * cam.zoom };
  };
  const st = sim.state;
  ctx.setTransform(inp.dpr, 0, 0, inp.dpr, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, cam.viewW, cam.viewH);

  const range = computeViewArea(cam, st.width, st.height, 1);
  frameView = range;
  artPending = !manifestReady();
  flushUnitPrewarm();
  drawTerrainAndFog(inp, range);
  drawTheatreGround(ctx, sim, inp.localNationId, put, inp.colorOf, cam.zoom);

  // Collect visible entities in depth order (painter's algorithm on x + y).
  drawList.length = 0;
  airList.length = 0;
  const inView = (e: Readonly<Entity>) => {
    const tx = e.x / SUBTILES_PER_TILE;
    const ty = e.y / SUBTILES_PER_TILE;
    // Structures are anchored at their top-left corner, units at their centre.
    if (e.kind === 'structure') return gridBoxInView(range, tx, ty, e.tileW, e.tileH, STRUCTURE_UP_PX);
    return gridBoxInView(range, tx - 0.5, ty - 0.5, 1, 1, UNIT_UP_PX + liftOf(e));
  };
  liveStructureIds.clear();
  for (const e of st.entities) {
    if (e.hp <= 0 || !inView(e)) continue;
    // Live state only for what is visible right now; fogged enemy structures come from memory.
    if (!entityVisible(inp, e)) continue;
    const tx = e.x / SUBTILES_PER_TILE;
    const ty = e.y / SUBTILES_PER_TILE;
    if (e.kind === 'structure') {
      liveStructureIds.add(e.id);
      drawList.push({ e, key: tx + e.tileW + ty + e.tileH - 1, dim: false, decor: -1, gx: 0, gy: 0 });
    } else if (e.layer === 'air') {
      airList.push({ e, key: tx + ty, dim: false, decor: -1, gx: 0, gy: 0 });
    } else {
      drawList.push({ e, key: tx + ty, dim: false, decor: -1, gx: 0, gy: 0 });
    }
  }
  for (const m of inp.memory.values()) {
    if (liveStructureIds.has(m.id) || !inView(m)) continue;
    const tx = m.x / SUBTILES_PER_TILE;
    const ty = m.y / SUBTILES_PER_TILE;
    drawList.push({ e: m, key: tx + m.tileW + ty + m.tileH - 1, dim: true, decor: -1, gx: 0, gy: 0 });
  }
  collectDecor(inp, range);
  drawList.sort(byDepth);
  airList.sort(byDepth);

  drawScorch(inp);
  drawStrikeScorch(inp);
  drawOrderLines(inp);
  for (const item of drawList) {
    const e = item.e;
    if (!e) drawDecor(inp, item);
    else if (e.kind === 'structure') drawStructure(inp, item);
    else drawUnit(inp, e as Entity, false);
  }
  for (const item of airList) drawUnit(inp, item.e as Entity, true);
  drawShots(inp);
  drawDroneEnds(inp);
  drawHitFlash(inp);
  drawDeathFx(inp);
  drawCompleteFx(inp);
  drawPromoteFx(inp);
  drawIncomeFx(inp);
  drawTheatreSky(ctx, sim, inp.localNationId, inp.alpha, put, inp.colorOf, cam.zoom, (x, y) => inp.vis[y * st.width + x] === Visibility.Visible);

  drawPowerZones(inp);
  drawStrikeImpact(inp);
  if (inp.placement) drawPlacement(inp, inp.placement, range);
  drawPowerGhost(inp);
  drawRallyPoints(inp);
  drawMarkers(inp);

  drawDragRect(inp);
}

// ---------------------------------------------------------------------------
// Overlay on the 3D battlefield: everything the player reads rather than sees
// ---------------------------------------------------------------------------

/** The whole map: the 3D camera culls nothing by diagonals, and off-screen boxes are dropped one by one. */
function wholeMapView(cam: Camera, st: SimState): ViewArea {
  if (wholeMap?.rowX0.length !== st.height || wholeMap.x1 !== st.width - 1) {
    wholeMap = {
      x0: 0,
      y0: 0,
      x1: st.width - 1,
      y1: st.height - 1,
      rowX0: new Int32Array(st.height),
      rowX1: new Int32Array(st.height).fill(st.width - 1),
      uMin: -Infinity,
      uMax: Infinity,
      vMin: -Infinity,
      vMax: Infinity,
      viewW: 0,
      viewH: 0,
      tileCount: st.width * st.height,
    };
  }
  wholeMap.viewW = cam.viewW;
  wholeMap.viewH = cam.viewH;
  return wholeMap;
}
let wholeMap: ViewArea | null = null;

/** A ring's near side; the far side, which runs behind the unit, is drawn fainter so the unit seems to stand in it. */
const RING_FROM = -0.08 * Math.PI;
const RING_TO = 1.08 * Math.PI;

/** The near side of a diamond, and the start of its far one. */
function diamondPath(ctx: CanvasRenderingContext2D, at: Point, rx: number, ry: number): void {
  const [wide, deep] = [rx * 1.12, ry * 1.12];
  ctx.moveTo(at.x - wide * 0.72, at.y - deep * 0.28);
  ctx.lineTo(at.x - wide, at.y);
  ctx.lineTo(at.x, at.y + deep);
  ctx.lineTo(at.x + wide, at.y);
  ctx.lineTo(at.x + wide * 0.72, at.y - deep * 0.28);
}

const BRACKET = 0.17 * Math.PI;

function bracketPath(ctx: CanvasRenderingContext2D, at: Point, rx: number, ry: number): void {
  for (let i = 0; i < 4; i++) {
    const middle = (i + 0.5) * (Math.PI / 2);
    ctx.moveTo(at.x + Math.cos(middle - BRACKET) * rx, at.y + Math.sin(middle - BRACKET) * ry);
    ctx.ellipse(at.x, at.y, rx, ry, 0, middle - BRACKET, middle + BRACKET);
  }
}

/** Rings nearer to each other than this share of their widths make a tangle; from this many neighbours on, idle ones are drawn faint. */
const TANGLED = 0.75;
const TANGLE_OF = 3;
const FAINT_RING = 0.3;
/** Side of a cell in which rings are counted, in pixels. */
const RING_CELL = 48;
const ringCells = new Map<number, number>();
const ringCell = (x: number, y: number): number => Math.floor(x / RING_CELL) * 4096 + Math.floor(y / RING_CELL);

/** How strongly an own unit's ring shows: one that only waits in a crowd steps back, so that those with something to do stand out. */
function ringStrength(inp: RenderInput, e: Entity, at: Point, box: ScreenBox, selected: boolean): number {
  if (selected || e.ownerId !== inp.localNationId || e.order !== 'idle' || e.targetId !== null || inp.sim.state.tick - e.lastHitTick < HIT_BLIP_TICKS) return 1;
  const reach = Math.max(1, Math.ceil((Math.max(16, box.w * 1.24) * TANGLED) / RING_CELL));
  let near = -1;
  for (let i = -reach; i <= reach; i++) for (let j = -reach; j <= reach; j++) near += ringCells.get(ringCell(at.x + i * RING_CELL, at.y + j * RING_CELL)) ?? 0;
  return 1 - (1 - FAINT_RING) * Math.min(1, Math.max(0, (near - 1) / (TANGLE_OF - 1)));
}

function drawGroundRing(inp: RenderInput, e: Entity, at: Point, box: ScreenBox, selected: boolean, share: number): void {
  const { ctx, cam } = inp;
  const rel = relationOf(inp.sim, inp.localNationId, e.ownerId);
  const rx = Math.max(8, box.w * 0.62);
  const ry = rx * (stretchY(cam) / 2);
  const color = selected ? SELECT_COLOR : rel === 'enemy' ? ENEMY_RING_COLOR : rel === 'ally' ? ALLY_RING_COLOR : rel === 'leaving' ? LEAVING_RING_COLOR : inp.relationColors ? RELATION_MARKS.self : inp.colorOf(e.ownerId);
  const arc = (from: number, to: number) => {
    ctx.beginPath();
    ctx.ellipse(at.x, at.y, rx, ry, 0, from, to);
    ctx.stroke();
  };
  ctx.save();
  ctx.lineCap = 'round';
  const w = selected ? 2.2 : 1.6;
  const strength = (selected ? 0.95 : 0.8) * share;
  // Every side has a shape of its own as well as a colour: enemies stand on a diamond, allies in four brackets, own units in a ring.
  const around = rel === 'enemy' ? diamondPath : rel === 'ally' ? bracketPath : null;
  if (around) {
    ctx.beginPath();
    around(ctx, at, rx, ry);
  }
  ctx.globalAlpha = strength * 0.45;
  ctx.strokeStyle = '#000';
  ctx.lineWidth = w + 1.6;
  if (around) ctx.stroke();
  else arc(RING_FROM, RING_TO);
  ctx.globalAlpha = strength;
  ctx.strokeStyle = color;
  ctx.lineWidth = w;
  if (around) {
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (rel === 'leaving') arc(-Math.PI / 2, -Math.PI / 2 + leavingFraction(leavingTicksLeft(inp.sim, inp.localNationId, e.ownerId) ?? 0) * Math.PI * 2);
  else {
    arc(RING_FROM, RING_TO);
    ctx.globalAlpha = strength * 0.35;
    arc(RING_TO, RING_FROM + Math.PI * 2);
  }
  ctx.restore();
}

/** The footprint's two near edges, and its bars on the roof. */
function drawStructureMarks(inp: RenderInput, view: GroundProjection, e: Entity): void {
  const pts = structureCorners(view, e);
  const { ctx, cam } = inp;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const box = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  if (frameView && !screenBoxInView(frameView, box.x, box.y, box.x + box.w, box.y + box.h, 40)) return;
  const order = orderHoverOf(inp, e);
  const hover = inp.toolHover?.id === e.id ? inp.toolHover : null;
  const color = order ? ORDER_HOVER_COLOR[order.kind] : hover ? toolHoverColor(hover) : SELECT_COLOR;
  if (inp.selection.has(e.id) || order || hover) {
    ctx.save();
    ctx.lineJoin = 'round';
    for (const [style, w] of [['rgba(0,0,0,0.5)', 4], [color, 2]] as const) {
      ctx.strokeStyle = style;
      ctx.lineWidth = w;
      ctx.beginPath();
      ctx.moveTo(pts[1].x, pts[1].y);
      ctx.lineTo(pts[2].x, pts[2].y);
      ctx.lineTo(pts[3].x, pts[3].y);
      ctx.stroke();
    }
    ctx.restore();
  }
  const roofX = (pts[4].x + pts[6].x) / 2;
  const roofY = (pts[4].y + pts[6].y) / 2;
  const barW = Math.max(24, (pts[1].x - pts[3].x) * 0.45);
  const barTop = roofY - 14 * Math.max(1, cam.zoom);
  const progress = e.complete ? 1 : e.buildTimeTicks > 0 ? e.constructionProgress / e.buildTimeTicks : 1;
  drawStructureBars(inp, e, { roofX, barTop, barW, badgeX: roofX + barW / 2 + 9, badgeY: barTop + 2 }, progress, false);
}

/**
 * Selection, bars, labels, orders and ghosts over the 3D battlefield (`inp.cam.projection` set). The canvas
 * is transparent; terrain, models, effects and fog are drawn beneath it by World3D.
 */
export function renderOverlay(inp: RenderInput): void {
  const { ctx, cam, sim } = inp;
  const view = cam.projection;
  ctx.setTransform(inp.dpr, 0, 0, inp.dpr, 0, 0);
  ctx.clearRect(0, 0, cam.viewW, cam.viewH);
  if (!view) return;
  const range = (frameView = wholeMapView(cam, sim.state));
  drawOrderLines(inp);
  for (const e of sim.state.entities) if (e.kind === 'structure' && e.hp > 0 && entityVisible(inp, e)) drawStructureMarks(inp, view, e);
  const shown: { e: Entity; at: ReturnType<typeof unitOnScreen> }[] = [];
  ringCells.clear();
  for (const e of sim.state.entities) {
    if (e.kind !== 'unit' || e.hp <= 0 || !entityVisible(inp, e)) continue;
    const p = lerpPosition(e, inp.alpha);
    const at = unitOnScreen(cam, e, p.x / SUBTILES_PER_TILE, p.y / SUBTILES_PER_TILE);
    const { box } = at;
    if (!screenBoxInView(range, box.x, box.y, box.x + box.w, box.y + box.h, 20)) continue;
    shown.push({ e, at });
    const cell = ringCell(at.ground.x, at.ground.y);
    ringCells.set(cell, (ringCells.get(cell) ?? 0) + 1);
  }
  for (const { e, at } of shown) {
    const selected = inp.selection.has(e.id);
    drawGroundRing(inp, e, at.ground, at.box, selected, ringStrength(inp, e, at.ground, at.box, selected));
    drawUnitOverlay(inp, e, at.box, at.body.x, selected, false);
  }
  drawPromoteFx(inp);
  drawIncomeFx(inp);
  for (const z of sim.getPowerZones()) if (z.kind === 'reveal' && z.ownerId === inp.localNationId && z.powerId !== MUZZLE_REVEAL_ID) drawPowerCircle(inp, z.x, z.y, z.radiusTiles, powerColor(z.kind), true, 0.8);
  if (inp.placement) {
    drawPlacement(inp, inp.placement, range);
    drawGhostBlock(inp, view, inp.placement);
  }
  drawPowerGhost(inp);
  drawRallyPoints(inp);
  drawMoveHover(inp);
  drawDragRect(inp);
}

/** A see-through block as tall as the building the ghost stands for. */
function drawGhostBlock(inp: RenderInput, view: GroundProjection, g: PlacementGhost): void {
  const pts = structureCorners(view, { x: g.x * SUBTILES_PER_TILE, y: g.y * SUBTILES_PER_TILE, tileW: g.w, tileH: g.h, typeId: g.typeId ?? '' });
  const { ctx } = inp;
  ctx.save();
  ctx.fillStyle = g.ok ? 'rgba(74,222,128,0.14)' : 'rgba(248,113,113,0.16)';
  ctx.strokeStyle = g.ok ? 'rgba(134,239,172,0.8)' : 'rgba(252,165,165,0.8)';
  ctx.lineWidth = 1.5;
  for (const face of [[1, 2, 6, 5], [2, 3, 7, 6], [4, 5, 6, 7]]) {
    poly(ctx, face.map((i) => pts[i]));
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Minimap (diamond, same projection scaled down)
// ---------------------------------------------------------------------------

let minimapGround: MinimapGround | null = null;
/** A unit hit this recently wears a white ring. */
const HIT_BLIP_TICKS = 16;

export interface MinimapLayout {
  /** CSS size of the minimap canvas. */
  width: number;
  height: number;
  /** World px -> minimap px scale and offset: mx = (wx - minX) * k, my = (wy - minY) * k. Go through minimapPoint and minimapGrid. */
  k: number;
  minX: number;
  minY: number;
}

/** Free room around the land, as a share of the panel on each side. */
const MINIMAP_MARGIN = 0.04;
/** World px of the box around the land and the starting places of a map, by its terrain (which keeps its coasts for the whole match). */
const landBoxes = new WeakMap<Uint8Array, { x0: number; y0: number; x1: number; y1: number }>();

function landBox(st: SimState): { x0: number; y0: number; x1: number; y1: number } {
  const known = landBoxes.get(st.tiles);
  if (known) return known;
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  const take = (x: number, y: number) => {
    box.x0 = Math.min(box.x0, (x - y - 1) * 32);
    box.x1 = Math.max(box.x1, (x - y + 1) * 32);
    box.y0 = Math.min(box.y0, (x + y) * 16);
    box.y1 = Math.max(box.y1, (x + y + 2) * 16);
  };
  for (let i = 0; i < st.tiles.length; i++) if (st.tiles[i] !== Terrain.Water) take(i % st.width, Math.floor(i / st.width));
  for (const p of st.players) take(p.spawn.x, p.spawn.y);
  landBoxes.set(st.tiles, box);
  return box;
}

/**
 * The land and the starting places as large as the panel allows, the open sea around them left out. What is out there
 * stands on the edge (minimapPoint with `keep`).
 */
export function minimapLayout(st: SimState, cssW: number): MinimapLayout {
  const whole = (st.width + st.height) * 32;
  const height = Math.round(cssW / 2);
  const box = landBox(st);
  const free = 1 - 2 * MINIMAP_MARGIN;
  const k = Math.max(cssW / whole, Math.min((cssW * free) / (box.x1 - box.x0), (height * free) / (box.y1 - box.y0)));
  return { width: cssW, height, k, minX: (box.x0 + box.x1 - cssW / k) / 2, minY: (box.y0 + box.y1 - height / k) / 2 };
}

/** Where a place (tile units) is on the minimap, in CSS px. `keep`: no nearer to the edge than this, for what must not be lost at sea. */
export function minimapPoint(L: MinimapLayout, gx: number, gy: number, keep?: number): { x: number; y: number } {
  const x = ((gx - gy) * 32 - L.minX) * L.k;
  const y = ((gx + gy) * 16 - L.minY) * L.k;
  return keep === undefined ? { x, y } : { x: Math.max(keep, Math.min(L.width - keep, x)), y: Math.max(keep, Math.min(L.height - keep, y)) };
}

/** The place (tile units) under a point of the minimap. */
export function minimapGrid(L: MinimapLayout, mx: number, my: number): { x: number; y: number } {
  const a = (mx / L.k + L.minX) / 32;
  const b = (my / L.k + L.minY) / 16;
  return { x: (a + b) / 2, y: (b - a) / 2 };
}

/** Minimap with radar offline: blank scanline panel (no terrain, units or camera box). */
export function renderMinimapOffline(canvas: HTMLCanvasElement, st: SimState, dpr: number): void {
  const L = minimapLayout(st, canvas.clientWidth || 256);
  const pw = Math.round(L.width * dpr);
  const ph = Math.round(L.height * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#05070a';
  ctx.fillRect(0, 0, pw, ph);
  ctx.fillStyle = 'rgba(148,163,184,0.07)';
  const step = Math.max(2, Math.round(3 * dpr));
  for (let y = 0; y < ph; y += step) ctx.fillRect(0, y, pw, Math.max(1, Math.round(dpr)));
}

export function renderMinimap(
  canvas: HTMLCanvasElement,
  sim: Simulation,
  vis: Uint8Array,
  localNationId: PlayerId,
  memory: FogMemory,
  colorOf: (ownerId: PlayerId) => string,
  cam: Camera,
  dpr: number,
  /** The unit the player is on: an arrow the way they look, in place of the outline of what the camera shows. */
  rider: { x: number; y: number; yaw: number } | null = null,
): MinimapLayout {
  const st = sim.state;
  const cssW = canvas.clientWidth || 256;
  const L = minimapLayout(st, cssW);
  const pw = Math.round(L.width * dpr);
  const ph = Math.round(L.height * dpr);
  if (canvas.width !== pw || canvas.height !== ph) {
    canvas.width = pw;
    canvas.height = ph;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return L;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, pw, ph);
  // grid -> minimap device px, as minimapPoint
  const s = L.k * dpr;
  ctx.setTransform(32 * s, 16 * s, -32 * s, 16 * s, -L.minX * s, -L.minY * s);
  const unitDots: { gx: number; gy: number; color: string; own: boolean; enemy: boolean; hit: boolean }[] = [];

  // Hostile-only borders, as on the main view: no edge between two allies' territories.
  const { owners } = sim.getTerritory();
  const friends = territoryFriendship(sim);
  const nations = st.players.map((p) => hex(colorOf(p.id)));
  const own = (x: number, y: number) => (x < 0 || y < 0 || x >= st.width || y >= st.height ? 0 : owners[y * st.width + x]);
  minimapGround ??= new MinimapGround();
  const ground = minimapGround.paint(st, mappedVision(sim, vis), (i, x, y) => {
    const k = owners.length ? owners[i] : 0;
    return k && (drawsBorder(friends, k, own(x + 1, y)) || drawsBorder(friends, k, own(x - 1, y)) || drawsBorder(friends, k, own(x, y + 1)) || drawsBorder(friends, k, own(x, y - 1))) ? nations[k - 1] : null;
  });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(ground, 0, 0);

  /** A building on its ground; one out at sea, beyond the panel, as a dot on the edge. */
  const building = (e: { x: number; y: number; tileW: number; tileH: number; ownerId: PlayerId }, own: boolean) => {
    const tx = Math.floor(e.x / SUBTILES_PER_TILE);
    const ty = Math.floor(e.y / SUBTILES_PER_TILE);
    const at = minimapPoint(L, tx + e.tileW / 2, ty + e.tileH / 2);
    if (at.x < 0 || at.y < 0 || at.x > L.width || at.y > L.height) {
      unitDots.push({ gx: tx + e.tileW / 2, gy: ty + e.tileH / 2, color: colorOf(e.ownerId), own, enemy: !own, hit: false });
      return;
    }
    ctx.fillStyle = colorOf(e.ownerId);
    ctx.fillRect(tx, ty, e.tileW, e.tileH);
  };
  for (const e of st.entities) {
    if (e.hp <= 0 || e.transportId !== null) continue;
    if (e.kind === 'structure') {
      // Own and allied structures live; enemy structures are drawn from memory below.
      if (seesAsOwn(sim, localNationId, e.ownerId)) building(e, true);
    } else {
      if (!isEntityVisibleTo(sim, vis, localNationId, e)) continue;
      // Collected and drawn in screen space on top of structures (below).
      unitDots.push({ gx: e.x / SUBTILES_PER_TILE, gy: e.y / SUBTILES_PER_TILE, color: colorOf(e.ownerId), own: seesAsOwn(sim, localNationId, e.ownerId), enemy: relationOf(sim, localNationId, e.ownerId) === 'enemy', hit: st.tick - e.lastHitTick < HIT_BLIP_TICKS });
    }
  }
  // Enemy structures as last seen (memory is refreshed with current vision before this call; it never
  // holds allied structures).
  for (const m of memory.values()) building(m, false);
  // The enemy's on top: they are what the map is looked at for.
  unitDots.sort((a, b) => Number(b.own) - Number(a.own));

  // Units in the owning player's faction color, outlined so they stand out over same-colored bases; enemies are triangles.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const dotR = Math.max(2.3, Math.min(4.5, L.width / 125));
  for (const d of unitDots) {
    const { x: mx, y: my } = minimapPoint(L, d.gx, d.gy, dotR + 1);
    unitSpot(ctx, mx, my, dotR, d.enemy);
    ctx.fillStyle = d.color;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(0,0,0,0.9)';
    ctx.stroke();
    if (!d.hit) continue;
    ctx.beginPath();
    ctx.arc(mx, my, dotR + 2, 0, Math.PI * 2);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#fff';
    ctx.stroke();
  }

  drawTheatreSmall(ctx, sim, localNationId, (x, y) => minimapPoint(L, x, y, 6), colorOf, (x, y) => vis[y * st.width + x] === Visibility.Visible);

  if (rider) {
    const [dx, dy] = [Math.cos(rider.yaw), Math.sin(rider.yaw)];
    ctx.save();
    const at = minimapPoint(L, rider.x, rider.y, 8);
    ctx.translate(at.x, at.y);
    ctx.rotate(Math.atan2((dx + dy) * 16, (dx - dy) * 32));
    ctx.beginPath();
    ctx.moveTo(11, 0);
    ctx.lineTo(-7, 7);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-7, -7);
    ctx.closePath();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#000';
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.restore();
    return L;
  }
  // What the camera sees: in 3D the patch of ground on screen, a trapezium.
  if (cam.projection) {
    const quad = [[0, 0], [cam.viewW, 0], [cam.viewW, cam.viewH], [0, cam.viewH]].map(([x, y]) => cam.projection!.toGrid(x, y));
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const q of quad) {
      const at = minimapPoint(L, q.x, q.y);
      ctx.lineTo(at.x, at.y);
    }
    ctx.closePath();
    ctx.stroke();
    return L;
  }
  // Camera viewport rectangle (screen-aligned in both views).
  const halfW = cam.viewW / 2 / cam.zoom;
  const halfH = cam.viewH / 2 / cam.zoom;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 1;
  ctx.strokeRect((cam.x - halfW - L.minX) * L.k + 0.5, (cam.y - halfH - L.minY) * L.k + 0.5, halfW * 2 * L.k, halfH * 2 * L.k);
  return L;
}
