/** Where the command view has to stand, and how near, so that a whole fight is in the picture. */

import { PX_PER_TILE, clearRect, commandPitch, type Camera, type Point } from './iso';

/** Free tiles round the outermost units, and share of the clear view a fight may fill. */
const MARGIN = 1.2;
const FILL = 0.94;
/** Units this far (tiles) from the call for help belong to the same fight, and to one another. */
const REACH = 9;
const NEXT = 5.5;

/** Those of `units` that belong to the fight at `at`: near it, or near another who does. */
export function fightAt<T extends Point>(units: readonly T[], at: Point): T[] {
  const rest = new Set(units);
  const fight: T[] = [];
  const near = (p: Point, room: number) => {
    for (const u of rest) {
      if (Math.hypot(u.x - p.x, u.y - p.y) > room) continue;
      rest.delete(u);
      fight.push(u);
    }
  };
  near(at, REACH);
  for (let i = 0; i < fight.length; i++) near(fight[i], NEXT);
  return fight;
}

/** Middle of the points, and the zoom at which all of them fit into the part of the view no panel covers. */
export function frameOf(points: readonly Point[], cam: Camera, limits: { min: number; max: number }): { x: number; y: number; zoom: number } {
  // The view looks along the map's diagonal: across the picture is x - y, into it x + y.
  let [a0, a1, b0, b1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const p of points) {
    const [a, b] = [(p.x - p.y) * Math.SQRT1_2, (p.x + p.y) * Math.SQRT1_2];
    [a0, a1, b0, b1] = [Math.min(a0, a), Math.max(a1, a), Math.min(b0, b), Math.max(b1, b)];
  }
  const r = clearRect(cam);
  const wide = ((r.x1 - r.x0) * FILL) / (a1 - a0 + 2 * MARGIN);
  let zoom = limits.max;
  // The nearer, the flatter the view: the depth of the fight is measured at the zoom it asks for.
  for (let i = 0; i < 4; i++) {
    const deep = ((r.y1 - r.y0) * FILL) / ((b1 - b0 + 2 * MARGIN) * Math.sin(commandPitch(zoom)));
    zoom = Math.min(limits.max, Math.max(limits.min, Math.min(wide, deep) / PX_PER_TILE));
  }
  const [a, b] = [(a0 + a1) / 2, (b0 + b1) / 2];
  return { x: (b + a) * Math.SQRT1_2, y: (b - a) * Math.SQRT1_2, zoom };
}
