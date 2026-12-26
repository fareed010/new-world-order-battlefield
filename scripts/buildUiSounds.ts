/**
 * Build the interface sounds public/audio/sfx/ui_*.mp3 (docs/audio.md, "Interface sounds").
 *
 *   npx tsx scripts/buildUiSounds.ts               write every file, then measure it
 *   npx tsx scripts/buildUiSounds.ts --out <dir>   write to another folder
 *
 * Each sound is a list of mechanical parts: filtered noise transients (contacts, latches) and damped
 * resonances at fixed frequencies (housings, plates). No part changes pitch. Noise comes from a seeded
 * generator, so the samples are the same on every run; the mp3 bytes also depend on the ffmpeg build.
 *
 * Needs ffmpeg on the PATH. After encoding, each file is decoded again and must stay under PEAK_MAX_DB,
 * carry no DC and start and end in silence, or the script exits 1.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const RATE = 44_100;
/** Samples are scaled to at most this peak; mp3 coding adds a little on top. */
const PEAK_TARGET_DB = -3.5;
const PEAK_MAX_DB = -1;
/** Silence before the first part and after the fade, and the length of that fade. */
const LEAD_MS = 6;
const FADE_MS = 10;
const TAIL_MS = 4;

/** A contact: band-passed noise that decays to 1/e in `decayMs`. */
interface Noise {
  at: number;
  hz: number;
  q: number;
  decayMs: number;
  gain: number;
}
/** A struck part: fixed-frequency modes, each decaying to 1/e in its own time. `attackMs` softens the strike. */
interface Body {
  at: number;
  modes: readonly (readonly [hz: number, decayMs: number, gain: number])[];
  gain: number;
  attackMs?: number;
}
interface Sound {
  ms: number;
  /** RMS of the loudest 50 ms, in dBFS: the figure the sounds are balanced on. */
  level: number;
  /** Soft saturation before levelling (0 = none): evens out the first contact against the body. */
  drive: number;
  noise: readonly Noise[];
  body: readonly Body[];
}

const SOUNDS = {
  // A keycap bottoming out, then its release.
  ui_click: {
    ms: 95,
    level: -14.5,
    drive: 3,
    noise: [
      { at: 0, hz: 3400, q: 0.8, decayMs: 2.2, gain: 1 },
      { at: 46, hz: 4300, q: 1, decayMs: 1.6, gain: 0.35 },
    ],
    body: [
      { at: 0, gain: 0.75, modes: [[310, 13, 1], [735, 7, 0.6], [1480, 4, 0.35]] },
      { at: 46, gain: 0.22, modes: [[420, 8, 1], [980, 5, 0.6]] },
    ],
  },
  // One light contact.
  ui_hover: {
    ms: 32,
    level: -22.5,
    drive: 0,
    noise: [{ at: 0, hz: 2700, q: 1.1, decayMs: 1.8, gain: 1 }],
    body: [{ at: 0, gain: 0.35, modes: [[640, 5, 1], [1350, 3, 0.5]] }],
  },
  // A switch thrown home: contact, then a firmer, brighter latch.
  ui_confirm: {
    ms: 230,
    level: -12.5,
    drive: 2.2,
    noise: [
      { at: 0, hz: 3000, q: 0.8, decayMs: 2.4, gain: 0.6 },
      { at: 82, hz: 4200, q: 0.7, decayMs: 4, gain: 1 },
    ],
    body: [
      { at: 0, gain: 0.45, modes: [[285, 14, 1], [690, 8, 0.6]] },
      { at: 82, gain: 0.9, modes: [[392, 34, 1], [588, 26, 0.8], [1245, 14, 0.45], [2210, 7, 0.2]] },
    ],
  },
  // A relay that chatters and never closes: dull, even, low.
  ui_error: {
    ms: 235,
    level: -12,
    drive: 2.6,
    noise: [0, 31, 62, 93, 124].map((at) => ({ at, hz: 820, q: 0.9, decayMs: 5, gain: 0.7 })),
    body: [0, 31, 62, 93, 124].map((at) => ({ at, gain: 0.9, modes: [[118, 26, 1], [187, 18, 0.9], [331, 13, 0.8]] as const })),
  },
  // An indicator flag dropping: contact and a small steel plate.
  ui_notify: {
    ms: 210,
    level: -17,
    drive: 1.2,
    noise: [{ at: 0, hz: 3800, q: 1, decayMs: 2, gain: 0.8 }],
    body: [
      { at: 0, gain: 0.4, modes: [[340, 12, 1]] },
      { at: 0, gain: 0.55, modes: [[905, 44, 1], [1462, 32, 0.6], [2380, 18, 0.3]] },
    ],
  },
  // A main breaker: the latch lifts, the bar slams home, the cabinet settles.
  ui_deploy: {
    ms: 780,
    level: -10,
    drive: 3.4,
    noise: [
      { at: 0, hz: 2600, q: 0.9, decayMs: 4, gain: 0.45 },
      { at: 118, hz: 1500, q: 0.5, decayMs: 14, gain: 1 },
      { at: 122, hz: 320, q: 0.6, decayMs: 55, gain: 1 },
      { at: 268, hz: 2100, q: 1.2, decayMs: 5, gain: 0.3 },
      { at: 331, hz: 2500, q: 1.2, decayMs: 4, gain: 0.16 },
    ],
    body: [
      { at: 0, gain: 0.35, modes: [[245, 18, 1], [610, 9, 0.6]] },
      { at: 118, gain: 1.2, modes: [[58, 170, 1], [91, 130, 0.9], [147, 85, 0.7], [263, 60, 0.9], [517, 32, 0.6]] },
      { at: 268, gain: 0.28, modes: [[205, 34, 1], [455, 20, 0.6]] },
      { at: 331, gain: 0.14, modes: [[230, 28, 1], [510, 16, 0.6]] },
    ],
  },
  // A contactor pulls in, the transformer behind it takes load, a lamp relay ticks.
  ui_power_ready: {
    ms: 520,
    level: -13,
    drive: 1.6,
    noise: [
      { at: 0, hz: 2300, q: 0.7, decayMs: 4.5, gain: 1 },
      { at: 262, hz: 3900, q: 1, decayMs: 2.4, gain: 0.6 },
      { at: 304, hz: 4300, q: 1, decayMs: 2.4, gain: 0.7 },
    ],
    body: [
      { at: 0, gain: 0.8, modes: [[172, 32, 1], [410, 18, 0.6]] },
      { at: 12, gain: 0.6, attackMs: 90, modes: [[120, 120, 1], [240, 110, 0.8], [360, 90, 0.45], [600, 70, 0.2]] },
      { at: 262, gain: 0.35, modes: [[523, 20, 1], [1180, 11, 0.5]] },
      { at: 304, gain: 0.45, modes: [[784, 38, 1], [1570, 20, 0.4]] },
    ],
  },
  // The latch lets go: a sharp release, a gap, then a dull drop onto the stop.
  ui_unready: {
    ms: 330,
    level: -13.5,
    drive: 2,
    noise: [
      { at: 0, hz: 3300, q: 0.9, decayMs: 2.6, gain: 0.7 },
      { at: 148, hz: 560, q: 0.7, decayMs: 12, gain: 0.9 },
    ],
    body: [
      { at: 0, gain: 0.35, modes: [[466, 14, 1], [1105, 8, 0.5]] },
      { at: 148, gain: 1, modes: [[139, 48, 1], [208, 34, 0.9], [377, 22, 0.7]] },
    ],
  },
  // A radio key pressed and let go: a message from one's own side.
  ui_talk: {
    ms: 120,
    level: -18,
    drive: 1.6,
    noise: [
      { at: 0, hz: 2900, q: 1.1, decayMs: 2.4, gain: 0.9 },
      { at: 10, hz: 1900, q: 0.7, decayMs: 26, gain: 0.35 },
      { at: 74, hz: 2300, q: 1.1, decayMs: 2, gain: 0.7 },
    ],
    body: [
      { at: 0, gain: 0.4, modes: [[520, 10, 1], [1130, 6, 0.5]] },
      { at: 74, gain: 0.3, modes: [[430, 9, 1], [960, 5, 0.5]] },
    ],
  },
  // Two firm knocks on a table and a small bell plate behind them: somebody wants an answer.
  ui_request: {
    ms: 520,
    level: -14,
    drive: 1.8,
    noise: [
      { at: 0, hz: 1500, q: 0.8, decayMs: 5, gain: 0.8 },
      { at: 135, hz: 1700, q: 0.8, decayMs: 5, gain: 1 },
    ],
    body: [
      { at: 0, gain: 0.7, modes: [[238, 30, 1], [471, 20, 0.7], [880, 10, 0.3]] },
      { at: 135, gain: 0.9, modes: [[238, 34, 1], [471, 24, 0.7], [880, 12, 0.3]] },
      { at: 135, gain: 0.5, modes: [[1175, 110, 1], [1862, 80, 0.55], [2960, 40, 0.25]] },
    ],
  },
  // A cable parts: a hard crack, then loose fittings fall at uneven intervals.
  ui_alliance_broken: {
    ms: 720,
    level: -12,
    drive: 3,
    noise: [
      { at: 0, hz: 2900, q: 0.4, decayMs: 9, gain: 1.2 },
      { at: 3, hz: 900, q: 0.6, decayMs: 26, gain: 0.7 },
      { at: 171, hz: 1900, q: 1, decayMs: 5, gain: 0.45 },
      { at: 287, hz: 1600, q: 1, decayMs: 5, gain: 0.38 },
      { at: 356, hz: 1350, q: 1, decayMs: 5, gain: 0.3 },
    ],
    body: [
      { at: 0, gain: 0.9, modes: [[104, 70, 1], [221, 48, 0.8], [313, 60, 0.6], [887, 40, 0.3]] },
      { at: 171, gain: 0.5, modes: [[311, 46, 1], [466, 38, 0.8], [742, 24, 0.4]] },
      { at: 287, gain: 0.45, modes: [[233, 54, 1], [349, 42, 0.8], [571, 24, 0.4]] },
      { at: 356, gain: 0.4, modes: [[156, 70, 1], [221, 55, 0.8], [415, 26, 0.3]] },
    ],
  },
} satisfies Record<string, Sound>;

/** Mulberry32: uniform [0, 1). */
function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** FNV-1a: each sound's noise is its own, and adding a sound leaves the others as they were. */
function seedOf(id: string): number {
  let h = 0x811c9dc5;
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193);
  return h >>> 0;
}

type Filter = (x: number) => number;
/** RBJ biquad: unity-peak band-pass, or high-pass. */
function biquad(kind: 'band' | 'high', hz: number, q: number): Filter {
  const w = (2 * Math.PI * hz) / RATE;
  const alpha = Math.sin(w) / (2 * q);
  const cos = Math.cos(w);
  const b = kind === 'band' ? [alpha, 0, -alpha] : [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
  const a0 = 1 + alpha;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  return (x) => {
    const y = (b[0] * x + b[1] * x1 + b[2] * x2 + 2 * cos * y1 - (1 - alpha) * y2) / a0;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return y;
  };
}

const samples = (ms: number) => Math.round((ms * RATE) / 1000);
const db = (x: number) => 20 * Math.log10(Math.max(x, 1e-9));
const fromDb = (x: number) => 10 ** (x / 20);

function render(id: string, s: Sound): Float32Array {
  const lead = samples(LEAD_MS);
  const live = samples(s.ms);
  const out = new Float64Array(lead + live + samples(TAIL_MS));
  const rand = prng(seedOf(id));
  for (const n of s.noise) {
    const band = biquad('band', n.hz, n.q);
    const from = samples(n.at);
    // Attack of 0.3 ms: a contact, without a step at the first sample.
    for (let i = 0; from + i < live; i++) {
      const t = (i * 1000) / RATE;
      out[lead + from + i] += band((rand() * 2 - 1) * Math.min(1, t / 0.3) * Math.exp(-t / n.decayMs)) * n.gain * 2.2;
    }
  }
  for (const b of s.body) {
    const from = samples(b.at);
    const attack = b.attackMs ?? 0.4;
    for (let i = 0; from + i < live; i++) {
      const t = (i * 1000) / RATE;
      let v = 0;
      for (const [hz, decay, gain] of b.modes) v += Math.sin((2 * Math.PI * hz * i) / RATE) * Math.exp(-Math.max(0, t - attack) / decay) * gain;
      out[lead + from + i] += v * Math.min(1, t / attack) * b.gain * 0.5;
    }
  }
  if (s.drive > 0) for (let i = 0; i < out.length; i++) out[i] = Math.tanh(out[i] * s.drive);
  const high = biquad('high', 35, 0.707);
  const fade = samples(FADE_MS);
  for (let i = 0; i < out.length; i++) {
    const left = lead + live - i;
    out[i] = left <= 0 ? 0 : high(out[i]) * (left < fade ? 0.5 - 0.5 * Math.cos((Math.PI * left) / fade) : 1);
  }
  const { peak, loudest } = measure(out);
  const gain = Math.min(fromDb(s.level) / loudest, fromDb(PEAK_TARGET_DB) / peak);
  return Float32Array.from(out, (v) => v * gain);
}

function measure(x: ArrayLike<number>) {
  const win = samples(50);
  let peak = 0;
  let sum = 0;
  let run = 0;
  let best = 0;
  for (let i = 0; i < x.length; i++) {
    peak = Math.max(peak, Math.abs(x[i]));
    sum += x[i];
    run += x[i] * x[i] - (i >= win ? x[i - win] * x[i - win] : 0);
    best = Math.max(best, run);
  }
  return { peak, loudest: Math.sqrt(best / win), dc: sum / x.length, first: Math.abs(x[0]), last: Math.abs(x[x.length - 1]) };
}

function ffmpeg(args: string[], input?: Uint8Array): Buffer {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { input, maxBuffer: 1 << 26 });
  if (r.error) throw r.error;
  if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr.toString()}`);
  return r.stdout;
}

const outArg = process.argv.indexOf('--out');
const dir = path.resolve(outArg > 0 ? process.argv[outArg + 1] : 'public/audio/sfx');
mkdirSync(dir, { recursive: true });
const failures: string[] = [];
for (const [id, sound] of Object.entries<Sound>(SOUNDS)) {
  const file = path.join(dir, `${id}.mp3`);
  const pcm = render(id, sound);
  ffmpeg(
    ['-f', 'f32le', '-ar', String(RATE), '-ac', '1', '-i', 'pipe:0', '-ar', String(RATE), '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '96k', '-map_metadata', '-1', '-id3v2_version', '0', file],
    new Uint8Array(pcm.buffer),
  );
  const raw = ffmpeg(['-i', file, '-f', 'f32le', '-ac', '1', '-ar', String(RATE), 'pipe:1']);
  const got = new Float32Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength));
  const m = measure(got);
  if (db(m.peak) >= PEAK_MAX_DB) failures.push(`${id}: peak ${db(m.peak).toFixed(1)} dBFS`);
  if (Math.abs(m.dc) > 0.002) failures.push(`${id}: DC ${m.dc.toFixed(4)}`);
  if (m.first > 0.01 || m.last > 0.01) failures.push(`${id}: starts at ${m.first.toFixed(3)}, ends at ${m.last.toFixed(3)}`);
  console.log(
    `${id.padEnd(20)} ${String(Math.round((got.length * 1000) / RATE)).padStart(4)} ms  peak ${db(m.peak).toFixed(1).padStart(6)} dBFS  loudest 50 ms ${db(m.loudest).toFixed(1).padStart(6)} dBFS  dc ${m.dc.toFixed(5)}`,
  );
}
if (failures.length) {
  console.error(`interface sounds FAILED:\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
