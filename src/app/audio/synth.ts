/**
 * Synthesized fallback cues (Web Audio oscillators, no files). Used when an audio file fails to
 * load or decode, so the key cues still sound. Client-only and purely cosmetic.
 */

export type SynthKind = 'ack' | 'click' | 'confirm' | 'error' | 'construction_complete' | 'low_power' | 'under_attack';

interface Tone {
  /** Start offset (s). */
  at: number;
  dur: number;
  freq: number;
  /** Optional glide target frequency. */
  to?: number;
  wave: OscillatorType;
  gain: number;
}

const SOUNDS: Record<SynthKind, Tone[]> = {
  // Two quick radio blips.
  ack: [
    { at: 0, dur: 0.05, freq: 1200, wave: 'square', gain: 0.25 },
    { at: 0.07, dur: 0.06, freq: 1600, wave: 'square', gain: 0.2 },
  ],
  click: [{ at: 0, dur: 0.03, freq: 900, wave: 'triangle', gain: 0.4 }],
  confirm: [
    { at: 0, dur: 0.07, freq: 660, wave: 'triangle', gain: 0.5 },
    { at: 0.07, dur: 0.1, freq: 990, wave: 'triangle', gain: 0.5 },
  ],
  error: [
    { at: 0, dur: 0.09, freq: 220, wave: 'square', gain: 0.3 },
    { at: 0.11, dur: 0.12, freq: 180, wave: 'square', gain: 0.3 },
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

/** Play a synthesized cue into `dest`. */
export function playSynth(ctx: AudioContext, dest: AudioNode, kind: SynthKind, volume = 0.5): void {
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
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, tone.gain * volume), start + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(g);
    g.connect(dest);
    osc.start(start);
    osc.stop(end + 0.02);
    osc.onended = () => {
      osc.disconnect();
      g.disconnect();
    };
  }
}
