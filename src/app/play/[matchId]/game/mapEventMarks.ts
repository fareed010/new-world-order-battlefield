/** Where the events on the map are, drawn over the battlefield: a label with its state, or an arrow on the edge. */

import type { MapEvent, Simulation } from '@/engine';
import type { PlayerId } from '@/shared/types';
import { clearRect, gridToScreen, type Camera } from './iso';
import { mapEventLabel } from './mapEventText';
import { pingEdgeArrow } from './hudText';

export const EVENT_COLOR = '#f2b544';
export const EVENT_RGB = '242,181,68';
const FONT = 'ui-monospace, monospace';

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

function plate(ctx: CanvasRenderingContext2D, cam: Camera, x: number, y: number, title: string, detail: string): void {
  ctx.font = `700 12px ${FONT}`;
  const wide = ctx.measureText(title).width;
  ctx.font = `500 11px ${FONT}`;
  const w = Math.max(wide, ctx.measureText(detail).width) + 16;
  // Clear of the panels round the battlefield.
  const { x0, y0, x1, y1 } = clearRect(cam);
  const cx = Math.max(x0 + w / 2 + 6, Math.min(x1 - w / 2 - 6, x));
  const cy = Math.max(y0 + 6, Math.min(y1 - 40, y));
  ctx.fillStyle = 'rgba(8,11,14,0.78)';
  ctx.fillRect(cx - w / 2, cy, w, 34);
  ctx.fillStyle = EVENT_COLOR;
  ctx.fillRect(cx - w / 2, cy, w, 2);
  ctx.font = `700 12px ${FONT}`;
  ctx.fillText(title, cx, cy + 15);
  ctx.font = `500 11px ${FONT}`;
  ctx.fillStyle = '#e8e4d8';
  ctx.fillText(detail, cx, cy + 28);
}

/** `ctx` is the overlay canvas; `rider`: where the ridden unit is. Its compass shows the way, so no arrow on the edge. */
export function drawMapEvents(ctx: CanvasRenderingContext2D, dpr: number, cam: Camera, sim: Simulation, me: PlayerId, rider: { x: number; y: number } | null): void {
  const e = currentMapEvent(sim);
  if (!e) return;
  const { title, detail } = mapEventLabel(e, sim.tick, me, (id) => sim.findPlayer(id)?.name ?? id);
  const at = eventTile(e, rider ?? e);
  if (rider && Math.hypot(at.x + 0.5 - rider.x, at.y + 0.5 - rider.y) < ARRIVED_TILES) return;
  const c = gridToScreen(cam, at.x + 0.5, at.y + 0.5);
  const edge = pingEdgeArrow(c.x, c.y, cam.viewW, cam.viewH, 36, clearRect(cam));
  if (edge && rider) return;
  ctx.save();
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.textAlign = 'center';
  if (edge) {
    ctx.save();
    ctx.translate(edge.x, edge.y);
    ctx.rotate(edge.angle);
    ctx.fillStyle = EVENT_COLOR;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(14, 0);
    ctx.lineTo(-9, -10);
    ctx.lineTo(-9, 10);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
    plate(ctx, cam, edge.x - Math.cos(edge.angle) * 74, edge.y - Math.sin(edge.angle) * 40 - 17, title, detail);
  } else plate(ctx, cam, c.x, c.y - 92, title, detail);
  ctx.restore();
}
