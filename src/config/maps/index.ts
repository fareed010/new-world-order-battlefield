/**
 * Full map definitions (tile data) for the selectable country maps. Imported by the engine.
 * The lobby and the relay only need ./catalog.
 *
 * The six-spawn theatres (M5.4) were generated with:
 *   npm run map:generate -- RUS --players 6 --size 160 --mainland --balanced-ore --name Russia
 *   npm run map:generate -- CHN --players 6 --balanced-ore --name China
 *   npm run map:generate -- IRN --players 6 --balanced-ore --name Iran
 * Polish loop 69: the four-spawn maps (aus, bra, deu, gbr, jpn, usa) had their base fields'
 * amountPerTile rescaled in place with the --balanced-ore formula (terrain unchanged); regenerate
 * them with --balanced-ore.
 * The world map comes from scripts/generateWorldMap.ts, those of World Crisis from scripts/generateTheatreMap.ts.
 */
import type { MapDefinition, MapSpawn } from './types';
import type { EarthMapId } from './catalog';
import aus from './aus.json';
import bra from './bra.json';
import chn from './chn.json';
import deu from './deu.json';
import gbr from './gbr.json';
import gulf from './gulf.json';
import irn from './irn.json';
import jpn from './jpn.json';
import rus from './rus.json';
import usa from './usa.json';
import world from './world.json';

export * from './catalog';
export { assignSpawns } from './spawns';
export type { MapDefinition } from './types';

const DEFINITIONS: Readonly<Record<EarthMapId, MapDefinition>> = {
  aus: aus as MapDefinition,
  bra: bra as MapDefinition,
  chn: chn as MapDefinition,
  deu: deu as MapDefinition,
  gbr: gbr as MapDefinition,
  gulf: gulf as MapDefinition,
  irn: irn as MapDefinition,
  jpn: jpn as MapDefinition,
  rus: rus as MapDefinition,
  usa: usa as MapDefinition,
  world: world as MapDefinition,
};

export function getMapDefinition(id: EarthMapId): MapDefinition {
  return DEFINITIONS[id];
}

/** The starting places of a match: every new one has MatchConfig.finalRules. */
export function startsOf(def: MapDefinition, finalRules: boolean): MapSpawn[] {
  return (finalRules && def.starts) || def.spawns;
}
