/**
 * The weather and the hour a skirmish opens with. Both follow from the match seed (game3d/sky/weather.ts), so a wish
 * is granted by drawing seeds until one brings it: nothing extra is stored in the match.
 */
import { WEATHERS, spell, startHour, type WeatherKind } from '@/app/play/[matchId]/game3d/sky/weather';

export const DAY_TIMES = ['day', 'evening', 'night'] as const;
export type DayTime = (typeof DAY_TIMES)[number];

/** Absent = as it comes. */
export interface Conditions {
  weather?: WeatherKind;
  time?: DayTime;
}

export const WEATHER_LABEL: Readonly<Record<WeatherKind, string>> = { clear: 'Clear', overcast: 'Overcast', rain: 'Rain', snow: 'Snow', dust: 'Dust storm' };
export const TIME_LABEL: Readonly<Record<DayTime, string>> = { day: 'Day', evening: 'Evening', night: 'Night' };

export const isWeather = (v: unknown): v is WeatherKind => (WEATHERS as readonly unknown[]).includes(v);
export const isDayTime = (v: unknown): v is DayTime => (DAY_TIMES as readonly unknown[]).includes(v);

/** The rarest weather opens one match in fifty on its map, so these seeds show every kind it can have. */
const SAMPLE = 2000;
const known = new Map<string, readonly WeatherKind[]>();

/** The weather a map's climate allows. */
export function weathersOn(mapId: string): readonly WeatherKind[] {
  let kinds = known.get(mapId);
  if (!kinds) {
    const seen = new Set<WeatherKind>();
    for (let seed = 0; seed < SAMPLE; seed++) seen.add(spell(mapId, seed, 0));
    known.set(mapId, (kinds = WEATHERS.filter((w) => seen.has(w))));
  }
  return kinds;
}

export function timeOf(seed: number): DayTime {
  const hour = startHour(seed);
  return hour < 17 ? 'day' : hour < 19 ? 'evening' : 'night';
}

/** Spells of five minutes the wished weather should hold, and how many seeds to try for it. */
const HOLD = 3;
const DRAWS = 20_000;

/** A seed whose match opens as wished and stays so for as long as `roll` finds; the weather is dropped where the climate has none of it. */
export function seedFor(mapId: string, { weather, time }: Conditions, roll: () => number): number {
  const wish = weather && weathersOn(mapId).includes(weather) ? weather : undefined;
  let best = roll();
  let held = -1;
  for (let i = 0, seed = best; i < DRAWS && held < HOLD; i++, seed = roll()) {
    if (time && timeOf(seed) !== time) continue;
    let n = 0;
    while (n < HOLD && (!wish || spell(mapId, seed, n) === wish)) n++;
    if (n > held) [best, held] = [seed, n];
  }
  return best;
}
