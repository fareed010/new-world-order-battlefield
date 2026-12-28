/** Words drawn on the battlefield's canvas are never written across the HUD or each other. */

import type { Box } from '../game3d/hudBoxes';
import { PLATE, setFont } from './hudInk';
import { clearRect, type Camera, type Point } from './iso';

export const meets = (a: Box, b: Box): boolean => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
const moved = (b: Box, dx: number, dy: number): Box => ({ x0: b.x0 + dx, y0: b.y0 + dy, x1: b.x1 + dx, y1: b.y1 + dy });
const GAP = 6;
/** A word is moved this far at most from what it names. */
export const MOST_AWAY = 150;
const EDGE = 6;
const LINE = 21;

/**
 * The free place nearest to `want`: inside `within` and clear of everything `taken`, at most `far` px away. Null when
 * there is none, and then nothing should be written at all.
 */
export function roomFor(want: Box, taken: readonly Box[], within: Box, far: number): Box | null {
  const inside = (b: Box) => moved(b, Math.max(within.x0 - b.x0, Math.min(0, within.x1 - b.x1)), Math.max(within.y0 - b.y0, Math.min(0, within.y1 - b.y1)));
  const off = (b: Box) => Math.hypot(b.x0 - want.x0, b.y0 - want.y0);
  let tries: Box[] = [inside(want)];
  // Past one thing in the way there may be a second and a third.
  for (let round = 0; round < 4 && tries.length; round++) {
    const next: Box[] = [];
    let best: Box | null = null;
    for (const b of tries) {
      const hit = taken.find((t) => meets(b, t));
      if (!hit) {
        if (!best || off(b) < off(best)) best = b;
        continue;
      }
      for (const [dx, dy] of [[0, hit.y0 - GAP - b.y1], [0, hit.y1 + GAP - b.y0], [hit.x0 - GAP - b.x1, 0], [hit.x1 + GAP - b.x0, 0]]) {
        const to = moved(b, dx, dy);
        const seen = inside(to);
        if (seen.x0 === to.x0 && seen.y0 === to.y0 && off(to) <= far) next.push(to);
      }
    }
    if (best) return off(best) <= far ? best : null;
    tries = next;
  }
  return null;
}

/** What is not covered by the top and the bottom row, with a little air: every word stays inside. */
export function wordRoom(cam: Camera): Box {
  const { x0, y0, x1, y1 } = clearRect(cam);
  return { x0: x0 + EDGE, y0: y0 + EDGE, x1: x1 - EDGE, y1: y1 - EDGE };
}

/** The free place nearest to (x, y) for a sign of `r` px round it, which is taken from then on; where nothing is free, (x, y) itself. */
export function signAt(cam: Camera, x: number, y: number, r: number, taken: Box[]): Point {
  const box = roomFor({ x0: x - r, y0: y - r, x1: x + r, y1: y + r }, taken, wordRoom(cam), Infinity);
  if (!box) return { x, y };
  taken.push(box);
  return { x: box.x0 + r, y: box.y0 + r };
}

/** One line on a dark plate over (x, y), or as near as there is room; its place is taken from then on. Where there is none, nothing is written. */
export function mapWord(ctx: CanvasRenderingContext2D, cam: Camera, text: string, x: number, y: number, color: string, taken: Box[], far: number = MOST_AWAY): void {
  setFont(ctx, 'label', 17);
  ctx.textAlign = 'center';
  const w = ctx.measureText(text).width + 14;
  const box = roomFor({ x0: x - w / 2, y0: y - LINE, x1: x + w / 2, y1: y }, taken, wordRoom(cam), far);
  if (!box) return;
  taken.push(box);
  ctx.fillStyle = PLATE;
  ctx.fillRect(box.x0, box.y0, w, LINE);
  ctx.fillStyle = color;
  ctx.fillText(text, (box.x0 + box.x1) / 2, box.y1 - 5);
}
