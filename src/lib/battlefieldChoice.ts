/**
 * The battlefield Play vs AI is fought on, and against whom: one answer for Home's globe, its button and every
 * other place that starts it. Without a choice of the player's own it is the selected nation's homeland.
 * Framework-free.
 */
import { homelandOf } from '@/config/maps/battlefields';
import { acrossBlocs } from '@/config/blocs';
import { PLAYABLE_NATION_ORDER } from '@/config/countryFacts';
import { RANDOM_MAP_ID, WORLD_MAP_ID, isBattlefieldId, type BattlefieldId, type MapId } from '@/config/maps/catalog';
import { isAIDifficultyId, type AIDifficultyId, type CountryId } from '@/shared/types';
import { defaultSkirmishDifficulty, type HistoryEntry } from './history';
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

/** Who Play vs AI is against: everyone in a World War, else one nation of another starting bloc, another after every battle fought. */
export function rivalsFor(nation: CountryId, mapId: MapId, battlesFought: number): CountryId[] {
  if (mapId === WORLD_MAP_ID) return PLAYABLE_NATION_ORDER.filter((id) => id !== nation);
  const rivals = acrossBlocs(nation, PLAYABLE_NATION_ORDER);
  return [rivals[battlesFought % rivals.length]];
}

/** The level follows the battles won. */
export const AS_YOU_WIN = 'as-you-win';
export type LevelChoice = AIDifficultyId | typeof AS_YOU_WIN;

/** How strong the rivals of every quick battle are. Kept on this device. */
export const levelChoice = localStore<LevelChoice>('rts.battle.level', () => AS_YOU_WIN, (raw) => (raw === AS_YOU_WIN || isAIDifficultyId(raw) ? raw : null));

export const levelFor = (choice: LevelChoice, history: readonly HistoryEntry[]): AIDifficultyId => (choice === AS_YOU_WIN ? defaultSkirmishDifficulty(history) : choice);
