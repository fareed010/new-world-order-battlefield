/**
 * How a World Crisis ended, for the results (docs/theatre-design.md, section 17): the reason in one sentence, what each side lost its
 * will by, and one best number for every chair. Pure; the numbers come from the news this machine has heard and from what stands.
 */
import { CHAIR_AIR, CHAIR_DEFENCE, CHAIR_FINANCE, CHAIR_GROUND, CHAIR_INTEL, CHAIR_NAVY, CHAIR_ORDER, CHAIR_PRESIDENT, CHAIR_SPECIAL, INCOME_TICKS, WILL_CAUSES, WILL_START, type NewsKind, type WillCause } from '@/config/theatre';
import { TICK_RATE_HZ } from '@/shared/types';
import { getCountry } from '@/config/countries';
import { chairOf, chairTitle, isDown, money, purseOf, type Crisis } from './view';
import { CAUSE_WORDS } from './words';

/** How often each kind of news came from each chair of the own side, and the sum of its numbers. */
export type Tally = ReadonlyMap<string, { times: number; sum: number }>;
export const tallyKey = (chair: number, kind: NewsKind) => `${chair}/${kind}`;

export interface CrisisReport {
  won: boolean | null;
  reason: string;
  /** Own first. */
  sides: readonly ({ country: string; will: number } & WillSum)[];
  /** What cost most and what to try next; null for a war that was left, which has its tip. */
  lesson: string | null;
  chairs: readonly { chair: number; title: string; who: string; you: boolean; figure: string; fact: string }[];
}

/** What became of a side's will, in the percents that are shown: 100, less the causes, plus what was won back, is what is left. */
export interface WillSum {
  left: number;
  wonBack: number;
  /** The largest first; one that rounds to nothing is left out. */
  causes: readonly { cause: WillCause; percent: number }[];
}
/** What was won back is known by what is missing. It and what is left are rounded up; the causes share the rest, those that lost most by rounding first. */
export function willSum(will: number, lost: readonly number[]): WillSum {
  const left = Math.ceil(will / 10);
  const wonBack = Math.ceil((will + lost.reduce((a, b) => a + b, 0) - WILL_START) / 10);
  const causes = WILL_CAUSES.map((cause, k) => ({ cause, points: lost[k] ?? 0, percent: Math.floor((lost[k] ?? 0) / 10) }));
  const missing = 100 - left + wonBack - causes.reduce((n, c) => n + c.percent, 0);
  for (const c of [...causes].sort((a, b) => (b.points % 10) - (a.points % 10)).slice(0, missing)) c.percent++;
  return { left, wonBack, causes: causes.filter((c) => c.percent > 0).sort((a, b) => b.percent - a.percent || b.points - a.points).map(({ cause, percent }) => ({ cause, percent })) };
}

const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

function best(c: Crisis, chair: number, tally: Tally): { figure: string; fact: string } {
  const times = (...kinds: NewsKind[]) => kinds.reduce((n, k) => n + (tally.get(tallyKey(chair, k))?.times ?? 0), 0);
  const sum = (kind: NewsKind) => tally.get(tallyKey(chair, kind))?.sum ?? 0;
  const inService = () => c.own.filter((e) => e.kind === 'unit' && c.sim.getUnitDef(e)?.duty === chair).length;
  const say = (n: number, one: string, many?: string) => ({ figure: String(n), fact: plural(n, one, many) });
  switch (chair) {
    case CHAIR_PRESIDENT:
      return say(c.view.states.filter((s) => s.grant[c.side] > 0).length, 'neighbour opened its doors', 'neighbours with you');
    case CHAIR_FINANCE:
      return { figure: money((c.view.income.reduce((n, l) => n + l.credits, 0) * 60 * TICK_RATE_HZ) / INCOME_TICKS), fact: 'a minute still came in' };
    case CHAIR_DEFENCE: {
      const stopped = sum('intercepted');
      if (stopped) return { figure: String(stopped), fact: 'intercepted' };
      const bases = c.own.filter((e) => e.kind === 'structure');
      return say(bases.filter((e) => !isDown(e)).length, 'base still works', 'bases still work');
    }
    case CHAIR_GROUND:
      return say(inService(), 'unit in service', 'units in service');
    case CHAIR_NAVY:
      return times('launched') ? say(times('launched'), 'strike from the sea', 'strikes from the sea') : say(inService(), 'ship in service', 'ships in service');
    case CHAIR_AIR:
      return times('launched') ? say(times('launched'), 'strike launched', 'strikes launched') : { figure: String(Object.values(c.view.stock).reduce((a, b) => a + b, 0)), fact: 'aircraft and missiles in store' };
    case CHAIR_SPECIAL:
      return times('crew_home') ? say(times('crew_home'), 'crew brought home', 'crews brought home') : times('op_done') ? say(times('op_done'), 'raid worked', 'raids worked') : { figure: money(purseOf(c, chair)), fact: 'in reserve' };
    case CHAIR_INTEL:
      return times('op_done') ? say(times('op_done'), 'operation worked', 'operations worked') : say(c.foes.length, 'enemy base known', 'enemy bases known');
  }
  return { figure: '', fact: '' };
}

/** The same causes when it is the enemy's will: "their" would be the wrong side. */
const FOE_CAUSE_WORDS: Readonly<Record<WillCause, string>> = { ...CAUSE_WORDS, aim: 'our war aims', politics: 'neighbours with us' };
export const causeWords = (cause: WillCause, own: boolean): string => (own ? CAUSE_WORDS : FOE_CAUSE_WORDS)[cause];

/** What to do about each cause, behind "Next time,". */
const ADVICE: Readonly<Record<WillCause, string>> = {
  forces: 'send drones and missiles before ships and jets, and pull back what is hurt',
  bases: 'ready the batteries where a strike is on its way, and repair at once',
  aim: 'act against their war aim before it is half full: it stands under their will',
  politics: 'win the neighbours first: envoys, aid and trade cost less than a lost base',
  crews: 'let Special Forces bring your crews home while the search is on',
  weariness: 'choose a war aim early: reaching it ends the war sooner',
};
const NO_CAUSE = 'follow the gold line over your cards: one press does the best next step';
const adviceFor = (own: WillSum) => (own.causes.length ? ADVICE[own.causes[0].cause] : NO_CAUSE);

/** The one thing most likely to have changed the war: about what the own side lost most of its will by. */
export function crisisTip(c: Crisis): string {
  const advice = adviceFor(willSum(c.view.will[c.side], c.view.willLost[c.side]));
  return `Tip: ${advice[0].toUpperCase()}${advice.slice(1)}.`;
}

/** What cost the loser most, and one thing to try next. */
function lessonOf(won: boolean | null, own: WillSum, foe: WillSum, foeName: string): string {
  const [most] = (won ? foe : own).causes;
  const cost = most ? `What cost ${won ? foeName : 'you'} most: ${causeWords(most.cause, !won)}, ${most.percent}%. ` : '';
  return `${cost}${won ? 'To win by more' : 'Next time'}, ${adviceFor(own)}.`;
}

/** `left`: the person leaves while the war goes on, and this is how it stood. */
export function reportOf(c: Crisis, tally: Tally, left = false): CrisisReport | null {
  const outcome = c.sim.theatreOutcome();
  const { state } = c.sim;
  if (state.phase !== 'finished' && !left) return null;
  const me = state.players[c.side];
  const won = state.winnerMask === 0 ? null : ((state.winnerMask >> me.index) & 1) === 1;
  const [own, foe] = [c.side, 1 - c.side].map((i) => getCountry(c.view.def.sides[i].countryId).name);
  const [ownWill, foeWill] = [c.side, 1 - c.side].map((i) => Math.ceil(c.view.will[i] / 10));
  const reason = left ? `You left with the will of ${own} at ${ownWill}% and that of ${foe} at ${foeWill}%.` : {
    will: won ? `${foe} has lost the will to go on: it asks for terms.` : won === null ? 'Both sides have lost the will to go on.' : `${own} has lost the will to go on.`,
    peace: won === null ? 'Both sides agreed to a truce.' : won ? `${foe} gave in to your terms.` : `${own} gave in to their terms.`,
    time: won === null ? 'The time is up, and neither side is ahead.' : won ? 'The time is up, and your side has more will left.' : `The time is up, and ${foe} has more will left.`,
  }[outcome?.reason ?? 'will'];
  const lost = outcome?.causes ?? c.view.willLost;
  const sides = [c.side, 1 - c.side].map((i) => ({ country: c.view.def.sides[i].countryId, will: c.view.will[i], ...willSum(c.view.will[i], lost[i]) }));
  return {
    won,
    reason,
    lesson: left ? null : lessonOf(won, sides[0], sides[1], foe),
    sides,
    chairs: CHAIR_ORDER.map((chair) => {
      const q = chairOf(c.view, chair);
      const you = (c.roles & chair) !== 0;
      return { chair, title: chairTitle(chair), who: you ? 'You' : q && !q.bot ? q.name : 'Bot', you, ...best(c, chair, tally) };
    }),
  };
}
