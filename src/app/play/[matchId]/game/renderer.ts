/**
 * Plain 2D-canvas isometric renderer. Reads the simulation state directly every frame;
 * never mutates it. Lives outside src/engine because it is browser/rendering code.
 */

import {
  MCV_UNIT_ID,
  SUBTILES_PER_TILE,
  Terrain,
  Visibility,
  lerpPosition,
  type Entity,
  type Simulation,
  type SimState,
} from '@/engine';
import type { EntityId, PlayerId } from '@/shared/types';
import { FOG_COLORS, TERRAIN_COLORS, hpColor, initials, shade } from './colors';
import type { FogMemory } from './fogMemory';
import { facingScreenAngle, gridToScreen, gridTransform, type Camera, type Point } from './iso';
import { computeViewArea, gridBoxInView, screenBoxInView, type ViewArea } from './viewCulling';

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
}

/** Support power / superweapon aiming circle under the cursor. */
export interface PowerGhost {
  x: number;
  y: number;
  radiusTiles: number;
  kind: string;
  valid: boolean;
}

/** Repair/sell tool hover: which own structure a click would affect. */
export interface ToolHover {
  id: EntityId;
  kind: 'repair' | 'sell';
  valid: boolean;
  label: string;
}

export interface Marker {
  tx: number;
  ty: number;
  color: string;
  bornMs: number;
}

export const MARKER_LIFETIME_MS = 650;

export interface RenderInput {
  ctx: CanvasRenderingContext2D;
  dpr: number;
  cam: Camera;
  sim: Simulation;
  localPlayerId: PlayerId;
  vis: Uint8Array;
  /** Last-seen enemy structures; the only source for enemy structures outside current vision. */
  memory: FogMemory;
  alpha: number;
  selection: ReadonlySet<EntityId>;
  /** Control-group number of an entity (own entities only), for the badge. */
  groupOf?: (id: EntityId) => number | undefined;
  colorOf: (ownerId: PlayerId) => string;
  placement: PlacementGhost | null;
  toolHover?: ToolHover | null;
  powerGhost?: PowerGhost | null;
  dragRect: { x0: number; y0: number; x1: number; y1: number } | null;
  markers: readonly Marker[];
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
};

const AIR_OFFSET = 22;

interface DrawItem {
  e: Readonly<Entity>;
  key: number;
  /** Remembered (last-seen) enemy structure under fog: draw dimmed, no bars. */
  dim: boolean;
}

const drawList: DrawItem[] = [];
/** Culling area of the frame being drawn (set at the top of renderFrame). */
let frameView: ViewArea | null = null;
/** How far sprites may rise above their footprint (world px at zoom 1): roofs, aircraft, bars. */
const STRUCTURE_UP_PX = 90;
const UNIT_UP_PX = 40;
const AIR_UP_PX = AIR_OFFSET + 40;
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
  // Base fill under everything hides anti-aliasing seams between buckets.
  ctx.fillStyle = TERRAIN_COLORS.grass[0];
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
      ctx.fillStyle = BUCKET_COLORS[b];
      ctx.fill();
    }
  }

  // Ore glints (small inner diamonds) on visible ore.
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

  drawTerritory(inp, r);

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
  ctx.restore();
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
        if (own(x + 1, y) !== k) {
          edges.moveTo(x + 1, y);
          edges.lineTo(x + 1, y + 1);
        }
        if (own(x - 1, y) !== k) {
          edges.moveTo(x, y);
          edges.lineTo(x, y + 1);
        }
        if (own(x, y + 1) !== k) {
          edges.moveTo(x, y + 1);
          edges.lineTo(x + 1, y + 1);
        }
        if (own(x, y - 1) !== k) {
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
  return isEntityVisibleTo(inp.sim, inp.vis, inp.localPlayerId, e);
}

export function isEntityVisibleTo(sim: Simulation, vis: Uint8Array, localPlayerId: PlayerId, e: Readonly<Entity>): boolean {
  if (e.transportId !== null) return false; // riding inside a transport: not on the map
  if (e.ownerId === localPlayerId) return true;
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

interface ScreenBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Green corner-bracket bounding box around a selected entity. */
function drawSelectionBox(ctx: CanvasRenderingContext2D, b: ScreenBox, z: number): void {
  const cx = Math.max(3, Math.min(b.w, b.h) * 0.3);
  const x0 = Math.round(b.x) + 0.5;
  const y0 = Math.round(b.y) + 0.5;
  const x1 = Math.round(b.x + b.w) - 0.5;
  const y1 = Math.round(b.y + b.h) - 0.5;
  ctx.save();
  ctx.lineWidth = Math.max(1, 1.5 * z);
  ctx.lineCap = 'square';
  // Dark under-stroke keeps the brackets readable on grass and ore.
  for (const [style, extra] of [['rgba(0,0,0,0.55)', 1.5], [SELECT_COLOR, 0]] as const) {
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

/** Screen-space box that tightly wraps a unit's drawn shape (see drawUnit). */
function unitScreenBox(e: Entity, sx: number, sy: number, air: boolean, z: number): ScreenBox {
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

function powerColor(kind: string): string {
  return POWER_COLORS[kind] ?? '#f472b6';
}

/** Isometric circle (a grid-space circle is an ellipse on screen) around tile (x, y). */
function drawPowerCircle(inp: RenderInput, x: number, y: number, radiusTiles: number, color: string, dashed: boolean, alpha = 1): void {
  const { ctx, cam } = inp;
  const c = gridToScreen(cam, x + 0.5, y + 0.5);
  const rx = radiusTiles * 32 * Math.SQRT2 * cam.zoom;
  const ry = radiusTiles * 16 * Math.SQRT2 * cam.zoom;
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

/** Active damage / recon zones and short flashes for powers that just fired. */
function drawPowerZones(inp: RenderInput): void {
  const { sim } = inp;
  const tick = sim.state.tick;
  for (const z of sim.getPowerZones()) {
    // Recon circles are only shown to their owner; damage zones to anyone who sees the spot.
    if (z.kind === 'reveal' && z.ownerId !== inp.localPlayerId) continue;
    if (z.kind === 'damage_over_time' && inp.vis[z.y * sim.state.width + z.x] !== Visibility.Visible) continue;
    const pulse = z.kind === 'damage_over_time' ? 0.55 + 0.35 * Math.sin(inp.nowMs / 120) : 0.8;
    drawPowerCircle(inp, z.x, z.y, z.radiusTiles, powerColor(z.kind), z.kind === 'reveal', pulse);
  }
  for (const ev of sim.getPowerEvents(tick - 20)) {
    if (ev.kind === 'reveal' && ev.ownerId !== inp.localPlayerId) continue;
    if (ev.ownerId !== inp.localPlayerId && inp.vis[ev.y * sim.state.width + ev.x] !== Visibility.Visible) continue;
    const age = (tick - ev.tick + inp.alpha) / 20;
    drawPowerCircle(inp, ev.x, ev.y, ev.radiusTiles * (0.6 + 0.6 * age), powerColor(ev.kind), false, Math.max(0, 1 - age));
  }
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

function drawHpBar(ctx: CanvasRenderingContext2D, cx: number, top: number, w: number, frac: number, z: number): void {
  const h = Math.max(3, 4 * z);
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  ctx.fillRect(cx - w / 2 - 1, top - 1, w + 2, h + 2);
  ctx.fillStyle = hpColor(frac);
  ctx.fillRect(cx - w / 2, top, w * Math.max(0, Math.min(1, frac)), h);
}

function drawStructure(inp: RenderInput, item: DrawItem): void {
  const { ctx, cam, sim } = inp;
  const e = item.e;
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
  const progress = e.complete ? 1 : e.buildTimeTicks > 0 ? e.constructionProgress / e.buildTimeTicks : 1;
  const fullH = (ROLE_HEIGHT[def?.role ?? 'support'] ?? 24) * z;
  const h = fullH * (e.complete ? 1 : Math.max(0.12, progress));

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
  if (def && z >= 0.7) {
    ctx.font = `bold ${Math.round(10 * z)}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillText(initials(def.name), topCx + 1, topCy + 1);
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(initials(def.name), topCx, topCy);
  }
  ctx.restore();

  const selected = inp.selection.has(e.id);
  // Bounding box of the whole extruded structure: pad diamond plus roof height.
  const box: ScreenBox = { x: pL.x - 2 * z, y: pT.y - h - 2 * z, w: pR.x - pL.x + 4 * z, h: pB.y - pT.y + h + 4 * z };
  if (selected && !item.dim) drawSelectionBox(ctx, box, z);
  const barW = Math.max(24 * z, (R.x - L.x) * 0.6);
  const barTop = box.y - 7 * z;
  if (!e.complete && !item.dim) {
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(topCx - barW / 2 - 1, barTop - 7 * z - 1, barW + 2, 4 * z + 2);
    ctx.fillStyle = '#facc15';
    ctx.fillRect(topCx - barW / 2, barTop - 7 * z, barW * progress, 4 * z);
  }
  if (!item.dim) drawCaptureRing(inp, e, topCx, barTop - 16 * z);
  const hover = inp.toolHover && inp.toolHover.id === e.id ? inp.toolHover : null;
  if (!item.dim && (selected || hover || e.hp < e.maxHp || e.repairing)) drawHpBar(ctx, topCx, barTop, barW, e.hp / e.maxHp, z);
  if (e.repairing && !item.dim) drawRepairIcon(ctx, box.x + box.w - 6 * z, box.y + 6 * z, z, inp.nowMs);
  if (hover) {
    const color = !hover.valid ? '#f87171' : hover.kind === 'repair' ? '#4ade80' : '#fbbf24';
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, 2 * z);
    ctx.setLineDash([5 * z, 3 * z]);
    ctx.strokeRect(box.x, box.y, box.w, box.h);
    ctx.setLineDash([]);
    ctx.font = `bold ${Math.max(10, Math.round(11 * z))}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillText(hover.label, topCx + 1, barTop - 9 * z + 1);
    ctx.fillStyle = color;
    ctx.fillText(hover.label, topCx, barTop - 9 * z);
    ctx.restore();
  }
}

function drawUnit(inp: RenderInput, e: Entity, air: boolean): void {
  const { ctx, cam, sim } = inp;
  const z = cam.zoom;
  const p = lerpPosition(e, inp.alpha);
  const g = gridToScreen(cam, p.x / SUBTILES_PER_TILE, p.y / SUBTILES_PER_TILE);
  const color = inp.colorOf(e.ownerId);
  const selected = inp.selection.has(e.id);
  const def = sim.getUnitDef(e);
  const lift = air ? AIR_OFFSET * z : 0;
  const sx = g.x;
  const sy = g.y - lift;

  // Shadow / selection ring at ground level.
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

  const box = unitScreenBox(e, sx, sy, air, z);
  if (selected) drawSelectionBox(ctx, box, z);
  const group = e.ownerId === inp.localPlayerId ? inp.groupOf?.(e.id) : undefined;
  if (group !== undefined && z >= 0.6) {
    ctx.save();
    ctx.font = `bold ${Math.max(9, Math.round(9 * z))}px ui-monospace, monospace`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillText(String(group), box.x + box.w + 2, box.y + box.h - 7 * z + 1);
    ctx.fillStyle = selected ? SELECT_COLOR : '#e5e7eb';
    ctx.fillText(String(group), box.x + box.w + 1, box.y + box.h - 7 * z);
    ctx.restore();
  }
  if (selected || e.hp < e.maxHp) drawHpBar(ctx, sx, box.y - 6 * z, Math.max(16 * z, box.w), e.hp / e.maxHp, z);
  if (e.rank > 0) drawChevrons(ctx, box.x + box.w + 1, box.y - 4 * z, e.rank, z);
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

function drawShots(inp: RenderInput): void {
  const { ctx, cam, sim } = inp;
  const st = sim.state;
  ctx.save();
  ctx.lineCap = 'round';
  for (const e of st.entities) {
    if (e.kind !== 'unit' || e.lastFireTargetId === null || st.tick - e.lastFireTick > 1) continue;
    const t = sim.getEntity(e.lastFireTargetId);
    if (!t) continue;
    // A hidden shooter must not reveal its position: without it, only the impact is drawn.
    const vs = entityVisible(inp, e);
    const vt = entityVisible(inp, t);
    if (!vs && !vt) continue;
    let b: Point;
    if (t.kind === 'structure') {
      b = gridToScreen(cam, t.x / SUBTILES_PER_TILE + t.tileW / 2, t.y / SUBTILES_PER_TILE + t.tileH / 2);
      b.y -= 12 * cam.zoom;
    } else {
      const tp = lerpPosition(t, inp.alpha);
      b = gridToScreen(cam, tp.x / SUBTILES_PER_TILE, tp.y / SUBTILES_PER_TILE);
      if (t.layer === 'air') b.y -= AIR_OFFSET * cam.zoom;
    }
    let a: Point | null = null;
    if (vs) {
      const p = lerpPosition(e, inp.alpha);
      a = gridToScreen(cam, p.x / SUBTILES_PER_TILE, p.y / SUBTILES_PER_TILE);
      if (e.layer === 'air') a.y -= AIR_OFFSET * cam.zoom;
    }
    if (frameView && !screenBoxInView(frameView, a?.x ?? b.x, a?.y ?? b.y, b.x, b.y, 12 * cam.zoom)) continue;
    if (a) {
      ctx.strokeStyle = 'rgba(255,226,138,0.85)';
      ctx.lineWidth = 1.5 * cam.zoom;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y - 4 * cam.zoom);
      ctx.lineTo(b.x, b.y - 2 * cam.zoom);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,200,80,0.9)';
      ctx.beginPath();
      ctx.arc(a.x, a.y - 4 * cam.zoom, 3 * cam.zoom, 0, Math.PI * 2);
      ctx.fill();
    }
    if (!vt) continue;
    ctx.fillStyle = 'rgba(255,120,40,0.7)';
    ctx.beginPath();
    ctx.arc(b.x, b.y - 2 * cam.zoom, 4 * cam.zoom, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawOrderLines(inp: RenderInput): void {
  const { ctx, cam, sim } = inp;
  ctx.save();
  ctx.setLineDash([4, 4]);
  ctx.lineWidth = 1;
  for (const id of inp.selection) {
    const e = sim.getEntity(id);
    if (!e || e.kind !== 'unit' || e.ownerId !== inp.localPlayerId) continue;
    const p = lerpPosition(e, inp.alpha);
    let prev = gridToScreen(cam, p.x / SUBTILES_PER_TILE, p.y / SUBTILES_PER_TILE);
    if (e.order === 'attack' && e.targetId !== null && !e.autoTarget) {
      const t = sim.getEntity(e.targetId);
      if (t && isEntityVisibleTo(sim, inp.vis, inp.localPlayerId, t)) {
        const tc =
          t.kind === 'structure'
            ? gridToScreen(cam, t.x / SUBTILES_PER_TILE + t.tileW / 2, t.y / SUBTILES_PER_TILE + t.tileH / 2)
            : gridToScreen(cam, t.x / SUBTILES_PER_TILE, t.y / SUBTILES_PER_TILE);
        if (!frameView || screenBoxInView(frameView, prev.x, prev.y, tc.x, tc.y, 4)) {
          ctx.strokeStyle = 'rgba(248,113,113,0.7)';
          ctx.beginPath();
          ctx.moveTo(prev.x, prev.y);
          ctx.lineTo(tc.x, tc.y);
          ctx.stroke();
        }
      }
      continue;
    }
    if (e.order !== 'move' || !e.moveTarget) continue;
    const pts = [e.moveTarget, ...e.waypoints].map((w) => gridToScreen(cam, w.x + 0.5, w.y + 0.5));
    let minX = prev.x;
    let maxX = prev.x;
    let minY = prev.y;
    let maxY = prev.y;
    for (const q of pts) {
      minX = Math.min(minX, q.x);
      maxX = Math.max(maxX, q.x);
      minY = Math.min(minY, q.y);
      maxY = Math.max(maxY, q.y);
    }
    if (frameView && !screenBoxInView(frameView, minX, minY, maxX, maxY, 4)) continue;
    ctx.strokeStyle = 'rgba(134,239,172,0.55)';
    ctx.beginPath();
    ctx.moveTo(prev.x, prev.y);
    for (const q of pts) {
      ctx.lineTo(q.x, q.y);
      prev = q;
    }
    ctx.stroke();
  }
  ctx.restore();
}

const GHOST_OK_FILL = 'rgba(74,222,128,0.38)';
const GHOST_BAD_FILL = 'rgba(248,113,113,0.5)';
const GHOST_OK_STROKE = 'rgba(74,222,128,0.95)';
const GHOST_BAD_STROKE = 'rgba(248,113,113,0.95)';

/** Placement ghost: build-zone overlay, per-tile green/red footprint, outline and reason. */
function drawPlacement(inp: RenderInput, g: PlacementGhost, r: ViewArea): void {
  const { ctx, cam, sim, vis } = inp;
  const W = sim.state.width;
  const H = sim.state.height;
  ctx.save();
  ctx.setTransform(...gridTransform(cam, inp.dpr));

  // Build zone (proximity to the Construction Yard / own structures) on explored ground.
  const inZone = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && g.zone[y * W + x] === 1;
  ctx.beginPath();
  for (let y = r.y0; y <= r.y1; y++) {
    for (let x = r.rowX0[y]; x <= r.rowX1[y]; x++) {
      if (inZone(x, y) && vis[y * W + x] !== Visibility.Unexplored) ctx.rect(x, y, 1, 1);
    }
  }
  ctx.fillStyle = 'rgba(74,222,128,0.07)';
  ctx.fill();
  ctx.beginPath();
  for (let y = r.y0; y <= r.y1; y++) {
    for (let x = r.rowX0[y]; x <= r.rowX1[y]; x++) {
      if (!inZone(x, y)) continue;
      if (!inZone(x, y - 1)) { ctx.moveTo(x, y); ctx.lineTo(x + 1, y); }
      if (!inZone(x, y + 1)) { ctx.moveTo(x, y + 1); ctx.lineTo(x + 1, y + 1); }
      if (!inZone(x - 1, y)) { ctx.moveTo(x, y); ctx.lineTo(x, y + 1); }
      if (!inZone(x + 1, y)) { ctx.moveTo(x + 1, y); ctx.lineTo(x + 1, y + 1); }
    }
  }
  ctx.strokeStyle = 'rgba(74,222,128,0.45)';
  ctx.lineWidth = 0.04;
  ctx.setLineDash([0.18, 0.12]);
  ctx.stroke();
  ctx.setLineDash([]);

  // Footprint: each tile green (free) or red (blocked terrain / structure / visible enemy unit).
  for (const [want, fill] of [[1, GHOST_OK_FILL], [0, GHOST_BAD_FILL]] as const) {
    ctx.beginPath();
    let any = false;
    for (let dy = 0; dy < g.h; dy++) {
      for (let dx = 0; dx < g.w; dx++) {
        if (g.tiles[dy * g.w + dx] !== want) continue;
        ctx.rect(g.x + dx, g.y + dy, 1, 1);
        any = true;
      }
    }
    if (any) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
  }
  ctx.beginPath();
  ctx.rect(g.x, g.y, g.w, g.h);
  ctx.strokeStyle = g.ok ? GHOST_OK_STROKE : GHOST_BAD_STROKE;
  ctx.lineWidth = 0.07;
  ctx.stroke();
  ctx.restore();

  if (!g.ok && g.reason) {
    const p = gridToScreen(cam, g.x + g.w, g.y + g.h);
    ctx.save();
    ctx.font = `bold ${Math.max(10, Math.round(11 * cam.zoom))}px ui-monospace, monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillText(g.reason, p.x + 1, p.y + 7);
    ctx.fillStyle = '#fca5a5';
    ctx.fillText(g.reason, p.x, p.y + 6);
    ctx.restore();
  }
}

/** Rally line + flag for each selected own production structure that has a rally point. */
function drawRallyPoints(inp: RenderInput): void {
  const { ctx, cam, sim } = inp;
  const z = cam.zoom;
  for (const id of inp.selection) {
    const e = sim.getEntity(id);
    if (!e || e.kind !== 'structure' || e.ownerId !== inp.localPlayerId || !e.rallyPoint) continue;
    const from = gridToScreen(cam, e.x / SUBTILES_PER_TILE + e.tileW / 2, e.y / SUBTILES_PER_TILE + e.tileH / 2);
    const to = gridToScreen(cam, e.rallyPoint.x + 0.5, e.rallyPoint.y + 0.5);
    if (frameView && !screenBoxInView(frameView, from.x, from.y, to.x, to.y, 20 * z)) continue;
    ctx.save();
    ctx.strokeStyle = 'rgba(250,204,21,0.75)';
    ctx.lineWidth = Math.max(1, 1.5 * z);
    ctx.setLineDash([6 * z, 4 * z]);
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
    ctx.setLineDash([]);
    // Flag: pole + pennant in the owner's color, yellow outline.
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
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(to.x, to.y, 5 * z, 2.5 * z, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(250,204,21,0.9)';
    ctx.stroke();
    ctx.restore();
  }
}

function drawMarkers(inp: RenderInput): void {
  const { ctx, cam } = inp;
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

/** Draw one frame. The context must be in CSS-pixel space (setTransform(dpr,0,0,dpr,0,0)). */
export function renderFrame(inp: RenderInput): void {
  const { ctx, cam, sim } = inp;
  const st = sim.state;
  ctx.setTransform(inp.dpr, 0, 0, inp.dpr, 0, 0);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, cam.viewW, cam.viewH);

  const range = computeViewArea(cam, st.width, st.height, 1);
  frameView = range;
  drawTerrainAndFog(inp, range);

  // Collect visible entities in depth order (painter's algorithm on x + y).
  drawList.length = 0;
  airList.length = 0;
  const inView = (e: Readonly<Entity>) => {
    const tx = e.x / SUBTILES_PER_TILE;
    const ty = e.y / SUBTILES_PER_TILE;
    // Structures are anchored at their top-left corner, units at their centre.
    if (e.kind === 'structure') return gridBoxInView(range, tx, ty, e.tileW, e.tileH, STRUCTURE_UP_PX);
    return gridBoxInView(range, tx - 0.5, ty - 0.5, 1, 1, e.layer === 'air' ? AIR_UP_PX : UNIT_UP_PX);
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
      drawList.push({ e, key: tx + e.tileW + ty + e.tileH - 1, dim: false });
    } else if (e.layer === 'air') {
      airList.push({ e, key: tx + ty, dim: false });
    } else {
      drawList.push({ e, key: tx + ty, dim: false });
    }
  }
  for (const m of inp.memory.values()) {
    if (liveStructureIds.has(m.id) || !inView(m)) continue;
    const tx = m.x / SUBTILES_PER_TILE;
    const ty = m.y / SUBTILES_PER_TILE;
    drawList.push({ e: m, key: tx + m.tileW + ty + m.tileH - 1, dim: true });
  }
  drawList.sort((a, b) => a.key - b.key || a.e.id - b.e.id);
  airList.sort((a, b) => a.key - b.key || a.e.id - b.e.id);

  drawOrderLines(inp);
  for (const item of drawList) {
    if (item.e.kind === 'structure') drawStructure(inp, item);
    else drawUnit(inp, item.e, false);
  }
  for (const item of airList) drawUnit(inp, item.e, true);
  drawShots(inp);

  drawPowerZones(inp);
  if (inp.placement) drawPlacement(inp, inp.placement, range);
  if (inp.powerGhost) drawPowerCircle(inp, inp.powerGhost.x, inp.powerGhost.y, inp.powerGhost.radiusTiles, inp.powerGhost.valid ? powerColor(inp.powerGhost.kind) : '#f87171', true);
  drawRallyPoints(inp);
  drawMarkers(inp);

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

// ---------------------------------------------------------------------------
// Minimap (diamond, same projection scaled down)
// ---------------------------------------------------------------------------

export interface MinimapLayout {
  /** CSS size of the minimap canvas. */
  width: number;
  height: number;
  /** World px -> minimap px scale and offset: mx = (wx - minX) * k, my = wy * k. */
  k: number;
  minX: number;
}

export function minimapLayout(st: SimState, cssW: number): MinimapLayout {
  const worldW = (st.width + st.height) * 32;
  const k = cssW / worldW;
  return { width: cssW, height: Math.round((st.width + st.height) * 16 * k), k, minX: -st.height * 32 };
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
  localPlayerId: PlayerId,
  memory: FogMemory,
  colorOf: (ownerId: PlayerId) => string,
  cam: Camera,
  dpr: number,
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
  // grid -> minimap device px: mx = ((tx - ty) * 32 - minX) * k * dpr ; my = (tx + ty) * 16 * k * dpr
  const s = L.k * dpr;
  ctx.setTransform(32 * s, 16 * s, -32 * s, 16 * s, -L.minX * s, 0);
  const unitDots: { gx: number; gy: number; color: string }[] = [];

  const buckets: string[] = [
    TERRAIN_COLORS.grass[1],
    TERRAIN_COLORS.rock,
    TERRAIN_COLORS.water,
    TERRAIN_COLORS.oreMid,
    TERRAIN_COLORS.beach,
    TERRAIN_COLORS.river,
    TERRAIN_COLORS.ford,
  ];
  const MINIMAP_BUCKET: Readonly<Record<number, number>> = {
    [Terrain.Rock]: 1,
    [Terrain.Water]: 2,
    [Terrain.Ore]: 3,
    [Terrain.Beach]: 4,
    [Terrain.River]: 5,
    [Terrain.Ford]: 6,
  };
  const terrIdx = (t: number) => MINIMAP_BUCKET[t] ?? 0;
  for (let b = 0; b < buckets.length; b++) {
    ctx.beginPath();
    for (let y = 0; y < st.height; y++) {
      for (let x = 0; x < st.width; x++) {
        const i = y * st.width + x;
        if (vis[i] !== Visibility.Unexplored && terrIdx(st.tiles[i]) === b) ctx.rect(x, y, 1, 1);
      }
    }
    ctx.fillStyle = buckets[b];
    ctx.fill();
  }
  // Territory borders (explored tiles only): tiles on the edge of a player's territory.
  const owners = sim.getTerritory().owners;
  if (owners.length) {
    const W = st.width;
    const own = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= st.height ? 0 : owners[y * W + x]);
    for (let k = 1; k <= st.players.length; k++) {
      ctx.beginPath();
      let any = false;
      for (let y = 0; y < st.height; y++) {
        for (let x = 0; x < W; x++) {
          if (owners[y * W + x] !== k || vis[y * W + x] === Visibility.Unexplored) continue;
          if (own(x + 1, y) === k && own(x - 1, y) === k && own(x, y + 1) === k && own(x, y - 1) === k) continue;
          ctx.rect(x, y, 1, 1);
          any = true;
        }
      }
      if (any) {
        ctx.fillStyle = colorOf(st.players[k - 1].id);
        ctx.fill();
      }
    }
  }
  ctx.beginPath();
  for (let y = 0; y < st.height; y++) {
    for (let x = 0; x < st.width; x++) {
      if (vis[y * st.width + x] === Visibility.Explored) ctx.rect(x, y, 1, 1);
    }
  }
  ctx.fillStyle = FOG_COLORS.mist;
  ctx.fill();

  for (const e of st.entities) {
    if (e.hp <= 0 || e.transportId !== null) continue;
    const tx = Math.floor(e.x / SUBTILES_PER_TILE);
    const ty = Math.floor(e.y / SUBTILES_PER_TILE);
    if (e.kind === 'structure') {
      if (e.ownerId !== localPlayerId) continue; // enemy structures: drawn from memory below
      ctx.fillStyle = colorOf(e.ownerId);
      ctx.fillRect(tx, ty, e.tileW, e.tileH);
    } else {
      if (!isEntityVisibleTo(sim, vis, localPlayerId, e)) continue;
      // Collected and drawn as round screen-space dots on top of structures (below).
      unitDots.push({ gx: e.x / SUBTILES_PER_TILE, gy: e.y / SUBTILES_PER_TILE, color: colorOf(e.ownerId) });
    }
  }

  // Enemy structures as last seen (memory is refreshed with current vision before this call).
  for (const m of memory.values()) {
    ctx.fillStyle = colorOf(m.ownerId);
    ctx.fillRect(Math.floor(m.x / SUBTILES_PER_TILE), Math.floor(m.y / SUBTILES_PER_TILE), m.tileW, m.tileH);
  }

  // Unit dots in the owning player's faction color, outlined so they stand out over same-colored bases.
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const dotR = Math.max(1.6, Math.min(3, L.k * 40));
  for (const d of unitDots) {
    const mx = ((d.gx - d.gy) * 32 - L.minX) * L.k;
    const my = (d.gx + d.gy) * 16 * L.k;
    ctx.beginPath();
    ctx.arc(mx, my, dotR, 0, Math.PI * 2);
    ctx.fillStyle = d.color;
    ctx.fill();
    ctx.lineWidth = 0.75;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.stroke();
  }

  // Camera viewport rectangle (screen-aligned in both views).
  const halfW = cam.viewW / 2 / cam.zoom;
  const halfH = cam.viewH / 2 / cam.zoom;
  ctx.strokeStyle = 'rgba(255,255,255,0.9)';
  ctx.lineWidth = 1;
  ctx.strokeRect((cam.x - halfW - L.minX) * L.k + 0.5, (cam.y - halfH) * L.k + 0.5, halfW * 2 * L.k, halfH * 2 * L.k);
  return L;
}
