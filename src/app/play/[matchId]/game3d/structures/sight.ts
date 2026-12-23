/** Smoke of buildings stands aside where a unit is behind it: the player must be able to see what he fights with. */

/** Units looked after at once. */
const MOST_UNITS = 96;
/** What is left of a column straight in front of a unit. */
export const PARTED = 0.22;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Shortest distance between the line from (ax, ay, az) to (bx, by, bz) and the one from (cx, cy, cz) to (dx, dy, dz). */
export function gap(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, dx: number, dy: number, dz: number): number {
  const [ux, uy, uz] = [bx - ax, by - ay, bz - az];
  const [vx, vy, vz] = [dx - cx, dy - cy, dz - cz];
  const [wx, wy, wz] = [ax - cx, ay - cy, az - cz];
  const a = Math.max(1e-6, ux * ux + uy * uy + uz * uz);
  const e = Math.max(1e-6, vx * vx + vy * vy + vz * vz);
  const b = ux * vx + uy * vy + uz * vz;
  const c = ux * wx + uy * wy + uz * wz;
  const f = vx * wx + vy * wy + vz * wz;
  const denom = a * e - b * b;
  let s = denom > 1e-6 ? clamp01((b * f - c * e) / denom) : 0;
  const t = clamp01((b * s + f) / e);
  s = clamp01((b * t - c) / a);
  return Math.hypot(wx + ux * s - vx * t, wy + uy * s - vy * t, wz + uz * s - vz * t);
}

export class Sight {
  private readonly at = new Float32Array(MOST_UNITS * 3);
  private n = 0;
  private x = 0;
  private y = 0;
  private z = 0;

  begin(eye: { readonly x: number; readonly y: number; readonly z: number }): void {
    this.n = 0;
    this.x = eye.x;
    this.y = eye.y;
    this.z = eye.z;
  }

  watch(x: number, y: number, z: number): void {
    if (this.n === MOST_UNITS) return;
    const i = this.n++ * 3;
    this.at[i] = x;
    this.at[i + 1] = y;
    this.at[i + 2] = z;
  }

  /** How much of a column from (x, y, z) to (tx, ty, tz), `r` wide to each side, may be drawn: 1 with nobody behind it. */
  through(x: number, y: number, z: number, tx: number, ty: number, tz: number, r: number): number {
    let near = Infinity;
    for (let i = 0; i < this.n * 3; i += 3) near = Math.min(near, gap(this.x, this.y, this.z, this.at[i], this.at[i + 1], this.at[i + 2], x, y, z, tx, ty, tz));
    // By distance and not by yes or no: it opens and closes as smoothly as things move.
    const t = clamp01((near - r) / (r + 0.3));
    return PARTED + (1 - PARTED) * t * t * (3 - 2 * t);
  }
}
