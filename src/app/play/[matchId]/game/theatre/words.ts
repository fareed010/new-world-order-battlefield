/** The words of World Crisis in the match: aims, requests, and what the news say. Read by the tone checks. */
import { AIMS, BLOCKADE_PCT, COALITION_STATES, DISARM_PCT, type AimId, type AskId, type OpId, type WillCause } from '@/config/theatre';
import { MARK_TEXT, type QuickId } from '@/shared/talk';
import type { MapMark } from '@/shared/types';

const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six'] as const;
/** "four minutes": how long an aim must hold. */
const held = (aim: AimId) => `${NUMBERS[Math.round(AIMS[aim].ticks / 1_200)]} minutes`;

export const AIM_WORDS: Readonly<Record<AimId, { name: string; how: string }>> = {
  strait: { name: 'Close the strait', how: `Keep the Strait of Hormuz shut to them for ${held('strait')}` },
  disarm: { name: 'Break their strike forces', how: `Destroy ${DISARM_PCT}% of their air bases, launchers and warships` },
  blockade: { name: 'Cut off their trade', how: `Hold their trade under ${BLOCKADE_PCT}% for ${held('blockade')}` },
  coalition: { name: 'Build a coalition', how: `Have ${NUMBERS[COALITION_STATES]} neighbours open their bases to you for ${held('coalition')}` },
  foothold: { name: 'Take a foothold', how: `Hold a post on the strait for ${held('foothold')}` },
  expel: { name: 'Push them out', how: `No neighbour gives them a base for ${held('expel')}` },
};

export const ASK_WORDS: Readonly<Record<AskId, { ask: string; short: string; button: string }>> = {
  strike: { ask: 'asks for a strike on', short: 'Strike here', button: 'Ask for a strike' },
  cover: { ask: 'asks for cover over', short: 'Cover this place', button: 'Ask for cover' },
  scout: { ask: 'wants eyes on', short: 'Look here', button: 'Ask for eyes' },
  land: { ask: 'asks for a landing at', short: 'Land here', button: 'Ask for a landing' },
  hold: { ask: 'asks you to hold', short: 'Hold this place', button: 'Ask to hold' },
  raid: { ask: 'asks for a raid on', short: 'Raid this', button: 'Ask for a raid' },
  money: { ask: 'asks for money', short: 'Money', button: 'Ask for money' },
  court: { ask: 'asks you to win over', short: 'Win them over', button: 'Ask to win them over' },
};

/** An operation as the side's talk names it. */
export const OP_WORDS: Readonly<Record<OpId, string>> = {
  sabotage: 'The raid',
  spot: 'The watch team',
  rescue: 'The rescue',
  satellite: 'The satellite',
  trace: 'The search for launchers',
  influence: 'The talk with their people',
  decoy: 'The false launcher',
  counter_spy: 'The guard',
};

/** Why a side lost will, for the bars and the results. */
export const CAUSE_WORDS: Readonly<Record<WillCause, string>> = {
  forces: 'forces lost',
  bases: 'bases lost',
  aim: 'war aims of the other side',
  politics: 'neighbours on their side',
  crews: 'crews left behind',
  weariness: 'a long war',
};

/** The talk wheel: eight ready phrases to the own side (keys 1-8 while it is open); the marks beside it are MAP_MARKS. */
export const WHEEL_PHRASES: readonly QuickId[] = ['help', 'cover', 'money', 'launching', 'wait', 'careful', 'thanks', 'peace'];

/** Who marked the map, and what it means when it is not a plain look. */
export const pingName = (p: { name: string; mark?: MapMark }): string => (p.mark && p.mark !== 'look' ? `${p.name}: ${MARK_TEXT[p.mark]}` : p.name);
