/**
 * The models that a rider sees from within. One takes 25 ms to build and on a weak machine 100: they are built in a worker as soon
 * as the player has a unit of the kind, so that they are there when he gets on.
 */

import { inWorker, nextFrame } from '../offthread';
import type { UnitBatch } from './batch';
import { geometryOf, type InsideJob, type Shape } from './forge';
import type { ShapeId } from './models';

type Build = (jobs: readonly InsideJob[], stop: AbortSignal) => Promise<Shape[]>;
const away: Build = (jobs, stop) => inWorker(() => new Worker(new URL('./insides.worker.ts', import.meta.url), { type: 'module' }), jobs, stop);

export class Insides {
  /** Asked for once, whatever became of it. */
  private readonly asked = new Set<UnitBatch>();
  private waiting: [ShapeId, UnitBatch][] = [];
  private busy = false;
  private readonly stop = new AbortController();

  constructor(private readonly build: Build = away) {}

  want(id: ShapeId, batch: UnitBatch): void {
    if (this.asked.has(batch)) return;
    this.asked.add(batch);
    this.waiting.push([id, batch]);
    if (!this.busy) void this.work();
  }

  private async work(): Promise<void> {
    this.busy = true;
    try {
      while (this.waiting.length > 0) {
        // Whoever else is asked for in this frame goes with it.
        await nextFrame();
        const now = this.waiting.splice(0);
        const shapes = await this.build(now.map(([id, batch]) => ({ id, outside: batch.outside })), this.stop.signal);
        for (const [i, [, batch]] of now.entries()) {
          await nextFrame();
          if (this.stop.signal.aborted) return;
          batch.furnish(geometryOf(shapes[i]));
        }
      }
    } catch (e) {
      // Without workers a model is built when its rider arrives.
      if (!this.stop.signal.aborted) console.error('[units] models from within:', e);
    } finally {
      this.busy = false;
    }
  }

  dispose(): void {
    this.stop.abort(new DOMException('disposed', 'AbortError'));
  }
}
