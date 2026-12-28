/** Where the events on the map are, drawn over the battlefield: a label with its state, or an arrow on the edge. */

import type { MapEvent, Simulation } from '@/engine';
import type { PlayerId } from '@/shared/types';
import { clearRect, gridToScreen, type Camera } from './iso';
import { mapEventLabel } from './mapEventText';
import { named, whoIs } from './whoIs';
import { pingEdgeArrow } from './hudText';
import { CTA, INK, SHADOW, plate as slant, setFont } from './hudInk';
import type { Box } from '../game3d/hudBoxes';
import { roomFor } from './keepOut';

export const EVENT_COLOR = CTA;
export const EVENT_RGB = '242,181,68';

/** The event to go for now, or null. */
export function currentMapEvent(sim: Simulation): MapEvent | null {
  return sim.state.mapEvents.find((e) => e.overTick < 0) ?? null;
}

/** The tile to go to: the event itself, or the nearest crate still lying there. */
export function eventTile(e: MapEvent, from: { x: number; y: number }): { x: number; y: number } {
  let best: { x: number; y: number } = e;
  let near = Infinity;
  for (const c of e.crates) {
    const d = Math.hypot(c.x - from.x, c.y - from.y);
    if (c.takenBy === null && d < near) [best, near] = [c, d];
  }
  return best;
}

/** A rider this close has the prize in front of them: no label over it. */
const ARRIVED_TILES = 2;

/** A label is moved this far at most to keep clear of the HUD; beyond that only its pointer stays. */
const MOST_AWAY = 150;

/** The label nearest to (x, y) that covers nothing. False where there is no room for one. */
function plate(ctx: CanvasRenderingContext2D, cam: Camera, x: number, y: number, title: string, detail: string, taken: readonly Box[], far: number): boolean {
  setFont(ctx, 'label', 18);
  const wide = ctx.measureText(title).width;
  setFont(ctx, 'fact', 16);
  const w = Math.max(wide, ctx.measureText(detail).width) + 42;
  const { x0, y0, x1, y1 } = clearRect(cam);
  const box = roomFor({ x0: x - w / 2, y0: y, x1: x + w / 2, y1: y + 42 }, taken, { x0: x0 + 6, y0: y0 + 6, x1: x1 - 6, y1: y1 - 6 }, far);
  if (!box) return false;
  const cx = (box.x0 + box.x1) / 2;
  slant(ctx, box.x0, box.y0, w, 42, EVENT_COLOR);
  setFont(ctx, 'label', 18);
  ctx.fillStyle = EVENT_COLOR;
  ctx.fillText(title, cx + 4, box.y0 + 18);
  setFont(ctx, 'fact', 16);
  ctx.fillStyle = INK;
  ctx.fillText(detail, cx + 4, box.y0 + 34);
  return true;
}

/** A small arrow; (x, y) is its tip when it points down. */
function pointer(ctx: CanvasRenderingContext2D, x: number, y: number, angle: number, size: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.fillStyle = EVENT_COLOR;
  ctx.strokeStyle = SHADOW;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(-size * 0.65, -size * 0.7);
  ctx.lineTo(-size * 0.65, size * 0.7);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/** `ctx` is the overlay canvas; `rider`: where the ridden unit is. Its compass shows the way, so no arrow on the edge. */
export function drawMapEvents(ctx: CanvasRenderingContext2D, dpr: number, cam: Camera, sim: Simulation, me: PlayerId, rider: { x: number; y: number } | null, taken: readonly Box[]): void {
  const e = currentMapEvent(sim);
  if (!e) return;
  const { title, detail } = mapEventLabel(e, sim.tick, me, (id) => whoIs(named(sim.state.players), id));
  const at = eventTile(e, rider ?? e);
  if (rider && Math.hypot(at.x + 0.5 - rider.x, at.y + 0.5 - rider.y) < ARRIVED_TILES) return;
  const c = gridToScreen(cam, at.x + 0.5, at.y + 0.5);
  const edge = pingEdgeArrow(c.x, c.y, cam.viewW, cam.viewH, 36, clearRect(cam));
  if (edge && rider) return;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.textAlign = 'center';
  if (edge) {
    pointer(ctx, edge.x, edge.y, edge.angle, 14);
    plate(ctx, cam, edge.x - Math.cos(edge.angle) * 74, edge.y - Math.sin(edge.angle) * 40 - 17, title, detail, taken, Infinity);
  } else if (!plate(ctx, cam, c.x, c.y - 92, title, detail, taken, MOST_AWAY)) pointer(ctx, c.x, c.y - 40, Math.PI / 2, 9);
  ctx.restore();
}
