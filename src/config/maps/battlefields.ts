/** What a player should know of a battlefield before choosing it, and which one is a nation's own. Display only. */
import { COUNTRY_FACTS, MAP_GLOBE_LOCATIONS, getCountryFacts } from '../countryFacts';
import { COUNTRY_IDS, type PlayableCountryId } from '../countries';
import { COUNTRY_MAP_IDS, RANDOM_MAP_ID, WORLD_MAP_ID, type CountryMapId, type MapId } from './catalog';

/** The weather to expect (the odds are in game3d/sky/weather.ts). */
export const MAP_CLIMATE: Readonly<Record<MapId, string>> = {
  random: 'Temperate: clear spells and rain',
  aus: 'Hot and dry, with dust storms',
  jpn: 'Mild and wet, some snow',
  deu: 'Temperate, rain and some snow',
  usa: 'Mixed: rain in the east, dust in the west',
  gbr: 'Grey skies and frequent rain',
  bra: 'Tropical, with heavy rain',
  rus: 'Cold, often snowing',
  chn: 'Mixed: rain, some snow and dust',
  irn: 'Hot and dry, with dust storms',
  world: 'Clear skies, cloud and rain',
  gulf: 'Hot and dry, with dust storms',
};

/** Where a generated field is fought: the Kazakh steppe (NOWHERE in game3d/globe/place.ts). */
const STEPPE = [67, 48] as const;

/** A battlefield's place on the globe, [longitude, latitude]. */
export const battlefieldAt = (mapId: string): readonly [number, number] => (mapId === RANDOM_MAP_ID ? STEPPE : (MAP_GLOBE_LOCATIONS[mapId] ?? STEPPE));

/** The nation's own country as a map, if there is one. */
export function homelandOf(countryId: string): CountryMapId | null {
  const iso = getCountryFacts(countryId)?.iso3.toLowerCase();
  return COUNTRY_MAP_IDS.find((id) => id === iso) ?? null;
}

/** The nation whose country a map is; the world and a generated field are nobody's. */
export function ownerOf(mapId: string): PlayableCountryId | null {
  if (mapId === WORLD_MAP_ID) return null;
  return COUNTRY_IDS.find((id) => COUNTRY_FACTS[id].iso3.toLowerCase() === mapId) ?? null;
}
