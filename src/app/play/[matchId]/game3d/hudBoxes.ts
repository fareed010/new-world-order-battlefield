/** What the HUD covers, for whoever writes on the battlefield or the globe. */

export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

const MEASURE_MS = 400;

/** Where the parts of the HUD that carry `data-keep` stand, measured a few times a second. */
export class HudBoxes {
  private boxes: readonly Box[] = [];
  private atMs = -Infinity;

  at(nowMs: number): readonly Box[] {
    if (nowMs - this.atMs < MEASURE_MS) return this.boxes;
    this.atMs = nowMs;
    this.boxes = [...document.querySelectorAll('[data-keep]')].flatMap((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? [{ x0: r.left, y0: r.top, x1: r.right, y1: r.bottom }] : [];
    });
    return this.boxes;
  }
}
