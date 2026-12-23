'use client';

import { useSyncExternalStore } from 'react';
import { battlefieldChoice, battlefieldFor, chooseBattlefield, rivalsFor } from '@/lib/battlefieldChoice';
import { useHistory } from '@/app/identity/useProfile';
import type { MapId } from '@/config/maps/catalog';
import type { CountryId } from '@/shared/types';
import { useNationChoice } from './useNationChoice';

/** What PLAY starts: your nation, the battlefield and the rivals, as every part of the menu shows them. */
export function useBattlePlan(): { nation: CountryId; chooseNation: (id: CountryId) => void; battlefield: MapId; chooseField: (id: MapId) => void; rivals: CountryId[] } {
  const [nation, chooseNation] = useNationChoice();
  const choice = useSyncExternalStore(battlefieldChoice.subscribe, battlefieldChoice.get, () => battlefieldChoice.initial);
  const battlefield = battlefieldFor(nation, choice);
  return { nation, chooseNation, battlefield, chooseField: (id) => chooseBattlefield(nation, id), rivals: rivalsFor(nation, battlefield, useHistory().length) };
}
