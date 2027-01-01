/**
 * The campaign's progress and its battles (src/config/campaign.ts). An operation opens when the one before it is won, with
 * any nation. Kept on this device only. Framework-free.
 */
import { acrossBlocs, eligiblePartners } from '@/config/blocs';
import { CAMPAIGN, CAMPAIGN_LEVELS, type CampaignLevel, type CampaignOperation, type OperationGoal } from '@/config/campaign';
import { PLAYABLE_NATION_ORDER } from '@/config/countryFacts';
import { DOMESTIC_PARTNER, TICK_RATE_HZ, type CountryId, type MatchObjective, type PlayerId } from '@/shared/types';
import { isObject, localStore } from './localStore';
import type { SkirmishSetup } from './skirmish';

/** The best of an operation's wins: the quickest at any level, and the hardest level won. */
export interface OperationRecord {
  seconds: number;
  level: CampaignLevel;
}
export type CampaignProgress = Readonly<Record<string, OperationRecord>>;

export const CAMPAIGN_KEY = 'rts.campaign.v1';

const isCampaignLevel = (v: unknown): v is CampaignLevel => (CAMPAIGN_LEVELS as readonly unknown[]).includes(v);

/** A stored record; one from before there were levels is the seconds alone, won against Recruit. */
function recordOf(raw: unknown): OperationRecord | null {
  const { seconds, level } = isObject(raw) ? raw : { seconds: raw, level: CAMPAIGN_LEVELS[0] };
  if (typeof seconds !== 'number' || !(seconds >= 0 && seconds <= Number.MAX_SAFE_INTEGER)) return null;
  return { seconds: Math.floor(seconds), level: isCampaignLevel(level) ? level : CAMPAIGN_LEVELS[0] };
}

/** What the browser has stored, without whatever is not a record of an operation. */
export function readProgress(raw: unknown): CampaignProgress | null {
  if (!isObject(raw)) return null;
  return Object.fromEntries(
    CAMPAIGN.flatMap(({ id }) => {
      const record = Object.hasOwn(raw, id) ? recordOf(raw[id]) : null;
      return record ? [[id, record]] : [];
    }),
  );
}

export const campaignProgress = localStore<CampaignProgress>(CAMPAIGN_KEY, () => ({}), readProgress);

export const isWon = (op: CampaignOperation, progress: CampaignProgress): boolean => progress[op.id] !== undefined;
export const hasStar = (op: CampaignOperation, progress: CampaignProgress): boolean => isWon(op, progress) && progress[op.id].seconds <= op.starMinutes * 60;
/** What earns the star. Surviving takes longer than its star allows, so there it says what else wins. */
export const starTask = ({ goal, rivals, starMinutes }: CampaignOperation, time = `${starMinutes} minutes`): string => `${goal?.kind !== 'survive' ? 'Win' : rivals > 1 ? 'Defeat every rival' : 'Defeat the rival'} within ${time}`;
export const wonCount = (progress: CampaignProgress): number => CAMPAIGN.filter((op) => isWon(op, progress)).length;
export const starCount = (progress: CampaignProgress): number => CAMPAIGN.filter((op) => hasStar(op, progress)).length;
/** The operation that ends the campaign: it opens once every other is won. */
export const isFinale = (id: string | undefined): boolean => id === CAMPAIGN[CAMPAIGN.length - 1].id;

/** The first operation not won yet; null once all are. */
export const nextOperation = (progress: CampaignProgress): CampaignOperation | null => CAMPAIGN.find((op) => !isWon(op, progress)) ?? null;

/** Won ones can be fought again; of the others only the next is open. */
export const isOpen = (op: CampaignOperation, progress: CampaignProgress): boolean => isWon(op, progress) || op === nextOperation(progress);

/** `progress` after a win of `id` in `seconds` at `level`. */
export function withWin(progress: CampaignProgress, id: string, seconds: number, level: CampaignLevel): CampaignProgress {
  if (!CAMPAIGN.some((op) => op.id === id)) return progress;
  const before = progress[id] ?? { seconds: Infinity, level };
  const harder = CAMPAIGN_LEVELS.indexOf(level) > CAMPAIGN_LEVELS.indexOf(before.level);
  return { ...progress, [id]: { seconds: Math.min(before.seconds, Math.max(0, Math.floor(seconds))), level: harder ? level : before.level } };
}

/** The level a battle of the campaign is fought at: its rivals'. */
export function levelOfBattle(setup: Pick<SkirmishSetup, 'opponents'>): CampaignLevel {
  const level = setup.opponents[0]?.difficulty;
  return isCampaignLevel(level) ? level : CAMPAIGN_LEVELS[0];
}

const from = <T>(list: readonly T[], turn: number): T[] => list.map((_, i) => list[(i + turn) % list.length]);

/** Who opposes `nation`: nations of other starting blocs first, taking turns from one operation to the next. */
export function campaignRivals(op: CampaignOperation, nation: CountryId): CountryId[] {
  const others = PLAYABLE_NATION_ORDER.filter((id) => id !== nation);
  const across = acrossBlocs(nation, others);
  return [...from(across, op.turn), ...from(others.filter((id) => !across.includes(id)), op.turn)].slice(0, op.rivals);
}

/** Who fights beside `nation`: the operation's ally, or where that is no partner of this nation (eligiblePartners), one that is. */
export function campaignAlly(op: CampaignOperation, nation: CountryId): CountryId | null {
  if (!op.partner) return null;
  const partners = eligiblePartners(nation).filter((id) => id !== DOMESTIC_PARTNER);
  return partners.includes(op.partner) ? op.partner : partners[0];
}

/** An operation's goal as the simulation judges it for `nationId`. */
export function matchObjective(goal: OperationGoal, nationId: PlayerId): MatchObjective {
  if (goal.kind === 'destroy') return { nationId, ...goal };
  const { minutes, ...rest } = goal;
  return { nationId, ...rest, ticks: minutes * 60 * TICK_RATE_HZ };
}

export function campaignSetup(op: CampaignOperation, nation: CountryId, playerName: string, level: CampaignLevel = CAMPAIGN_LEVELS[0]): SkirmishSetup {
  const ally = campaignAlly(op, nation);
  return {
    playerName,
    countryId: nation,
    mapId: op.mapId,
    opponents: campaignRivals(op, nation).map((countryId) => ({ countryId, difficulty: level })),
    mode: ally ? 'locked' : 'ffa',
    ...(ally ? { partners: [{ countryId: ally, difficulty: op.partnerDifficulty ?? level }] } : {}),
    weather: op.weather,
    time: op.time,
    mapEvents: op.mapEvents,
    oneOff: true,
    operation: { codename: op.codename, campaignId: op.id },
  };
}

/** What to fight for: the next operation, or once all are won the first star still open; null when nothing is left. */
export const openOperation = (progress: CampaignProgress): CampaignOperation | null => nextOperation(progress) ?? CAMPAIGN.find((op) => !hasStar(op, progress)) ?? null;

export interface FollowingBattle {
  op: CampaignOperation;
  /** Won already: it is fought for its star. */
  forStar: boolean;
  setup: SkirmishSetup;
}

/** What follows a won battle of the campaign (openOperation), with the same nation at the same level, or null. */
export function followingBattle(won: SkirmishSetup, progress: CampaignProgress): FollowingBattle | null {
  const op = won.operation?.campaignId ? openOperation(progress) : null;
  return op && { op, forStar: isWon(op, progress), setup: campaignSetup(op, won.countryId, won.playerName, levelOfBattle(won)) };
}

export const CAMPAIGN_WON = 'Campaign won';
/** The closing words, once every operation is won. */
export function campaignClosing(progress: CampaignProgress): string {
  const stars = starCount(progress);
  return `All ${CAMPAIGN.length} operations are won, from the first landing to the world war. ${stars === CAMPAIGN.length ? 'Every star is yours too.' : `You have ${stars} of ${CAMPAIGN.length} stars.`}`;
}

/** The results card's line on the campaign. */
export function campaignLine(id: string, seconds: number, progress: CampaignProgress): string {
  const op = CAMPAIGN.find((o) => o.id === id);
  const star = op && seconds <= op.starMinutes * 60 ? `Star earned: won within ${op.starMinutes} minutes. ` : '';
  if (isFinale(id) && !nextOperation(progress)) return `${star}${campaignClosing(progress)}`;
  return `${star}Campaign: ${wonCount(progress)} of ${CAMPAIGN.length} operations won.`;
}
