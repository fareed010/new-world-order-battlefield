/** The words of World Crisis in the match: aims, requests, and what the news say. Read by the tone checks. */
import { AIMS, BLOCKADE_PCT, COALITION_STATES, DISARM_PCT, EXPEL_STATES, WILL, aimTakenOf, type AimId, type AskId, type SideSpec, type WillCause } from '@/config/theatre';
import { MARK_TEXT, type QuickId } from '@/shared/talk';
import type { MapMark } from '@/shared/types';

const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six'] as const;
/** "four minutes": how long an aim must hold. */
const held = (aim: AimId) => `${NUMBERS[Math.round(AIMS[aim].ticks / 1_200)]} minutes`;

/** `short`: after "Our aim:" and "Their aim:", so it must be true from both sides. */
export const AIM_WORDS: Readonly<Record<AimId, { name: string; short: string; how: string; done: (whose: string) => string }>> = {
  strait: { name: 'Close the strait', short: 'close strait', how: `Keep the Strait of Hormuz shut to them, with your ships in it, for ${held('strait')}`, done: () => 'closed the strait' },
  disarm: { name: 'Break their strike forces', short: 'disarm', how: `Destroy ${DISARM_PCT}% of their air bases, launchers and warships`, done: (whose) => `broke ${whose} strike forces` },
  blockade: { name: 'Cut off their trade', short: 'blockade', how: `Hold their trade under ${BLOCKADE_PCT}% for ${held('blockade')}`, done: (whose) => `cut off ${whose} trade` },
  coalition: { name: 'Build a coalition', short: 'coalition', how: `Have ${NUMBERS[COALITION_STATES]} neighbours open their bases to you for ${held('coalition')}`, done: () => 'built a coalition' },
  foothold: { name: 'Take a foothold', short: 'foothold', how: `Hold a post on the strait for ${held('foothold')}`, done: () => 'took a foothold on the strait' },
  expel: { name: 'Push them out', short: 'expulsion', how: `Leave them the bases of ${NUMBERS[EXPEL_STATES]} neighbours at most for ${held('expel')}`, done: (whose) => `closed the neighbours to ${whose} forces` },
};

/** The short words of a side that wants it the other way round. Those in the theatre's file count to the content hash, so they are not read. */
const OWN_SHORT: Readonly<Partial<Record<AimId, string>>> = { strait: 'open strait' };
/** The words of an aim for a side: its own where the usual ones do not fit it. */
export function aimWords(side: Pick<SideSpec, 'aimWords'>, aim: AimId): (typeof AIM_WORDS)[AimId] {
  const own = side.aimWords?.[aim];
  return own ? { ...own, short: OWN_SHORT[aim] ?? AIM_WORDS[aim].short, done: () => own.done } : AIM_WORDS[aim];
}

/** What an aim is worth against this enemy: of the rules. */
export const aimWorthWords = (enemy: SideSpec): string => `takes ${Math.round(aimTakenOf(enemy) / 10)}% of their will and gives you ${Math.round(WILL.aimReached / 10)}%`;

/** `yes`: a bot takes it on, "Understood: a strike on Shiraz air base." */
export const ASK_WORDS: Readonly<Record<AskId, { ask: string; short: string; button: string; /** Before the name of a place. */ verb: string; yes: string }>> = {
  strike: { ask: 'asks for a strike on', short: 'Strike here', button: 'Ask for a strike', verb: 'Strike', yes: 'a strike on' },
  cover: { ask: 'asks for cover over', short: 'Cover this place', button: 'Ask for cover', verb: 'Cover', yes: 'we cover' },
  scout: { ask: 'wants eyes on', short: 'Look here', button: 'Ask for eyes', verb: 'Look at', yes: 'we look at' },
  land: { ask: 'asks for a landing at', short: 'Land here', button: 'Ask for a landing', verb: 'Land at', yes: 'a landing at' },
  hold: { ask: 'asks you to hold', short: 'Hold this place', button: 'Ask to hold', verb: 'Hold', yes: 'we hold' },
  raid: { ask: 'asks for a raid on', short: 'Raid this', button: 'Ask for a raid', verb: 'Raid', yes: 'a raid on' },
  money: { ask: 'asks for money', short: 'Money', button: 'Ask for money', verb: 'Ask', yes: 'money for' },
  court: { ask: 'asks you to win over', short: 'Win them over', button: 'Ask to win them over', verb: 'Win over', yes: 'we talk to' },
};

/** Why a side lost will, for the bars and the results. */
export const CAUSE_WORDS: Readonly<Record<WillCause, string>> = {
  forces: 'forces lost',
  bases: 'bases lost',
  aim: 'their war aims',
  politics: 'neighbours with them',
  crews: 'crews left behind',
  weariness: 'a long war',
};

/** The talk wheel: eight ready phrases to the own side (keys 1-8 while it is open); the marks beside it are MAP_MARKS. */
export const WHEEL_PHRASES: readonly QuickId[] = ['help', 'cover', 'money', 'launching', 'wait', 'careful', 'thanks', 'peace'];

/** Who marked the map, and what it means when it is not a plain look. */
export const pingName = (p: { name: string; mark?: MapMark }): string => (p.mark && p.mark !== 'look' ? `${p.name}: ${MARK_TEXT[p.mark]}` : p.name);
