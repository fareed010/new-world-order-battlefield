'use client';

import { useSyncExternalStore } from 'react';
import type { EarthStop } from '@/app/earth/WarEarth';
import { CAMPAIGN, CAMPAIGN_LEVELS, type CampaignLevel, type CampaignOperation } from '@/config/campaign';
import { battlefieldAt } from '@/config/maps/battlefields';
import { WORLD_MAP_ID, type MapId } from '@/config/maps/catalog';
import { campaignProgress, campaignRivals, isOpen, isWon, nextOperation, type CampaignProgress } from '@/lib/campaign';
import type { CountryId } from '@/shared/types';
import { useNationChoice } from './useNationChoice';

/** The operation looked at; null = the next one to win. */
let looked: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export function lookAtOperation(id: string | null): void {
  looked = id;
  for (const l of listeners) l();
}
/** The level to fight at, for every operation until another is chosen. */
let chosenLevel: CampaignLevel = CAMPAIGN_LEVELS[0];
export function chooseLevel(level: CampaignLevel): void {
  chosenLevel = level;
  for (const l of listeners) l();
}
/** The last operation is fought everywhere, so it has no place on the tour. */
const PLACES = CAMPAIGN.filter((op) => op.mapId !== WORLD_MAP_ID);

export interface CampaignView {
  progress: CampaignProgress;
  chosen: CampaignOperation;
  level: CampaignLevel;
  chooseMap: (mapId: MapId) => void;
  nation: CountryId;
  rivals: CountryId[];
  allies: CountryId[];
  stops: EarthStop[];
}

/** The campaign as Home shows it: how far it is, and the operation being looked at. */
export function useCampaign(): CampaignView {
  const [nation] = useNationChoice();
  const progress = useSyncExternalStore(campaignProgress.subscribe, campaignProgress.get, () => campaignProgress.initial);
  const id = useSyncExternalStore(subscribe, () => looked, () => null);
  const level = useSyncExternalStore(subscribe, () => chosenLevel, () => CAMPAIGN_LEVELS[0]);
  const next = nextOperation(progress);
  const chosen = CAMPAIGN.find((op) => op.id === id) ?? next ?? CAMPAIGN[CAMPAIGN.length - 1];
  return {
    progress,
    chosen,
    level,
    chooseMap: (mapId) => {
      const op = CAMPAIGN.find((o) => o.mapId === mapId);
      if (op) lookAtOperation(op.id);
    },
    nation,
    rivals: campaignRivals(chosen, nation),
    allies: chosen.partner ? [chosen.partner] : [],
    stops: PLACES.map((op) => ({ at: battlefieldAt(op.mapId), name: `${CAMPAIGN.indexOf(op) + 1}. ${op.codename}`, state: isWon(op, progress) ? 'won' : isOpen(op, progress) ? 'next' : 'later' })),
  };
}
