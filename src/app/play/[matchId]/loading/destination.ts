import { COUNTRY_FACTS } from '@/config/countryFacts';
import type { PlayableCountryId } from '@/config/countries';
import { WORLD_MAP_ID, getMapCatalogEntry, isEarthMapId, isMapId } from '@/config/maps/catalog';
import { tileToLonLat } from '@/config/maps/georef';

/** The generated field's place on the Earth, as in game3d/globe/place.ts: the Kazakh steppe. */
const STEPPE = [67, 48] as const;

/** Where a battle on this map comes down: the middle of a country, or on the world map the player's own capital. */
export function destinationOf(mapId: string, countryId: string): { name: string; lon: number; lat: number } {
  const map = isMapId(mapId) ? getMapCatalogEntry(mapId) : null;
  const [lon, lat] =
    mapId === WORLD_MAP_ID && Object.hasOwn(COUNTRY_FACTS, countryId)
      ? COUNTRY_FACTS[countryId as PlayableCountryId].capitalLonLat
      : map && isEarthMapId(mapId)
        ? tileToLonLat(mapId, map.width / 2, map.height / 2)
        : STEPPE;
  return { name: map?.name ?? 'Battlefield', lon, lat };
}
