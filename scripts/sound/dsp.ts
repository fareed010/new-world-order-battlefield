/** What the sound builder does to samples: filters, levels, tails, distance. Pure maths on mono floats at RATE. */

export const RATE = 48_000;
export type Mono = Float32Array;

export const toGain = (db: number) => 10 ** (db / 20);
export const toDb = (v: number) => 20 * Math.log10(Math.max(1e-7, v));

export function noiseOf(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 2147483648 - 1;
  };
}

type Shape = 'low' | 'high' | 'peak';

/** Second-order filter; `db` is the lift of 'peak'. */
export function filtered(x: Mono, shape: Shape, hz: number, q = 0.707, db = 0): Mono {
  const w = (2 * Math.PI * Math.min(hz, RATE * 0.45)) / RATE;
  const [cos, alpha] = [Math.cos(w), Math.sin(w) / (2 * q)];
  let [b0, b1, b2, a0, a1, a2] = [0, 0, 0, 1 + alpha, -2 * cos, 1 - alpha];
  if (shape === 'low') [b0, b1, b2] = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
  else if (shape === 'high') [b0, b1, b2] = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
  else {
    const a = 10 ** (db / 40);
    [b0, b1, b2, a0, a1, a2] = [1 + alpha * a, -2 * cos, 1 - alpha * a, 1 + alpha / a, -2 * cos, 1 - alpha / a];
  }
  const y = new Float32Array(x.length);
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  for (let i = 0; i < x.length; i++) {
    const v = (b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1;
    x1 = x[i];
    y2 = y1;
    y1 = v;
    y[i] = v;
  }
  return y;
}

/** Played `rate` times as fast, `length` samples from sample `from` on. */
export function stretched(x: Mono, from: number, length: number, rate: number): Mono {
  const y = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const at = from + i * rate;
    const k = Math.floor(at);
    const p = at - k;
    const v = (n: number) => x[n] ?? 0;
    // Cubic: linear interpolation dulls a crack that is slowed down.
    const [a, b, c, d] = [v(k - 1), v(k), v(k + 1), v(k + 2)];
    y[i] = b + 0.5 * p * (c - a + p * (2 * a - 5 * b + 4 * c - d + p * (3 * (b - c) + d - a)));
  }
  return y;
}

export const peakOf = (x: Mono) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

/** RMS of the loudest `seconds`. */
export function loudestRms(x: Mono, seconds: number): number {
  const n = Math.min(x.length, Math.round(seconds * RATE));
  let sum = 0;
  let most = 0;
  for (let i = 0; i < x.length; i++) {
    sum += x[i] * x[i] - (i >= n ? x[i - n] * x[i - n] : 0);
    if (i >= n - 1) most = Math.max(most, sum);
  }
  return Math.sqrt(most / n);
}

/** Where the blast begins, near sample `around`: the first sample to reach a third of the peak that follows. */
export function onset(x: Mono, around: number, reach = 0.12): number {
  const [a, b] = [Math.max(0, Math.round(around - reach * RATE)), Math.min(x.length, Math.round(around + reach * RATE))];
  const top = peakOf(x.subarray(a, b));
  for (let i = a; i < b; i++) if (Math.abs(x[i]) > top / 3) return i;
  return Math.round(around);
}

/** Takes the camera's own noise out of a tail: below `floorDb` under the loudest moment, every dB down becomes two more. */
export function quietened(x: Mono, floorDb: number): Mono {
  const env = new Float32Array(x.length);
  let e = 0;
  const [up, down] = [1 - Math.exp(-1 / (0.002 * RATE)), 1 - Math.exp(-1 / (0.09 * RATE))];
  let top = 0;
  for (let i = 0; i < x.length; i++) {
    const a = Math.abs(x[i]);
    e += (a - e) * (a > e ? up : down);
    env[i] = e;
    top = Math.max(top, e);
  }
  const floor = top * toGain(-floorDb);
  return x.map((v, i) => (env[i] >= floor ? v : v * (env[i] / floor) ** 2));
}

/** Straight in, curved out. */
export function faded(x: Mono, inS: number, outS: number): Mono {
  const [a, b] = [Math.max(1, inS * RATE), Math.max(1, outS * RATE)];
  return x.map((v, i) => v * Math.min(1, i / a) * Math.sin((Math.PI / 2) * Math.min(1, (x.length - 1 - i) / b)) ** 2);
}

/** Rounds peaks off, which also gives small speakers overtones of what they cannot play. */
export function driven(x: Mono, drive: number): Mono {
  const top = peakOf(x) || 1;
  return x.map((v) => (Math.tanh((v / top) * drive) / Math.tanh(drive)) * top);
}

/**
 * The same event from far off: the air takes the treble, the crack is smeared by the many ways the sound took over the
 * ground (a dense, falling cluster of arrivals), and what is left rolls for `seconds`.
 */
export function away(x: Mono, o: { hz: number; seconds: number; seed: number }): Mono {
  const noise = noiseOf(o.seed);
  const n = Math.round(o.seconds * RATE);
  const y = new Float32Array(x.length + n);
  // Arrivals, denser and weaker with time; the first is the straight way.
  const ways: [number, number][] = [[0, 1]];
  for (let k = 0; k < 90; k++) {
    const p = (noise() * 0.5 + 0.5) ** 1.7;
    ways.push([Math.round(p * n), noise() * 0.42 * Math.exp(-3.4 * p)]);
  }
  for (const [at, g] of ways) for (let i = 0; i < x.length; i++) y[at + i] += x[i] * g;
  // Two slopes: gentle over the mid, steep over the crack.
  return filtered(filtered(y, 'low', o.hz, 0.6), 'low', o.hz * 2.6, 0.7);
}

/** `seconds` that repeat without a seam: what comes after the end is blended into the start. `x` holds `blend` more. */
export function closed(x: Mono, seconds: number, blend: number): Mono {
  const [n, m] = [Math.round(seconds * RATE), Math.round(blend * RATE)];
  const y = x.slice(0, n);
  for (let i = 0; i < m && n + i < x.length; i++) {
    const k = i / m;
    y[i] = y[i] * Math.sqrt(k) + x[n + i] * Math.sqrt(1 - k);
  }
  return y;
}

/** Evens out a stretch that swells (a machine driving past the microphone) so that it can go round. */
export function levelled(x: Mono, window = 0.5): Mono {
  const n = Math.round(window * RATE);
  const at: number[] = [];
  for (let i = 0; i < x.length; i += n / 2) at.push(Math.max(1e-5, loudRms(x, i - n / 2, i + n / 2)));
  const goal = at.reduce((a, b) => a + b, 0) / at.length;
  return x.map((v, i) => {
    const p = i / (n / 2);
    const k = Math.min(at.length - 1, Math.floor(p));
    const r = at[k] + (at[Math.min(at.length - 1, k + 1)] - at[k]) * (p - k);
    return (v * goal) / r;
  });
}
function loudRms(x: Mono, from: number, to: number): number {
  const s = x.subarray(Math.max(0, Math.round(from)), Math.min(x.length, Math.round(to)));
  return Math.sqrt(s.reduce((a, v) => a + v * v, 0) / Math.max(1, s.length));
}

/** Speech that nobody can make out, but that is still speech: short pieces, each turned round, in another order. */
export function garbled(x: Mono, seed: number): Mono {
  const noise = noiseOf(seed);
  const pieces: Mono[] = [];
  for (let at = 0; at < x.length; ) {
    const n = Math.round((0.07 + 0.075 * Math.abs(noise())) * RATE);
    pieces.push(faded(x.slice(at, at + n).reverse(), 0.006, 0.012));
    at += n;
  }
  // Near neighbours change places, so the rise and fall of the voice stays.
  for (let i = 0; i + 2 < pieces.length; i += 3) if (noise() > -0.3) [pieces[i], pieces[i + 2]] = [pieces[i + 2], pieces[i]];
  const y = new Float32Array(x.length);
  let at = 0;
  for (const p of pieces) {
    y.set(p.subarray(0, Math.max(0, y.length - at)), at);
    at += p.length;
  }
  return y;
}
