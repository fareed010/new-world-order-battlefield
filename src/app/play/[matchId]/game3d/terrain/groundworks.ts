/**
 * Ground on its way to a new shape. Buildings that come into sight are levelled in the order they came, on a draft of the
 * heights; from there each piece of the ground takes its new shape with all that is drawn on it, once for all of them and the
 * nearest to the camera first. As much as fits into a frame is done in it. Until a piece has its turn, whoever asks for a
 * height gets the one that is drawn: nothing floats or sinks, and a building waits for its ground (`moving`).
 */

import type { GroundArea } from '../contract';
import type { Chunk, Ground } from './ground';
import { BANK, type Heightfield, type NodeArea } from './heightfield';
import type { Site } from './tileTexture';

export interface Followers {
  /** A piece of the ground has taken its new shape: everything on it follows. */
  piece(area: NodeArea): void;
  /** All of it has. */
  done(areas: readonly NodeArea[]): void;
}

export class Groundworks {
  /** What moved since the last call of begin(), in tiles. */
  readonly moved: GroundArea[] = [];
  private draft: Float32Array | null = null;
  private readonly sites: Site[] = [];
  /** The pieces that are due, each with the areas that move it. */
  private readonly due = new Map<Chunk, NodeArea[]>();
  private finished: NodeArea[] = [];

  constructor(
    private readonly field: Heightfield,
    private readonly ground: Ground,
    private readonly followers: Followers,
  ) {}

  begin(): void {
    this.moved.length = 0;
  }

  /** Level these when there is time. */
  level(sites: readonly Site[]): void {
    this.sites.push(...sites);
  }

  /** Give way at once: `strike` digs into the heights it is given. */
  dig(strike: (heights: Float32Array) => NodeArea | null): void {
    while (this.sites.length) this.levelNext();
    const area = strike(this.heights());
    if (!area) return;
    for (const c of this.plan(area)) this.shape(c);
  }

  /** Whether the ground of a building, or right beside it, has yet to move. */
  moving(x: number, z: number, w: number, d: number): boolean {
    // The bank of a neighbour ends on the next node.
    const out = BANK + 1;
    if (this.sites.some((s) => s.x - out < x + w && s.x + s.w + out > x && s.z - out < z + d && s.z + s.d + out > z)) return true;
    const { field } = this;
    for (const areas of this.due.values())
      for (const a of areas) if (field.nodeX(a.i0) < x + w && field.nodeX(a.i1) > x && field.nodeX(a.j0) < z + d && field.nodeX(a.j1) > z) return true;
    return false;
  }

  /** One step, and more as long as another like the longest of them fits into `budgetMs`. */
  work(eye: Readonly<{ x: number; z: number }>, budgetMs: number): void {
    const begun = performance.now();
    let [now, longest] = [begun, 0];
    while (now + longest - begun <= budgetMs || now === begun) {
      if (!this.step(eye)) return;
      const then = now;
      now = performance.now();
      longest = Math.max(longest, now - then);
    }
  }

  private step(eye: Readonly<{ x: number; z: number }>): boolean {
    if (this.sites.length) this.levelNext();
    else if (this.due.size) this.shape(this.ground.nearest(this.due.keys(), eye));
    else if (this.finished.length) {
      this.followers.done(this.finished);
      this.finished = [];
    } else return this.ground.shapeSlopes();
    return true;
  }

  private heights(): Float32Array {
    return (this.draft ??= this.field.heights.slice());
  }

  private levelNext(): void {
    const { x, z, w, d } = this.sites.shift()!;
    const area = this.field.level(x, z, w, d, this.heights());
    if (area) this.plan(area);
  }

  private plan(area: NodeArea): Chunk[] {
    const touched = this.ground.chunksIn(area);
    for (const c of touched) {
      const areas = this.due.get(c);
      if (areas) areas.push(area);
      else this.due.set(c, [area]);
    }
    this.finished.push(area);
    return touched;
  }

  private shape(chunk: Chunk): void {
    const { field, ground } = this;
    // The areas of a base lie across each other: one box round them is less work than each of them.
    const a = ground.within(chunk, this.due.get(chunk)!);
    this.due.delete(chunk);
    field.take(a, this.heights());
    ground.reshape(chunk);
    this.followers.piece(a);
    this.moved.push({ x0: field.nodeX(a.i0), z0: field.nodeX(a.j0), x1: field.nodeX(a.i1), z1: field.nodeX(a.j1) });
  }
}
