/** What comes back of a loud report: single answers from the slopes round the listener, and the clatter between walls. */

import { roomResponse } from './recipes';
import type { Echo } from './space';

const SLOPES = 3;
/** Rock and sand keep the treble. */
const SLOPE_HZ = 1400;
const LEVEL = { slope: 0.62, walls: 0.5 } as const;
/** An answer changes its place only while it is silent, or its pitch would bend. */
const FADE_S = 0.3;
/** Changes smaller than this are not worth a fade. */
const SAME = { delayS: 0.06, gain: 0.08 } as const;

interface Slope {
  delay: DelayNode;
  pan: StereoPannerNode;
  gain: GainNode;
  now: Echo;
}

export class EchoField {
  readonly input: GainNode;
  private readonly slopes: Slope[] = [];
  private readonly walls: GainNode;
  private wallsNow = 0;
  private settledAtS = 0;

  constructor(
    private readonly ctx: AudioContext,
    out: AudioNode,
  ) {
    this.input = ctx.createGain();
    for (let i = 0; i < SLOPES; i++) {
      const delay = ctx.createDelay(2);
      const dull = ctx.createBiquadFilter();
      dull.type = 'lowpass';
      dull.frequency.value = SLOPE_HZ / (1 + i * 0.35);
      const pan = ctx.createStereoPanner();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      this.input.connect(delay).connect(dull).connect(pan).connect(gain).connect(out);
      this.slopes.push({ delay, pan, gain, now: { delayS: 0, gain: 0, pan: 0 } });
    }
    const room = ctx.createConvolver();
    const { rate, channels } = roomResponse(ctx.sampleRate);
    const response = ctx.createBuffer(channels.length, channels[0].length, rate);
    channels.forEach((c, i) => response.copyToChannel(c, i));
    room.buffer = response;
    this.walls = ctx.createGain();
    this.walls.gain.value = 0;
    this.input.connect(room).connect(this.walls).connect(out);
  }

  /** False while nothing here throws sound back: then nothing needs to be sent. */
  get heard(): boolean {
    return this.wallsNow > 0 || this.slopes.some((s) => s.now.gain > 0);
  }

  set(slopes: readonly Echo[], walls: number): void {
    const t = this.ctx.currentTime;
    if (Math.abs(walls - this.wallsNow) > 0.02 || (walls === 0) !== (this.wallsNow === 0)) {
      this.wallsNow = walls;
      this.walls.gain.setTargetAtTime(walls * LEVEL.walls, t, 0.3);
    }
    if (t < this.settledAtS) return;
    this.slopes.forEach((s, i) => {
      const to = slopes[i] ?? { ...s.now, gain: 0 };
      const { now } = s;
      if (Math.abs(to.delayS - now.delayS) < SAME.delayS && Math.abs(to.gain - now.gain) < SAME.gain && (to.gain === 0) === (now.gain === 0)) return;
      this.settledAtS = t + FADE_S * 2;
      s.gain.gain.setTargetAtTime(0, t, FADE_S / 5);
      s.delay.delayTime.setValueAtTime(to.delayS, t + FADE_S);
      s.pan.pan.setValueAtTime(Math.max(-1, Math.min(1, to.pan)), t + FADE_S);
      s.gain.gain.setTargetAtTime(to.gain * LEVEL.slope, t + FADE_S, 0.05);
      s.now = { ...to };
    });
  }
}
