'use client';

import { useSyncExternalStore } from 'react';
import { battlefieldChoice, battlefieldFor, chooseBattlefield, rivalsFor } from '@/lib/battlefieldChoice';
import { useHistory } from '@/app/identity/useProfile';
import type { EarthMode } from '@/app/earth/WarEarth';
import type { MapId } from '@/config/maps/catalog';
import type { CountryId } from '@/shared/types';
import { useNationChoice } from './useNationChoice';

/** What Play vs AI starts: your nation, the battlefield and the rivals, as every part of Home shows them. */
export function useBattlePlan(): { nation: CountryId; chooseNation: (id: CountryId) => void; battlefield: MapId; chooseField: (id: MapId) => void; rivals: CountryId[] } {
  const [nation, chooseNation] = useNationChoice();
  const choice = useSyncExternalStore(battlefieldChoice.subscribe, battlefieldChoice.get, () => battlefieldChoice.initial);
  const battlefield = battlefieldFor(nation, choice);
  return { nation, chooseNation, battlefield, chooseField: (id) => chooseBattlefield(nation, id), rivals: rivalsFor(nation, battlefield, useHistory().length) };
}

/** What a click on Home's globe picks. */
export type HomeMode = EarthMode | 'campaign';
let mode: HomeMode = 'nation';
const listeners = new Set<() => void>();
export function setEarthMode(next: HomeMode): void {
  mode = next;
  for (const l of listeners) l();
}
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export const useEarthMode = (): HomeMode => useSyncExternalStore(subscribe, () => mode, () => 'nation');
