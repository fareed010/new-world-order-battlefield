/** What is written on the Earth: countries from public/geo/names.json, and the seas. */

export interface PlaceName {
  readonly text: string;
  /** Radians. */
  readonly lon: number;
  readonly lat: number;
  /** Radians of a great circle its ground is across: a name is written once it fits. */
  readonly across: number;
  readonly kind: 'country' | 'sea' | 'crossing';
}

const D = Math.PI / 180;

/** Waters whose name is not in dispute, and how far across they are, in degrees. */
const SEAS: readonly (readonly [string, number, number, number])[] = [
  ['Pacific Ocean', -150, 5, 70],
  ['Pacific Ocean', 165, 22, 40],
  ['Atlantic Ocean', -42, 28, 42],
  ['Atlantic Ocean', -15, -22, 38],
  ['Indian Ocean', 80, -20, 46],
  ['Southern Ocean', 60, -58, 40],
  ['Southern Ocean', -120, -60, 40],
  ['Arctic Ocean', -160, 80, 30],
  ['Mediterranean Sea', 18, 35, 17],
  ['Black Sea', 34.5, 43.3, 8],
  ['Caspian Sea', 50.6, 41.8, 7],
  ['Red Sea', 38.3, 20.3, 8],
  ['Arabian Sea', 64, 15, 17],
  ['Bay of Bengal', 88.5, 14, 14],
  ['North Sea', 3, 56.3, 8],
  ['Baltic Sea', 19.4, 57.6, 7],
  ['Norwegian Sea', 2, 68, 13],
  ['Barents Sea', 40, 74, 14],
  ['Kara Sea', 70, 76, 12],
  ['Bering Sea', -178, 58, 15],
  ['Gulf of Alaska', -146, 57, 13],
  ['Hudson Bay', -86, 60, 11],
  ['Labrador Sea', -54, 58, 12],
  ['Gulf of Guinea', 2, 1, 14],
  ['Caribbean Sea', -75, 15, 15],
  ['Coral Sea', 155, -17, 14],
  ['Tasman Sea', 160, -38, 16],
  ['Sea of Okhotsk', 149, 54, 12],
  ['Philippine Sea', 133, 18, 14],
  ['Great Australian Bight', 130, -35, 11],
];

const seas: readonly PlaceName[] = SEAS.map(([text, lon, lat, across]) => ({ text, lon: lon * D, lat: lat * D, across: across * D, kind: 'sea' }));

export async function loadNames(signal: AbortSignal): Promise<readonly PlaceName[]> {
  const res = await fetch('/geo/names.json', { signal });
  if (!res.ok) throw new Error(`/geo/names.json: HTTP ${res.status}`);
  const countries = (await res.json()) as [string, number, number, number][];
  return [...countries.map(([text, lon, lat, across]): PlaceName => ({ text, lon: lon * D, lat: lat * D, across: across * D, kind: 'country' })), ...seas].sort((a, b) => b.across - a.across);
}
