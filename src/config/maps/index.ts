/**
 * Full map definitions (tile data) for the selectable country maps. Imported by the engine.
 * The lobby and the relay only need ./catalog.
 */
import type { MapDefinition } from './types';
import type { CountryMapId } from './catalog';
import aus from './aus.json';
import bra from './bra.json';
import deu from './deu.json';
import gbr from './gbr.json';
import jpn from './jpn.json';
import usa from './usa.json';

export * from './catalog';
export type { MapDefinition } from './types';

const DEFINITIONS: Readonly<Record<CountryMapId, MapDefinition>> = {
  aus: aus as MapDefinition,
  bra: bra as MapDefinition,
  deu: deu as MapDefinition,
  gbr: gbr as MapDefinition,
  jpn: jpn as MapDefinition,
  usa: usa as MapDefinition,
};

export function getMapDefinition(id: CountryMapId): MapDefinition {
  return DEFINITIONS[id];
}
