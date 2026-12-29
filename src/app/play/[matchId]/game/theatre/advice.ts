/** Orders of the bots' programs in the words of the lit next step, and what one chair can ask of another. Pure. */
import {
  AID_TIERS,
  CALL,
  CHAIR_AIR,
  CHAIR_DEFENCE,
  CHAIR_FINANCE,
  CHAIR_GROUND,
  CHAIR_INTEL,
  CHAIR_NAVY,
  CHAIR_PRESIDENT,
  CHAIR_SPECIAL,
  DEALS,
  FLIGHTS,
  LANE_HOLD,
  OPS,
  OPS_AT_ONCE,
  SERVICE_CHAIRS,
  type AimId,
  type AskId,
  type DealId,
  type StateAct,
  type FlightKind,
} from '@/config/theatre';
import type { Entity, LocalCommand } from '@/engine';
import type { TheatreOrder } from '@/engine/theatre/Theatre';
import type { DealView } from '@/engine/theatre/view';
import { withArticle } from '@/lib/article';
import { CHAIR_SHORT } from '@/lib/crisis';
import type { TilePos } from '@/shared/types';
import { isBare } from './cover';
import { harmTo, lineTiles } from './preview';
import { chairOf, countOf, distance, foeWords, groundAt, middleOf, money, nameOf, placeWords, purseOf, refusal, share, sourcesFor, tileOf, unitCount, withThe, type Crisis, type Foe, inSentence, unitWords } from './view';
import { percentOf } from './toll';
import { aimWords } from './words';

export interface Advice {
  text: string;
  card?: string;
}

const ASKED: Readonly<Partial<Record<StateAct, string>>> = { overflight: 'let you fly over', base: 'open its bases', supply: 'supply your forces' };
const FLIGHT_CARDS: Readonly<Partial<Record<FlightKind, string>>> = { drone: 'drones', cruise: 'cruise', ballistic: 'ballistic', strike_jet: 'jets', fighter: 'patrol', recon_drone: 'recon' };
const POLICIES = { all: 'Let every battery fire at everything', save: 'Spare the best interceptors', hold: 'Fire only at what comes at us' } as const;

const stateName = (c: Crisis, id: string | undefined): string => withThe(c.view.def.states.find((s) => s.id === id)?.name ?? 'a neighbour');
/** "Kharg terminal", "the open sea". */
const at = (c: Crisis, t: TilePos): string => {
  const w = placeWords(c, t);
  return w.name ?? (w.where === 'at sea' ? 'the open sea' : w.where === 'on our own ground' ? 'our own ground' : 'their ground');
};
const foeName = (c: Crisis, id: number | undefined, t: TilePos | undefined): string => {
  const foe = c.foes.find((e) => e.id === id);
  return foe ? foeWords(c, foe) : t ? at(c, t) : 'the enemy';
};

/** What a neighbour asks, as the step says it, and what a yes brings. */
const DEAL_WORDS: Readonly<Record<DealId, (state: string) => string>> = {
  upkeep: (s) => `Pay for the bases in ${s}`,
  distance: (s) => `Take money from ${s} to stay away`,
  mediate: (s) => `Let ${s} speak for peace`,
  loan: (s) => `Borrow from ${s}`,
  quarrel: (s) => `Make it up with ${s}`,
  supplies: (s) => `Order supplies in ${s}`,
};
export function dealTerms(d: DealView): string {
  const { now, later, yes, no, will } = DEALS[d.deal];
  const signed = (n: number) => `${n > 0 ? '+' : '-'}${money(Math.abs(n))}`;
  return [`${signed(now)} now`, later ? `${signed(later)} later` : '', yes ? `goodwill ${yes > 0 ? '+' : ''}${yes}` : '', no ? `${no} if you do not answer` : '', will ? `our will ${percentOf(will, '+')}` : ''].filter(Boolean).join(', ');
}
export const dealTitle = (c: Crisis, d: DealView): string => DEAL_WORDS[d.deal](stateName(c, d.stateId));

/** "the Navy", "Special Forces": who gets money, in a sentence. */
export const service = (chair: number): string => ({ [CHAIR_AIR]: 'the Air Forces', [CHAIR_NAVY]: 'the Navy', [CHAIR_GROUND]: 'the Ground Forces', [CHAIR_DEFENCE]: 'Defence', [CHAIR_SPECIAL]: 'the Special Forces', [CHAIR_INTEL]: 'Intelligence' })[chair] ?? CHAIR_SHORT[chair];

/** An order in one sentence, or null for one that is no step of its own. */
export function describe(c: Crisis, o: LocalCommand): Advice | null {
  switch (o.type) {
    case 'SET_AIM':
      return { text: `${c.view.aim ? 'Change' : 'Set'} the war aim: ${aimWords(c.view.def.sides[c.side], o.aim as AimId).name}`, card: 'aim' };
    case 'ASK_STATE': {
      const s = stateName(c, o.stateId);
      if (o.act === 'envoy') return { text: `Send an envoy to ${s}`, card: 'envoy' };
      if (o.act === 'warn') return { text: `Warn ${s}: it hosts them`, card: 'envoy' };
      return { text: `Ask ${s} to ${ASKED[o.act]}`, card: o.act === 'base' ? 'ask_base' : 'envoy' };
    }
    case 'ACCEPT_DEAL': {
      const d = c.view.deals.find((q) => q.id === o.dealId);
      return d ? { text: `${dealTitle(c, d)}: ${dealTerms(d)}`, card: c.chair === CHAIR_FINANCE ? 'budget' : 'envoy' } : null;
    }
    case 'SET_BUDGET': {
      const more = SERVICE_CHAIRS.filter((_, i) => o.shares[i] > c.view.shares[i]);
      return { text: more.length === 1 || more.length === 2 ? `Budget: more for ${more.map(service).join(' and ')}` : more.length ? 'Spread the budget over more services' : 'Budget: keep more in the treasury', card: 'budget' };
    }
    case 'TRADE_PACT':
      return { text: `Trade with ${stateName(c, o.stateId)}`, card: 'trade' };
    case 'SEND_AID':
      return { text: `Aid for ${stateName(c, o.stateId)}: it wavers`, card: 'aid' };
    case 'OFFER_PEACE':
      return { text: o.terms === 'demand' ? 'Demand that they give in' : 'Offer a truce', card: 'peace' };
    case 'USE_POWER':
      return { text: `Hypersonic strike on ${at(c, o.target)}`, card: 'hypersonic' };
    case 'SET_FIRE_POLICY':
      return { text: POLICIES[o.policy] };
    case 'SET_PRIORITY':
      return { text: o.chair ? `Build what the ${CHAIR_SHORT[o.chair]} ordered first` : 'Build for everybody alike' };
    case 'BUILD_STRUCTURE':
      return { text: `${c.sim.findPlayer(c.nationId)?.techTree.structures[o.structureTypeId]?.name ?? 'Building'} beside ${at(c, o.position)}`, card: o.structureTypeId };
    case 'BUILD_UNIT': {
      const base = c.own.find((e) => e.id === o.producerId);
      const wanted = c.sim.findPlayer(c.nationId)?.techTree.units[o.unitTypeId];
      return { text: `Order ${withArticle(wanted ? inSentence(wanted) : 'unit')}${base ? ` at ${withThe(nameOf(c, base))}` : ''}`, card: o.unitTypeId };
    }
    case 'LAY_MINES':
      return { text: `Lay mines in ${at(c, o.target)}`, card: 'mines' };
    case 'BUY':
      return { text: `Buy ${countOf(c, o.count, o.item)}`, card: 'buy' };
    case 'LOAD':
      return { text: `Take ${unitCount(o.unitIds.length)} aboard for a landing`, card: 'landing_group' };
    case 'UNLOAD':
      return { text: 'Land the troops here', card: 'landing_group' };
    case 'MOVE':
      return moving(c, o.unitIds, o.target);
    case 'LAUNCH': {
      const what = countOf(c, o.count, o.weapon);
      if (FLIGHTS[o.weapon].damage === 0) return { text: `${what} over ${at(c, o.target)}`, card: FLIGHT_CARDS[o.weapon] };
      const harm = harmTo(c, o.target);
      return { text: `Send ${what} to ${foeName(c, o.targetId, o.target)}${harm ? `. ${harm.name}: goodwill -${harm.standing}` : ''}`, card: c.chair === CHAIR_NAVY ? 'cruise_strike' : FLIGHT_CARDS[o.weapon] };
    }
    case 'RUN_OP': {
      const where = o.target ? at(c, o.target) : '';
      const foe = foeName(c, o.targetId, o.target);
      const mended = c.own.find((e) => e.id === o.targetId);
      const text = {
        sabotage: `Sabotage ${foe}`,
        spot: `Send a watch team to ${where}`,
        rescue: `Bring the crew near ${where} home`,
        satellite: `Satellite over ${where}`,
        trace: `Trace launchers near ${where}`,
        influence: `Influence in ${stateName(c, o.stateId)}`,
        decoy: `Put a false launcher near ${where}`,
        counter_spy: 'Guard our bases against spies',
        confirm: `Find ${foe} again, for our missiles`,
        guide: `Guide our strikes onto ${foe}`,
        alert: `Alert the batteries at ${where}: a strike is coming`,
        call: `Call ${stateName(c, o.stateId)}: goodwill +${CALL.gain}`,
        convoy: `Send a convoy through ${where}: +${money(c.view.def.lanes.find((l) => o.target && distance(l, o.target) <= l.radius)?.convoy ?? 0)}`,
        dig_in: `Dig in at ${where}: heal and repair faster`,
        muster: `Call up volunteers at ${where}`,
        resupply: `Bring interceptors to ${mended ? withThe(nameOf(c, mended)) : 'a battery'}`,
        listen: `Listen in on ${where}`,
        sonar: `Listen for submarines near ${where}`,
        engineers: `Engineers to ${mended ? withThe(nameOf(c, mended)) : 'our base'}`,
      }[o.op];
      return { text, card: o.op };
    }
    default:
      return null;
  }
}

const SHORE_TILES = 8;
/** Ships with less strength than this that are sent anywhere go home. */
const HOME_FOR_REPAIR = 0.6;
function moving(c: Crisis, ids: readonly number[], to: TilePos): Advice {
  const units = ids.flatMap((id) => c.own.find((e) => e.id === id) ?? []);
  const where = at(c, to);
  if (units.some((e) => e.typeId === 'hover_transport')) {
    // It stops off the beach: what lies behind it is where it goes.
    const shore = [...c.view.def.sites].sort((p, q) => distance(p, to) - distance(q, to))[0];
    const there = shore && distance(shore, to) <= SHORE_TILES ? withThe(shore.name) : where;
    return { text: c.sim.passengersOf(units[0].id).length ? `Sail the landing group to ${there}` : `Bring the transport to ${there}` };
  }
  if (units.length && units.every((e) => e.load && !e.naval)) return { text: `Move ${units.length === 1 ? `the ${unitWords(c, units[0])}` : `${units.length} launchers`} to ${where}` };
  if (units.some((e) => e.naval)) return { text: `Send ${units.length === 1 ? `the ${unitWords(c, units[0])}` : `${units.length} ships`} to ${where}${units.every((e) => share(e) < HOME_FOR_REPAIR) ? ' for repair' : ''}` };
  // Who stands on the ground of a neighbour that did not open its bases is only being called back.
  const g = units.length ? groundAt(c, tileOf(units[0])) : null;
  if (g?.kind === 'state' && c.view.states[g.index].grant[c.side] < 2) return { text: `Call ${unitCount(ids.length)} back from ${withThe(g.state.name)}` };
  return { text: `Send ${unitCount(ids.length)} to guard ${where}` };
}

// --- requests to other chairs --------------------------------------------------------------------

export interface Wish {
  chair: number;
  ask: AskId;
  target: TilePos;
  /** What follows "Ask the Navy to". */
  what: string;
}

/** Ships that can take up a fight; the carrier keeps away from it. */
const FIT = 0.4;
export const fitShips = (c: Crisis): Entity[] => c.own.filter((e) => e.kind === 'unit' && e.naval && e.typeId !== 'carrier' && c.sim.getUnitDef(e)?.duty === CHAIR_NAVY && share(e) >= FIT);
const troops = (c: Crisis): Entity[] => c.own.filter((e) => e.kind === 'unit' && !e.naval && e.layer === 'ground' && !e.load && e.transportId === null && c.sim.getUnitDef(e)?.duty === CHAIR_GROUND);
const loaded = (c: Crisis, kinds: readonly FlightKind[], to: TilePos, chair: number): number => kinds.reduce((n, k) => n + sourcesFor(c, k, to, chair).reduce((m, s) => m + s.ready, 0), 0);
const lacks = (c: Crisis, chair: number, cost: number): string | null => (purseOf(c, chair) >= cost ? null : `lacks ${money(cost - purseOf(c, chair))}`);

/** Why that chair could do nothing about such a request now, as what follows its name, or null: "has no ship left". */
export function cannot(c: Crisis, { chair, ask, target }: Pick<Wish, 'chair' | 'ask' | 'target'>): string | null {
  const g = groundAt(c, target);
  const state = g.kind === 'state' ? c.view.states[g.index] : null;
  switch (chair) {
    case CHAIR_NAVY: {
      if (fitShips(c).length) return ask === 'strike' && loaded(c, ['cruise'], target, chair) === 0 ? 'has nothing loaded that reaches it' : null;
      const poor = lacks(c, chair, c.sim.findPlayer(c.nationId)?.techTree.units.missile_boat?.cost ?? 0);
      return `has no ship left${poor ? ` and ${poor} for one` : ''}`;
    }
    case CHAIR_AIR:
      if (ask === 'cover') return loaded(c, ['fighter'], target, chair) < 2 ? 'has no two fighters ready' : null;
      return loaded(c, ['drone', 'cruise', 'ballistic', 'strike_jet'], target, chair) < 2 ? 'has nothing loaded that reaches it' : null;
    case CHAIR_GROUND:
      return troops(c).some((e) => distance(tileOf(e), target) <= MARCH_TILES && c.sim.sameGroundRegion(tileOf(e), target)) || ask === 'land' ? null : 'has no troops that could get there';
    case CHAIR_DEFENCE:
      return c.view.alert ? 'has its batteries on alert elsewhere' : lacks(c, chair, OPS.alert.cost);
    case CHAIR_SPECIAL:
      return c.view.ops.filter((o) => OPS[o.op].chair === chair).length >= OPS_AT_ONCE ? 'has all its teams out' : lacks(c, chair, OPS.sabotage.cost);
    case CHAIR_INTEL:
      if (ask === 'court') return state && c.view.ops.some((o) => o.op === 'influence' && o.stateId === state.id) ? 'has people at work there already' : lacks(c, chair, OPS.influence.cost);
      return loaded(c, ['recon_drone'], target, chair) > 0 || (c.view.satelliteAt <= c.view.tick && !lacks(c, chair, OPS.satellite.cost)) ? null : 'has no scout drone ready and no satellite';
    case CHAIR_PRESIDENT:
      return state && state.envoyAt >= 0 ? 'has an envoy on the way there already' : null;
    case CHAIR_FINANCE:
      return ask === 'court' ? (c.view.treasury >= AID_TIERS[0].cost ? null : `has only ${money(c.view.treasury)} left`) : c.view.treasury >= 100 ? null : 'has an empty treasury';
    default:
      return null;
  }
}

/** The lit step asks others for no more than this often: a chair is there to act, and an answer takes its time. */
const WISH_TICKS = 1_200;
const mySeat = (c: Crisis): number => c.sim.state.seats.findIndex((s) => s.id === c.seatId);

/** The request, if that chair is somebody else's and has none open: a request is answered within a minute, a second would only replace it. */
export function wishStep(c: Crisis, w: Wish | null): { text: string; order: LocalCommand & TheatreOrder } | null {
  if (!w || (c.roles & w.chair) !== 0 || cannot(c, w) !== null || c.view.requests.some((r) => r.chair === w.chair || (r.fromSeat === mySeat(c) && c.view.tick - r.tick < WISH_TICKS))) return null;
  const order = { type: 'ASK_CHAIR', chair: w.chair, ask: w.ask, target: { x: w.target.x, y: w.target.y } } as const;
  if (refusal(c, order) !== null) return null;
  const q = chairOf(c.view, w.chair);
  return { text: `Ask ${q && !q.bot ? q.name : `the ${CHAIR_SHORT[w.chair]} chair`} to ${w.what}`, order };
}

/** Takes turns among equals, one a minute: the same wish every time would be no advice. */
const turn = <T>(c: Crisis, list: readonly T[]): T | undefined => list[Math.floor(c.view.tick / 1_200) % Math.max(1, list.length)];
const foesOf = (c: Crisis, ...types: string[]) => c.foes.filter((e) => types.includes(e.typeId));
const known = (c: Crisis, id: number | null, wish: (t: TilePos, name: string) => Omit<Wish, 'target'>): Wish | null => {
  const foe = id === null ? undefined : c.foes.find((q) => q.id === id);
  return foe ? { ...wish(middleOf(foe), foeName(c, foe.id, undefined)), target: middleOf(foe) } : null;
};

/** The side that wants the strait shut has to win it back; the other one keeps it open. */
const shuts = (c: Crisis): boolean => c.view.aim?.id === 'strait' && !c.view.def.sides[c.side].aimWords?.strait;

/** What answers the enemy's aim directly, now that it is known. */
export function counters(c: Crisis): (Wish | null)[] {
  const foe = c.view.foeAim?.id;
  const lane = c.view.def.lanes[0];
  const port = turn(c, foesOf(c, 'naval_base', 'missile_boat', 'destroyer'));
  const post = c.own.find((e) => e.typeId === 'sea_post');
  const { forces, closed } = c.view.lanes[0];
  // The strait is won back before his clock runs there, not when most of it has run.
  const lost = closed[c.side] || forces[1 - c.side].ships >= Math.max(LANE_HOLD.enemy, forces[c.side].ships);
  if (!foe && lost) return [{ chair: CHAIR_NAVY, ask: 'hold', target: lane, what: `win back ${withThe(lane.name)}: it is not ours` }];
  switch (foe) {
    case 'strait':
    case 'blockade':
      return [
        { chair: CHAIR_NAVY, ask: 'hold', target: lane, what: c.view.def.sides[1 - c.side].aimWords?.strait ? `win back ${withThe(lane.name)}: they want it open` : `open ${withThe(lane.name)}: they want it shut` },
        known(c, port?.id ?? null, (_, name) => ({ chair: CHAIR_AIR, ask: 'strike', what: `strike ${name}: their ships hold the strait` })),
        { chair: CHAIR_GROUND, ask: 'hold', target: lane, what: 'hold the shore of the strait' },
      ];
    case 'coalition': {
      const host = turn(c, c.view.states.filter((s) => s.grant[1 - c.side] >= 2));
      const site = host && c.view.def.sites.find((s) => s.stateId === host.id && s.owner === null);
      return site ? [{ chair: CHAIR_INTEL, ask: 'court', target: site, what: `turn ${stateName(c, host.id)}: they build a coalition` }] : [];
    }
    case 'disarm': {
      const base = turn(c, c.own.filter((e) => e.typeId === 'carrier' || e.typeId === 'air_base' || e.typeId === 'missile_garrison' || e.typeId === 'fleet_anchorage'));
      return base ? [{ chair: CHAIR_DEFENCE, ask: 'cover', target: middleOf(base), what: `cover ${withThe(nameOf(c, base))}: they want us disarmed` }] : [];
    }
    case 'foothold':
      return post ? [{ chair: CHAIR_GROUND, ask: 'hold', target: tileOf(post), what: `hold ${withThe(nameOf(c, post))}: they want a foothold` }] : [];
    default:
      return [];
  }
}

/** What a chair can want of the others at any time, the most useful first. `prey`: what the Air Forces could strike with success, `sore`: where a team would get through. */
export function wishes(c: Crisis, prey: number | null, sore: number | null): (Wish | null)[] {
  const lane = c.view.def.lanes[0];
  const strike = known(c, prey, (_, name) => ({ chair: CHAIR_AIR, ask: 'strike', what: `strike ${name}` }));
  const nest = turn(c, foesOf(c, 'missile_garrison', 'air_base', 'naval_base'));
  const look = known(c, nest?.id ?? null, (_, name) => ({ chair: CHAIR_INTEL, ask: 'scout', what: `look at ${name}` }));
  const raid = known(c, sore, (_, name) => ({ chair: CHAIR_SPECIAL, ask: 'raid', what: `sabotage ${name}` }));
  const hold: Wish = { chair: CHAIR_NAVY, ask: 'hold', target: lane, what: `${shuts(c) || c.view.lanes[0].closed[c.side] ? 'win back' : 'hold'} ${withThe(lane.name)}` };
  const shore: Wish = { chair: CHAIR_GROUND, ask: 'hold', target: lane, what: 'hold the shore of the strait' };
  const homes = c.own.filter((e) => e.kind === 'structure' && ['air_base', 'command_centre', 'naval_base', 'fleet_anchorage', 'missile_garrison'].includes(e.typeId));
  const base = turn(c, homes);
  // What nothing guards comes before the others.
  const open = turn(c, homes.filter((e) => isBare(c, e)));
  const cover: Wish | null = open
    ? { chair: CHAIR_DEFENCE, ask: 'cover', target: middleOf(open), what: `cover ${withThe(nameOf(c, open))}: no battery guards it` }
    : base
      ? { chair: CHAIR_DEFENCE, ask: 'cover', target: middleOf(base), what: `cover ${withThe(nameOf(c, base))}` }
      : null;
  const patrol: Wish | null = base ? { chair: CHAIR_AIR, ask: 'cover', target: middleOf(base), what: `fly cover over ${withThe(nameOf(c, base))}` } : null;
  const friend = [...c.view.states].filter((s) => s.grant[c.side] < 2 && s.grant[1 - c.side] < 2).sort((a, b) => b.standing[c.side] - a.standing[c.side])[0];
  const site = friend && c.view.def.sites.find((s) => s.stateId === friend.id && s.owner === null);
  const court = (chair: number): Wish | null => (site ? { chair, ask: 'court', target: site, what: `win over ${stateName(c, friend.id)}` } : null);
  // What helps the own work first, then whatever helps the side.
  const first: Readonly<Record<number, readonly (Wish | null)[]>> = {
    [CHAIR_DEFENCE]: [strike, patrol, look],
    [CHAIR_FINANCE]: [court(CHAIR_PRESIDENT), court(CHAIR_INTEL)],
    [CHAIR_GROUND]: [strike, hold, look],
    [CHAIR_NAVY]: [strike, shore, look],
    [CHAIR_AIR]: [look, raid, cover],
    [CHAIR_SPECIAL]: [strike, look],
    [CHAIR_INTEL]: [strike, raid],
  };
  return [...(first[c.chair] ?? []), strike, hold, look, court(CHAIR_FINANCE), raid, shore, cover, court(CHAIR_PRESIDENT)];
}

/**
 * What a large army can do: idle troops that stand together march on the nearest enemy base on his own soil, or else to the own
 * base with the fewest troops beside it. Never over the ground of a neighbour who did not open his bases: that costs goodwill everywhere.
 */
export function march(c: Crisis, troops: readonly Entity[], attacksOnly = false): NextMarch | null {
  const idle = troops.filter((e) => e.order === 'idle' && !e.drive && !c.posted?.has(e.id));
  const mine = c.own.filter((e) => e.kind === 'structure' && e.complete);
  const crowd = (e: Entity) => troops.filter((t) => distance(tileOf(t), middleOf(e)) <= GROUP_TILES || (t.moveTarget && distance(t.moveTarget, middleOf(e)) <= GROUP_TILES)).length;
  const bare = mine.filter((e) => crowd(e) < POST_LEAST);
  let best: (NextMarch & { far: number }) | null = null;
  for (const lead of idle.slice(0, 40)) {
    const from = tileOf(lead);
    const group = idle.filter((e) => distance(tileOf(e), from) <= GROUP_TILES);
    if (group.length < GROUP) continue;
    const look = (e: Foe, attacks: boolean) => {
      const to = { x: middleOf(e).x, y: tileOf(e).y + e.tileH };
      // Any attack is worth more than any guard.
      const far = distance(from, to) + (attacks ? 0 : 1_000);
      if (far % 1_000 > MARCH_TILES || (best && far >= best.far) || !c.sim.sameGroundRegion(from, to) || !isFree(c, from, to)) return;
      if (attacks && guards(c, from, to) > group.slice(0, MARCH_MOST).reduce((n, q) => n + worthOf(c, q), 0)) return;
      const ids = group.slice(0, attacks ? MARCH_MOST : POST_LEAST).map((q) => q.id);
      best = { text: `${attacks ? `Attack ${withThe(nameOf(c, e))} with` : `Guard ${withThe(nameOf(c, e))} with`} ${unitCount(ids.length)}`, order: { type: 'MOVE', unitIds: ids, target: to, attackMove: true }, far };
    };
    for (const e of c.foes) if (e.kind === 'structure' && groundAt(c, tileOf(e)).kind === 'foe') look(e, true);
    if (!attacksOnly) for (const e of bare) look(e, false);
  }
  return best;
}
export interface NextMarch {
  text: string;
  order: LocalCommand;
}
/** What a unit or an armed post puts into a fight, by its price and its health. */
const worthOf = (c: Crisis, e: Foe): number => {
  const def = e.kind === 'unit' ? c.sim.getUnitDef(e as Entity) : c.sim.getStructureDef(e as Entity);
  return def?.weapon?.targets.includes('ground') ? (def.cost * e.hp) / Math.max(1, e.maxHp) : 0;
};
/** Everything known that would fire on troops on their way or at its end: a group that is worth less does not arrive. */
const guards = (c: Crisis, from: TilePos, to: TilePos): number => {
  const way = lineTiles(from, to).filter((_, i, all) => i % 4 === 0 || i === all.length - 1);
  return c.foes.reduce((n, e) => (way.some((t) => distance(t, middleOf(e)) <= GUARD_TILES) ? n + worthOf(c, e) : n), 0);
};
const GUARD_TILES = 8;
/** Whether the straight way keeps off the ground of neighbours who did not open their bases. */
const isFree = (c: Crisis, a: TilePos, b: TilePos): boolean =>
  lineTiles(a, b).every((t) => {
    const g = groundAt(c, t);
    return g.kind !== 'state' || c.view.states[g.index].grant[c.side] >= 2;
  });
const GROUP = 6;
const GROUP_TILES = 10;
const POST_LEAST = 4;
const MARCH_TILES = 90;
const MARCH_MOST = 24;
