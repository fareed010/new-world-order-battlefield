/** How far a camera boom can reach back from its pivot before it meets the ground or a building. */

export interface Block {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** Height of its roof in the world. */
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

/** `dir` is the look direction (unit length); the boom runs the other way. `floor` = lowest height allowed at a point. */
export function boomReach(pivot: Point3, dir: Point3, length: number, blocks: readonly Block[], count: number, floor: (x: number, z: number) => number): number {
  for (let d = STEP; ; d += STEP) {
    const at = Math.min(d, length);
    const x = pivot.x - dir.x * at;
    const y = pivot.y - dir.y * at;
    const z = pivot.z - dir.z * at;
    let hit = y < floor(x, z);
    for (let i = 0; i < count && !hit; i++) {
      const b = blocks[i];
      hit = y < b.top && x > b.x0 - SKIN && x < b.x1 + SKIN && z > b.z0 - SKIN && z < b.z1 + SKIN;
    }
    if (hit) return Math.max(Math.min(SHORTEST, length), at - STEP);
    if (at === length) return length;
  }
}
