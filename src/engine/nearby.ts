/**
 * Which entities may be near a point, for the searches of idle units (Simulation.acquireTarget): by squares of the map, so a unit
 * does not measure its distance to everybody on Earth.
 *
 * It holds where everybody stood when it was built and lives no longer than one round of Simulation.updateUnits. In a round a unit moves less than
 * NEARBY_SLACK (src/engine/__checks__/nearby.ts); `around` looks that much further, so it never misses one. It may return more than asked for: the
 * caller measures. Its order is not the order of the entity list.
 */

import { SUBTILES_PER_TILE as S } from '@/config/units';
import type { Entity } from './types';

/** Side of a square, subtiles. */
const CELL = 8 * S;
/** No unit gets this far in its turn, subtiles. */
export const NEARBY_SLACK = S;

export class Nearby {
  private readonly cols: number;
  private readonly rows: number;
  /** Where each square's entities start in `items`; one more entry than squares. */
  private readonly starts: Int32Array;
  private readonly items: Entity[] = [];
  /** The widest footprint, subtiles: a building is filed under its top-left corner. */
  private widest = 0;
  private readonly found: Entity[] = [];

  constructor(width: number, height: number) {
    this.cols = Math.ceil((width * S) / CELL);
    this.rows = Math.ceil((height * S) / CELL);
    this.starts = new Int32Array(this.cols * this.rows + 1);
  }

  build(entities: readonly Entity[]): this {
    const { starts, items } = this;
    starts.fill(0);
    items.length = entities.length;
    this.widest = 0;
    for (const e of entities) {
      starts[this.cellOf(e)]++;
      if (e.kind === 'structure') this.widest = Math.max(this.widest, e.tileW * S, e.tileH * S);
    }
    // To the end of each square, then filled from the back: each start ends up where its square begins.
    for (let c = 1; c < starts.length; c++) starts[c] += starts[c - 1];
    for (let k = entities.length - 1; k >= 0; k--) items[--starts[this.cellOf(entities[k])]] = entities[k];
    return this;
  }

  /** Everybody with a point within `reach` subtiles of (x, y), and some others. The array is used again by the next call. */
  around(x: number, y: number, reach: number): readonly Entity[] {
    const { found, items, starts, cols } = this;
    found.length = 0;
    const far = reach + NEARBY_SLACK;
    const x0 = this.col(x - far - this.widest);
    const x1 = this.col(x + far);
    const y1 = this.row(y + far);
    for (let cy = this.row(y - far - this.widest); cy <= y1; cy++) {
      const end = starts[cy * cols + x1 + 1];
      for (let k = starts[cy * cols + x0]; k < end; k++) found.push(items[k]);
    }
    return found;
  }

  private cellOf(e: Entity): number {
    return this.row(e.y) * this.cols + this.col(e.x);
  }

  private col(x: number): number {
    return Math.max(0, Math.min(this.cols - 1, Math.floor(x / CELL)));
  }

  private row(y: number): number {
    return Math.max(0, Math.min(this.rows - 1, Math.floor(y / CELL)));
  }
}
