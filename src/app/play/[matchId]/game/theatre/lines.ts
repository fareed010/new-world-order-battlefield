/**
 * What the news of a World Crisis sound like: a line of a chair in the side's talk ("Navy (bot): Two boats lost off Jask."), or a
 * line of the war itself. Bots speak without the network: every client makes the same lines from the same news. Pure.
 */
import { CHAIR_TITLES, type NewsKind } from '@/config/theatre';
import type { TheatreNews } from '@/engine/theatre/news';
import { AIM_WORDS, ASK_WORDS, OP_WORDS } from './words';
import { chairOf, placeName, type Crisis } from './view';

/** News a chair speaks of in its own words. `at` is where, in words; `n` how many. */
const SPOKEN: Partial<Record<NewsKind, (at: string, n: number, name: string) => string>> = {
  launched: (at, n) => `${n > 1 ? `${n} launched` : 'Launched'} at ${at}.`,
  impact: (at) => `Hit at ${at}.`,
  intercepted: (at, n) => `Intercepted ${n} near ${at}.`,
  leaked: (at, n) => `${n} got through at ${at}.`,
  base_down: (at) => `${at} is out of action.`,
  base_up: (at) => `${at} works again.`,
  carrier_hit: () => 'The carrier is hit.',
  ship_lost: (at) => `We lost a ship off ${at}.`,
  aircraft_lost: (at, n) => `${n > 1 ? `${n} aircraft` : 'An aircraft'} lost near ${at}.`,
  crew_down: (at) => `A crew is down near ${at}. Bring them home.`,
  crew_home: () => 'The crew is home.',
  out_of_stock: () => 'Our stores are empty.',
  mines_laid: (at) => `Mines are down at ${at}.`,
  mine_hit: (at) => `A mine hit a ship near ${at}.`,
  standing_down: (_, __, name) => `${name} is angry with us.`,
  grant_given: (_, __, name) => `${name} opens its doors to us.`,
  grant_ending: (_, __, name) => `${name} wants us out within a minute.`,
  grant_lost: (_, __, name) => `${name} closed its doors.`,
  pact: (_, __, name) => `We trade with ${name} now.`,
  aid: (_, __, name) => `Aid is on its way to ${name}.`,
  envoy_back: (_, n, name) => `Our envoy is back from ${name}: goodwill +${n}.`,
  enemy_hosted: (_, __, name) => `${name} opened its bases to the enemy.`,
  op_done: (at, _, name) => `${name || 'The operation'} at ${at} worked.`,
  op_failed: (at, _, name) => `${name || 'The operation'} at ${at} failed.`,
  spy_caught: (at) => `We caught their people at ${at}.`,
  decoy_hit: (at, n) => (n > 0 ? `They wasted ${n} on a false launcher near ${at}.` : `They saw through the false launcher near ${at}.`),
  request_done: (_, n) => (n > 0 ? `Done: $${n.toLocaleString('en-US')} sent.` : 'Done.'),
};

/** News of the war itself: nobody's line. */
const WAR: Partial<Record<NewsKind, (at: string, n: number, name: string) => string>> = {
  lane_closed: (_, __, name) => `${name} is closed to your ships.`,
  lane_open: (_, __, name) => `${name} is open again.`,
  aim_known: (_, __, name) => `The enemy's aim: ${name}.`,
  aim_done: (_, __, name) => `War aim reached: ${name}.`,
  peace_offer: () => 'The enemy offers to talk peace.',
  peace_no: () => 'The offer of peace was turned down.',
  low_will: () => 'Your people are losing the will to fight.',
  sky_full: () => 'Too much in the air already.',
  rebuilt: (_, __, name) => `${name} has built its bases again.`,
};

function nameIn(c: Crisis, id: string | undefined): string {
  if (!id) return '';
  const { states, lanes } = c.view.def;
  return states.find((s) => s.id === id)?.name ?? lanes.find((l) => l.id === id)?.name ?? (id in AIM_WORDS ? AIM_WORDS[id as keyof typeof AIM_WORDS].name : id in OP_WORDS ? OP_WORDS[id as keyof typeof OP_WORDS] : '');
}

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

export interface CrisisLine {
  /** The chair that speaks, or 0 for the war itself. */
  chair: number;
  text: string;
  at: { x: number; y: number } | null;
}

/** The line for one piece of news, or null when nothing is said about it. The own chair's news are no line: he did it himself. */
export function lineOf(c: Crisis, n: TheatreNews): CrisisLine | null {
  const at = n.x === undefined || n.y === undefined ? null : { x: n.x, y: n.y };
  const place = at ? placeName(c, at) : 'the front';
  const count = n.n ?? 1;
  if (n.chair === 0 || WAR[n.kind]) {
    const say = WAR[n.kind];
    return say ? { chair: 0, text: capital(say(place, count, nameIn(c, n.id))), at } : null;
  }
  const holder = chairOf(c.view, n.chair);
  if (n.kind === 'chair_taken' && n.id !== c.seatId && holder) return { chair: 0, text: `${holder.name} took the chair of ${chairWord(n.chair)}.`, at: null };
  if (n.kind === 'chair_bot') return { chair: 0, text: `A bot took over ${chairWord(n.chair)}.`, at: null };
  if (!holder || !holder.bot) return null;
  if (n.kind === 'request' && n.id && n.id in ASK_WORDS) return n.id === 'money' ? null : { chair: n.chair, text: `Understood: ${place}.`, at };
  const say = SPOKEN[n.kind];
  return say ? { chair: n.chair, text: capital(say(place, count, nameIn(c, n.id))), at } : null;
}

const chairWord = (chair: number) => CHAIR_TITLES[chair] ?? 'nobody';

/** At most one line a chair every 8 s and one in all every 2 s (section 5); what comes too soon is dropped, it would be old news. */
export class LinePace {
  private readonly last = new Map<number, number>();
  private any = -Infinity;
  allow(chair: number, tick: number, hz: number): boolean {
    if (tick - this.any < 2 * hz) return false;
    if (chair !== 0 && tick - (this.last.get(chair) ?? -Infinity) < 8 * hz) return false;
    this.any = tick;
    this.last.set(chair, tick);
    return true;
  }
}
