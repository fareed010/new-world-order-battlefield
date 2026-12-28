/**
 * How much of the picture a machine is asked to draw. It gives way in steps while frames come too slowly and
 * takes a step back when they have been quick for a while. Loading stalls are not slowness: a window counts by
 * its frames without the slowest tenth, and it takes two slow windows in a row. The middle frame alone would not do: a
 * screen shows a late frame one beat later, so 42 frames a second are mostly frames that were in time. A few late frames
 * in every window are felt too, though the rate hardly tells of them: for those it gives way once.
 *
 * What it gives depends on what is slow. Fewer pixels are no help to a processor that cannot send off its frame in time:
 * there the scripts are spared first, and the picture stays sharp.
 */

import type { Spare } from './contract';

export interface Effort {
  /** Share of the full resolution. */
  readonly resolution: number;
  /** What modules leave out: 0 nothing, 1 bloom and ambient occlusion, 2 also fine shadows, half the grass and steps of the mist. */
  readonly lighten: 0 | 1 | 2;
  /** Edges smoothed by more than one sample a pixel, where the quality has it. */
  readonly smooth: boolean;
  /** How much work the processor is spared: see Module3D.spare. */
  readonly spare: Spare;
}

const MOST_SPARED: Spare = 2;

/**
 * In the order of what each saves for what it spoils, measured with `npm run test:long -- --costs`. Nearly all of a frame
 * is ground and its shadow, paid by the pixel: a tenth less resolution hardly shows and saves most, while bloom and grass
 * save next to nothing. Every step has to save enough to be felt, or a slow machine waits for help through it.
 */
export const EFFORTS: readonly Effort[] = [
  { resolution: 1, lighten: 0, smooth: true, spare: 0 },
  { resolution: 0.9, lighten: 0, smooth: true, spare: 0 },
  { resolution: 0.75, lighten: 1, smooth: true, spare: 0 },
  { resolution: 0.6, lighten: 2, smooth: false, spare: 0 },
];
/** From here on, the Low quality would have been the better start. */
const STRUGGLE_STEP = 3;
/** A match shorter than this says nothing about the machine. */
const TELLING_MS = 60_000;

const WINDOW_MS = 1200;
/** Frames further apart than this are a hidden tab or a stall: the window starts over. */
const HITCH_MS = 250;
const SLOW_WINDOWS = 2;
const USUAL_SHARE = 0.9;
/** A frame this long after the one before missed its turn on any usual screen; a window with this share of them is felt to stutter. */
const LATE_MS = 25;
const LATE_SHARE = 0.03;
/** So many more such windows than smooth ones, and the picture gives way. */
const LATE_WINDOWS = 4;
/** The scripts of a frame take this share of the time between two: the processor is what is slow. The rest of its time goes to the page and the browser. */
const BUSY_SHARE = 0.5;
/** Share of a capped rate that still counts as keeping up with it. */
const CAP_SLACK = 0.8;
/** Quick windows before a step back up. Each time that turns out too much soon after, the next wait is three times as long. */
const QUICK_WINDOWS = 8;
const PATIENCE_GROWTH = 3;
const MOST_QUICK_WINDOWS = 240;
/** A step back up that has held for this many windows was right. */
const HELD_WINDOWS = 20;

export class Pacer {
  /** What was given so far, the last on top: it comes back in the opposite order. */
  private readonly given: ('pixels' | 'scripts')[] = [];
  private readonly gaps: number[] = [];
  private span = 0;
  private worked = 0;
  private lastMs = -1;
  private cap: number | null = null;
  private slow = 0;
  private late = 0;
  private quick = 0;
  private patience = QUICK_WINDOWS;
  /** Windows since the last step up; null = the step now in use was not reached that way. */
  private sinceRaise: number | null = null;
  private judgedMs = 0;
  private struggledMs = 0;

  /** `slowFps` = below this the picture gives way. `spared` = what the processor is spared from the start. */
  constructor(
    private readonly slowFps: number,
    private readonly spared: Spare = 0,
  ) {}

  /** Steps given in all. */
  get step(): number {
    return this.given.length;
  }

  get effort(): Effort {
    const pixels = this.count('pixels');
    return { ...EFFORTS[pixels], spare: (this.spared + this.step - pixels) as Spare };
  }

  /** Nothing is left to give. */
  get spent(): boolean {
    return this.count('pixels') === EFFORTS.length - 1;
  }

  /** Most of the match was more than this machine could draw. */
  get struggled(): boolean {
    return this.judgedMs >= TELLING_MS && this.struggledMs > this.judgedMs / 2;
  }

  /**
   * One drawn frame. `settled` = nothing is loading or flying in. `cap` = the most frames a second that are asked for
   * now, null for all the screen shows. `workMs` = how long the scripts of the frame before took. True when the effort changed.
   */
  frame(nowMs: number, settled: boolean, cap: number | null = null, workMs = 0): boolean {
    const gap = nowMs - this.lastMs;
    this.lastMs = nowMs;
    const recapped = cap !== this.cap;
    this.cap = cap;
    if (!settled || recapped || gap <= 0 || gap > HITCH_MS) {
      this.startWindow();
      return false;
    }
    this.gaps.push(gap);
    this.span += gap;
    this.worked += workMs;
    if (this.span < WINDOW_MS) return false;
    this.judgedMs += this.span;
    if (this.step >= STRUGGLE_STEP) this.struggledMs += this.span;
    const busy = this.worked >= this.span * BUSY_SHARE;
    const stutters = this.gaps.filter((g) => g > LATE_MS).length >= this.gaps.length * LATE_SHARE;
    const usual = this.gaps.sort((a, b) => a - b).slice(0, Math.ceil(this.gaps.length * USUAL_SHARE));
    const pace = usual.reduce((sum, g) => sum + g, 0) / usual.length;
    this.startWindow();
    if (this.sinceRaise !== null && ++this.sinceRaise > HELD_WINDOWS) {
      this.sinceRaise = null;
      this.patience = QUICK_WINDOWS;
    }
    // Held to less than a quick machine shows, the frames tell only of slowness.
    const held = cap !== null && cap * CAP_SLACK < this.slowFps;
    if (pace > 1000 / (held ? cap * CAP_SLACK : this.slowFps)) {
      this.quick = 0;
      if (++this.slow < SLOW_WINDOWS || !this.give(busy)) return false;
      if (this.sinceRaise !== null) this.patience = Math.min(MOST_QUICK_WINDOWS, this.patience * PATIENCE_GROWTH);
      this.sinceRaise = null;
      return true;
    }
    this.slow = 0;
    if (held) return false;
    if (this.step === 0) {
      this.late = Math.max(0, this.late + (stutters ? 1 : -1));
      if (this.late < LATE_WINDOWS || !this.give(busy)) return false;
      // The rate was good all along, so a good rate says nothing: the whole picture is tried again only after minutes.
      this.patience = MOST_QUICK_WINDOWS;
      this.sinceRaise = null;
      return true;
    }
    if (++this.quick < this.patience) return false;
    this.quick = 0;
    this.given.pop();
    this.sinceRaise = 0;
    return true;
  }

  private count(what: 'pixels' | 'scripts'): number {
    return this.given.filter((g) => g === what).length;
  }

  private startWindow(): void {
    this.gaps.length = this.span = this.worked = 0;
  }

  private give(busy: boolean): boolean {
    const what = busy && this.effort.spare < MOST_SPARED ? 'scripts' : 'pixels';
    if (what === 'pixels' && this.spent) return false;
    this.given.push(what);
    this.slow = this.late = this.quick = 0;
    return true;
  }
}
