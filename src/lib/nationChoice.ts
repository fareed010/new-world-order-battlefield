/**
 * The player's selected nation: one answer for Home, Play vs AI, Quick match and the skirmish setup, so
 * no button starts a nation the page did not name. The pick is stored as the profile's favourite nation;
 * without one it is the last nation played, else the first in display order. Framework-free.
 */
import { isPlayableCountryId } from '@/config/countries';
import { PLAYABLE_NATION_ORDER } from '@/config/countryFacts';
import type { CountryId } from '@/shared/types';
import type { HistoryEntry } from './history';
import type { Profile } from './profile';

export type NationChoiceProfile = Pick<Profile, 'favouriteNation'> & Partial<Pick<Profile, 'lastSkirmish'>>;

export function selectedNation(profile: NationChoiceProfile, history: ReadonlyArray<Pick<HistoryEntry, 'countryId'>>): CountryId {
  return [profile.favouriteNation, profile.lastSkirmish?.countryId, history[0]?.countryId].find(isPlayableCountryId) ?? PLAYABLE_NATION_ORDER[0];
}
