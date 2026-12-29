/**
 * A scripted pilot for FPV drones, for the checks and the browser tests. It knows only the picture as it was 200 to 300 ms ago: the box and
 * where in it, the arrow at the rim, the distance, roughly which way a vehicle faces, the button. It moves its hand in strokes, as people do:
 * look, wait for what the last stroke did, correct; each stroke is off by some percent, and the hand trembles.
 */

export type Hand = 'mouse' | 'thumb' | 'pad';

/** What stands in the goggles. */
export interface Glance {
  /** Radians from the look to the target, right positive; the target is in the picture. */
  aside: number;
  on: boolean;
  tiles: number;
  /** Seconds to contact. */
  to: number;
  /** Radians from the drone's side of the target to its front (0 = it faces the drone). */
  aspect: number;
  open: boolean;
  flying: boolean;
  committed: boolean;
}

export interface Acts {
  /** Radians in this frame, to be made with the real device. */
  yaw: number;
  fire: boolean;
  boost: boolean;
}

/** The browser tests send its source to the page: it may use nothing outside itself. */
export class DroneRobot {
  /** Fastest the hand turns the look (radians/s), error of a stroke, tremble (radians), pause between strokes (s). */
  private static readonly HANDS: Record<Hand, { fast: number; off: number; shake: number; rest: number }> = {
    mouse: { fast: 7, off: 0.08, shake: 0.004, rest: 0.06 },
    thumb: { fast: 3.6, off: 0.14, shake: 0.008, rest: 0.12 },
    pad: { fast: 2.6, off: 0.12, shake: 0.006, rest: 0.05 },
  };
  private readonly seen: (Glance & { t: number })[] = [];
  private left = 0;
  private speed = 0;
  private waitUntil = 0;
  private strokes: { t: number; by: number }[] = [];
  private passed = -1;
  private side = 1;
  private pressed = -9;
  private boostAt = 0;
  private drift = 0;
  private since = -1;
  private behind = 0;
  private awayUntil = 0;

  constructor(
    readonly hand: Hand,
    readonly goal: 'straight' | 'rear',
    private readonly rnd: () => number,
  ) {}

  see(t: number, g0: Glance, dt: number): Acts {
    const out: Acts = { yaw: 0, fire: false, boost: false };
    this.seen.push({ ...g0, t, aside: g0.on ? g0.aside : Math.round(g0.aside / 0.3) * 0.3, aspect: g0.aspect + (this.rnd() - 0.5) * 0.5 });
    while (this.seen.length > 90) this.seen.shift();
    if (!g0.flying) {
      this.passed = this.since = -1;
      this.left = 0;
      this.strokes = [];
      this.seen.length = 0;
      return out;
    }
    if (this.since < 0) {
      this.since = t;
      this.side = this.rnd() < 0.5 ? -1 : 1;
    }
    const old = t - 0.2 - this.rnd() * 0.1;
    let g = this.seen[0];
    for (const s of this.seen) if (s.t <= old) g = s;
    if (g.t > old || g.committed) return out;
    const h = DroneRobot.HANDS[this.hand];
    let want = g.aside;
    if (this.goal === 'rear') {
      if (this.passed < 0 && g.tiles > 1.5 && Math.abs(g.aspect) < 1.9) want += this.side * Math.asin(Math.min(0.95, 3.4 / Math.max(3.5, g.tiles)));
      if (this.passed < 0 && Math.abs(g.aside) > 1.35) this.passed = t;
      // Past it: a moment straight on, then hard round.
      if (this.passed >= 0 && t - this.passed < 0.55) want = 0;
    }
    // Circling round it does not help: away for a moment, then back.
    this.behind = Math.abs(g.aside) > 0.9 ? this.behind + dt : 0;
    if (this.behind > 2) [this.behind, this.awayUntil] = [0, t + 1.3];
    if (t < this.awayUntil) want = 0;
    // What the hand has turned since that glance is known to it.
    const done = this.strokes.reduce((n, s) => n + (s.t > g.t ? s.by : 0), 0);
    if (Math.abs(this.left) < 1e-3 && t >= this.waitUntil) {
      const by = want - done;
      if (Math.abs(by) > 0.015) {
        this.left = by * (1 + (this.rnd() - 0.5) * 2 * h.off);
        this.speed = Math.min(h.fast, Math.max(0.5, Math.abs(by) / 0.16));
      }
      this.waitUntil = t + h.rest + Math.abs(this.left) / Math.max(0.1, this.speed);
    }
    const step = Math.sign(this.left) * Math.min(Math.abs(this.left), this.speed * dt);
    this.left -= step;
    this.drift += ((this.rnd() - 0.5) * 12 * h.shake - this.drift) * Math.min(1, dt * 8);
    out.yaw = step + this.drift * dt * 6;
    this.strokes.push({ t, by: out.yaw });
    while (this.strokes.length > 90) this.strokes.shift();
    if (g.open && t - this.pressed > 0.35 && Math.abs(g.aside) < 0.35) {
      out.fire = true;
      this.pressed = t;
    }
    // A thumb has no second button to find: the drone boosts by itself.
    if (this.hand !== 'thumb' && t > this.boostAt && t - this.since > 1 && g.tiles > 11 && Math.abs(want) < 0.1) {
      out.boost = true;
      this.boostAt = t + 6;
    }
    return out;
  }
}
