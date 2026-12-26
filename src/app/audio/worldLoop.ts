/** Loops with a place in the world: what one running unit sounds like, and the wind. */

import type { AudioEngine } from './engine';
import type { FieldId } from './catalog';
import type { MadeLoopId } from './recipes';
import type { Running } from './running';
import type { Heard } from './space';

/** Time constants (s): moving things glide, a voice that ends fades. */
const GLIDE_S = 0.07;
const FADE_S = 0.12;

/** The stretch of a buffer that goes round (s). */
export interface LoopSound {
  buffer: AudioBuffer;
  from: number;
  to: number;
}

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
    sounds: readonly LoopSound[],
    /** 0..1: where in the loop it starts, so that ten tanks are not one loud tank. */
    phase: number,
  ) {
    this.pan = ctx.createStereoPanner();
    this.pan.connect(out);
    this.filter = ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.connect(this.pan);
    for (const { buffer, from, to } of sounds) {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.loopStart = from;
      src.loopEnd = to;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain).connect(this.filter);
      src.start(0, from + phase * (to - from));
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
    sounds: readonly LoopSound[],
    private readonly running: Running,
    readonly inside: boolean,
    /** 0..1, fixed per unit: no two run quite alike. */
    private readonly own: number,
    /** Made in code, until the recordings have arrived. */
    readonly standIn: boolean,
  ) {
    this.loop = new WorldLoop(ctx, out, sounds, own);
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

type Layers = readonly { readonly sound: FieldId | null; readonly made: MadeLoopId }[];

/** Every recorded loop among these is here (they are fetched when first asked for). */
export function recordingsReady(audio: AudioEngine, layers: Layers): boolean {
  return layers.every((l) => l.sound === null || audio.recordedLoop(l.sound) !== null || audio.isLost(l.sound));
}

/**
 * The loops of one voice, or null while there is nothing to play them on. A recorded one that has not arrived yet is
 * stood in for by one made in code.
 */
export function loopSounds(audio: AudioEngine, layers: Layers): LoopSound[] | null {
  const out: LoopSound[] = [];
  for (const { sound, made } of layers) {
    const recorded = sound && audio.recordedLoop(sound);
    if (recorded) out.push(recorded);
    else {
      const buffer = audio.madeBuffer(made);
      if (!buffer) return null;
      out.push({ buffer, from: 0, to: buffer.duration });
    }
  }
  return out;
}

/** A placed loop that nobody has asked for during this long (ms) is over. */
const LEFT_MS = 400;

interface Held {
  loop: WorldLoop;
  two: boolean;
  seenMs: number;
}

/** Lasting sounds at a place that are kept up by asking for them (AudioEngine.holdInWorld): sirens, drones. */
export class PlacedLoops {
  private readonly held = new Map<string, Held>();

  constructor(
    private readonly audio: AudioEngine,
    private readonly out: AudioNode,
  ) {}

  hold(key: string, id: FieldId, heard: Readonly<Heard>, level: number, rate: number, nowMs: number): void {
    let h = this.held.get(key);
    if (!h) {
      const ctx = this.audio.context;
      const near = level > 0 ? this.audio.recordedLoop(id) : null;
      if (!ctx || !near) return;
      const far = this.audio.recordedLoop(id, 'far');
      const own = [...key].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 997, 7) / 997;
      h = { loop: new WorldLoop(ctx, this.out, far ? [near, far] : [near], own), two: far !== null, seenMs: nowMs };
      this.held.set(key, h);
    }
    h.seenMs = nowMs;
    const k = h.two ? heard.far : 0;
    h.loop.place(heard);
    h.loop.set(0, heard.gain * level * Math.cos((k * Math.PI) / 2), rate);
    if (h.two) h.loop.set(1, heard.gain * level * Math.sin((k * Math.PI) / 2), rate);
  }

  /** Lets go of what is over. */
  sweep(nowMs: number): void {
    for (const [key, h] of this.held) {
      if (nowMs - h.seenMs < LEFT_MS) continue;
      h.loop.stop();
      this.held.delete(key);
    }
  }

  stop(): void {
    for (const h of this.held.values()) h.loop.stop();
    this.held.clear();
  }
}
