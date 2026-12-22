'use client';

import type { CountryId } from '@/shared/types';
import { saveProfile } from '@/lib/profile';
import { selectedNation } from '@/lib/nationChoice';
import { useHistory, useProfile } from '@/app/identity/useProfile';

const choose = (id: CountryId) => {
  saveProfile({ favouriteNation: id });
};

/** The selected nation and its setter (remembered on this device; Play vs AI and Quick match use it). */
export function useNationChoice(): [CountryId, (id: CountryId) => void] {
  return [selectedNation(useProfile(), useHistory()), choose];
}
