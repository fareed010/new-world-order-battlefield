/**
 * Protects ears: when the whole game stays loud for seconds, it is turned down as a whole until it is not. Single blasts
 * pass untouched (the limiter behind this holds their peaks), so a battle keeps its punch and a long barrage does not wear out.
 */

/** Loudness (LUFS over some seconds) from which it steps in, whatever the volume settings say. */
export const GUARD_LUFS = -15.5;
/** The most it takes off (dB). */
const MOST_DB = 10;
const EVERY_MS = 200;
/** How fast its idea of the loudness rises and falls (s), and how fast it turns down and up again. */
const HEARS = { rise: 0.6, fall: 3 } as const;
const TURNS = { down: 0.3, up: 2.5 } as const;

/** Gain (dB, never above 0) for a loudness that has lasted. Half of what is over goes through, up to a hard stop 2 dB higher. */
export function guardDb(lufs: number): number {
  const over = lufs - GUARD_LUFS;
  if (over <= 0) return 0;
  return -Math.min(MOST_DB, Math.max(over / 2, over - 2));
}

export class LoudnessGuard {
  readonly node: GainNode;
  private readonly meter: AnalyserNode;
  private readonly window: Float32Array<ArrayBuffer>;
  private power = 0;

  constructor(private readonly ctx: AudioContext) {
    this.node = ctx.createGain();
    // Weighted as BS.1770 does: the ear is deafer to the lowest octave and keener on the treble.
    const low = ctx.createBiquadFilter();
    low.type = 'highpass';
    low.frequency.value = 60;
    const high = ctx.createBiquadFilter();
    high.type = 'highshelf';
    high.frequency.value = 1700;
    high.gain.value = 4;
    this.meter = ctx.createAnalyser();
    this.meter.fftSize = 8192;
    this.window = new Float32Array(this.meter.fftSize);
    this.node.connect(low).connect(high).connect(this.meter);
    this.listen();
  }

  private listen(): void {
    setTimeout(() => {
      if (this.ctx.state === 'closed') return;
      if (this.ctx.state === 'running') this.measure();
      this.listen();
    }, EVERY_MS);
  }

  private measure(): void {
    this.meter.getFloatTimeDomainData(this.window);
    let sum = 0;
    for (const v of this.window) sum += v * v;
    // The meter hears both channels as one: 3 dB less than their sum. It sits behind the gain: what that took off is added.
    const now = (2 * sum) / this.window.length / Math.max(1e-3, this.node.gain.value ** 2);
    const dt = EVERY_MS / 1000;
    this.power += (now - this.power) * (1 - Math.exp(-dt / (now > this.power ? HEARS.rise : HEARS.fall)));
    const gain = 10 ** (guardDb(-0.691 + 10 * Math.log10(this.power + 1e-9)) / 20);
    this.node.gain.setTargetAtTime(gain, this.ctx.currentTime, gain < this.node.gain.value ? TURNS.down : TURNS.up);
  }
}
