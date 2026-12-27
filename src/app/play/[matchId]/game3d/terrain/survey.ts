/** The slow part of building the ground: pictures read, heights shaped, cover decided. Done in a worker (survey.worker.ts). */

import { drawBorders, type Borders } from './borders';
import type { Climate } from './climate';
import { buildCover, turnSlopes, type Cover } from './cover';
import { Heightfield, type ReliefSource, type TileGrid } from './heightfield';
import type { Living } from './living';
import { planCountry, settle, type Country, type Homes } from './places';
import { loadImagery, measuredRelief, syntheticRelief, type MapImagery } from './relief';
import { carveAll, type Rock } from './rock';
import type { Site } from './tileTexture';

export interface SurveyJob {
  readonly mapId: string;
  readonly map: Pick<TileGrid, 'width' | 'height' | 'tiles'>;
  /** A country on the real Earth, with pictures of it. */
  readonly real: boolean;
  readonly spawns: TileGrid['spawns'];
  /** Where buildings stand from the start, as everybody knows: levelled here, so that the match need not do it in its first frame. */
  readonly bases: readonly Site[];
  readonly climate: Climate;
  readonly living: Living;
  readonly seed: number;
}

export interface Survey {
  readonly imagery: MapImagery;
  readonly borders: Borders;
  /** Villages, and the tiles as they are drawn with them. */
  readonly country: Country;
  /** Without its functions, which cannot leave a worker: see revive(). */
  readonly field: Heightfield;
  readonly cover: Cover;
  readonly rock: readonly (Rock | null)[];
}

function reliefOf({ mapId, map }: SurveyJob, { height, around }: MapImagery): ReliefSource {
  return height ? measuredRelief(mapId, map, height, around?.height ?? null) : syntheticRelief(mapId, map);
}

function gridOf({ map, spawns }: SurveyJob, borders: Borders, homes: Homes, relief: ReliefSource, { around }: MapImagery): TileGrid {
  const { metresAt } = relief;
  const landBeyond = metresAt && around ? (x: number, z: number) => metresAt(x, z) > 0 : undefined;
  return { width: map.width, height: map.height, tiles: homes.tiles, streams: borders.streams, landBeyond, spawns };
}

export async function survey(job: SurveyJob): Promise<Survey> {
  const { mapId, map, climate, seed } = job;
  const imagery = await loadImagery(mapId, map, job.real);
  const relief = reliefOf(job, imagery);
  const satellite = imagery.satellite?.small ?? null;
  // Mined-out ore turns to grass in the live tiles; the ground keeps the shape it had at the start.
  const borders = drawBorders(map.tiles, map.width, map.height, relief.metresAt, satellite);
  const homes = settle(map.tiles, borders, map.width, map.height, job.spawns, seed);
  const field = new Heightfield(gridOf(job, borders, homes, relief, imagery), relief, seed);
  const cover = buildCover(field, climate, relief, satellite, seed);
  const country = planCountry(field, homes, job.living, (node) => cover.splat[node * 4 + 2], borders.abroad, seed);
  for (const { x, z, w, d } of job.bases) {
    const moved = field.level(x, z, w, d);
    if (moved) turnSlopes(field, moved, cover.shape);
  }
  const rock = carveAll(field, seed);
  return { imagery, borders, country, cover, rock, field: { ...field, grid: null } as unknown as Heightfield };
}

/** The surveyed ground as the living thing again. */
export function revive(job: SurveyJob, { imagery, borders, country, field }: Survey): { field: Heightfield; relief: ReliefSource } {
  const relief = reliefOf(job, imagery);
  return { relief, field: Object.setPrototypeOf({ ...field, grid: gridOf(job, borders, country.homes, relief, imagery) }, Heightfield.prototype) as Heightfield };
}
