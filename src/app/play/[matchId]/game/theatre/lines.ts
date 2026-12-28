/**
 * What the news of a World Crisis sound like: a line of a chair in the side's talk ("Navy (bot): We lost a ship at sea."), or a
 * line of the war itself. Bots speak without the network: every client makes the same lines from the same news. Pure.
 */
import { CALL, CHAIR_FINANCE, CHAIR_TITLES, FLIGHTS, INFLUENCE, MONEY_ASK_CREDITS, type AskId, type FlightKind, type NewsKind } from '@/config/theatre';
import type { TheatreNews } from '@/engine/theatre/news';
import { AIM_WORDS, ASK_WORDS, aimWords } from './words';
import { CHAIR_SHORT } from '@/lib/crisis';
import { chairOf, countOf, distance, foeWords, groundAt, middleOf, money, nearWords, placeWords, requestName, withThe, type Crisis, type Foe, type PlaceWords } from './view';

/** What a sentence may be made of. */
interface Told extends PlaceWords {
  /** "near Shiraz": where there is nothing with a name. */
  near: string;
  n: number;
  /** "6 drones", when the news is about something that flies. */
  what: string;
  /** The name of the neighbour, lane or aim it is about. */
  about: string;
  /** It is about the own side. For news both sides hear. */
  ours: boolean;
  id: string;
  /** The enemy's base, ship or launcher that is there: "their submarine off Chabahar". */
  thing: string | null;
  /** The neighbour on whose ground it is. */
  state: string | null;
  /** What an operation looked for: "their submarine off Chabahar", or the neighbour that was called. */
  sought: string | null;
  /** The chair that has it to say. */
  chair: number;
}
type Say = (t: Told) => string;
const capital = (s: string) => s && s[0].toUpperCase() + s.slice(1);

/** What became of an operation. Every OP_ID has its lines (__checks__/desk.ts). */
export const OP_LINES: Readonly<Record<string, readonly [worked: Say, failed: Say]>> = {
  sabotage: [({ name }) => (name ? `Our team shut down ${name}` : 'Our team shut down their base'), ({ where }) => `Our raid ${where} failed`],
  spot: [({ where }) => `Our watch team is in place ${where}`, ({ where }) => `Our watch team did not get through ${where}`],
  rescue: [() => 'We have the crew', ({ where }) => `We could not reach the crew ${where}`],
  satellite: [({ name, near }) => `We have fresh satellite pictures ${name ? `of ${name}` : `from ${near}`}`, () => 'The satellite saw nothing'],
  trace: [({ name, where }) => `We found launchers ${name ? `near ${name}` : where}`, () => 'We listened and found no launcher'],
  influence: [({ state }) => `${state ?? 'Next door'}: our friends speak for us, goodwill +${INFLUENCE.own}`, ({ state }) => `${state ?? 'Next door'}: our people were caught, goodwill -${INFLUENCE.caught}`],
  decoy: [({ where }) => `The false launcher stands ${where}`, ({ where }) => `The false launcher ${where} was not finished`],
  confirm: [({ thing }) => (thing ? `We found ${thing}: strike now` : 'We found what you look for: strike now'), ({ sought, near }) => (sought ? `${capital(sought)} is not there any more` : `We found nothing ${near}`)],
  guide: [({ name, thing }) => `Our team guides strikes onto ${name ?? thing ?? 'their base'}`, () => 'Our team could not guide the strike'],
  alert: [({ where }) => `Our batteries are on alert ${where}`, () => 'The alert came too late'],
  call: [({ sought }) => `${sought ? capital(sought) : 'The neighbour'} listened to us: goodwill +${CALL.gain}`, () => 'Nobody took our call'],
  convoy: [({ n }) => `Our convoy is through: +$${n}`, () => 'Our convoy turned back: the lane is closed'],
  dig_in: [({ where }) => `Our troops are dug in ${where}`, () => 'Our troops could not dig in'],
  muster: [({ where }) => `Volunteers reported for duty ${where}`, () => 'No volunteers came'],
  resupply: [({ name }) => `Fresh interceptors are there${name ? `: ${name}` : ''}`, () => 'The interceptors came too late'],
  listen: [({ name, near }) => `We listen in ${name ? `on ${name}` : near}`, () => 'We heard nothing'],
  sonar: [({ near }) => `Our ships listen for submarines ${near}`, () => 'Our ships heard nothing'],
  engineers: [({ name }) => `Our engineers are done${name ? ` at ${name}` : ''}`, () => 'Our engineers came too late'],
  counter_spy: [() => 'Our bases are guarded against spies', () => 'The guard against spies came too late'],
};
const op = (t: Told, failed: 0 | 1): string => `${OP_LINES[t.id]?.[failed](t) ?? (failed ? `The operation ${t.where} failed` : `The operation ${t.where} worked`)}.`;

/** News a chair speaks of in its own words. What was lost is not among them: one row tells it with its price (toll.ts). */
const SPOKEN: Partial<Record<NewsKind, Say>> = {
  launched: ({ what, name }) => (name ? `${what} away, target ${name}.` : `${what} away.`),
  impact: ({ what, name }) => (name ? `${what} hit ${name}.` : `${what} hit their target.`),
  intercepted: ({ what, where }) => `We shot down ${what} ${where}.`,
  crew_home: () => 'The crew is home.',
  out_of_stock: () => 'Our stores are empty.',
  mines_laid: ({ where }) => `Our mines are down ${where}.`,
  mine_hit: ({ where }) => `A mine hit one of our ships ${where}.`,
  standing_down: ({ about }) => `${about} is angry with us.`,
  grant_given: ({ about }) => `${about} opens its doors to us.`,
  grant_ending: ({ about }) => `${about} wants us out within a minute.`,
  grant_lost: ({ about, chair }) => (chair === CHAIR_FINANCE ? `${about} no longer trades with us.` : `${about} closed its doors to us.`),
  pact: ({ about }) => `We trade with ${about} now.`,
  aid: ({ about }) => `Our aid is on its way to ${about}.`,
  envoy_back: ({ about, n }) => `Our envoy is back from ${about}: goodwill +${n}.`,
  enemy_hosted: ({ about }) => `${about} opened its bases to the enemy.`,
  op_done: (t) => op(t, 0),
  op_failed: (t) => op(t, 1),
  spy_caught: ({ where }) => `Their spies were caught ${where}.`,
  decoy_hit: ({ n, where }) => (n > 0 ? `They wasted ${n} on our false launcher ${where}.` : `They saw through our false launcher ${where}.`),
  request_done: ({ n, id }) => (id === 'money' && n > 0 ? `Done: $${n.toLocaleString('en-US')} sent.` : 'Done.'),
};

/** News of the war itself: nobody's line. */
const WAR: Partial<Record<NewsKind, Say>> = {
  base_up: ({ name, where }) => (name ? `${name} works again.` : `Our base ${where} works again.`),
  leaked: ({ what, where }) => `${what} got through ${where}.`,
  crew_down: ({ where }) => `Our crew is down ${where}. Bring them home.`,
  lane_closed: ({ about }) => `${about} is closed to our ships.`,
  lane_open: ({ about }) => `${about} is open to our ships again.`,
  aim_known: ({ about, ours }) => (ours ? `They know our war aim now: ${about}.` : `The enemy's war aim: ${about}.`),
  aim_done: ({ about, ours }) => (ours ? `We reached our war aim: ${about}.` : `The enemy reached his war aim: ${about}.`),
  peace_offer: ({ ours, id }) => (id === 'truce' ? (ours ? 'We offered a truce.' : 'The enemy offers a truce.') : ours ? 'We asked the enemy to give in.' : 'The enemy asks us to give in.'),
  peace_no: ({ ours }) => (ours ? 'We turned down their offer of peace.' : 'The enemy turned down our offer of peace.'),
  low_will: ({ ours, about }) => (ours ? 'Our people are losing the will to fight.' : `The people of ${about} are losing the will to fight.`),
  sky_full: () => 'Too much is in the air already.',
  reserves: ({ n }) => `The homeland sends us ${n} more missiles, drones and jets.`,
  fleet: ({ n, where }) => `${n === 1 ? 'A fresh warship joins' : `${n} fresh warships join`} us ${where}.`,
  quarrel: ({ about, ours }) => (ours ? `${about} has fallen out with us: win it back or lose its bases.` : `${about} has fallen out with the enemy: win it over.`),
  rebuilt: ({ about }) => `${about} has built its bases again.`,
};

function nameIn(c: Crisis, id: string, whose: number): string {
  const { states, lanes, sides } = c.view.def;
  const named = states.find((s) => s.id === id)?.name ?? lanes.find((l) => l.id === id)?.name;
  if (named) return withThe(named);
  if (id in AIM_WORDS) return aimWords(sides[whose] ?? sides[c.side], id as keyof typeof AIM_WORDS).name;
  const side = sides.findIndex((s) => s.countryId === id);
  return side < 0 ? '' : withThe(c.sim.state.players[side]?.name ?? '');
}

const FOUND_TILES = 5;
/** What is known of the enemy at a place: a ship or launcher before a base. */
function foundAt(c: Crisis, at: { x: number; y: number }): Foe | null {
  const near = c.foes.filter((e) => distance(middleOf(e), at) <= FOUND_TILES);
  return near.sort((a, b) => Number(a.kind === 'structure') - Number(b.kind === 'structure') || distance(middleOf(a), at) - distance(middleOf(b), at))[0] ?? null;
}

/** News of what the enemy flies: all other news of a flight is of the own side's. */
const OF_THEIRS: ReadonlySet<string> = new Set(['siren', 'launch_seen', 'intercepted', 'leaked']);
/** The sentence for one piece of news, whoever says it, or null when there is none. */
export function sentenceOf(c: Crisis, n: TheatreNews, sought: string | null = null): string | null {
  const say = WAR[n.kind] ?? SPOKEN[n.kind];
  if (!say) return null;
  const id = n.id ?? '';
  const place: PlaceWords = n.x === undefined || n.y === undefined ? { where: 'at the front', name: null } : placeWords(c, { x: n.x, y: n.y });
  const count = n.n ?? 1;
  const ours = n.kind === 'low_will' ? c.view.def.sides[c.side].countryId === id : n.side === -1 && n.n === c.side;
  const thing = n.x === undefined || n.y === undefined ? null : foundAt(c, { x: n.x, y: n.y });
  const g = n.x === undefined || n.y === undefined ? null : groundAt(c, { x: n.x, y: n.y });
  return capital(say({ ...place, near: g ? nearWords(c, { x: n.x!, y: n.y! }) : place.where, state: g?.kind === 'state' ? capital(withThe(g.state.name)) : null, sought, thing: thing && foeWords(c, thing), n: count, what: id in FLIGHTS ? countOf(c, count, id as FlightKind, OF_THEIRS.has(n.kind) ? 1 - c.side : c.side) : `${count}`, about: nameIn(c, id, n.side === -1 ? (n.n ?? c.side) : c.side), ours, id, chair: n.chair }));
}

export interface CrisisLine {
  /** The chair that speaks, or 0 for the war itself. */
  chair: number;
  text: string;
  at: { x: number; y: number } | null;
  /** What was found there: a press takes aim at it. */
  foe?: number;
}

/** The line for one piece of news, or null when nothing is said about it. The own chair's news are no line: he did it himself. */
export function lineOf(c: Crisis, n: TheatreNews, sought: string | null = null): CrisisLine | null {
  const at = n.x === undefined || n.y === undefined ? null : { x: n.x, y: n.y };
  if (WAR[n.kind]) return { chair: 0, text: sentenceOf(c, n)!, at };
  if (n.chair === 0) return null;
  const holder = chairOf(c.view, n.chair);
  if (n.kind === 'chair_taken' && n.id !== c.seatId && holder) return { chair: 0, text: `${holder.name} took the chair of ${chairWord(n.chair)}.`, at: null };
  if (n.kind === 'chair_bot') return { chair: 0, text: `A bot took over ${chairWord(n.chair)}.`, at: null };
  if (!holder || !holder.bot) return null;
  if (n.kind === 'request' && n.id && n.id in ASK_WORDS) return n.id === 'money' ? { chair: n.chair, text: moneyWords(c), at: null } : { chair: n.chair, text: `Understood: ${ASK_WORDS[n.id as AskId].yes} ${requestName(c, n.id as AskId, at ?? c.look) ?? named(placeWords(c, at ?? c.look))}.`, at };
  const text = sentenceOf(c, n, sought);
  if (text === null) return null;
  const foe = n.kind === 'op_done' && n.id === 'confirm' && at ? foundAt(c, at)?.id : undefined;
  return { chair: n.chair, text, at, ...(foe === undefined ? {} : { foe }) };
}

/** What the bot of the treasury does about a request for money (thinkFinance): all of it at once, or a larger share until there is enough. */
function moneyWords(c: Crisis): string {
  const who = CHAIR_SHORT[c.view.requests.find((r) => r.ask === 'money')?.forChair ?? 0] ?? 'You';
  return c.view.treasury >= MONEY_ASK_CREDITS ? `Understood: ${money(MONEY_ASK_CREDITS)} for ${who}.` : `Only ${money(c.view.treasury)} in the treasury: a larger share for ${who} now, and ${money(MONEY_ASK_CREDITS)} once it is there.`;
}

const named = ({ name, where }: PlaceWords) => name ?? (where === 'at sea' ? 'the open sea' : where.replace(/^on /, ''));
const chairWord = (chair: number) => CHAIR_TITLES[chair] ?? 'nobody';

/** What decides something is said before the rest of the same moment. */
const FIRST: readonly NewsKind[] = ['aim_done', 'peace_offer', 'grant_ending', 'grant_lost', 'low_will', 'lane_closed'];
export const byWeight = (news: readonly TheatreNews[]): TheatreNews[] => {
  const weight = (n: TheatreNews) => (FIRST.includes(n.kind) ? FIRST.indexOf(n.kind) : FIRST.length);
  return [...news].sort((a, b) => weight(a) - weight(b));
};

/** What stays true for long is not said again and again. */
const RARELY_S: Partial<Record<NewsKind, number>> = { out_of_stock: 120 };

/** What a person asked for is answered at once, whoever spoke last. */
export const ANSWERS: readonly NewsKind[] = ['request', 'request_done'];

/** At most one line a chair every 8 s and one in all every 2 s (section 5); what comes too soon is dropped, it would be old news. Answers to a person are outside of it. */
export class LinePace {
  private readonly last = new Map<number, number>();
  private any = -Infinity;
  private readonly rare = new Map<NewsKind, number>();
  allow(chair: number, tick: number, hz: number, kind?: NewsKind): boolean {
    if (kind && ANSWERS.includes(kind)) {
      this.any = tick;
      this.last.set(chair, tick);
      return true;
    }
    if (tick - this.any < 2 * hz) return false;
    const pause = kind && (RARELY_S[kind] ?? 0) * hz;
    if (kind && pause && tick - (this.rare.get(kind) ?? -Infinity) < pause) return false;
    if (chair !== 0 && tick - (this.last.get(chair) ?? -Infinity) < 8 * hz) return false;
    this.any = tick;
    this.last.set(chair, tick);
    if (kind && pause) this.rare.set(kind, tick);
    return true;
  }
}
