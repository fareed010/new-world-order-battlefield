/** Words drawn on the battlefield's canvas are never written across the HUD or each other. */

import type { Box } from '../game3d/hudBoxes';

export const meets = (a: Box, b: Box): boolean => a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;
const moved = (b: Box, dx: number, dy: number): Box => ({ x0: b.x0 + dx, y0: b.y0 + dy, x1: b.x1 + dx, y1: b.y1 + dy });
const GAP = 6;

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
