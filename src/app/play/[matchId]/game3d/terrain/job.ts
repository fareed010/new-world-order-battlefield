/** What the survey of a map's ground is told (survey.ts): nothing that is not known to everybody before the match. */

import { getMapDefinition, type MapDefinition } from '@/config/maps';
import { THEATRE_MAP_IDS, isEarthMapId } from '@/config/maps/catalog';
import { THEATRES, THEATRE_STRUCTURES, type TheatreStructureId } from '@/config/theatre';
import { climateOf } from './climate';
import { livingOf } from './living';
import type { SurveyJob } from './survey';
import type { Site } from './tileTexture';

function seedOf(mapId: string): number {
  let h = 2166136261;
  for (let i = 0; i < mapId.length; i++) h = Math.imul(h ^ mapId.charCodeAt(i), 16777619);
  return h & 0xffff;
}

/** Every place on land a nation may start at, in matches of today and in recorded ones. A side of World Crisis may be at home at sea. */
function startsOf(def: MapDefinition): MapDefinition['spawns'] {
  const all = [...def.spawns, ...(def.starts ?? []), ...(def.manyStarts ?? [])];
  return all.filter((s, i) => all.findIndex((o) => o.x === s.x && o.y === s.y) === i && def.rows[s.y][s.x] !== 'W');
}

/**
 * The bases both sides of a theatre know from the start: their own and each other's. Not those of its neighbours, nor what is built
 * in the match: level ground would give them away.
 */
export function basesOf(mapId: string): readonly Site[] {
  if (!(THEATRE_MAP_IDS as readonly string[]).includes(mapId)) return [];
  const sites = Object.values(THEATRES).find((t) => t.mapId === mapId)?.sites ?? [];
  return sites
    .filter((s) => s.owner !== null)
    .map(({ typeId, x, y }) => {
      const { w, h } = THEATRE_STRUCTURES[typeId as TheatreStructureId].footprint;
      return { x, z: y, w, d: h };
    });
}

export function surveyJob(mapId: string, { width, height, tiles }: SurveyJob['map']): SurveyJob {
  const country = isEarthMapId(mapId) ? mapId : null;
  return { mapId, map: { width, height, tiles }, real: country !== null, spawns: country ? startsOf(getMapDefinition(country)) : [], bases: basesOf(mapId), climate: climateOf(mapId), living: livingOf(mapId), seed: seedOf(mapId) };
}
