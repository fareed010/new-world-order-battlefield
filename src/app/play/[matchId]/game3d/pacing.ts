/**
 * How much of the picture a machine is asked to draw. It gives way in steps while frames come too slowly and
 * takes a step back when they have been quick for a while. Loading stalls are not slowness: a window counts by
 * its middle frame, and it takes two slow windows in a row.
 */

export interface Effort {
  /** Share of the full resolution. */
  readonly resolution: number;
  /** What modules leave out: 0 nothing, 1 bloom and ambient occlusion, 2 also fine shadows and smooth edges. */
  readonly lighten: 0 | 1 | 2;
}

export const EFFORTS: readonly Effort[] = [
  { resolution: 1, lighten: 0 },
  { resolution: 0.85, lighten: 0 },
  { resolution: 0.85, lighten: 1 },
  { resolution: 0.75, lighten: 2 },
  { resolution: 0.6, lighten: 2 },
  { resolution: 0.5, lighten: 2 },
];

const WINDOW_MS = 1200;
/** Frames further apart than this are a hidden tab or a stall: the window starts over. */
const HITCH_MS = 250;
const SLOW_WINDOWS = 2;
const QUICK_WINDOWS = 8;
/** Going up again is tried this often: a machine that then slows down has had its answer. */
const MAX_RAISES = 2;

export class Pacer {
  step = 0;
  private readonly gaps: number[] = [];
  private span = 0;
  private lastMs = -1;
  private slow = 0;
  private quick = 0;
  private raises = 0;

  /** `slowFps` = below this the picture gives way. */
  constructor(private readonly slowFps: number) {}

  get effort(): Effort {
    return EFFORTS[this.step];
  }

  /** One drawn frame. `settled` = nothing is loading or flying in. True when the effort changed. */
  frame(nowMs: number, settled: boolean): boolean {
    const gap = nowMs - this.lastMs;
    this.lastMs = nowMs;
    if (!settled || gap <= 0 || gap > HITCH_MS) {
      this.gaps.length = this.span = 0;
      return false;
    }
    this.gaps.push(gap);
    this.span += gap;
    if (this.span < WINDOW_MS) return false;
    const middle = this.gaps.sort((a, b) => a - b)[this.gaps.length >> 1];
    this.gaps.length = this.span = 0;
    if (middle > 1000 / this.slowFps) {
      this.quick = 0;
      if (++this.slow < SLOW_WINDOWS || this.step === EFFORTS.length - 1) return false;
      this.slow = 0;
      this.step++;
      return true;
    }
    this.slow = 0;
    if (this.step === 0 || this.raises >= MAX_RAISES || ++this.quick < QUICK_WINDOWS) return false;
    this.quick = 0;
    this.raises++;
    this.step--;
    return true;
  }
}
