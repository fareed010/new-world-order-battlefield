/**
 * The campaign: eight linked operations across the real Earth, led by any nation. Data only; src/lib/campaign.ts turns one
 * into a skirmish and keeps the progress. No text may depend on which nation leads or opposes (docs/country-facts.md, tone rules).
 */
import type { WeatherKind } from '@/app/play/[matchId]/game3d/sky/weather';
import type { DayTime } from '@/lib/battleConditions';
import type { AIDifficultyId, CountryId } from '@/shared/types';
import type { MapId } from './maps/catalog';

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
  difficulty: AIDifficultyId;
  /** How many nations oppose you. */
  rivals: number;
  /** Which of the possible rivals comes first, so that they take turns. */
  turn: number;
  /** An AI nation allied with you to the end. Its rivals are allied too when there are two. */
  partner?: CountryId;
  /** Supply drops, satellites and convoys. */
  mapEvents: boolean;
  /** A win within this many minutes earns the star. */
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
    objective: 'Build a base and defeat the one rival.',
    difficulty: 'easy',
    rivals: 1,
    turn: 0,
    mapEvents: true,
    starMinutes: 20,
  },
  {
    id: 'green-canopy',
    codename: 'Green Canopy',
    mapId: 'bra',
    weather: 'rain',
    time: 'day',
    opening: 'Brazil fights beside you from the first minute.',
    objective: 'Defeat the rival together with your ally.',
    difficulty: 'easy',
    rivals: 1,
    turn: 1,
    partner: 'brazil',
    mapEvents: true,
    starMinutes: 15,
  },
  {
    id: 'lantern-strait',
    codename: 'Lantern Strait',
    mapId: 'jpn',
    weather: 'clear',
    time: 'night',
    opening: 'A night landing on a narrow island chain. Lamps give every base away.',
    objective: 'Find the rival in the dark and defeat it.',
    difficulty: 'medium',
    rivals: 1,
    turn: 2,
    mapEvents: true,
    starMinutes: 20,
  },
  {
    id: 'grey-channel',
    codename: 'Grey Channel',
    mapId: 'gbr',
    weather: 'overcast',
    time: 'day',
    opening: 'Three nations land on one island. Nobody is allied.',
    objective: 'Be the last of the three.',
    difficulty: 'medium',
    rivals: 2,
    turn: 0,
    mapEvents: true,
    starMinutes: 25,
  },
  {
    id: 'stone-bridges',
    codename: 'Stone Bridges',
    mapId: 'deu',
    weather: 'snow',
    time: 'day',
    opening: 'Two against two in the snow, with Germany on your side.',
    objective: 'Defeat both allied rivals. The river fords decide who gets through.',
    difficulty: 'medium',
    rivals: 2,
    turn: 1,
    partner: 'germany',
    mapEvents: true,
    starMinutes: 25,
  },
  {
    id: 'dry-wind',
    codename: 'Dry Wind',
    mapId: 'irn',
    weather: 'dust',
    time: 'evening',
    opening: 'A dust storm at sunset. No supply drops or convoys: you have what you mine.',
    objective: 'Outproduce and defeat the rival.',
    difficulty: 'normal',
    rivals: 1,
    turn: 1,
    mapEvents: false,
    starMinutes: 25,
  },
  {
    id: 'white-steppe',
    codename: 'White Steppe',
    mapId: 'rus',
    weather: 'snow',
    time: 'night',
    opening: 'Four nations, a long front, snow and little light.',
    objective: 'Outlast all three rivals.',
    difficulty: 'normal',
    rivals: 3,
    turn: 0,
    mapEvents: true,
    starMinutes: 35,
  },
  {
    id: 'full-circle',
    codename: 'Full Circle',
    mapId: 'world',
    weather: 'clear',
    time: 'day',
    opening: 'All five nations start at home, with the whole Earth between them.',
    objective: 'Win the world war.',
    difficulty: 'normal',
    rivals: 4,
    turn: 0,
    mapEvents: true,
    starMinutes: 45,
  },
];
