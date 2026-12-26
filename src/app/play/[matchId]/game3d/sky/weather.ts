/**
 * The weather of a match and the hour it starts at: both follow from the map's climate and the match seed, so
 * every player sees the same. A picture only; nothing here reaches the simulation.
 */

export const WEATHERS = ['clear', 'overcast', 'rain', 'snow', 'dust'] as const;
export type WeatherKind = (typeof WEATHERS)[number];

/** Everything 0..1. */
export interface Weather {
  /** How closed the sky is. */
  cloud: number;
  rain: number;
  snow: number;
  dust: number;
  /** Water and snow on the ground: they come slowly and outlast the fall. */
  wet: number;
  lying: number;
}

/** Chances of clear, overcast, rain, snow and dust. */
type Odds = readonly [number, number, number, number, number];
const TEMPERATE: Odds = [0.4, 0.25, 0.27, 0.08, 0];
const ODDS: Readonly<Record<string, Odds>> = {
  aus: [0.55, 0.1, 0.1, 0, 0.25],
  jpn: [0.35, 0.22, 0.35, 0.08, 0],
  deu: [0.36, 0.24, 0.28, 0.12, 0],
  usa: [0.45, 0.18, 0.2, 0.05, 0.12],
  gbr: [0.22, 0.34, 0.42, 0.02, 0],
  bra: [0.42, 0.14, 0.44, 0, 0],
  rus: [0.3, 0.22, 0.12, 0.36, 0],
  chn: [0.4, 0.2, 0.2, 0.1, 0.1],
  irn: [0.5, 0.12, 0.08, 0.04, 0.26],
  gulf: [0.62, 0.1, 0.04, 0, 0.24],
  // Every climate at once: only what may fall anywhere.
  world: [0.5, 0.25, 0.25, 0, 0],
};

/** Local hours a match may start at: mostly by day, now and then into the evening or at night. */
const STARTS = [7, 8.5, 9.5, 11, 13.5, 15, 16.5, 17.75, 20.5, 22] as const;

/** Real seconds one kind of weather holds, and how long it takes to turn. */
const SPELL_S = 300;
const TURN_S = 50;
/** Where a storm has to pass, or half a war would be fought in it: how long one is in the air, and how long it takes to come and to go (s). */
const PASSING: Readonly<Record<string, { lasts: number; turns: number }>> = { gulf: { lasts: 85, turns: 28 } };
/** Seconds rain and snow need to cover the ground, and it needs to dry or thaw to about a third. */
const SOAK_S = 45;
const DRY_S = 160;
const SETTLE_S = 110;
const THAW_S = 260;

const FALL: Readonly<Record<WeatherKind, Omit<Weather, 'wet' | 'lying'>>> = {
  clear: { cloud: 0, rain: 0, snow: 0, dust: 0 },
  overcast: { cloud: 0.8, rain: 0, snow: 0, dust: 0 },
  rain: { cloud: 1, rain: 1, snow: 0, dust: 0 },
  snow: { cloud: 0.9, rain: 0, snow: 1, dust: 0 },
  dust: { cloud: 0.25, rain: 0, snow: 0, dust: 1 },
};

/** An even share 0..1 from a seed and a place in its sequence. */
function draw(seed: number, n: number): number {
  let h = Math.imul(seed ^ 0x5bd1e995, 0x85ebca6b) ^ Math.imul(n + 0x3c6ef372, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 13), 0x297a2d39);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export function startHour(seed: number): number {
  return STARTS[Math.floor(draw(seed, 0) * STARTS.length)];
}

/** What the `n`-th spell of a match brings. */
export function spell(mapId: string, seed: number, n: number): WeatherKind {
  let left = draw(seed, n + 1);
  const odds = ODDS[mapId] ?? TEMPERATE;
  for (let i = 0; i < odds.length; i++) if ((left -= odds[i]) < 0) return WEATHERS[i];
  return 'clear';
}

/** Hours and spells a player's very first battle may have: broad daylight and a clear sky for a quarter of an hour. */
const FIRST_HOURS = [8.5, 9.5, 11];
const FIRST_SPELLS = 3;

/** A seed whose match is fought by day in clear weather; `roll` draws seeds. */
export function fairSeed(mapId: string, roll: () => number): number {
  let seed = roll();
  for (let i = 0; i < 4000; i++, seed = roll()) {
    if (!FIRST_HOURS.includes(startHour(seed))) continue;
    let fair = true;
    for (let n = 0; n < FIRST_SPELLS; n++) fair &&= spell(mapId, seed, n) === 'clear';
    if (fair) return seed;
  }
  return seed;
}

/** Weather that has held for long: the ground is as it leaves it. */
export function settled(kind: WeatherKind, out: Weather): Weather {
  return Object.assign(out, FALL[kind], { wet: FALL[kind].rain, lying: FALL[kind].snow });
}

/** Weather after `seconds` of the match. The first spell has already lasted when it begins. */
export function weatherAt(mapId: string, seed: number, seconds: number, out: Weather): Weather {
  const s = Math.max(0, seconds);
  const n = Math.floor(s / SPELL_S);
  const passing = PASSING[mapId];
  const kind = spell(mapId, seed, n);
  const earlier = spell(mapId, seed, Math.max(0, n - 1));
  const storm = passing && kind === 'dust';
  const now = FALL[storm && s - n * SPELL_S > passing.lasts / 2 ? 'clear' : kind];
  // One that has passed is over when the next spell begins; the first of a match is there from the start.
  const before = FALL[storm && now !== FALL.dust ? 'dust' : passing && n > 0 && earlier === 'dust' ? 'clear' : earlier];
  const since = s - n * SPELL_S;
  const k = !storm ? Math.min(1, since / TURN_S) : now === FALL.dust ? Math.min(1, since / passing.turns) : Math.min(1, Math.max(0, (since - passing.lasts + passing.turns) / passing.turns));
  const turn = k * k * (3 - 2 * k);
  out.cloud = before.cloud + (now.cloud - before.cloud) * turn;
  out.rain = before.rain + (now.rain - before.rain) * turn;
  out.snow = before.snow + (now.snow - before.snow) * turn;
  out.dust = before.dust + (now.dust - before.dust) * turn;
  out.wet = out.lying = 0;
  for (let i = 0; i <= n; i++) {
    const fell = spell(mapId, seed, i);
    if (fell !== 'rain' && fell !== 'snow') continue;
    const lasted = i === 0 ? Infinity : Math.min(s, (i + 1) * SPELL_S) - i * SPELL_S;
    const ago = Math.max(0, s - (i + 1) * SPELL_S);
    if (fell === 'rain') out.wet = Math.max(out.wet, (1 - Math.exp(-lasted / SOAK_S)) * Math.exp(-ago / DRY_S));
    else out.lying = Math.max(out.lying, (1 - Math.exp(-lasted / SETTLE_S)) * Math.exp(-ago / THAW_S));
  }
  // Rain takes the snow with it.
  out.lying *= 1 - 0.7 * out.rain;
  return out;
}

/** Haze per tile in clear air at the ground, and with this weather (FogExp2 density). */
export const CLEAR_AIR = 0.0052;
export function hazeOf(w: Readonly<Weather>): number {
  return CLEAR_AIR * (1 + 0.9 * w.rain + 1.1 * w.snow + 2.2 * w.dust + 0.2 * w.cloud);
}

/**
 * A dust storm at eye level: a wall that closes the view about `wall` tiles away, thin within the sight of units, and
 * gusts that run past before it, each hiding at most `gust` of what is behind it for a moment.
 */
export const STORM = { wall: 22, gust: 0.17 } as const;
/** Share of a thing `far` tiles away that the wall hides. */
export const wallOf = (far: number): number => 1 - Math.exp(-((far / STORM.wall) ** 4));
