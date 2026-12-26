/** How people live on each map: what their houses are built of, what they grow, and how they fence and pave. Data only. */

import type { Rgb } from './climate';

export const CROPS = ['wheat', 'rows', 'ploughed', 'rape', 'paddy', 'fallow'] as const;
export type Crop = (typeof CROPS)[number];
export type Landmark = 'church' | 'mosque' | 'shrine' | 'silo' | 'tank';

export interface Living {
  roof: 'gable' | 'hip' | 'flat';
  /** Rise of the roof over half its span. */
  pitch: number;
  /** Look of the walls: smooth plaster, brick courses or planks. */
  wall: 'plaster' | 'brick' | 'planks';
  walls: readonly Rgb[];
  roofs: readonly Rgb[];
  /** Corrugated sheet instead of tiles. */
  sheet: boolean;
  /** Doors, shutters and window frames. */
  accents: readonly Rgb[];
  /** Share of houses with two floors, and with a porch along the front. */
  tall: number;
  /** Share of houses whose timber frame shows in the walls, and with a tower that catches the wind. */
  timber: number;
  windcatcher: number;
  porch: number;
  landmark: Landmark;
  /** What surrounds fields and yards. */
  bounds: 'wall' | 'fence' | 'hedge' | 'mud' | 'none';
  road: 'asphalt' | 'gravel' | 'dirt';
  crops: Partial<Record<Crop, number>>;
  /** Groups of fields per 1000 tiles of open land, the size of one field, and whether they are watered in circles. */
  farms: number;
  field: readonly [number, number];
  circles: boolean;
}

const EUROPE: Living = {
  roof: 'gable',
  pitch: 0.95,
  wall: 'plaster',
  walls: [[0.62, 0.55, 0.42], [0.66, 0.62, 0.53], [0.56, 0.42, 0.27], [0.58, 0.5, 0.42]],
  roofs: [[0.27, 0.085, 0.045], [0.21, 0.07, 0.04], [0.13, 0.075, 0.055]],
  sheet: false,
  accents: [[0.09, 0.13, 0.07], [0.16, 0.08, 0.04], [0.5, 0.48, 0.43]],
  tall: 0.45,
  timber: 0,
  windcatcher: 0,
  porch: 0,
  landmark: 'church',
  bounds: 'hedge',
  road: 'asphalt',
  crops: { wheat: 4, rows: 3, ploughed: 2, rape: 2 },
  farms: 5,
  field: [3.6, 2.5],
  circles: false,
};

const IRAN: Living = {
  ...EUROPE,
  roof: 'flat',
  walls: [[0.42, 0.29, 0.175], [0.48, 0.35, 0.22], [0.36, 0.245, 0.15], [0.55, 0.46, 0.34]],
  roofs: [[0.36, 0.26, 0.165]],
  accents: [[0.05, 0.19, 0.22], [0.17, 0.1, 0.055]],
  tall: 0.35,
  windcatcher: 0.3,
  landmark: 'mosque',
  bounds: 'mud',
  road: 'dirt',
  crops: { wheat: 3, rows: 3, ploughed: 3, fallow: 2 },
  farms: 1.8,
  field: [2.5, 1.7],
};

const LIVING: Readonly<Record<string, Living>> = {
  deu: { ...EUROPE, timber: 0.55 },
  gbr: {
    ...EUROPE,
    wall: 'brick',
    walls: [[0.25, 0.1, 0.062], [0.31, 0.15, 0.09], [0.42, 0.36, 0.27]],
    roofs: [[0.075, 0.08, 0.09], [0.1, 0.095, 0.095], [0.16, 0.085, 0.06]],
    accents: [[0.55, 0.54, 0.5], [0.05, 0.08, 0.12]],
    tall: 0.7,
    bounds: 'wall',
    field: [2.8, 2.1],
  },
  rus: {
    ...EUROPE,
    wall: 'planks',
    walls: [[0.15, 0.095, 0.055], [0.2, 0.14, 0.09], [0.13, 0.19, 0.2], [0.29, 0.25, 0.14]],
    roofs: [[0.16, 0.17, 0.17], [0.1, 0.16, 0.12], [0.24, 0.1, 0.06]],
    sheet: true,
    accents: [[0.5, 0.52, 0.52], [0.1, 0.2, 0.3]],
    tall: 0.1,
    bounds: 'fence',
    road: 'gravel',
    crops: { wheat: 5, ploughed: 4, fallow: 1 },
    farms: 2.2,
    field: [3.5, 2.5],
  },
  usa: {
    ...EUROPE,
    pitch: 0.75,
    wall: 'planks',
    walls: [[0.62, 0.62, 0.58], [0.5, 0.54, 0.55], [0.58, 0.5, 0.36], [0.27, 0.06, 0.04]],
    roofs: [[0.095, 0.09, 0.085], [0.14, 0.11, 0.09]],
    accents: [[0.6, 0.6, 0.56], [0.06, 0.09, 0.13]],
    tall: 0.4,
    porch: 0.6,
    landmark: 'silo',
    bounds: 'fence',
    crops: { wheat: 4, rows: 4, ploughed: 1, fallow: 1 },
    farms: 3,
    field: [3.3, 3.3],
    circles: true,
  },
  aus: {
    ...EUROPE,
    pitch: 0.55,
    wall: 'planks',
    walls: [[0.55, 0.52, 0.42], [0.42, 0.33, 0.22], [0.5, 0.52, 0.48]],
    roofs: [[0.3, 0.31, 0.31], [0.28, 0.12, 0.08], [0.2, 0.24, 0.2]],
    sheet: true,
    tall: 0,
    porch: 0.9,
    landmark: 'tank',
    bounds: 'fence',
    road: 'dirt',
    crops: { wheat: 4, fallow: 3, ploughed: 2 },
    farms: 1.6,
    field: [3.6, 2.6],
  },
  irn: IRAN,
  // Few fields: most of it is desert.
  gulf: { ...IRAN, farms: 0.2 },
  bra: {
    ...EUROPE,
    pitch: 0.55,
    walls: [[0.62, 0.57, 0.46], [0.55, 0.34, 0.16], [0.2, 0.36, 0.4], [0.56, 0.45, 0.2]],
    roofs: [[0.32, 0.115, 0.055], [0.26, 0.1, 0.055]],
    accents: [[0.07, 0.14, 0.26], [0.1, 0.2, 0.1], [0.55, 0.53, 0.48]],
    tall: 0.1,
    porch: 0.4,
    bounds: 'fence',
    road: 'dirt',
    crops: { rows: 6, ploughed: 2, wheat: 1 },
    farms: 2,
    field: [3.2, 2.3],
  },
  jpn: {
    ...EUROPE,
    roof: 'hip',
    pitch: 0.62,
    walls: [[0.6, 0.57, 0.5], [0.2, 0.13, 0.08], [0.46, 0.4, 0.31]],
    roofs: [[0.075, 0.08, 0.09], [0.06, 0.07, 0.075], [0.09, 0.1, 0.13]],
    accents: [[0.1, 0.06, 0.04]],
    tall: 0.4,
    timber: 0.5,
    landmark: 'shrine',
    bounds: 'none',
    crops: { paddy: 7, rows: 2 },
    farms: 5,
    field: [2.2, 1.5],
  },
  chn: {
    ...EUROPE,
    pitch: 0.7,
    walls: [[0.6, 0.58, 0.52], [0.34, 0.16, 0.1], [0.45, 0.36, 0.25]],
    roofs: [[0.09, 0.095, 0.1], [0.12, 0.11, 0.105]],
    accents: [[0.25, 0.05, 0.03], [0.1, 0.07, 0.05]],
    landmark: 'shrine',
    bounds: 'mud',
    crops: { paddy: 3, rows: 3, wheat: 2, ploughed: 1 },
    farms: 3.4,
    field: [2.7, 1.8],
  },
};

export function livingOf(mapId: string): Living {
  return LIVING[mapId] ?? EUROPE;
}
