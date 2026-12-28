/**
 * Where the flag of an army stands on the war map: close to its troops, where it hides neither another flag nor, if there is room, the
 * marks of the bases. Pure but for its memory.
 */

/** From the troops to the nearest edge of their flag, px. */
export const STAFF_MOST = 40;
const STAFFS = [15, 23, 31, STAFF_MOST] as const;
/** After so long a flag looks for a better place again. */
const REST_MS = 8_000;
/** What a px² under the flag costs. Another flag is never covered while there is any other place. */
const COST = { flag: 1_000, hidden: 100, mark: 1 } as const;
/** A new place keeps so many px clear of flags and panels: troops that march a step do not lose it again at once. */
const CLEAR = 2;
/** A place further from the troops, or less like a flag, is worth so many px² of a covered mark. */
const FAR = 30;

export type Box = readonly [x0: number, y0: number, x1: number, y1: number];
/** Four numbers for each rectangle that is taken, as in names.ts. */
type Boxes = readonly number[];

/** The upper left corner of the flag round its foot, straight up first: `s` is the length of the staff. */
const PLACES: readonly ((w: number, h: number, s: number) => readonly [dx: number, dy: number])[] = [
  (w, h, s) => [-w / 2, -s - h],
  (_, h, s) => [2, -s - h],
  (w, h, s) => [-w - 2, -s - h],
  (_, h, s) => [s, -h / 2],
  (w, h, s) => [-s - w, -h / 2],
  (_, __, s) => [2, s],
  (w, _, s) => [-w - 2, s],
  (w, _, s) => [-w / 2, s],
];

const covered = ([x0, y0, x1, y1]: Box, boxes: Boxes): number => {
  let sum = 0;
  for (let i = 0; i < boxes.length; i += 4) sum += Math.max(0, Math.min(x1, boxes[i + 2]) - Math.max(x0, boxes[i])) * Math.max(0, Math.min(y1, boxes[i + 3]) - Math.max(y0, boxes[i + 1]));
  return sum;
};

export interface Ground {
  readonly viewW: number;
  readonly viewH: number;
  /** Panels of the HUD. */
  readonly hud: Boxes;
  /** Bases, ships and launchers. */
  readonly marks: Boxes;
  /** Flags that stand already. */
  readonly flags: Boxes;
}

export class FlagPlaces<K extends object> {
  private readonly held = new WeakMap<K, { place: number; sinceMs: number }>();

  /** A flag of `w` by `h` px for troops at `x`, `y`. It keeps its place while that is as good as it was, so that nothing passing by makes it jump. */
  put(army: K, x: number, y: number, w: number, h: number, on: Ground, nowMs: number): Box {
    const at = (n: number): Box => {
      const [dx, dy] = PLACES[n % PLACES.length](w, h, STAFFS[Math.floor(n / PLACES.length)]);
      return [x + dx, y + dy, x + dx + w, y + dy + h];
    };
    const costOf = (n: number): number => {
      const b = at(n);
      const seen: Box = [Math.max(0, b[0]), Math.max(0, b[1]), Math.min(on.viewW, b[2]), Math.min(on.viewH, b[3])];
      const off = w * h - Math.max(0, seen[2] - seen[0]) * Math.max(0, seen[3] - seen[1]);
      const wide: Box = [b[0] - CLEAR, b[1] - CLEAR, b[2] + CLEAR, b[3] + CLEAR];
      return covered(b, on.flags) * COST.flag + covered(wide, on.flags) * COST.hidden + (covered(wide, on.hud) + off) * COST.hidden + covered(b, on.marks) * COST.mark + FAR * Math.floor(n / PLACES.length) + (n % PLACES.length) * 2;
    };
    const was = this.held.get(army);
    if (was && nowMs - was.sinceMs < REST_MS && covered(at(was.place), on.flags) === 0 && covered(at(was.place), on.hud) === 0) return at(was.place);
    let best = 0;
    let least = Infinity;
    for (let n = 0; n < PLACES.length * STAFFS.length; n++) {
      const cost = costOf(n);
      if (cost < least) [best, least] = [n, cost];
    }
    this.held.set(army, { place: best, sinceMs: nowMs });
    return at(best);
  }
}
