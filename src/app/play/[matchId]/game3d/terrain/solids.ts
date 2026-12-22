/** The space that houses, walls and other things take up: how high each stands over every point of its own plot. */

/** A plot is a square of cells round the middle of its thing, wide enough for the largest house. */
const CELLS = 22;
const CELL = 1 / 16;
const HALF = (CELLS * CELL) / 2;
/** A thing counts as this much wider than it is, so that nothing beside it cuts into it. */
const SKIN = 0.07;
/** Heights are kept in steps of this many tiles. */
const STEP = 0.01;
/** Most that is left standing of what has come down. */
const RUBBLE = 0.24;

interface Plot {
  readonly x: number;
  readonly z: number;
  readonly cos: number;
  readonly sin: number;
  readonly tops: Uint8Array;
}

export class Solids {
  private readonly plots = new Map<number, Plot>();

  /** Thing `id` takes up room, standing at x, z and turned by `yaw`. */
  begin(id: number, x: number, z: number, yaw: number): void {
    if (!this.plots.has(id)) this.plots.set(id, { x, z, cos: Math.cos(yaw), sin: Math.sin(yaw), tops: new Uint8Array(CELLS * CELLS) });
  }

  /** One of its faces, in the thing's own axes, on ground that rises by `climb` along x. */
  cover(id: number, face: readonly (readonly [number, number, number])[], climb: number): void {
    const plot = this.plots.get(id);
    if (!plot) return;
    let [x0, z0, x1, z1, top] = [Infinity, Infinity, -Infinity, -Infinity, 0];
    for (const [x, y, z] of face) {
      [x0, x1, z0, z1] = [Math.min(x0, x), Math.max(x1, x), Math.min(z0, z), Math.max(z1, z)];
      top = Math.max(top, y + x * climb);
    }
    const cell = (v: number) => Math.max(0, Math.min(CELLS - 1, Math.floor((v + HALF) / CELL)));
    const height = Math.min(255, Math.ceil(top / STEP));
    for (let j = cell(z0 - SKIN); j <= cell(z1 + SKIN); j++)
      for (let i = cell(x0 - SKIN); i <= cell(x1 + SKIN); i++) plot.tops[j * CELLS + i] = Math.max(plot.tops[j * CELLS + i], height);
  }

  /** Height of thing `id` over its own foot at a point of the map; 0 beside it. */
  over(id: number, x: number, z: number, fallen: boolean): number {
    const plot = this.plots.get(id);
    if (!plot) return 0;
    const [dx, dz] = [x - plot.x, z - plot.z];
    const i = Math.floor((plot.cos * dx + plot.sin * dz + HALF) / CELL);
    const j = Math.floor((plot.cos * dz - plot.sin * dx + HALF) / CELL);
    if (i < 0 || j < 0 || i >= CELLS || j >= CELLS) return 0;
    const top = plot.tops[j * CELLS + i] * STEP;
    return fallen ? Math.min(top, RUBBLE) : top;
  }
}
