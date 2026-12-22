/** What the camera may not enter, and how far a boom reaches back from its pivot before it meets some of it. */

export interface Block {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Height of its roof in the world. */
  top: number;
}

/** Another unit: a box turned with its hull. */
export interface Hull {
  x: number;
  z: number;
  /** Cosine and sine of its yaw. */
  c: number;
  s: number;
  /** Half its length and width. */
  long: number;
  wide: number;
  base: number;
  top: number;
}

interface Point3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

const STEP = 0.08;
/** The camera keeps this far off a wall behind it. */
const SKIN = 0.1;
const SHORTEST = 0.35;

export function insideBlock(b: Block, x: number, y: number, z: number): boolean {
  return y < b.top && x > b.x0 - SKIN && x < b.x1 + SKIN && z > b.z0 - SKIN && z < b.z1 + SKIN;
}

export function insideHull(h: Hull, x: number, y: number, z: number): boolean {
  if (y > h.top + SKIN || y < h.base - SKIN) return false;
  const [dx, dz] = [x - h.x, z - h.z];
  return Math.abs(dx * h.c + dz * h.s) < h.long + SKIN && Math.abs(dz * h.c - dx * h.s) < h.wide + SKIN;
}

/** `dir` is the look direction (unit length); the boom runs the other way. `floor` = lowest height allowed at a point. */
export function boomReach(
  pivot: Point3,
  dir: Point3,
  length: number,
  blocks: readonly Block[],
  count: number,
  floor: (x: number, z: number) => number,
  shortest = SHORTEST,
): number {
  for (let d = STEP; ; d += STEP) {
    const at = Math.min(d, length);
    const x = pivot.x - dir.x * at;
    const y = pivot.y - dir.y * at;
    const z = pivot.z - dir.z * at;
    let hit = y < floor(x, z);
    for (let i = 0; i < count && !hit; i++) hit = insideBlock(blocks[i], x, y, z);
    if (hit) return Math.max(Math.min(shortest, length), at - STEP);
    if (at === length) return length;
  }
}

/** The same against other units. One the pivot is already in (units may overlap) does not stop it. */
export function reachPastHulls(pivot: Point3, dir: Point3, length: number, hulls: readonly Hull[], count: number): number {
  let reach = length;
  for (let i = 0; i < count; i++) {
    const h = hulls[i];
    if (insideHull(h, pivot.x, pivot.y, pivot.z)) continue;
    for (let d = STEP; d < reach + STEP; d += STEP) {
      const at = Math.min(d, reach);
      if (!insideHull(h, pivot.x - dir.x * at, pivot.y - dir.y * at, pivot.z - dir.z * at)) continue;
      reach = Math.max(Math.min(SHORTEST, length), at - STEP);
      break;
    }
  }
  return reach;
}

/** Height at which a point in one of these units is clear of it; the point's own height when it is in none. */
export function clearOfHulls(hulls: readonly Hull[], count: number, x: number, y: number, z: number): number {
  for (let i = 0; i < count; i++) if (insideHull(hulls[i], x, y, z)) y = Math.max(y, hulls[i].top + SKIN);
  return y;
}
