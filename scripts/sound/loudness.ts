/** Loudness and masking of rendered audio: ITU-R BS.1770 (LUFS, true peak) and octave-band signal against noise. Pure maths. */

/** Everything is measured in steps of this long; 8 of them are the 400 ms block of BS.1770. */
export const HOP_S = 0.05;
const BLOCK = 8;
/** Octave bands (Hz) and what each adds to understanding speech (ANSI S3.5, octave method). */
export const BANDS = [250, 500, 1000, 2000, 4000, 8000] as const;
const SPEECH_WEIGHT = [0.0617, 0.1671, 0.2373, 0.2648, 0.2142, 0.0549] as const;
const SILENCE = 1e-12;

export const db = (power: number) => 10 * Math.log10(Math.max(SILENCE, power));
/** Mean square after K-weighting, summed over the channels, as loudness. */
export const lufs = (power: number) => -0.691 + db(power);

type Coefficients = readonly [b0: number, b1: number, b2: number, a1: number, a2: number];

function filtered(x: Float32Array, [b0, b1, b2, a1, a2]: Coefficients): Float32Array {
  const y = new Float32Array(x.length);
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
}

/** The two stages of K-weighting, for any sample rate. */
function kWeighting(rate: number): readonly [Coefficients, Coefficients] {
  const k1 = Math.tan((Math.PI * 1681.974450955533) / rate);
  const q1 = 0.7071752369554196;
  const vh = 10 ** (3.999843853973347 / 20);
  const vb = vh ** 0.4996667741545416;
  const a = 1 + k1 / q1 + k1 * k1;
  const k2 = Math.tan((Math.PI * 38.13547087602444) / rate);
  const q2 = 0.5003270373238773;
  const c = 1 + k2 / q2 + k2 * k2;
  return [
    [(vh + (vb * k1) / q1 + k1 * k1) / a, (2 * (k1 * k1 - vh)) / a, (vh - (vb * k1) / q1 + k1 * k1) / a, (2 * (k1 * k1 - 1)) / a, (1 - k1 / q1 + k1 * k1) / a],
    [1, -2, 1, (2 * (k2 * k2 - 1)) / c, (1 - k2 / q2 + k2 * k2) / c],
  ];
}

function bandPass(rate: number, hz: number): Coefficients {
  const w = (2 * Math.PI * hz) / rate;
  const alpha = Math.sin(w) / (2 * Math.SQRT2);
  const a0 = 1 + alpha;
  return [alpha / a0, 0, -alpha / a0, (-2 * Math.cos(w)) / a0, (1 - alpha) / a0];
}

function addPower(x: Float32Array, hop: number, into: Float64Array): void {
  for (let h = 0; h < into.length; h++) {
    let sum = 0;
    for (let i = h * hop; i < (h + 1) * hop; i++) sum += x[i] * x[i];
    into[h] += sum / hop;
  }
}

/** A signal boiled down to its power per hop: K-weighted, and in every octave band. */
export interface Levels {
  k: Float64Array;
  bands: Float64Array[];
}

export function levelsOf(channels: readonly Float32Array[], rate: number): Levels {
  const hop = Math.round(rate * HOP_S);
  const hops = Math.floor(channels[0].length / hop);
  const out: Levels = { k: new Float64Array(hops), bands: BANDS.map(() => new Float64Array(hops)) };
  const [shelf, high] = kWeighting(rate);
  for (const x of channels) {
    addPower(filtered(filtered(x, shelf), high), hop, out.k);
    BANDS.forEach((hz, b) => addPower(filtered(filtered(x, bandPass(rate, hz)), bandPass(rate, hz)), hop, out.bands[b]));
  }
  return out;
}

const mean = (p: Float64Array, from: number, to: number) => {
  let sum = 0;
  for (let i = from; i < to; i++) sum += p[i];
  return sum / Math.max(1, to - from);
};

/** Integrated loudness between two hops, gated as BS.1770-4 asks. */
export function integrated(k: Float64Array, from = 0, to = k.length): number {
  const blocks: number[] = [];
  for (let i = from; i + BLOCK <= to; i += 2) blocks.push(mean(k, i, i + BLOCK));
  const over = (floor: number) => {
    const kept = blocks.filter((p) => lufs(p) > floor);
    return kept.length ? kept.reduce((a, b) => a + b, 0) / kept.length : 0;
  };
  return lufs(over(Math.max(-70, lufs(over(-70)) - 10)));
}

/** Loudest stretch of `hops` steps between two hops. */
export function loudest(k: Float64Array, hops: number, from = 0, to = k.length): number {
  let most = 0;
  const n = Math.min(hops, to - from);
  for (let i = from; i + n <= to; i++) most = Math.max(most, mean(k, i, i + n));
  return lufs(most);
}

/** Highest value between the samples too: four times oversampled near every sample that comes close to the top. */
export function truePeak(channels: readonly Float32Array[]): number {
  let top = 0;
  for (const x of channels) for (const v of x) top = Math.max(top, Math.abs(v));
  let most = top;
  const HALF = 12;
  for (const x of channels)
    for (let i = HALF; i < x.length - HALF; i++) {
      if (Math.abs(x[i]) < top * 0.7) continue;
      for (const f of [0.25, 0.5, 0.75]) {
        let v = 0;
        for (let n = 1 - HALF; n <= HALF; n++) {
          const d = f - n;
          v += x[i + n] * (Math.sin(Math.PI * d) / (Math.PI * d)) * (0.5 + 0.5 * Math.cos((Math.PI * d) / HALF));
        }
        most = Math.max(most, Math.abs(v));
      }
    }
  return most;
}

/**
 * How much of a spoken line gets through, 0..1 (speech intelligibility index, without the ear's own threshold): 0.45 is
 * the least for easy listening, 0.75 is good. Pauses between the words do not count.
 */
export function intelligibility(voice: Levels, rest: Levels, from: number, to: number): number {
  let top = 0;
  for (let i = from; i < to; i++) top = Math.max(top, voice.k[i]);
  let sum = 0;
  let n = 0;
  for (let i = from; i < to; i++) {
    if (voice.k[i] < top / 100) continue;
    n++;
    BANDS.forEach((_, b) => {
      const snr = db(voice.bands[b][i]) - db(rest.bands[b][i]);
      sum += (SPEECH_WEIGHT[b] * Math.max(0, Math.min(30, snr + 15))) / 30;
    });
  }
  return n ? sum / n : 0;
}

/** How far a cue stands out where it does best: dB over everything else in one of its own strong bands, held for 100 ms. */
export function standsOut(cue: Levels, rest: Levels, from: number, to: number): number {
  const strength = cue.bands.map((p) => mean(p, from, to));
  const strongest = Math.max(...strength);
  let best = -Infinity;
  cue.bands.forEach((p, b) => {
    if (strength[b] < strongest / 10) return;
    for (let i = from; i + 2 <= to; i++) best = Math.max(best, db(mean(p, i, i + 2)) - db(mean(rest.bands[b], i, i + 2)));
  });
  return best;
}
