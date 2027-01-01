/**
 * The campaign: eight linked operations across the real Earth, led by any nation. Data only; src/lib/campaign.ts turns one
 * into a skirmish and keeps the progress. No text may depend on which nation leads or opposes (docs/country-facts.md, tone rules).
 */
import type { AIDifficultyId, CountryId } from '@/shared/types';
import type { DayTime, WeatherKind } from './conditions';
import type { MapId } from './maps/catalog';

/** What wins an operation besides defeating every rival, in minutes; the simulation judges it (MatchConfig.objective). */
export type OperationGoal =
  | { kind: 'survive'; minutes: number }
  | { kind: 'hold'; structureId: 'border_checkpoint' | 'oil_derrick'; count: number; minutes: number }
  | { kind: 'destroy'; role: 'construction' };

/**
 * The levels of the rivals that a player can choose from, easiest first. A win at any of them opens the next operation.
 * Offer only what can be won: `npm run standin -- --campaign --levels=...` shows it for each operation.
 */
export const CAMPAIGN_LEVELS = ['easy', 'medium', 'normal'] as const satisfies readonly AIDifficultyId[];
export type CampaignLevel = (typeof CAMPAIGN_LEVELS)[number];

export interface CampaignOperation {
  id: string;
  codename: string;
  mapId: MapId;
  weather: WeatherKind;
  time: DayTime;
  /** How it starts. */
  opening: string;
  /** What to do. */
  objective: string;
  /** Absent = only defeating every rival wins. */
  goal?: OperationGoal;
  /** The ally's level; absent = the rivals'. */
  partnerDifficulty?: AIDifficultyId;
  /** How many nations oppose you. */
  rivals: number;
  /** Which of the possible rivals comes first, so that they take turns. */
  turn: number;
  /** An AI nation allied with you to the end; a leader who cannot have it as a partner gets one they can (campaignAlly). Its rivals are allied too when there are two. */
  partner?: CountryId;
  /** Supply drops, satellites and convoys. */
  mapEvents: boolean;
  /** A win within this many minutes earns the star. Where the goal is to survive it is less than that time, so it takes defeating every rival. */
  starMinutes: number;
}

export const CAMPAIGN: readonly CampaignOperation[] = [
  {
    id: 'first-light',
    codename: 'First Light',
    mapId: 'aus',
    weather: 'clear',
    time: 'day',
    opening: 'You land alone, with open ground on every side and ore far apart.',
    objective: 'Destroy the rival Construction Yard.',
    goal: { kind: 'destroy', role: 'construction' },
    rivals: 1,
    turn: 0,
    mapEvents: true,
    starMinutes: 12,
  },
  {
    id: 'green-canopy',
    codename: 'Green Canopy',
    mapId: 'bra',
    weather: 'rain',
    time: 'day',
    opening: 'Brazil fights beside you from the first minute.',
    objective: "Hold 2 Border Checkpoints at once, for 7 minutes in all. Your ally's count too.",
    goal: { kind: 'hold', structureId: 'border_checkpoint', count: 2, minutes: 7 },
    rivals: 1,
    turn: 1,
    partner: 'brazil',
    mapEvents: true,
    starMinutes: 9,
  },
  {
    id: 'lantern-strait',
    codename: 'Lantern Strait',
    mapId: 'jpn',
    weather: 'clear',
    time: 'night',
    opening: 'A night landing on a narrow island chain. Lamps give every base away.',
    objective: 'Survive for 15 minutes.',
    goal: { kind: 'survive', minutes: 15 },
    rivals: 1,
    turn: 2,
    mapEvents: true,
    starMinutes: 12,
  },
  {
    id: 'grey-channel',
    codename: 'Grey Channel',
    mapId: 'gbr',
    weather: 'overcast',
    time: 'day',
    opening: 'Three nations land on one island. Nobody is allied.',
    objective: 'Hold 2 Border Checkpoints at once, for 4 minutes in all.',
    goal: { kind: 'hold', structureId: 'border_checkpoint', count: 2, minutes: 4 },
    rivals: 2,
    turn: 0,
    mapEvents: true,
    starMinutes: 8,
  },
  {
    id: 'stone-bridges',
    codename: 'Stone Bridges',
    mapId: 'deu',
    weather: 'snow',
    time: 'day',
    opening: 'Two against two in the snow, with an ally at your side.',
    objective: 'Destroy every rival Construction Yard. The river fords decide who gets through.',
    goal: { kind: 'destroy', role: 'construction' },
    partnerDifficulty: 'normal',
    rivals: 2,
    turn: 1,
    partner: 'germany',
    mapEvents: true,
    starMinutes: 12,
  },
  {
    id: 'dry-wind',
    codename: 'Dry Wind',
    mapId: 'irn',
    weather: 'dust',
    time: 'evening',
    opening: 'A dust storm at sunset. No supply drops or convoys: you have what you mine.',
    objective: 'Hold an Oil Derrick for 8 minutes in all.',
    goal: { kind: 'hold', structureId: 'oil_derrick', count: 1, minutes: 8 },
    rivals: 1,
    turn: 1,
    mapEvents: false,
    starMinutes: 15,
  },
  {
    id: 'white-steppe',
    codename: 'White Steppe',
    mapId: 'rus',
    weather: 'snow',
    time: 'night',
    opening: 'Four nations, a long front, snow and little light.',
    objective: 'Survive for 20 minutes.',
    goal: { kind: 'survive', minutes: 20 },
    rivals: 3,
    turn: 0,
    mapEvents: true,
    starMinutes: 15,
  },
  {
    id: 'full-circle',
    codename: 'Full Circle',
    mapId: 'world',
    weather: 'clear',
    time: 'day',
    opening: 'All five nations start at home, with the whole Earth between them.',
    objective: 'Win the world war: defeat all four rivals.',
    rivals: 4,
    turn: 0,
    mapEvents: true,
    starMinutes: 20,
  },
];
