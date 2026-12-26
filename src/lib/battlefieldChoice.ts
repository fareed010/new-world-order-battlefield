/**
 * The battlefield Play vs AI is fought on, and against whom: one answer for Home's globe, its button and every
 * other place that starts it. Without a choice of the player's own it is the selected nation's homeland.
 * Framework-free.
 */
import { homelandOf } from '@/config/maps/battlefields';
import { PLAYABLE_NATION_ORDER } from '@/config/countryFacts';
import { RANDOM_MAP_ID, WORLD_MAP_ID, isBattlefieldId, type BattlefieldId, type MapId } from '@/config/maps/catalog';
import type { CountryId } from '@/shared/types';
import { localStore } from './localStore';

export const HOMELAND = 'homeland';
type Choice = BattlefieldId | typeof HOMELAND;

/** Kept on this device. */
export const battlefieldChoice = localStore<Choice>('rts.battlefield', () => HOMELAND, (raw) => (raw === HOMELAND || isBattlefieldId(raw) ? raw : null));

export const battlefieldFor = (nation: CountryId, choice: Choice): BattlefieldId => (choice === HOMELAND ? (homelandOf(nation) ?? RANDOM_MAP_ID) : choice);

/** Picking a nation's own homeland means: always the homeland, also after a change of nation. */
export function chooseBattlefield(nation: CountryId, mapId: MapId): void {
  if (isBattlefieldId(mapId)) battlefieldChoice.set(mapId === homelandOf(nation) ? HOMELAND : mapId);
}

/** Who Play vs AI is against: everyone in a World War, else one nation, another after every battle fought. */
export function rivalsFor(nation: CountryId, mapId: MapId, battlesFought: number): CountryId[] {
  const others = PLAYABLE_NATION_ORDER.filter((id) => id !== nation);
  return mapId === WORLD_MAP_ID ? others : [others[battlesFought % others.length]];
}
