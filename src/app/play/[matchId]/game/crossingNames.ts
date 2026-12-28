/** The names of the straits armies can wade across, on the ground and on the minimap (the world map has them). */

import { isMapId, RANDOM_MAP_ID, getMapDefinition } from '@/config/maps';
import type { MapCrossing } from '@/config/maps/types';
import type { SimState } from '@/engine';
import { clearRect, focusOffset, gridToScreen, worldToGrid, type Camera, type Point } from './iso';
import { setFont } from './hudInk';
import type { Box } from '../game3d/hudBoxes';
import { meets, roomFor, wordRoom } from './keepOut';
import { minimapLayout, minimapPoint } from './renderer';

const COLOR = '#ffe2a8';
const HALO = 'rgba(4,9,16,0.75)';
/** A rider reads the names of crossings this near, in tiles. */
const RIDER_REACH = 34;
/** Close enough for the ford itself to say it. */
const RIDER_ARRIVED = 3;
/** Height of a name over the water, in tiles, for a rider. */
const RIDER_UP = 1.3;
/** Seen from above a name may stand this far from its place, in px; a rider's would jump about. */
const ASIDE = 60;
/** More would hide the map they are written on. */
const MINIMAP_NAMES = 4;

export function crossingsOf(mapId: string): readonly MapCrossing[] {
  return (isMapId(mapId) && mapId !== RANDOM_MAP_ID && getMapDefinition(mapId).crossings) || [];
}

/** Two arrowheads pointing at each other's bank: a way over. */
function ford(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ctx.beginPath();
  for (const s of [-1, 1]) {
    ctx.moveTo(x + s * r * 0.9, y - r * 0.6);
    ctx.lineTo(x + s * r * 1.6, y);
    ctx.lineTo(x + s * r * 0.9, y + r * 0.6);
  }
  ctx.moveTo(x - r * 1.5, y);
  ctx.lineTo(x + r * 1.5, y);
}

function letter(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, halo: number): void {
  ctx.lineJoin = 'round';
  ctx.lineWidth = halo;
  ctx.strokeStyle = HALO;
  ctx.strokeText(text, x, y);
  ctx.fillStyle = COLOR;
  ctx.fillText(text, x, y);
}

/** Where a crossing's name goes over the ground for a rider; false = behind the camera. */
type MarkAt = (x: number, y: number, up: number, out: Point) => boolean;

/** `ctx` is the overlay canvas; `alpha`: the names give way to the globe's own as it takes over. */
export function drawCrossingNames(
  ctx: CanvasRenderingContext2D,
  dpr: number,
  cam: Camera,
  crossings: readonly MapCrossing[],
  alpha: number,
  rider: { x: number; y: number; markAt: MarkAt } | null,
  taken: Box[],
): void {
  if (!crossings.length || alpha <= 0) return;
  const { x0, y0, x1, y1 } = clearRect(cam);
  const at: Point = { x: 0, y: 0 };
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  setFont(ctx, 'label', 19);
  for (const c of crossings) {
    let shown = alpha;
    if (rider) {
      const d = Math.hypot(c.x + 0.5 - rider.x, c.y + 0.5 - rider.y);
      if (d > RIDER_REACH || d < RIDER_ARRIVED || !rider.markAt(c.x + 0.5, c.y + 0.5, RIDER_UP, at)) continue;
      shown *= Math.min(1, (RIDER_REACH - d) / 8, (d - RIDER_ARRIVED) / 3);
    } else Object.assign(at, gridToScreen(cam, c.x + 0.5, c.y + 0.5));
    if (at.x < x0 || at.x > x1 || at.y < y0 || at.y > y1) continue;
    const mark: Box = { x0: at.x - 12, y0: at.y - 2, x1: at.x + 12, y1: at.y + 8 };
    if (taken.some((b) => meets(b, mark))) continue;
    const half = ctx.measureText(c.name).width / 2 + 2;
    const name = roomFor({ x0: at.x - half, y0: at.y - 21, x1: at.x + half, y1: at.y - 2 }, [...taken, mark], wordRoom(cam), rider ? 0 : ASIDE);
    if (!name) continue;
    taken.push(mark, name);
    ctx.globalAlpha = shown;
    letter(ctx, c.name, (name.x0 + name.x1) / 2, name.y0 + 10, 3.5);
    for (const [style, wide] of [[HALO, 4], [COLOR, 1.6]] as const) {
      ford(ctx, at.x, at.y + 3, 7);
      ctx.strokeStyle = style;
      ctx.lineWidth = wide;
      ctx.stroke();
    }
  }
  ctx.restore();
}

/** Every crossing as a tick, and the names of those nearest to the view, where they have room. */
export function drawMinimapCrossings(canvas: HTMLCanvasElement, st: SimState, cam: Camera, crossings: readonly MapCrossing[], dpr: number): void {
  const ctx = crossings.length ? canvas.getContext('2d') : null;
  if (!ctx) return;
  const L = minimapLayout(st, canvas.clientWidth || 256);
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  setFont(ctx, 'label', 14);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const spots = crossings.map((c) => ({ name: c.name, ...minimapPoint(L, c.x + 0.5, c.y + 0.5) }));
  ctx.fillStyle = COLOR;
  ctx.strokeStyle = HALO;
  ctx.lineWidth = 1;
  for (const { x, y } of spots) {
    ctx.beginPath();
    ctx.rect(x - 1.5, y - 1.5, 3, 3);
    ctx.stroke();
    ctx.fill();
  }
  const off = focusOffset(cam);
  const view = worldToGrid(cam.x + off.x, cam.y + off.y);
  const away = new Map(spots.map((s, i) => [s, Math.hypot(crossings[i].x - view.x, crossings[i].y - view.y)]));
  spots.sort((a, b) => away.get(a)! - away.get(b)!);
  const taken: number[][] = [];
  for (const { name, x, y } of spots.slice(0, MINIMAP_NAMES)) {
    const half = ctx.measureText(name).width / 2 + 1;
    const cx = Math.max(half, Math.min(L.width - half, x));
    for (const cy of [y - 9, y + 9]) {
      const box = [cx - half, cy - 6, cx + half, cy + 6];
      if (cy < 6 || cy > L.height - 6 || taken.some((t) => box[0] < t[2] && box[2] > t[0] && box[1] < t[3] && box[3] > t[1])) continue;
      taken.push(box);
      letter(ctx, name, cx, cy, 2.5);
      break;
    }
  }
  ctx.restore();
}
