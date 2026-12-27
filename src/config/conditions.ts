/** The kinds of weather and the times of day a battle can open with. */
export const WEATHERS = ['clear', 'overcast', 'rain', 'snow', 'dust'] as const;
export type WeatherKind = (typeof WEATHERS)[number];

export const DAY_TIMES = ['day', 'evening', 'night'] as const;
export type DayTime = (typeof DAY_TIMES)[number];
