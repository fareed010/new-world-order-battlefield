/**
 * The campaign's progress and its battles (src/config/campaign.ts). An operation opens when the one before it is won, with
 * any nation. Kept on this device only. Framework-free.
 */
import { blocOf } from '@/config/blocs';
import { CAMPAIGN, type CampaignOperation, type OperationGoal } from '@/config/campaign';
import { PLAYABLE_NATION_ORDER } from '@/config/countryFacts';
import { TICK_RATE_HZ, type CountryId, type MatchObjective, type PlayerId } from '@/shared/types';
import { isObject, localStore } from './localStore';
import type { SkirmishSetup } from './skirmish';

/** The quickest win of each operation won, in seconds. */
export type CampaignProgress = Readonly<Record<string, number>>;

export const CAMPAIGN_KEY = 'rts.campaign.v1';

export const campaignProgress = localStore<CampaignProgress>(CAMPAIGN_KEY, () => ({}), (raw) =>
  isObject(raw) ? Object.fromEntries(CAMPAIGN.flatMap(({ id }) => (Number.isSafeInteger(raw[id]) && (raw[id] as number) >= 0 ? [[id, raw[id] as number]] : []))) : null,
);

export const isWon = (op: CampaignOperation, progress: CampaignProgress): boolean => progress[op.id] !== undefined;
export const hasStar = (op: CampaignOperation, progress: CampaignProgress): boolean => progress[op.id] <= op.starMinutes * 60;
export const wonCount = (progress: CampaignProgress): number => CAMPAIGN.filter((op) => isWon(op, progress)).length;

/** The first operation not won yet; null once all are. */
export const nextOperation = (progress: CampaignProgress): CampaignOperation | null => CAMPAIGN.find((op) => !isWon(op, progress)) ?? null;

/** Won ones can be fought again; of the others only the next is open. */
export const isOpen = (op: CampaignOperation, progress: CampaignProgress): boolean => isWon(op, progress) || op === nextOperation(progress);

/** `progress` after a win of `id` in `seconds`. */
export function withWin(progress: CampaignProgress, id: string, seconds: number): CampaignProgress {
  if (!CAMPAIGN.some((op) => op.id === id)) return progress;
  return { ...progress, [id]: Math.min(progress[id] ?? Infinity, Math.max(0, Math.floor(seconds))) };
}

const from = <T>(list: readonly T[], turn: number): T[] => list.map((_, i) => list[(i + turn) % list.length]);

/** Who opposes `nation`: nations of other starting blocs first, taking turns from one operation to the next. */
export function campaignRivals(op: CampaignOperation, nation: CountryId): CountryId[] {
  const others = PLAYABLE_NATION_ORDER.filter((id) => id !== nation);
  const mine = blocOf(nation);
  const across = others.filter((id) => blocOf(id) !== mine);
  return [...from(across, op.turn), ...from(others.filter((id) => !across.includes(id)), op.turn)].slice(0, op.rivals);
}

/** An operation's goal as the simulation judges it for `nationId`. */
export function matchObjective(goal: OperationGoal, nationId: PlayerId): MatchObjective {
  if (goal.kind === 'destroy') return { nationId, ...goal };
  const { minutes, ...rest } = goal;
  return { nationId, ...rest, ticks: minutes * 60 * TICK_RATE_HZ };
}

export function campaignSetup(op: CampaignOperation, nation: CountryId, playerName: string): SkirmishSetup {
  return {
    playerName,
    countryId: nation,
    mapId: op.mapId,
    opponents: campaignRivals(op, nation).map((countryId) => ({ countryId, difficulty: op.difficulty })),
    mode: op.partner ? 'locked' : 'ffa',
    ...(op.partner ? { partners: [{ countryId: op.partner, difficulty: op.partnerDifficulty ?? op.difficulty }] } : {}),
    weather: op.weather,
    time: op.time,
    mapEvents: op.mapEvents,
    oneOff: true,
    operation: { codename: op.codename, campaignId: op.id },
  };
}

export interface FollowingBattle {
  op: CampaignOperation;
  setup: SkirmishSetup;
}

/** What follows a won battle of the campaign: the next operation with the same nation, or null. */
export function followingBattle(won: SkirmishSetup, progress: CampaignProgress): FollowingBattle | null {
  const op = won.operation?.campaignId ? nextOperation(progress) : null;
  return op && { op, setup: campaignSetup(op, won.countryId, won.playerName) };
}

/** The results card's line on the campaign. */
export function campaignLine(id: string, seconds: number, progress: CampaignProgress): string {
  const op = CAMPAIGN.find((o) => o.id === id);
  const star = op && seconds <= op.starMinutes * 60 ? `Star earned: won within ${op.starMinutes} minutes. ` : '';
  return `${star}Campaign: ${wonCount(progress)} of ${CAMPAIGN.length} operations won.`;
}
