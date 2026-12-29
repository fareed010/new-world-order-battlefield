/**
 * Things that happen on the map while nations fight (MatchConfig.mapEvents). One at a time, at a place about
 * as far from two rivals, announced to everybody. Pure integer data: src/engine/mapEvents.ts plays it.
 */

export const MAP_EVENT_KINDS = ['supply', 'satellite', 'convoy', 'zone'] as const;
export type MapEventKind = (typeof MAP_EVENT_KINDS)[number];

export const MAP_EVENT_TIMING = {
  /** The first is announced this long into the match (with up to `firstSpreadTicks` more), so that there is something to race for at once. */
  firstTicks: 600,
  firstSpreadTicks: 200,
  /** The next comes this long after the last one is over, plus up to `spreadTicks`. */
  gapTicks: 1000,
  spreadTicks: 600,
  /** An event stays in the state this long after it is decided, for the picture. */
  lingerTicks: 160,
} as const;

/** What it is worth to do it yourself: a driven unit brings in more, and takes a prize over faster. */
export const IN_PERSON = {
  creditsPct: 150,
  captureRate: 2,
} as const;

interface EventBasics {
  name: string;
  /** What to do, in a few words (HUD). */
  goal: string;
  /** From the announcement until it is there. */
  warnTicks: number;
  /** From then until it is over. */
  lastTicks: number;
}

export const MAP_EVENTS = {
  supply: { name: 'Supply drop', goal: 'drive over the crates', warnTicks: 300, lastTicks: 1800, crates: 5, creditsEach: 500, scatterTiles: 5 },
  satellite: { name: 'Downed satellite', goal: 'hold the crash site', warnTicks: 360, lastTicks: 2400, radiusTiles: 3, captureTicks: 240, credits: 1200, intelTicks: 900 },
  convoy: { name: 'Ore convoy', goal: 'destroy the trucks', warnTicks: 200, lastTicks: 3600, trucks: 4, creditsEach: 700, truckHp: 300, spacingTicks: 36, minRouteTiles: 36 },
  zone: { name: 'Supply corridor', goal: 'hold the zone alone', warnTicks: 400, lastTicks: 1500, radiusTiles: 5, payTicks: 20, creditsEach: 40 },
} as const satisfies Record<MapEventKind, EventBasics & Record<string, unknown>>;

/**
 * Site choice: how many random places are compared, and how far they keep from starts and buildings (tiles). On the world map few places
 * are even: with 90 tries a supply drop lay 37 tiles nearer to one of two nations, with 600 it is 26, and the USA wins 60% of its Regular
 * matches there instead of 22%.
 */
export const MAP_EVENT_SITES = { tries: 600, spawnTiles: 14, buildingTiles: 6 } as const;
