/** The slow part of building the ground: pictures read, heights shaped, cover decided. Done in a worker (survey.worker.ts). */

import { drawBorders, type Borders } from './borders';
import type { Climate } from './climate';
import { buildCover, type Cover } from './cover';
import { Heightfield, type ReliefSource, type TileGrid } from './heightfield';
import { loadImagery, measuredRelief, syntheticRelief, type MapImagery } from './relief';

export interface SurveyJob {
  readonly mapId: string;
  readonly map: Pick<TileGrid, 'width' | 'height' | 'tiles'>;
  /** A country on the real Earth, with pictures of it. */
  readonly real: boolean;
  readonly spawns: TileGrid['spawns'];
  readonly climate: Climate;
  readonly seed: number;
}

export interface Survey {
  readonly imagery: MapImagery;
  readonly borders: Borders;
  /** Without its functions, which cannot leave a worker: see revive(). */
  readonly field: Heightfield;
  readonly cover: Cover;
}

function reliefOf({ mapId, map }: SurveyJob, { height, around }: MapImagery): ReliefSource {
  return height ? measuredRelief(mapId, map, height, around?.height ?? null) : syntheticRelief(mapId, map);
}

function gridOf({ map, spawns }: SurveyJob, borders: Borders, relief: ReliefSource, { around }: MapImagery): TileGrid {
  const { metresAt } = relief;
  const landBeyond = metresAt && around ? (x: number, z: number) => metresAt(x, z) > 0 : undefined;
  return { width: map.width, height: map.height, ...borders, landBeyond, spawns };
}

export async function survey(job: SurveyJob): Promise<Survey> {
  const { mapId, map, climate, seed } = job;
  const imagery = await loadImagery(mapId, map, job.real);
  const relief = reliefOf(job, imagery);
  const satellite = imagery.satellite?.small ?? null;
  // Mined-out ore turns to grass in the live tiles; the ground keeps the shape it had at the start.
  const borders = drawBorders(map.tiles, map.width, map.height, relief.metresAt, satellite);
  const field = new Heightfield(gridOf(job, borders, relief, imagery), relief, seed);
  const cover = buildCover(field, climate, relief, satellite, seed);
  return { imagery, borders, cover, field: { ...field, grid: null } as unknown as Heightfield };
}

/** The surveyed ground as the living thing again. */
export function revive(job: SurveyJob, { imagery, borders, field }: Survey): { field: Heightfield; relief: ReliefSource } {
  const relief = reliefOf(job, imagery);
  return { relief, field: Object.setPrototypeOf({ ...field, grid: gridOf(job, borders, relief, imagery) }, Heightfield.prototype) as Heightfield };
}
