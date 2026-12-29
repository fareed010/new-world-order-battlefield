/**
 * How a World Crisis ended, for the results (docs/theatre-design.md, section 17): the reason in one sentence, what each side lost its
 * will by, and one best number for every chair. Pure; the numbers come from the news this machine has heard and from what stands.
 */
import { CHAIR_AIR, CHAIR_DEFENCE, CHAIR_FINANCE, CHAIR_GROUND, CHAIR_INTEL, CHAIR_NAVY, CHAIR_ORDER, CHAIR_PRESIDENT, CHAIR_SPECIAL, INCOME_TICKS, WILL_CAUSES, WILL_START, type NewsKind, type OpId, type WillCause } from '@/config/theatre';
import type { Entity } from '@/engine';
import { TICK_RATE_HZ } from '@/shared/types';
import { getCountry } from '@/config/countries';
import { isBare } from './cover';
import { chairOf, chairTitle, isDown, money, nameOf, purseOf, withThe, type Crisis } from './view';
import { CAUSE_WORDS } from './words';

/** How often each kind of news came from each chair of the own side, and the sum of its numbers. */
export type Tally = ReadonlyMap<string, { times: number; sum: number }>;
/** `id`: the operation the news is about. */
export const tallyKey = (chair: number, kind: NewsKind, id = '') => `${chair}/${kind}${id && `/${id}`}`;

export interface CrisisReport {
  won: boolean | null;
  reason: string;
  /** Own first. */
  sides: readonly ({ country: string; will: number } & WillSum)[];
  /** The own chairs, the one he sits in before the others: three things done there, and one thing to try next that this chair can do. */
  own: readonly OwnChair[];
  /** What cost most; null for a war that was left, or where nothing was lost. */
  lesson: string | null;
  chairs: readonly { chair: number; title: string; who: string; you: boolean; figure: string; fact: string }[];
}

export interface Deed {
  figure: string;
  fact: string;
}
export interface OwnChair {
  chair: number;
  title: string;
  deeds: readonly Deed[];
  tip: string;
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

/** What was done in a chair, the best first, from the news of the war and from what stands: what came to nothing stands behind what did not. */
export function deedsOf(c: Crisis, chair: number, tally: Tally): Deed[] {
  const of = (kind: NewsKind, id?: string) => tally.get(tallyKey(chair, kind, id)) ?? { times: 0, sum: 0 };
  const did = (op: OpId) => of('op_done', op).times;
  const mine = c.own.filter((e) => e.kind === 'unit' && c.sim.getUnitDef(e)?.duty === chair);
  const kills = mine.reduce((n, e) => n + e.kills, 0);
  const say = (n: number, one: string, many?: string) => ({ n, figure: String(n), fact: plural(n, one, many) });
  const paid = (n: number, fact: string) => ({ n, figure: money(n), fact });
  const by: Readonly<Record<number, () => { n: number; figure: string; fact: string }[]>> = {
    [CHAIR_PRESIDENT]: () => [
      say(c.view.states.filter((s) => s.grant[c.side] > 0).length, 'neighbour opened its doors', 'neighbours with you'),
      say(of('envoy_back').sum, 'point of goodwill won by envoys', 'points of goodwill won by envoys'),
      say(did('call'), 'call to a head of state', 'calls to heads of state'),
      say(of('grant_given').times, 'agreement signed', 'agreements signed'),
    ],
    [CHAIR_FINANCE]: () => [
      paid((c.view.income.reduce((n, l) => n + l.credits, 0) * 60 * TICK_RATE_HZ) / INCOME_TICKS, 'a minute still came in'),
      paid(of('op_done', 'convoy').sum, 'brought in by convoys'),
      paid(of('request_done').sum, 'given to those who asked'),
      say(of('aid').times, 'neighbour helped with aid', 'times aid was sent'),
      say(of('pact').times, 'trade agreement', 'trade agreements'),
    ],
    [CHAIR_DEFENCE]: () => [
      say(of('intercepted').sum, 'shot down', 'shot down'),
      say(did('alert'), 'alert at the right place', 'alerts before a strike'),
      say(did('engineers'), 'base mended by engineers', 'times engineers mended a base'),
      say(c.own.filter((e) => e.kind === 'structure' && !isDown(e)).length, 'base still works', 'bases still work'),
    ],
    [CHAIR_GROUND]: () => [
      say(c.drones?.hit ?? 0, 'FPV drone hit its target', `FPV drones hit, of ${c.drones?.launched ?? 0} launched`),
      say(kills, 'enemy destroyed by troops that still stand', 'enemies destroyed by troops that still stand'),
      say(did('resupply'), 'battery supplied', 'times a battery was supplied'),
      say(did('dig_in'), 'place dug in', 'places dug in'),
      say(did('muster'), 'call for volunteers', 'calls for volunteers'),
      say(mine.length, 'unit in service', 'units in service'),
    ],
    [CHAIR_NAVY]: () => [
      say(of('launched').times, 'strike from the sea', 'strikes from the sea'),
      say(kills, 'enemy sunk or destroyed by ships afloat', 'enemies sunk or destroyed by ships afloat'),
      say(of('mines_laid').times, 'minefield laid', 'minefields laid'),
      say(did('sonar'), 'search for submarines', 'searches for submarines'),
      say(mine.length, 'ship in service', 'ships in service'),
    ],
    [CHAIR_AIR]: () => [
      say(of('launched').times, 'strike launched', 'strikes launched'),
      say(of('impact').sum, 'weapon got through', 'weapons got through'),
      say(Object.values(c.view.stock).reduce((a, b) => a + b, 0), 'aircraft or missile in store', 'aircraft and missiles in store'),
    ],
    [CHAIR_SPECIAL]: () => [
      say(of('crew_home').times, 'crew brought home', 'crews brought home'),
      say(did('sabotage'), 'base sabotaged', 'bases sabotaged'),
      say(did('spot'), 'watch post set up', 'watch posts set up'),
      say(did('guide'), 'strike guided in', 'strikes guided in'),
    ],
    [CHAIR_INTEL]: () => [
      say(did('satellite') + did('listen'), 'look behind their lines', 'looks behind their lines'),
      say(did('trace'), 'search found launchers', 'searches found launchers'),
      say(did('confirm'), 'target confirmed', 'targets confirmed'),
      say(did('influence'), 'neighbour turned against them', 'times a neighbour was turned against them'),
      say(c.foes.filter((e) => e.kind === 'structure').length, 'enemy base known', 'enemy bases known'),
    ],
  };
  const all = by[chair]?.() ?? [];
  return [...all.filter((d) => d.n > 0), ...all.filter((d) => d.n <= 0)].map(({ figure, fact }) => ({ figure, fact }));
}

/** The same causes when it is the enemy's will: "their" would be the wrong side. */
const FOE_CAUSE_WORDS: Readonly<Record<WillCause, string>> = { ...CAUSE_WORDS, aim: 'our war aims', politics: 'neighbours with us' };
export const causeWords = (cause: WillCause, own: boolean): string => (own ? CAUSE_WORDS : FOE_CAUSE_WORDS)[cause];

/** With this much unspent at the end more could have been bought. */
const UNSPENT = 1_500;
/** The one thing to try next that this chair can do itself: what it left undone in this war, the most useful first. */
export function chairTip(c: Crisis, chair: number, tally: Tally): string {
  const never = (kind: NewsKind, id?: string) => !tally.get(tallyKey(chair, kind, id))?.times;
  const rich = purseOf(c, chair) >= UNSPENT;
  const spend = `spend sooner: ${money(purseOf(c, chair))} lay unspent at the end`;
  const price = (e: Entity) => c.sim.getStructureDef(e)?.cost ?? 0;
  const bare = c.own.filter((e) => e.kind === 'structure' && isBare(c, e)).sort((a, b) => price(b) - price(a) || a.id - b.id)[0];
  const list: Readonly<Record<number, readonly (readonly [boolean, string])[]>> = {
    [CHAIR_PRESIDENT]: [
      [never('envoy_back'), 'send an envoy to a neighbour in the first minute, and another as soon as he is back'],
      [never('op_done', 'call'), 'call a head of state whenever the card is ready: it costs nothing'],
      [true, 'choose the war aim early and win the neighbours it needs first'],
    ],
    [CHAIR_FINANCE]: [
      [never('op_done', 'convoy'), 'send a convoy whenever the card is ready: it costs nothing and brings money'],
      [c.view.treasury >= UNSPENT, `give more away: ${money(c.view.treasury)} lay in the treasury at the end`],
      [never('pact'), 'trade with a neighbour early: it pays for the whole war'],
      [true, 'give a service that keeps running dry a larger share of the budget'],
    ],
    [CHAIR_DEFENCE]: [
      [never('op_done', 'alert'), 'press Alert when a strike is on its way: the batteries there hit more often'],
      [bare !== undefined, `put a battery beside ${bare ? withThe(nameOf(c, bare)) : ''}: nothing guarded it at the end`],
      [never('op_done', 'engineers'), 'send the engineers whenever they are ready: they cost nothing'],
      [rich, spend],
      [true, 'keep the best interceptors for missiles: let the batteries "Spare the best"'],
    ],
    [CHAIR_GROUND]: [
      [never('op_done', 'resupply'), 'bring interceptors to the emptiest battery whenever you can: it costs nothing'],
      [never('op_done', 'dig_in'), 'dig in where troops stand at a base: they heal, and it is mended faster'],
      [rich, spend],
      [true, 'keep troops together: six or more arrive where two do not'],
    ],
    [CHAIR_NAVY]: [
      [never('launched'), 'send cruise missiles from your ships at a base near the coast'],
      [never('op_done', 'sonar'), 'listen for submarines before your ships sail: it costs nothing'],
      [rich, spend],
      [true, 'pull a damaged ship back to a base before it is sunk: there it is mended'],
    ],
    [CHAIR_AIR]: [
      [never('launched'), 'send drones at a base with few batteries as soon as they are loaded'],
      [!never('aircraft_lost'), 'send drones and missiles first, and jets once the batteries are empty'],
      [rich, spend],
      [true, 'let two kinds of weapons arrive together: more of both get through'],
    ],
    [CHAIR_SPECIAL]: [
      [never('op_done', 'sabotage'), 'raid a base that few troops guard: it is out of action for a minute'],
      [never('op_done', 'spot'), 'set up a watch post near their launchers: the others can strike what you see'],
      [rich, spend],
      [true, 'bring crews home while the search is on: each one lost costs will'],
    ],
    [CHAIR_INTEL]: [
      [never('op_done', 'trace'), 'search for their launchers: what is found can be struck'],
      [never('op_done', 'listen'), 'listen whenever the card is ready: it costs nothing'],
      [rich, spend],
      [true, 'confirm a target before the others strike it: missiles do more to it'],
    ],
  };
  return (list[chair]?.find(([when]) => when) ?? [true, NO_CHAIR])[1];
}
const NO_CHAIR = 'follow the gold line over your cards: one press does the best next step';

/** The chair he sits in, then the others he holds. */
const heldFirst = (c: Crisis): number[] => CHAIR_ORDER.filter((b) => (c.roles & b) !== 0).sort((a, b) => Number(b === c.chair) - Number(a === c.chair));

/** For whoever leaves: one thing that his own chair can do. */
export function crisisTip(c: Crisis, tally: Tally): string {
  const tip = chairTip(c, heldFirst(c)[0] ?? 0, tally);
  return `Tip: ${tip[0].toUpperCase()}${tip.slice(1)}.`;
}

/** What cost the loser most. */
function lessonOf(won: boolean | null, own: WillSum, foe: WillSum, foeName: string): string | null {
  const [most] = (won ? foe : own).causes;
  return most ? `What cost ${won ? foeName : 'you'} most: ${causeWords(most.cause, !won)}, ${most.percent}%.` : null;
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
    own: heldFirst(c).map((chair) => ({ chair, title: chairTitle(chair), deeds: deedsOf(c, chair, tally).slice(0, 3), tip: `${won ? 'To win by more' : 'Next time'}, ${chairTip(c, chair, tally)}.` })),
    chairs: CHAIR_ORDER.map((chair) => {
      const q = chairOf(c.view, chair);
      const you = (c.roles & chair) !== 0;
      return { chair, title: chairTitle(chair), who: you ? 'You' : q && !q.bot ? q.name : 'Bot', you, ...(deedsOf(c, chair, tally)[0] ?? { figure: '', fact: '' }) };
    }),
  };
}
