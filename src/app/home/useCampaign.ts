'use client';

import { useSyncExternalStore } from 'react';
import type { EarthStop } from '@/app/earth/WarEarth';
import { CAMPAIGN, CAMPAIGN_LEVELS, type CampaignLevel, type CampaignOperation } from '@/config/campaign';
import { battlefieldAt } from '@/config/maps/battlefields';
import { WORLD_MAP_ID, type MapId } from '@/config/maps/catalog';
import { campaignAlly, campaignProgress, campaignRivals, isOpen, isWon, openOperation, type CampaignProgress } from '@/lib/campaign';
import { localStore } from '@/lib/localStore';
import type { CountryId } from '@/shared/types';
import { useNationChoice } from './useNationChoice';

/** The operation looked at; null = the one to fight next (openOperation). */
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
/** The level to fight at, for every operation until another is chosen. A preference of this browser: the record's file is without it. */
const campaignLevel = localStore<CampaignLevel>('rts.campaign.level', () => CAMPAIGN_LEVELS[0], (raw) => CAMPAIGN_LEVELS.find((l) => l === raw) ?? null);
export const chooseLevel = campaignLevel.set;
/** The campaign from the start: nothing won, and the first level. */
export function resetCampaign(): void {
  campaignProgress.reset();
  campaignLevel.reset();
}
/** The last operation is fought everywhere, so it has no place on the tour. */
const PLACES = CAMPAIGN.filter((op) => op.mapId !== WORLD_MAP_ID);

export interface CampaignView {
  progress: CampaignProgress;
  chosen: CampaignOperation;
  level: CampaignLevel;
  chooseMap: (mapId: MapId) => void;
  nation: CountryId;
  chooseNation: (id: CountryId) => void;
  rivals: CountryId[];
  allies: CountryId[];
  stops: EarthStop[];
}

export const useCampaignProgress = (): CampaignProgress => useSyncExternalStore(campaignProgress.subscribe, campaignProgress.get, () => campaignProgress.initial);

/** The campaign as Home shows it: how far it is, and the operation being looked at. */
export function useCampaign(): CampaignView {
  const [nation, chooseNation] = useNationChoice();
  const progress = useCampaignProgress();
  const id = useSyncExternalStore(subscribe, () => looked, () => null);
  const level = useSyncExternalStore(campaignLevel.subscribe, campaignLevel.get, () => campaignLevel.initial);
  const chosen = CAMPAIGN.find((op) => op.id === id) ?? openOperation(progress) ?? CAMPAIGN[CAMPAIGN.length - 1];
  return {
    progress,
    chosen,
    level,
    chooseMap: (mapId) => {
      const op = CAMPAIGN.find((o) => o.mapId === mapId);
      if (op) lookAtOperation(op.id);
    },
    nation,
    chooseNation,
    rivals: campaignRivals(chosen, nation),
    allies: [campaignAlly(chosen, nation)].filter((id) => id !== null),
    stops: PLACES.map((op) => ({ at: battlefieldAt(op.mapId), name: `${CAMPAIGN.indexOf(op) + 1}. ${op.codename}`, state: isWon(op, progress) ? 'won' : isOpen(op, progress) ? 'next' : 'later' })),
  };
}
