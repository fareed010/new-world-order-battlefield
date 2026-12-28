/**
 * How often the menu's scene is drawn. A slow sway looks even at 60 pictures a second and at 30, but never in between, where a sharp screen's
 * graphics chip often ends: some pictures then stay twice as long as others. So a machine that misses 60 gets 30, before the picture itself gives way.
 */

/** Beside a page's panel, where nobody watches it: still moving, at a third of the cost. */
const ASIDE = 20;
const [WHOLE, HALF] = [60, 30];
/** A frame this much longer than its turn came one beat of the screen late. */
const LATE = 1.4;
const WINDOW_MS = 2000;
/** More late frames than this share, in two windows after each other, are seen. */
const MOST_LATE = 0.04;
/** Longer is a hidden tab or something being loaded. */
const STALL_MS = 250;
/** While the menu starts, a quick machine is busy as well: once, after this long, it may try again. */
const SECOND_TRY_MS = 30_000;

export class Beat {
  /** A page stands before the scene. */
  aside = false;
  private rate: number;
  private lastMs = -1;
  private span = 0;
  private frames = 0;
  private late = 0;
  private bad = 0;
  private halvedMs: number | null = null;
  private tries = 2;

  /** `most` = pictures a second at best. */
  constructor(private readonly most: number = WHOLE) {
    this.rate = most;
  }

  /** Pictures a second now. */
  get fps(): number {
    return this.aside ? Math.min(ASIDE, this.rate) : this.rate;
  }

  /** The machine misses nothing at the full rate, or is not known to: the picture need not give way yet. */
  get whole(): boolean {
    return this.fps === WHOLE;
  }

  /** Whether it is time for the next picture. A little early counts: screens do not tick to the millisecond. */
  due(nowMs: number): boolean {
    return nowMs - this.lastMs >= 1000 / this.fps - 4;
  }

  /** One drawn picture. `settled` = nothing is loading. */
  drawn(nowMs: number, settled: boolean): void {
    const gap = nowMs - this.lastMs;
    this.lastMs = nowMs;
    if (this.halvedMs !== null && this.tries > 0 && !this.aside && nowMs - this.halvedMs > SECOND_TRY_MS) {
      this.rate = this.most;
      this.halvedMs = null;
      return this.clear();
    }
    if (!settled || !this.whole || gap <= 0 || gap > STALL_MS) return this.clear();
    this.span += gap;
    this.frames++;
    if (gap > (LATE * 1000) / WHOLE) this.late++;
    if (this.span < WINDOW_MS) return;
    this.bad = this.late > this.frames * MOST_LATE ? this.bad + 1 : 0;
    this.span = this.frames = this.late = 0;
    if (this.bad < 2) return;
    this.bad = 0;
    this.tries--;
    this.rate = HALF;
    this.halvedMs = nowMs;
  }

  private clear(): void {
    this.span = this.frames = this.late = this.bad = 0;
  }
}
