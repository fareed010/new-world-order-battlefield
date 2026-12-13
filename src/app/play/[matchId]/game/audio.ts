/**
 * Synthesized sound effects (Web Audio API, no asset files). Client-only and purely cosmetic:
 * nothing here feeds back into the simulation. The AudioContext is created lazily on the first
 * user gesture (browsers block audio before one).
 */

export type SfxKind = 'ack' | 'construction_complete' | 'low_power' | 'under_attack';

const MUTE_KEY = 'rts:sfx-muted';
const MASTER_VOLUME = 0.22;

/** Minimum ms between two plays of the same sound. */
const THROTTLE_MS: Record<SfxKind, number> = {
  ack: 140,
  construction_complete: 600,
  low_power: 4000,
  under_attack: 9000,
};

type Wave = OscillatorType;

interface Tone {
  /** Start offset (s) from now. */
  at: number;
  dur: number;
  freq: number;
  /** Optional glide target frequency. */
  to?: number;
  wave: Wave;
  gain: number;
}

/** Each sound is a short list of enveloped oscillator tones. */
const SOUNDS: Record<SfxKind, Tone[]> = {
  // Two quick radio blips.
  ack: [
    { at: 0, dur: 0.05, freq: 1200, wave: 'square', gain: 0.25 },
    { at: 0.07, dur: 0.06, freq: 1600, wave: 'square', gain: 0.2 },
  ],
  // Rising major arpeggio (C5 E5 G5 C6).
  construction_complete: [
    { at: 0, dur: 0.12, freq: 523.25, wave: 'triangle', gain: 0.7 },
    { at: 0.1, dur: 0.12, freq: 659.25, wave: 'triangle', gain: 0.7 },
    { at: 0.2, dur: 0.12, freq: 783.99, wave: 'triangle', gain: 0.7 },
    { at: 0.3, dur: 0.3, freq: 1046.5, wave: 'triangle', gain: 0.7 },
  ],
  // Two falling "power-down" sweeps.
  low_power: [
    { at: 0, dur: 0.35, freq: 440, to: 180, wave: 'sawtooth', gain: 0.35 },
    { at: 0.42, dur: 0.45, freq: 400, to: 140, wave: 'sawtooth', gain: 0.35 },
  ],
  // Klaxon: alternating high/low square tones.
  under_attack: [
    { at: 0, dur: 0.16, freq: 880, wave: 'square', gain: 0.35 },
    { at: 0.18, dur: 0.16, freq: 660, wave: 'square', gain: 0.35 },
    { at: 0.36, dur: 0.16, freq: 880, wave: 'square', gain: 0.35 },
    { at: 0.54, dur: 0.22, freq: 660, wave: 'square', gain: 0.35 },
  ],
};

export class SfxPlayer {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private lastPlayed = new Map<SfxKind, number>();
  private _muted: boolean;

  constructor() {
    let muted = false;
    try {
      muted = typeof localStorage !== 'undefined' && localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      // storage blocked: default to sound on
    }
    this._muted = muted;
  }

  get muted(): boolean {
    return this._muted;
  }

  toggleMuted(): boolean {
    this._muted = !this._muted;
    try {
      localStorage.setItem(MUTE_KEY, this._muted ? '1' : '0');
    } catch {
      // ignore
    }
    if (this.master) this.master.gain.value = this._muted ? 0 : MASTER_VOLUME;
    return this._muted;
  }

  /** Call from a user gesture (pointer / key): creates or resumes the AudioContext. */
  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this._muted ? 0 : MASTER_VOLUME;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  play(kind: SfxKind): void {
    const ctx = this.ctx;
    const master = this.master;
    if (!ctx || !master || this._muted || ctx.state !== 'running') return;
    const nowMs = performance.now();
    const last = this.lastPlayed.get(kind);
    if (last !== undefined && nowMs - last < THROTTLE_MS[kind]) return;
    this.lastPlayed.set(kind, nowMs);
    const t0 = ctx.currentTime + 0.01;
    for (const tone of SOUNDS[kind]) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const start = t0 + tone.at;
      const end = start + tone.dur;
      osc.type = tone.wave;
      osc.frequency.setValueAtTime(tone.freq, start);
      if (tone.to !== undefined) osc.frequency.exponentialRampToValueAtTime(tone.to, end);
      // Short attack / exponential release to avoid clicks.
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(tone.gain, start + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, end);
      osc.connect(g);
      g.connect(master);
      osc.start(start);
      osc.stop(end + 0.02);
      osc.onended = () => {
        osc.disconnect();
        g.disconnect();
      };
    }
  }

  dispose(): void {
    if (this.ctx) void this.ctx.close();
    this.ctx = null;
    this.master = null;
  }
}
