/**
 * World Crisis without the 3D battlefield: frontiers in the colours of whose friend each country is, minefields, ships and launchers
 * last heard of, downed crews and every flight the side knows of with the way it still has to go. The minimap shows the same in
 * small, in 3D too. It reads what the simulation lets the side know (Simulation.theatreView) and nothing else.
 */

import { MINES } from '@/config/theatre';
import { ZONE_HOME, zonesOf } from '@/config/theatre/zones';
import { SUBTILES_PER_TILE, Terrain, Visibility, type Simulation } from '@/engine';
import type { TheatreView } from '@/engine/theatre/view';
import type { PlayerId } from '@/shared/types';
import { flightAt, newPoint, spent, strikes } from '../game3d/flightPath';
import { siteGlyph } from '../game3d/siteGlyph';
import { setFont } from './hudInk';
import { leaning, zoneLines, type ZoneLine } from '../game3d/zoneLines';

type View = TheatreView;
/** Where a place of the map is on the canvas, `up` tiles over the ground. */
type Put = (x: number, y: number, up?: number) => { x: number; y: number };
type ColorOf = (id: PlayerId) => string;

const DARK = 'rgba(6,11,18,0.88)';
const HIDDEN = '#ffb648';
const NEUTRAL = '#cfc8b4';
/** Heard of long ago, a mark is only this strong. */
const FAINT = 0.4;
const FADES_TICKS = 1800;

const point = newPoint();
const lines = new WeakMap<Simulation, ZoneLine[]>();
const charted = new WeakMap<Uint8Array, { tick: number; vis: Uint8Array }>();

/** What the side sees; the land of a theatre is on every map, so that nothing of it is black. */
export function mappedVision(sim: Simulation, vis: Uint8Array): Uint8Array {
  if (!sim.config.theatre) return vis;
  const had = charted.get(vis);
  if (had?.tick === sim.state.tick) return had.vis;
  const out = had?.vis ?? new Uint8Array(vis.length);
  for (let i = 0; i < vis.length; i++) out[i] = vis[i] === Visibility.Unexplored ? Visibility.Explored : vis[i];
  charted.set(vis, { tick: sim.state.tick, vis: out });
  return out;
}

function frontiers(sim: Simulation, def: View['def']): ZoneLine[] {
  let found = lines.get(sim);
  if (!found) {
    const { tiles, width } = sim.state;
    lines.set(sim, (found = zoneLines(zonesOf(def.id), (x, y) => tiles[y * width + x] !== Terrain.Water)));
  }
  return found;
}

function drawFrontiers(ctx: CanvasRenderingContext2D, sim: Simulation, view: View, put: Put, colorOf: ColorOf, width: number): void {
  const { players } = sim.state;
  ctx.lineJoin = 'round';
  for (const { left, right, points } of frontiers(sim, view.def)) {
    const sides = [left, right].map((zone) => leaning(zone, ZONE_HOME, view.def.states, view.states));
    const side = sides.find((s) => s >= 0) ?? -1;
    ctx.beginPath();
    for (let i = 0; i < points.length; i += 2) {
      const p = put(points[i], points[i + 1]);
      ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = DARK;
    ctx.lineWidth = width * 2;
    ctx.stroke();
    ctx.strokeStyle = side < 0 ? NEUTRAL : colorOf(players[side].id);
    ctx.lineWidth = width;
    ctx.stroke();
  }
}

/** On the ground, under everything that stands on it. */
export function drawTheatreGround(ctx: CanvasRenderingContext2D, sim: Simulation, nationId: PlayerId, put: Put, colorOf: ColorOf, zoom: number): void {
  const view = sim.theatreView(nationId);
  if (!view) return;
  drawFrontiers(ctx, sim, view, put, colorOf, Math.max(1.5, 2.5 * zoom));
  for (const m of view.minefields) {
    const at = put(m.x + 0.5, m.y + 0.5);
    const edge = put(m.x + 0.5 + MINES.radiusTiles, m.y + 0.5);
    const r = Math.hypot(edge.x - at.x, edge.y - at.y) * 1.15;
    ctx.strokeStyle = ctx.fillStyle = '#ff9a80';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.ellipse(at.x, at.y, r, r / 2, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.4;
      ctx.beginPath();
      ctx.arc(at.x + Math.cos(a) * r * 0.55, at.y + Math.sin(a) * r * 0.28, Math.max(2, 3 * zoom), 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

function arrow(ctx: CanvasRenderingContext2D, x: number, y: number, a: number, r: number, color: string): void {
  ctx.beginPath();
  for (const [turn, far] of [[0, 1.3], [2.5, 1], [Math.PI, 0.35], [-2.5, 1]]) ctx.lineTo(x + Math.cos(a + turn) * r * far, y + Math.sin(a + turn) * r * far);
  ctx.closePath();
  ctx.lineWidth = Math.max(2, r * 0.4);
  ctx.strokeStyle = DARK;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.fill();
}

function drawFlights(ctx: CanvasRenderingContext2D, sim: Simulation, view: View, tick: number, put: Put, colorOf: ColorOf, r: number, high: number, counts: boolean): void {
  for (const f of view.flights) {
    if (f.phase === 'ready') continue;
    const color = colorOf(sim.state.players[f.side].id);
    flightAt(f, tick, Infinity, point);
    const at = put(point.x, point.z, point.high * high);
    if (f.phase === 'out') {
      const to = put(f.x1 / SUBTILES_PER_TILE, f.y1 / SUBTILES_PER_TILE);
      ctx.globalAlpha = 0.8;
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(1, r / 6);
      ctx.setLineDash([r * 0.5, r * 0.7]);
      ctx.beginPath();
      ctx.moveTo(at.x, at.y);
      ctx.lineTo(to.x, to.y);
      ctx.stroke();
      ctx.setLineDash([]);
      if (strikes(f.kind) && counts) {
        ctx.beginPath();
        ctx.ellipse(to.x, to.y, r, r / 2, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    const next = f.phase === 'loiter' ? tick + 4 : Math.min(tick + 4, f.legEnd);
    flightAt(f, next, Infinity, point);
    const ahead = put(point.x, point.z, point.high * high);
    const still = Math.hypot(ahead.x - at.x, ahead.y - at.y) < 0.01;
    arrow(ctx, at.x, at.y, still ? -Math.PI / 2 : Math.atan2(ahead.y - at.y, ahead.x - at.x), spent(f.kind) ? r : r * 1.25, color);
    if (!counts || f.count < 2) continue;
    setFont(ctx, 'label', 16);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.strokeStyle = DARK;
    ctx.strokeText(String(f.count), at.x + r + 4, at.y - r);
    ctx.fillStyle = '#fff';
    ctx.fillText(String(f.count), at.x + r + 4, at.y - r);
  }
}

/** Over everything that stands on the ground. */
export function drawTheatreSky(ctx: CanvasRenderingContext2D, sim: Simulation, nationId: PlayerId, alpha: number, put: Put, colorOf: ColorOf, zoom: number, seen: (x: number, y: number) => boolean): void {
  const view = sim.theatreView(nationId);
  if (!view) return;
  const { tick, players } = sim.state;
  const r = Math.max(9, 13 * zoom);
  for (const c of view.contacts) {
    // Bases stand there as remembered; what is in sight is drawn as it is.
    if (players[1 - view.side].techTree.structures[c.typeId] || seen(c.x, c.y)) continue;
    const at = put(c.x + 0.5, c.y + 0.5);
    ctx.globalAlpha = Math.max(FAINT, 1 - (tick - c.tick) / FADES_TICKS);
    ctx.beginPath();
    for (const [x, y] of [[0, -1.3], [1.3, 0], [0, 1.3], [-1.3, 0]]) ctx.lineTo(at.x + x * r, at.y + y * r);
    ctx.closePath();
    ctx.fillStyle = DARK;
    ctx.fill();
    ctx.strokeStyle = ctx.fillStyle = HIDDEN;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    siteGlyph(ctx, c.typeId, at.x, at.y, r * 0.6);
  }
  ctx.globalAlpha = 1;
  for (const c of view.crews) {
    const at = put(c.x + 0.5, c.y + 0.5);
    ctx.beginPath();
    ctx.arc(at.x, at.y, r * 0.8, 0, Math.PI * 2);
    ctx.fillStyle = DARK;
    ctx.fill();
    ctx.strokeStyle = '#7dffb0';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(at.x - r * 0.4, at.y);
    ctx.lineTo(at.x + r * 0.4, at.y);
    ctx.moveTo(at.x, at.y - r * 0.4);
    ctx.lineTo(at.x, at.y + r * 0.4);
    ctx.stroke();
  }
  drawFlights(ctx, sim, view, tick - 1 + alpha, put, colorOf, r * 0.8, 1, true);
}

/** The same on the minimap: arrows, and a small mark for each ship or launcher last heard of. */
export function drawTheatreSmall(ctx: CanvasRenderingContext2D, sim: Simulation, nationId: PlayerId, put: Put, colorOf: ColorOf, seen: (x: number, y: number) => boolean): void {
  const view = sim.theatreView(nationId);
  if (!view) return;
  drawFrontiers(ctx, sim, view, put, colorOf, 1);
  for (const c of view.contacts) {
    if (sim.state.players[1 - view.side].techTree.structures[c.typeId] || seen(c.x, c.y)) continue;
    const at = put(c.x + 0.5, c.y + 0.5);
    ctx.fillStyle = HIDDEN;
    ctx.beginPath();
    for (const [x, y] of [[0, -3], [3, 0], [0, 3], [-3, 0]]) ctx.lineTo(at.x + x, at.y + y);
    ctx.fill();
  }
  drawFlights(ctx, sim, view, sim.state.tick, put, colorOf, 4, 0, false);
}
