/** What an aim of the own side waits for at this moment, so that a bar that stands still says why. Pure. */
import { AIM_COUNT_FROM_TICK, AIM_STEP_TICKS, BLOCKADE_PCT, DISARM_PCT, EXPEL_STATES, LANE_HOLD, TIME_LIMIT_TICKS, coalitionOf, type AimId } from '@/config/theatre';
import { isHost, otherSide } from '@/engine/theatre/state';
import { secondsOf, type Crisis } from './view';

export interface AimNow {
  /** Its time runs, or its number grows, as things stand. */
  met: boolean;
  /** For the bar: "2 of 3". */
  short: string;
  /** For the panel: "2 of 3 neighbours, 1 more is needed". */
  full: string;
  /** What it still takes, for a line behind its name: "2 more neighbours". */
  need: string;
}
/** What it takes once its time runs. */
const HOLD = 'hold on, its time runs';

export const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/** The match counted time for the chosen aim at its last look: that also tells of what is in the way and hides. */
const counts = ({ view }: Crisis): boolean => view.aimMovedAt > Math.max(view.aimSetAt, AIM_COUNT_FROM_TICK) && view.tick - view.aimMovedAt <= AIM_STEP_TICKS;

function stands(c: Crisis, aim: AimId): AimNow {
  const enemy = otherSide(c.side);
  switch (aim) {
    case 'coalition': {
      const n = c.view.states.filter((s) => isHost(s, c.side)).length;
      const need = coalitionOf(c.view.def.sides[c.side]);
      const left = need - n;
      return { met: left <= 0, short: `${n} of ${need}`, full: `${n} of ${need} neighbours let you use their bases${left > 0 ? `, ${left} more ${left === 1 ? 'is' : 'are'} needed` : ''}`, need: left > 0 ? `${left} more ${left === 1 ? 'neighbour' : 'neighbours'}` : HOLD };
    }
    case 'expel': {
      const hosts = c.view.states.flatMap((s) => (isHost(s, enemy) ? [s.name] : []));
      return hosts.length > EXPEL_STATES ? { met: false, short: `${hosts.length} host them`, full: `${hosts.join(', ')} still ${hosts.length === 1 ? 'hosts' : 'host'} them`, need: `win over ${hosts.length - EXPEL_STATES} of their hosts` } : { met: true, short: hosts.length ? `${hosts.length} left` : 'none left', full: hosts.length ? `Only ${hosts.join(' and ')} ${hosts.length === 1 ? 'hosts' : 'host'} them` : 'No neighbour hosts them', need: HOLD };
    }
    case 'strait': {
      const lane = c.view.lanes[0];
      const [own, foe] = [lane.forces[c.side], lane.forces[enemy]];
      const enough = own.ships >= LANE_HOLD.own;
      const met = c.view.tick < AIM_COUNT_FROM_TICK ? lane.closed[enemy] && enough && foe.ships < LANE_HOLD.enemy : counts(c);
      const parts = [...(foe.ships ? [`ships ${foe.ships}`] : []), ...(foe.fields ? [`${foe.fields} ${foe.fields === 1 ? 'minefield' : 'minefields'}`] : []), ...(foe.more ? ['some unseen'] : [])];
      const sums = `You ${own.weight}, they ${foe.weight}${foe.fields || foe.more ? `: ${parts.join(', ')}` : ''}`;
      const words = c.view.def.sides[c.side].aimWords?.strait;
      if (met) return { met, short: words ? 'in our hands' : 'shut', full: `${sums}. Time runs for you`, need: HOLD };
      const todo = !enough ? 'bring ships' : foe.ships >= LANE_HOLD.enemy ? 'drive their ships out' : lane.closed[enemy] ? 'find the ship of theirs that hides there' : foe.fields ? 'sweep their mines' : 'bring more ships';
      return { met, short: words?.not ?? (lane.closed[enemy] ? 'contested' : 'still open'), full: `${sums}. To hold it, ${todo}`, need: todo };
    }
    case 'foothold': {
      const met = c.own.some((e) => e.typeId === 'sea_post');
      return met ? { met, short: 'post held', full: 'Your post stands', need: HOLD } : { met, short: 'no post yet', full: 'You hold no post: land troops at one of theirs', need: 'land troops at one of their posts' };
    }
    case 'blockade':
      return counts(c) ? { met: true, short: 'cut off', full: `Their trade is under ${BLOCKADE_PCT}%`, need: HOLD } : { met: false, short: 'trade flows', full: 'Their trade still flows: hit oil terminals, close sea lanes', need: 'hit oil terminals, close sea lanes' };
    case 'disarm': {
      // The bar runs to the share that is needed; what was destroyed is a share of what they began with.
      const done = Math.floor(((c.view.aims.find((a) => a.id === 'disarm')?.progress ?? 0) * DISARM_PCT) / 100);
      return { met: true, short: `${done}% of ${DISARM_PCT}%`, full: `${done}% of the ${DISARM_PCT}% needed is destroyed`, need: `${done}% of ${DISARM_PCT}% destroyed` };
    }
  }
}

export function aimNow(c: Crisis, aim: AimId): AimNow {
  const now = stands(c, aim);
  // Whoever starts nearer to it would only have to stand still: the match counts later.
  if (aim === 'disarm' || c.view.tick >= AIM_COUNT_FROM_TICK) return now;
  const from = clock(secondsOf(TIME_LIMIT_TICKS - AIM_COUNT_FROM_TICK));
  return { met: false, need: now.need === HOLD ? `keep it so, time counts in ${clock(secondsOf(AIM_COUNT_FROM_TICK - c.view.tick))}` : now.need, short: now.met || aim === 'blockade' ? `from ${from}` : now.short, full: aim === 'blockade' ? `Time counts from ${from} on the clock` : `${now.full}. Time counts from ${from} on the clock` };
}

/** A line of the bar at the top: what is aimed at, and how it stands. */
export interface AimLine {
  what: string;
  state: string;
}
const percent = (share: number) => `${Math.round(share * 100)}%`;
/** "Our aim: coalition, 2 of 5" while it waits for something, "Our aim: coalition, 45%" while its time runs. */
export const ownAimLine = ({ short, share, counted, now }: { short: string; share: number; /** `now` says how far it is. */ counted: boolean; now: Pick<AimNow, 'met' | 'short'> }): AimLine => ({ what: `Our aim: ${short}, `, state: now.met && !counted ? percent(share) : now.short });
/** "Their aim: blockade, 64%". */
export const foeAimLine = ({ short, share }: { short: string; share: number }): AimLine => ({ what: `Their aim: ${short}, `, state: percent(share) });
