/**
 * How a World Crisis ended, for the results (docs/theatre-design.md, section 17): the reason in one sentence, what each side lost its
 * will by, and one best number for every chair. Pure; the numbers come from the news this machine has heard and from what stands.
 */
import { CHAIR_AIR, CHAIR_DEFENCE, CHAIR_FINANCE, CHAIR_GROUND, CHAIR_INTEL, CHAIR_NAVY, CHAIR_ORDER, CHAIR_PRESIDENT, CHAIR_SPECIAL, INCOME_TICKS, WILL_CAUSES, type NewsKind, type WillCause } from '@/config/theatre';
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
  sides: readonly { country: string; will: number; causes: readonly { text: string; points: number }[] }[];
  chairs: readonly { chair: number; title: string; who: string; you: boolean; figure: string; fact: string }[];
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

/** The one thing most likely to have changed the war: about what the own side lost most of its will by. */
export function crisisTip(c: Crisis): string {
  const lost = c.view.willLost[c.side];
  const most = WILL_CAUSES.reduce((a, b) => (lost[WILL_CAUSES.indexOf(b)] > lost[WILL_CAUSES.indexOf(a)] ? b : a));
  if (lost[WILL_CAUSES.indexOf(most)] < 10) return 'Tip: the gold line over your cards is always the best next step. One press does it.';
  return TIPS[most];
}
const TIPS: Readonly<Record<WillCause, string>> = {
  forces: 'Tip: ships and jets are what a people misses most. Send drones and missiles first, and pull back what is hurt.',
  bases: 'Tip: your bases took the hits. Ready the batteries where a strike is on its way, and repair at once.',
  aim: 'Tip: their war aim counts while nobody stops it. Its number stands under their will: act before it is half full.',
  politics: 'Tip: the neighbours went over to them. Envoys, aid and trade cost less than a lost base.',
  crews: 'Tip: every crew left behind costs will. Special Forces bring them home while the search is on.',
  weariness: 'Tip: a long war tires everybody. A war aim that is reached early ends it sooner.',
};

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
  return {
    won,
    reason,
    sides: [c.side, 1 - c.side].map((i) => ({
      country: c.view.def.sides[i].countryId,
      will: c.view.will[i],
      causes: WILL_CAUSES.map((cause, k) => ({ text: CAUSE_WORDS[cause], points: lost[i][k] ?? 0 }))
        .filter((q) => q.points > 0)
        .sort((a, b) => b.points - a.points),
    })),
    chairs: CHAIR_ORDER.map((chair) => {
      const q = chairOf(c.view, chair);
      const you = (c.roles & chair) !== 0;
      return { chair, title: chairTitle(chair), who: you ? 'You' : q && !q.bot ? q.name : 'Bot', you, ...best(c, chair, tally) };
    }),
  };
}
