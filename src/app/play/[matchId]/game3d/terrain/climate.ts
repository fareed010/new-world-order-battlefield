/** What grows and lies on each map: colours, dryness, snow and plants. Data only. */

export const PLANTS = ['conifer', 'broadleaf', 'tropical', 'palm', 'shrub', 'bush', 'reed'] as const;
export type Plant = (typeof PLANTS)[number];

/** Linear RGB. */
export type Rgb = readonly [number, number, number];

export interface Climate {
  grass: Rgb;
  arid: Rgb;
  sand: Rgb;
  rock: Rgb;
  /** Dryness 0..1 on average, and its change from west to east and from north to south. */
  dry: number;
  dryEast: number;
  drySouth: number;
  /** Metres above the sea from which snow lies. */
  snowLine: number;
  /** Share of the map's height, from the north, under snow; 0 = none. */
  snowNorth: number;
  /** Trees per tile inside woods, and the share of the land that is wooded. */
  density: number;
  woods: number;
  /** Relative numbers of each plant on green ground, on dry ground and on the beach. */
  green: Partial<Record<Plant, number>>;
  parched: Partial<Record<Plant, number>>;
  coast: Partial<Record<Plant, number>>;
  /** Colour of shallow and deep water. */
  shallow: Rgb;
  deep: Rgb;
  /** Height of the highest ground in tiles. */
  amplitude: number;
}

const TEMPERATE: Climate = {
  grass: [0.105, 0.155, 0.042],
  arid: [0.3, 0.225, 0.115],
  sand: [0.6, 0.45, 0.255],
  rock: [0.225, 0.2, 0.165],
  dry: 0.18,
  dryEast: 0,
  drySouth: 0,
  snowLine: 2300,
  snowNorth: 0,
  density: 1.5,
  woods: 0.42,
  green: { broadleaf: 5, conifer: 2, bush: 3 },
  parched: { shrub: 3, bush: 1 },
  coast: { shrub: 1, bush: 1 },
  shallow: [0.06, 0.2, 0.19],
  deep: [0.008, 0.045, 0.07],
  amplitude: 5,
};

const IRAN: Climate = {
  ...TEMPERATE,
  grass: [0.15, 0.17, 0.06],
  arid: [0.36, 0.25, 0.145],
  sand: [0.62, 0.455, 0.255],
  rock: [0.29, 0.21, 0.145],
  dry: 0.82,
  drySouth: 0.2,
  snowLine: 2900,
  density: 0.8,
  woods: 0.2,
  green: { broadleaf: 3, conifer: 1, bush: 3 },
  parched: { shrub: 7, bush: 0.6 },
  coast: { palm: 2, shrub: 2 },
  shallow: [0.05, 0.27, 0.26],
  amplitude: 7,
};

const CLIMATES: Readonly<Record<string, Climate>> = {
  aus: {
    ...TEMPERATE,
    grass: [0.17, 0.165, 0.055],
    arid: [0.38, 0.165, 0.07],
    sand: [0.68, 0.48, 0.27],
    rock: [0.3, 0.15, 0.085],
    dry: 0.85,
    dryEast: -0.45,
    snowLine: 9000,
    density: 0.9,
    woods: 0.3,
    green: { broadleaf: 5, bush: 3, palm: 0.6 },
    parched: { shrub: 6, broadleaf: 0.8 },
    coast: { palm: 1, shrub: 2 },
    shallow: [0.05, 0.33, 0.32],
    amplitude: 4,
  },
  bra: {
    ...TEMPERATE,
    grass: [0.085, 0.165, 0.03],
    arid: [0.3, 0.17, 0.08],
    rock: [0.2, 0.165, 0.12],
    dry: 0.05,
    dryEast: 0.35,
    snowLine: 9000,
    density: 2.4,
    woods: 0.66,
    green: { tropical: 7, palm: 1.6, bush: 4, broadleaf: 1.5 },
    parched: { shrub: 3, palm: 0.7, bush: 1 },
    coast: { palm: 5, bush: 1 },
    shallow: [0.05, 0.3, 0.26],
    amplitude: 4.5,
  },
  chn: { ...TEMPERATE, dry: 0.95, dryEast: -1.1, drySouth: -0.35, snowLine: 4700, amplitude: 7.5 },
  deu: { ...TEMPERATE, dry: 0.1, green: { broadleaf: 4, conifer: 4, bush: 3 }, amplitude: 4.5 },
  // Desert on both shores: green only by rivers and on the Caspian side, snow on the highest peaks alone.
  gulf: { ...IRAN, sand: [0.66, 0.5, 0.3], dry: 0.98, drySouth: 0.3, snowLine: 3500, density: 0.6, woods: 0.1, shallow: [0.05, 0.31, 0.29] },
  irn: IRAN,
  gbr: { ...TEMPERATE, snowLine: 850, grass: [0.1, 0.175, 0.04], dry: 0.04, woods: 0.3, density: 1.3, amplitude: 4 },
  jpn: { ...TEMPERATE, grass: [0.09, 0.16, 0.04], dry: 0.02, woods: 0.6, density: 1.9, green: { conifer: 5, broadleaf: 4, bush: 2 }, snowLine: 1700, amplitude: 6.5 },
  rus: {
    ...TEMPERATE,
    grass: [0.12, 0.145, 0.05],
    dry: 0.12,
    snowLine: 1500,
    snowNorth: 0.4,
    woods: 0.55,
    density: 1.8,
    green: { conifer: 8, broadleaf: 1, bush: 1 },
    parched: { shrub: 2, conifer: 1 },
    coast: { shrub: 1, conifer: 1 },
    shallow: [0.05, 0.14, 0.15],
    amplitude: 4.5,
  },
  usa: { ...TEMPERATE, dry: 0.75, dryEast: -0.9, snowLine: 2900, amplitude: 6.5, green: { broadleaf: 5, conifer: 3, bush: 3 }, parched: { shrub: 6, conifer: 0.7 } },
};

export function climateOf(mapId: string): Climate {
  return CLIMATES[mapId] ?? TEMPERATE;
}
