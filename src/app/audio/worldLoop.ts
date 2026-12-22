/** Loops with a place in the world: what one running unit sounds like, and the wind. */

import type { AudioEngine } from './engine';
import type { MadeLoopId } from './recipes';
import type { Running } from './running';
import type { Heard } from './space';

/** Time constants (s): moving things glide, a voice that ends fades. */
const GLIDE_S = 0.07;
const FADE_S = 0.12;

interface Part {
  src: AudioBufferSourceNode;
  gain: GainNode;
}

/** One place in the world with one or more loops running at it. */
export class WorldLoop {
  private readonly parts: Part[] = [];
  private readonly filter: BiquadFilterNode;
  private readonly pan: StereoPannerNode;

  /** `inside`: heard past the hull, by whoever sits in it. */
  constructor(
    private readonly ctx: AudioContext,
    out: AudioNode,
    sounds: readonly AudioBuffer[],
    /** 0..1: where in the loop it starts, so that ten tanks are not one loud tank. */
    phase: number,
  ) {
    this.pan = ctx.createStereoPanner();
    this.pan.connect(out);
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.connect(this.pan);
    for (const buffer of sounds) {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain).connect(this.filter);
      src.start(0, phase * buffer.duration);
      this.parts.push({ src, gain });
    }
  }

  place(heard: Readonly<Heard>): void {
    const now = this.ctx.currentTime;
    this.pan.pan.setTargetAtTime(heard.pan, now, GLIDE_S);
    this.filter.frequency.setTargetAtTime(heard.cutoffHz, now, GLIDE_S);
  }

  set(part: number, gain: number, rate: number): void {
    const now = this.ctx.currentTime;
    this.parts[part].gain.gain.setTargetAtTime(gain, now, GLIDE_S);
    this.parts[part].src.playbackRate.setTargetAtTime(rate, now, GLIDE_S);
  }

  stop(): void {
    const now = this.ctx.currentTime;
    for (const { src, gain } of this.parts) {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0, now, FADE_S);
      src.stop(now + FADE_S * 5);
    }
    const last = this.parts[this.parts.length - 1];
    last.src.onended = () => {
      for (const { src, gain } of this.parts) {
        src.disconnect();
        gain.disconnect();
      }
      this.filter.disconnect();
      this.pan.disconnect();
    };
  }
}

const between = ([idle, full]: readonly [number, number], work: number) => idle + (full - idle) * work;

/** The engine and running gear of one unit. */
export class RunningVoice {
  private readonly loop: WorldLoop;

  constructor(
    ctx: AudioContext,
    out: AudioNode,
    buffers: readonly AudioBuffer[],
    private readonly running: Running,
    readonly inside: boolean,
    /** 0..1, fixed per unit: no two run quite alike. */
    private readonly own: number,
  ) {
    this.loop = new WorldLoop(ctx, out, buffers, own);
  }

  /** `work` 0..1: the engine; `speed` 0..1: what rolls; `bend`: Doppler. */
  update(heard: Readonly<Heard>, level: number, work: number, speed: number, bend: number): void {
    this.loop.place(heard);
    const { layers } = this.running;
    for (let i = 0; i < layers.length; i++) {
      const drive = i === 0 ? work : speed;
      this.loop.set(i, between(layers[i].level, drive) * heard.gain * level, between(layers[i].pitch, drive) * bend * (0.95 + this.own * 0.1));
    }
  }

  stop(): void {
    this.loop.stop();
  }
}

/** Buffers of some loops, or null while there is nothing to play them on. */
export function loopBuffers(audio: AudioEngine, ids: readonly MadeLoopId[]): AudioBuffer[] | null {
  const out: AudioBuffer[] = [];
  for (const id of ids) {
    const b = audio.madeBuffer(id);
    if (!b) return null;
    out.push(b);
  }
  return out;
}
