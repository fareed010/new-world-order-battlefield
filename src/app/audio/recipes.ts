/**
 * Sounds made in code: engines, tracks, rotors, wind, steps, ricochets, reloads. Each recipe is a pure function
 * from a sample rate to samples in -1..1; the audio engine turns one into a buffer when it is first heard.
 * Loops join without a click: what turns goes round a whole number of times, noise is blended over the seam.
 */

export type Samples = Float32Array<ArrayBuffer>;
export interface Recipe {
  rate: number;
  loop?: true;
  make(rate: number): Samples;
}

const TAU = Math.PI * 2;

/** Seeded noise, so a recipe always gives the same sound. */
function noiseOf(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 2147483648 - 1;
  };
}

type Filter = (v: number) => number;
type Shape = 'low' | 'high' | 'band';

/** Second-order filter; `hz` may be moved with the returned function's second form. */
function biquad(shape: Shape, rate: number, hz: number, q = 0.7): Filter & { tune(hz: number): void } {
  let [b0, b1, b2, a1, a2] = [0, 0, 0, 0, 0];
  let [x1, x2, y1, y2] = [0, 0, 0, 0];
  const tune = (f: number) => {
    const w = (TAU * Math.min(f, rate * 0.45)) / rate;
    const cos = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    if (shape === 'low') [b0, b1, b2] = [(1 - cos) / 2 / a0, (1 - cos) / a0, (1 - cos) / 2 / a0];
    else if (shape === 'high') [b0, b1, b2] = [(1 + cos) / 2 / a0, -(1 + cos) / a0, (1 + cos) / 2 / a0];
    else [b0, b1, b2] = [alpha / a0, 0, -alpha / a0];
    a1 = (-2 * cos) / a0;
    a2 = (1 - alpha) / a0;
  };
  tune(hz);
  const f = (v: number) => {
    const y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = v;
    y2 = y1;
    y1 = y;
    return y;
  };
  return Object.assign(f, { tune });
}

/** Scale to a peak, after rounding the loudest spikes off. */
function finish(s: Samples, peak: number, drive = 1): Samples {
  let most = 1e-9;
  for (const v of s) most = Math.max(most, Math.abs(v));
  const top = Math.tanh(drive);
  for (let i = 0; i < s.length; i++) s[i] = (Math.tanh((s[i] / most) * drive) / top) * peak;
  return s;
}

/** `seconds` of `at(i, t)` that loops: what comes after the end is blended into the start. */
function looped(rate: number, seconds: number, at: (i: number, t: number) => number, blend = 0.25): Samples {
  const n = Math.round(rate * seconds);
  const extra = Math.round(rate * blend);
  const s = new Float32Array(n);
  // Filters settle before the first sample that is kept.
  for (let i = -Math.round(rate * 0.1); i < 0; i++) at(i, i / rate);
  for (let i = 0; i < n + extra; i++) {
    const v = at(i, i / rate);
    if (i < n) s[i] = v;
    else {
      const k = (i - n) / extra;
      s[i - n] = s[i - n] * Math.sqrt(k) + v * Math.sqrt(1 - k);
    }
  }
  return s;
}

function once(rate: number, seconds: number, at: (t: number, i: number) => number): Samples {
  const s = new Float32Array(Math.round(rate * seconds));
  const tail = Math.round(rate * 0.012);
  for (let i = 0; i < s.length; i++) s[i] = at(i / rate, i) * Math.min(1, (s.length - 1 - i) / tail);
  return s;
}

const strike = (t: number, at: number, decay: number) => (t < at ? 0 : Math.exp(-(t - at) / decay));
/** A struck piece of metal: partials that ring down, the high ones first. */
const clang = (t: number, at: number, hz: number, decay: number) =>
  t < at ? 0 : [1, 1.47, 2.09, 2.56, 3.39].reduce((v, k, i) => v + Math.sin(TAU * hz * k * (t - at)) * Math.exp(-((t - at) * (1 + i * 0.8)) / decay) * (0.8 / (i + 1)), 0);

/** An engine: `cylinders` fire in turn, each a little differently, `cycles` times in `seconds`. */
function engine(rate: number, seconds: number, cycles: number, cylinders: number, o: { body: number; bark: number; hiss: number; seed: number }): Samples {
  const noise = noiseOf(o.seed);
  const uneven = Array.from({ length: cylinders }, () => 1 + noise() * 0.28);
  const body = biquad('low', rate, o.body, 1.1);
  const pipe = biquad('band', rate, o.bark, 1.6);
  const hiss = biquad('band', rate, 2600, 0.6);
  const perBang = seconds / (cycles * cylinders);
  return finish(
    looped(
      rate,
      seconds,
      (_, t) => {
        const bangs = t / perBang;
        const k = Math.floor(bangs);
        const p = bangs - k;
        const force = uneven[((k % cylinders) + cylinders) % cylinders];
        const bang = force * Math.exp(-p * 5) * (1 - Math.exp(-p * 60));
        const n = noise();
        return body(bang * 2 - 0.4 + n * 0.12) * 0.9 + pipe(bang + n * bang * 0.9) * 2.6 + hiss(n) * o.hiss * (0.5 + bang);
      },
      0.12,
    ),
    0.8,
    1.6,
  );
}

const hum = (rate: number, seconds: number, parts: readonly (readonly [hz: number, level: number])[]) => {
  // Whole turns in the loop, so it closes.
  const whole = parts.map(([hz, level]) => [Math.round(hz * seconds) / seconds, level] as const);
  return (t: number) => whole.reduce((v, [hz, level]) => v + Math.sin(TAU * hz * t) * level, 0);
};

export const RECIPES = {
  /** V12 of a tank. */
  diesel: { rate: 22050, loop: true, make: (r) => engine(r, 2, 10, 6, { body: 150, bark: 330, hiss: 0.16, seed: 11 }) },
  /** Gas turbine of a tank: a whine over a rush of air, and no beat. */
  turbine: {
    rate: 32000,
    loop: true,
    make: (r) => {
      const noise = noiseOf(421);
      const rush = biquad('band', r, 1500, 0.6);
      const low = biquad('low', r, 170);
      const whine = hum(r, 2, [[1870, 0.7], [1883, 0.45], [2805, 0.3], [3740, 0.22], [935, 0.3]]);
      return finish(looped(r, 2, (_, t) => {
        const n = noise();
        return rush(n) * 1.1 + low(n) * 2.2 + whine(t) * 0.2;
      }), 0.7, 1.3);
    },
  },
  /** Small racing engine at the back of a light boat: high, thin and angry. */
  racer: { rate: 22050, loop: true, make: (r) => engine(r, 2, 44, 4, { body: 330, bark: 1350, hiss: 0.2, seed: 433 }) },
  /** Straight six of a lorry. */
  truck: { rate: 22050, loop: true, make: (r) => engine(r, 2, 14, 6, { body: 190, bark: 520, hiss: 0.2, seed: 23 }) },
  petrol: { rate: 22050, loop: true, make: (r) => engine(r, 2, 26, 4, { body: 260, bark: 880, hiss: 0.12, seed: 37 }) },
  /** Track links over the sprocket, and a dry squeal. */
  tracks: {
    rate: 22050,
    loop: true,
    make: (r) => {
      const noise = noiseOf(5);
      const links = 26;
      const loud = Array.from({ length: links }, () => 0.55 + 0.45 * Math.abs(noise()));
      const plate = biquad('band', r, 1250, 2.2);
      const ground = biquad('low', r, 240);
      const squeal = hum(r, 2, [[1730, 0.5], [2310, 0.35], [2960, 0.2]]);
      return finish(
        looped(r, 2, (_, t) => {
          const at = (t / 2) * links;
          const k = Math.floor(at);
          const p = at - k;
          const hit = loud[((k % links) + links) % links] * Math.exp(-p * 9);
          const n = noise();
          const creak = Math.max(0, Math.sin(Math.PI * t) * Math.sin(3 * Math.PI * t)) ** 2;
          return plate(n * hit) * 2.4 + ground(n * (0.6 + hit)) * 1.6 + squeal(t) * creak * 0.05;
        }),
        0.7,
        1.3,
      );
    },
  },
  /** Tyres and springs on dirt. */
  tyres: {
    rate: 22050,
    loop: true,
    make: (r) => {
      const noise = noiseOf(71);
      const roll = biquad('low', r, 420);
      const grit = biquad('band', r, 1900, 0.8);
      let stone = 0;
      return finish(
        looped(r, 2, () => {
          const n = noise();
          stone = noise() > 0.9985 ? 1 : stone * 0.993;
          return roll(n) * 1.5 + grit(n * (0.16 + stone));
        }),
        0.6,
        1.2,
      );
    },
  },
  /** Blade slap over a turbine. */
  rotor: {
    rate: 22050,
    loop: true,
    make: (r) => {
      const noise = noiseOf(91);
      const slap = biquad('low', r, 210, 1.2);
      const air = biquad('band', r, 850, 0.7);
      const turbine = hum(r, 2, [[1180, 0.5], [1770, 0.3], [2363, 0.22], [3541, 0.12]]);
      return finish(
        looped(r, 2, (_, t) => {
          const p = (t * 11) % 1;
          const beat = Math.exp(-(p < 0 ? p + 1 : p) * 7);
          const n = noise();
          return slap(beat * 2.2 - 0.3 + n * beat * 0.7) * 1.7 + air(n) * (0.18 + beat * 0.75) + turbine(t) * 0.045;
        }),
        0.8,
        1.5,
      );
    },
  },
  /** A rotor of two wide blades: slap, pause, slap. */
  slap: {
    rate: 22050,
    loop: true,
    make: (r) => {
      const noise = noiseOf(443);
      const low = biquad('low', r, 150, 1.3);
      const edge = biquad('band', r, 520, 0.9);
      const turbine = hum(r, 2, [[890, 0.5], [1335, 0.3]]);
      return finish(looped(r, 2, (_, t) => {
        const p = (((t * 5.5) % 1) + 1) % 1;
        const beat = Math.exp(-p * 11) * (1 - Math.exp(-p * 90));
        const n = noise();
        return low(beat * 3 - 0.25 + n * beat) * 2.2 + edge(n) * (0.08 + beat * 1.5) + turbine(t) * 0.04;
      }), 0.85, 1.7);
    },
  },
  jet: {
    rate: 32000,
    loop: true,
    make: (r) => {
      const noise = noiseOf(101);
      const roar = biquad('low', r, 520);
      const tear = biquad('band', r, 2400, 0.7);
      const fan = hum(r, 2, [[3120, 0.6], [4680, 0.3], [1560, 0.3]]);
      let swell = 0;
      return finish(
        looped(r, 2, (_, t) => {
          const n = noise();
          swell += (Math.abs(noise()) - swell) * 0.0006;
          return roar(n) * 1.9 * (0.7 + swell) + tear(n) * 0.34 + fan(t) * 0.05;
        }),
        0.8,
        1.4,
      );
    },
  },
  ship: { rate: 22050, loop: true, make: (r) => engine(r, 3, 12, 8, { body: 95, bark: 190, hiss: 0.05, seed: 131 }) },
  /** Water along a hull. */
  wash: {
    rate: 22050,
    loop: true,
    make: (r) => {
      const noise = noiseOf(151);
      const deep = biquad('low', r, 500);
      const foam = biquad('band', r, 2700, 0.5);
      return finish(
        looped(r, 4, (_, t) => {
          const swell = 0.62 + 0.24 * Math.sin((TAU * 3 * t) / 4) + 0.14 * Math.sin((TAU * 7 * t) / 4 + 1);
          const n = noise();
          return (deep(n) * 1.3 + foam(n) * 0.55) * swell;
        }),
        0.65,
      );
    },
  },
  /** Lift fans of a hovercraft. */
  fan: {
    rate: 22050,
    loop: true,
    make: (r) => {
      const noise = noiseOf(171);
      const air = biquad('band', r, 620, 0.5);
      const blades = hum(r, 2, [[148, 0.8], [296, 0.45], [444, 0.3], [888, 0.12]]);
      return finish(looped(r, 2, (_, t) => air(noise()) * 1.3 + blades(t) * 0.24), 0.7, 1.3);
    },
  },
  /** Four small electric motors at full power: a thin scream that beats, as no two of them turn alike. */
  scream: {
    rate: 32000,
    loop: true,
    make: (r) => {
      const noise = noiseOf(479);
      const air = biquad('band', r, 3400, 0.8);
      const motors = hum(r, 2, [[612, 0.5], [619, 0.5], [631, 0.45], [640, 0.4], [1224, 0.5], [1238, 0.4], [1893, 0.3], [2476, 0.28], [2560, 0.2], [3740, 0.12]]);
      return finish(looped(r, 2, (_, t) => motors(t) * (0.8 + 0.2 * Math.sin(TAU * 9 * t)) + air(noise()) * 0.7), 0.7, 1.8);
    },
  },
  /** Hydraulics of a walking machine. */
  servo: {
    rate: 22050,
    loop: true,
    make: (r) => {
      const noise = noiseOf(191);
      const oil = biquad('band', r, 1500, 1.1);
      const motor = hum(r, 2, [[96, 0.7], [192, 0.4], [612, 0.24], [1224, 0.12]]);
      return finish(looped(r, 2, (_, t) => motor(t) * (0.8 + 0.2 * Math.sin(TAU * 2 * t)) + oil(noise()) * 0.3), 0.65, 1.4);
    },
  },
  wind: {
    rate: 16000,
    loop: true,
    make: (r) => {
      const noise = noiseOf(211);
      const body = biquad('low', r, 420, 0.8);
      const whistle = biquad('band', r, 640, 5);
      return finish(
        looped(
          r,
          8,
          (i, t) => {
            const gust = 0.55 + 0.27 * Math.sin((TAU * t) / 8) + 0.18 * Math.sin((TAU * 3 * t) / 8 + 2);
            if (i % 64 === 0) {
              body.tune(220 + 480 * gust);
              whistle.tune(430 + 420 * gust);
            }
            const n = noise();
            return (body(n) * 1.5 + whistle(n) * 0.55 * gust) * (0.35 + gust * 0.65);
          },
          0.8,
        ),
        0.7,
      );
    },
  },

  /** A rifle behind a silencer: a push of air and the bolt. */
  muffled: {
    rate: 32000,
    make: (r) => {
      const noise = noiseOf(457);
      const body = biquad('low', r, 260, 1.1);
      const air = biquad('band', r, 1100, 0.7);
      const bolt = biquad('band', r, 3400, 1.4);
      return finish(once(r, 0.26, (t) => {
        const n = noise();
        return body(n) * strike(t, 0, 0.03) * 5 + air(n) * strike(t, 0, 0.022) * 1.5 + bolt(n) * strike(t, 0.036, 0.006) * 0.8 + Math.sin(TAU * (125 - t * 160) * t) * strike(t, 0, 0.035) * 0.8;
      }), 0.8, 1.4);
    },
  },
  /** A small charge throws a missile out of its tube: a hollow pop, before the motor. */
  cough: {
    rate: 32000,
    make: (r) => {
      const noise = noiseOf(461);
      const tube = biquad('band', r, 230, 2.4);
      const puff = biquad('band', r, 1300, 0.6);
      return finish(once(r, 0.5, (t) => {
        const n = noise();
        return n * strike(t, 0, 0.002) * 0.9 + tube(n) * strike(t, 0, 0.055) * 7 + puff(n) * strike(t, 0.004, 0.07) * 1.1 + Math.sin(TAU * (92 - t * 60) * t) * strike(t, 0, 0.08) * 0.9;
      }), 0.85, 1.6);
    },
  },
  /** A grenade launcher: a hollow knock with a ring of the barrel. */
  thunk: {
    rate: 32000,
    make: (r) => {
      const noise = noiseOf(463);
      const barrel = biquad('band', r, 410, 4.5);
      const body = biquad('low', r, 180);
      const bolt = biquad('band', r, 2900, 1.5);
      return finish(once(r, 0.42, (t) => {
        const n = noise();
        return barrel(n) * strike(t, 0, 0.045) * 7 + body(n) * strike(t, 0, 0.04) * 5 + Math.sin(TAU * 205 * t) * strike(t, 0, 0.05) * 0.7 + bolt(n) * strike(t, 0.11, 0.009) * 0.9 + clang(t, 0.112, 1240, 0.02) * 0.2;
      }), 0.85, 1.5);
    },
  },
  /** Three darts at more than three times the speed of sound: a pop, then one tearing crack that is gone at once. */
  dart: {
    rate: 32000,
    make: (r) => {
      const noise = noiseOf(467);
      const body = biquad('low', r, 210);
      const tear = biquad('band', r, 4200, 1.1);
      const rush = biquad('band', r, 1700, 0.6);
      return finish(once(r, 1.1, (t, i) => {
        if (i % 32 === 0) tear.tune(1300 + 4600 * Math.exp(-Math.max(0, t - 0.09) * 4));
        const n = noise();
        const cracks = strike(t, 0.09, 0.0025) + strike(t, 0.102, 0.0025) + strike(t, 0.114, 0.0025);
        return body(n) * (strike(t, 0, 0.03) * 3 + strike(t, 0.09, 0.05) * 5) + n * cracks * 1.7 + tear(n) * strike(t, 0.09, 0.2) * 2.4 + rush(n) * strike(t, 0.09, 0.11) * 1.5;
      }), 0.9, 1.7);
    },
  },
  /** A missile's motor burning on, away from the ear. */
  hiss: {
    rate: 32000,
    make: (r) => {
      const noise = noiseOf(479);
      const gas = biquad('band', r, 2600, 0.8);
      const deep = biquad('low', r, 330);
      return finish(once(r, 2.4, (t, i) => {
        if (i % 32 === 0) gas.tune(900 + 2300 * Math.exp(-t * 1.5));
        const n = noise();
        return (gas(n) * 1.5 + deep(n) * 0.9) * Math.min(1, t * 14) * Math.exp(-t * 1.5);
      }), 0.6);
    },
  },
  /** A wire that runs off its spool behind a missile. */
  whirr: {
    rate: 32000,
    make: (r) => {
      const noise = noiseOf(487);
      const wire = biquad('band', r, 3300, 2.2);
      let turn = 0;
      return finish(once(r, 1.5, (t) => {
        turn += (74 - 26 * t) / r;
        const lap = Math.exp(-(turn % 1) * 5);
        return (wire(noise()) * (0.35 + lap * 2) + Math.sin(TAU * turn * 6) * 0.12) * Math.min(1, t * 12) * Math.exp(-t * 1.9);
      }), 0.55);
    },
  },
  /** An automatic loader: motor, chain, and the round going home. */
  loader: {
    rate: 22050,
    make: (r) => {
      const noise = noiseOf(491);
      const steel = biquad('band', r, 1150, 1.3);
      const thud = biquad('low', r, 170);
      return finish(once(r, 1.15, (t) => {
        const n = noise();
        const turning = t > 0.04 && t < 0.62 ? Math.min(1, (t - 0.04) * 20, (0.62 - t) * 20) : 0;
        const teeth = Math.exp(-((t * 21) % 1) * 7);
        return turning * (Math.sin(TAU * 118 * t) * 0.22 + steel(n) * teeth * 1.1) + (steel(n) * strike(t, 0.7, 0.035) + thud(n) * strike(t, 0.7, 0.05) * 3) * 2 + clang(t, 0.7, 480, 0.1) * 0.6 + clang(t, 0.9, 690, 0.06) * 0.4;
      }), 0.8, 1.4);
    },
  },

  /** A boot on dirt: heel, then the crunch of the sole. */
  step: {
    rate: 22050,
    make: (r) => {
      const noise = noiseOf(231);
      const heel = biquad('low', r, 170);
      const grit = biquad('band', r, 2300, 0.7);
      return finish(once(r, 0.2, (t) => {
        const n = noise();
        return heel(n) * strike(t, 0, 0.02) * 5 + grit(n) * (strike(t, 0.004, 0.018) * 0.7 + strike(t, 0.055, 0.032) * 0.95);
      }), 0.7);
    },
  },
  /** A machine's foot. */
  stomp: {
    rate: 22050,
    make: (r) => {
      const noise = noiseOf(251);
      const earth = biquad('low', r, 130);
      return finish(once(r, 0.55, (t) => earth(noise()) * strike(t, 0, 0.09) * 6 + Math.sin(TAU * (52 - t * 30) * t) * strike(t, 0, 0.1) + clang(t, 0.02, 310, 0.09) * 0.25), 0.85, 1.5);
    },
  },
  /** A bullet glancing off steel or stone and singing away. */
  ricochet: {
    rate: 32000,
    make: (r) => {
      const noise = noiseOf(271);
      let phase = 0;
      const air = biquad('band', r, 3200, 3);
      return finish(once(r, 0.75, (t, i) => {
        const hz = 1150 + 2600 * Math.exp(-t * 4.2);
        phase += (TAU * hz) / r;
        if (i % 32 === 0) air.tune(hz * 1.2);
        const wobble = 0.6 + 0.4 * Math.sin(TAU * 34 * t);
        const n = noise();
        return n * strike(t, 0, 0.003) * 1.4 + clang(t, 0, 2150, 0.03) * 0.4 + (Math.sin(phase) * 0.5 + air(n) * 1.4) * wobble * Math.min(1, t * 60) * Math.exp(-t * 6);
      }), 0.75);
    },
  },
  /** A bullet passing the ear: the crack of the air, then its hiss. */
  crack: {
    rate: 32000,
    make: (r) => {
      const noise = noiseOf(291);
      const hiss = biquad('band', r, 4200, 1.4);
      return finish(once(r, 0.24, (t, i) => {
        if (i % 32 === 0) hiss.tune(5200 - 13000 * t);
        const n = noise();
        return n * strike(t, 0, 0.0016) * 1.6 + hiss(n) * 1.6 * Math.min(1, t * 90) * Math.exp(-t * 17);
      }), 0.8);
    },
  },
  /** Active protection: the charge on the turret, and at once the rocket it meets. */
  stopped: {
    rate: 32000,
    make: (r) => {
      const noise = noiseOf(351);
      const body = biquad('low', r, 420);
      const air = biquad('band', r, 2600, 0.8);
      return finish(once(r, 0.9, (t) => {
        const n = noise();
        return n * strike(t, 0, 0.0022) * 1.8 + n * strike(t, 0.055, 0.005) * 1.5 + body(n) * strike(t, 0.055, 0.09) * 4 + air(n) * strike(t, 0.06, 0.12) * 0.7 + clang(t, 0.056, 1480, 0.16) * 0.35 + clang(t, 0.06, 2310, 0.1) * 0.2;
      }), 0.9, 1.6);
    },
  },
  /** A shell coming down. */
  whistle: {
    rate: 32000,
    make: (r) => {
      const noise = noiseOf(311);
      let phase = 0;
      const air = biquad('band', r, 1500, 2.4);
      return finish(once(r, 0.8, (t, i) => {
        const k = t / 0.8;
        const hz = 1750 - 950 * k * k;
        phase += (TAU * hz) / r;
        if (i % 32 === 0) air.tune(hz);
        return (Math.sin(phase + Math.sin(TAU * 27 * t) * 0.5) * 0.4 + air(noise()) * 1.7) * Math.min(1, t * 9) * (0.25 + 0.75 * k * k);
      }), 0.7);
    },
  },
  /** Bullets and splinters on the armour one sits in. */
  hull: {
    rate: 22050,
    make: (r) => {
      const noise = noiseOf(331);
      return finish(once(r, 0.7, (t) => noise() * strike(t, 0, 0.004) + clang(t, 0, 236, 0.17) + clang(t, 0.003, 611, 0.08) * 0.5), 0.85, 1.6);
    },
  },
  /** Magazine out, magazine in, bolt home. */
  reload: {
    rate: 32000,
    make: (r) => {
      const noise = noiseOf(351);
      const tin = biquad('band', r, 3100, 1.3);
      const slide = biquad('band', r, 5200, 1.2);
      return finish(once(r, 0.72, (t) => {
        const n = noise();
        const clicks = strike(t, 0, 0.007) * 0.55 + strike(t, 0.27, 0.011) * 0.9 + strike(t, 0.3, 0.006) * 0.6 + strike(t, 0.5, 0.008) * 0.75 + strike(t, 0.6, 0.009);
        const rub = t > 0.51 && t < 0.6 ? 0.22 : t > 0.02 && t < 0.09 ? 0.1 : 0;
        return tin(n) * clicks * 3 + slide(n) * rub + clang(t, 0.27, 1650, 0.012) * 0.25 + clang(t, 0.6, 2450, 0.018) * 0.35;
      }), 0.75);
    },
  },
  /** A shell rammed home and the breech falling shut. */
  breech: {
    rate: 22050,
    make: (r) => {
      const noise = noiseOf(371);
      const steel = biquad('band', r, 900, 1.2);
      const thud = biquad('low', r, 160);
      return finish(once(r, 0.95, (t) => {
        const n = noise();
        const ram = t > 0.05 && t < 0.34 ? 0.3 + t : 0;
        return steel(n) * (ram * 0.6 + strike(t, 0.35, 0.03) * 1.4 + strike(t, 0.62, 0.04) * 2.4) + thud(n) * strike(t, 0.62, 0.06) * 6 + clang(t, 0.62, 420, 0.11) * 0.7 + clang(t, 0.35, 760, 0.05) * 0.4;
      }), 0.85, 1.4);
    },
  },
  /** A hit of one's own: a dry tick. */
  hitmark: {
    rate: 32000,
    make: (r) => {
      const noise = noiseOf(391);
      return finish(once(r, 0.12, (t) => noise() * strike(t, 0, 0.0025) * 0.7 + clang(t, 0, 2150, 0.014) * 0.8 + clang(t, 0.004, 1180, 0.02) * 0.5), 0.6);
    },
  },
  /** A kill: two rising knocks on steel. */
  killmark: {
    rate: 32000,
    make: (r) => {
      const noise = noiseOf(401);
      return finish(once(r, 0.5, (t) => noise() * (strike(t, 0, 0.003) + strike(t, 0.085, 0.003)) * 0.5 + clang(t, 0, 980, 0.05) * 0.8 + clang(t, 0.085, 1470, 0.11) + clang(t, 0, 245, 0.06) * 0.7), 0.7);
    },
  },
  /** The hull is failing: two short horns. */
  hullwarn: {
    rate: 22050,
    make: (r) =>
      finish(once(r, 0.62, (t) => {
        const on = t < 0.2 ? t : t > 0.3 && t < 0.5 ? t - 0.3 : -1;
        if (on < 0) return 0;
        const shape = Math.min(1, on * 80, (0.2 - on) * 80);
        return (Math.sin(TAU * 660 * t) + 0.4 * Math.sin(TAU * 1320 * t) + 0.2 * Math.sin(TAU * 1980 * t)) * shape;
      }), 0.6),
  },
  /** What is left in the ears after a blast beside them. */
  ring: {
    rate: 22050,
    make: (r) =>
      finish(once(r, 2.2, (t) => (Math.sin(TAU * 3950 * t) + 0.6 * Math.sin(TAU * 4310 * t + 1) + 0.25 * Math.sin(TAU * 2870 * t)) * Math.min(1, t * 6) * Math.exp(-t * 1.7)), 0.6),
  },
  /** A spent case on the floor. */
  casing: {
    rate: 32000,
    make: (r) => finish(once(r, 0.4, (t) => clang(t, 0, 3300, 0.045) + clang(t, 0.11, 3560, 0.035) * 0.6 + clang(t, 0.18, 3420, 0.03) * 0.4 + clang(t, 0.22, 3700, 0.03) * 0.25), 0.6),
  },
} as const satisfies Record<string, Recipe>;

/** What a yard between buildings makes of a click: many short ways from wall to wall, dense and soon over. Left and right differ. */
export function roomResponse(rate: number): { rate: number; channels: Samples[] } {
  const channels = [411, 431].map((seed) => {
    const noise = noiseOf(seed);
    const s = new Float32Array(Math.round(rate * 0.6));
    const dull = biquad('low', rate, 3400);
    for (let k = 0; k < 130; k++) {
      const t = 0.012 + 0.5 * Math.abs(noise()) ** 1.6;
      s[Math.floor(t * rate)] += Math.sign(noise()) * Math.exp(-t * 9) * (0.4 + 0.6 * Math.abs(noise()));
    }
    let power = 0;
    for (let i = 0; i < s.length; i++) power += (s[i] = dull(s[i])) ** 2;
    return s.map((v) => v / Math.sqrt(power));
  });
  return { rate, channels };
}

export type MadeId = keyof typeof RECIPES;
type Looping<I extends MadeId> = (typeof RECIPES)[I] extends { loop: true } ? I : never;
export type MadeLoopId = { [I in MadeId]: Looping<I> }[MadeId];
export type MadeCueId = Exclude<MadeId, MadeLoopId>;
