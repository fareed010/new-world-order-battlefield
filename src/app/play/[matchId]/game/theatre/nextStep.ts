/**
 * The one best next step of a chair (docs/theatre-design.md, section 17): what a good bot would do now, in one sentence and one
 * press. It makes a newcomer useful in the first minute. Pure.
 */
import { CHAIR_AIR, CHAIR_DEFENCE, CHAIR_FINANCE, CHAIR_GROUND, CHAIR_INTEL, CHAIR_NAVY, CHAIR_PRESIDENT, CHAIR_SPECIAL, MONEY_ASK_CREDITS, AID_TIERS, ALERT, DEALS, ENVOY, FLIGHTS, GRANT_MIN, GRANT_SLACK, OPS, PACT, SERVICE_CHAIRS, SPOT, MINES, LANE_WEIGHTS, INCOME_TICKS, chairIndex, grantNeeds, priceOf as stockPrice, type FlightKind, type GrantLevel, type StockId } from '@/config/theatre';
import type { Entity, LocalCommand } from '@/engine';
import type { TheatreOrder } from '@/engine/theatre/Theatre';
import { SUBTILES_PER_TILE } from '@/config/units';
import { withArticle } from '@/lib/article';
import { TICK_RATE_HZ, type TilePos, type UnitTypeId } from '@/shared/types';
import { CHAIR_DECKS, FIRST_PANEL, buildersOf, cardOf, damaged, foeAt, priceOf, sweepAct, teamsOut, type Act, type PanelKind, type CrisisCard } from './decks';
import type { ChairContext } from '@/engine/ai/cabinet';
import { thinkGround } from '@/engine/ai/cabinet/ground';
import { launchersShort, thinkAir } from '@/engine/ai/cabinet/air';
import { thinkDefence } from '@/engine/ai/cabinet/defence';
import { courted } from '@/engine/ai/cabinet/court';
import { thinkFinance } from '@/engine/ai/cabinet/finance';
import { thinkIntel } from '@/engine/ai/cabinet/intel';
import { shipWanted, thinkNavy } from '@/engine/ai/cabinet/navy';
import { newPlan } from '@/engine/ai/cabinet/plan';
import { betterAim, thinkPresident } from '@/engine/ai/cabinet/president';
import { thinkSpecial } from '@/engine/ai/cabinet/special';
import { planStrike, type Strike, type StrikePart } from '@/engine/ai/cabinet/strike';
import { Mulberry32 } from '@/engine/prng';
import type { FlightView } from '@/engine/theatre/view';
import { harmTo, planAttack, raidOdds, raidWay, slowed } from './preview';
import { countOf, flightWords, defendersAt, distance, foeWords, isDown, lacksMoney, launchers, middleOf, money, nameOf, nearWords, placeName, purseOf, ready, refusal, secondsOf, share, tileOf, withThe, type Crisis, type Foe, inSentence } from './view';
import { ASK_WORDS, aimWords } from './words';
import { aimNow } from './aimNow';
import { WORTH, coverOf, isBare, spotBeside, worthCovering, type Cover } from './cover';
import { blowComing, comingBack, loadedIn, mending, savedIn } from './waits';
import { isFresh, raisedShares } from './funds';
import { meanwhile } from './meanwhile';
import { withBusy } from '../known';
import { counters, dealTerms, dealTitle, describe, fitShips, march, service, wishStep, wishes, type Wish } from './advice';

export interface NextStep {
  text: string;
  act: Act;
  /** The card it belongs to is lit as well. */
  card?: string;
  /** Nothing to order now: this is what the chair waits for, and no button. */
  wait?: boolean;
  /** A free act stands in for a wait: the card that is saved for. */
  saves?: string;
}

const step = (text: string, cmd: LocalCommand, card?: string, said?: string): NextStep => ({ text, act: { do: 'command', cmds: [cmd], said }, card });
/** The step, if the match would take its order now. */
const offer = (c: Crisis, text: string, order: LocalCommand & TheatreOrder, card: string): NextStep | null => (refusal(c, order) === null ? step(text, order, card) : null);
const open = (text: string, panel: PanelKind, card?: string): NextStep => ({ text, act: { do: 'panel', panel }, card });
const wait = (text: string, panel: PanelKind, card?: string): NextStep => ({ ...open(text, panel, card), wait: true });

/** A strike the step has offered already. */
export interface Aimed {
  weapon: string;
  targetId: number;
}

/** What is worth hitting first: what launches, then what sees and guards, then the rest. */

/** The enemy's known bases, ships and launchers, the best target first: by the aim, by what guards them, and how near they are. */
export function targetsOf(c: Crisis): { e: Foe; guards: number; score: number }[] {
  const aim = c.view.aim?.id;
  const homes = c.own.filter((e) => e.kind === 'structure');
  return c.foes
    .map((e) => {
      const at = middleOf(e);
      const guards = defendersAt(c, at);
      const near = homes.reduce((d, h) => Math.min(d, distance(middleOf(h), at)), 200);
      const wanted = (aim === 'blockade' && e.typeId === 'oil_terminal') || (aim === 'disarm' && ['missile_garrison', 'air_base', 'fleet_anchorage'].includes(e.typeId)) || (aim === 'strait' && e.typeId === 'naval_base') ? 40 : 0;
      return { e, guards, score: (WORTH[e.typeId] ?? 10) + wanted - guards * 15 - near / 8 };
    })
    .sort((a, b) => b.score - a.score || a.e.id - b.e.id);
}

/** A purse too small to do anything asks the treasury, if that is allowed now. */
function askMoney(c: Crisis, cost: number): NextStep | null {
  if (purseOf(c, c.chair) >= cost || (c.roles & CHAIR_FINANCE) !== 0) return null;
  if (c.view.requests.some((r) => r.ask === 'money' && r.forChair === c.chair)) return null;
  if (c.sim.askRefusal(c.seatId, { chair: CHAIR_FINANCE, ask: 'money' }) !== null) return null;
  return step(`Ask the treasury for ${money(MONEY_ASK_CREDITS)}`, { type: 'ASK_CHAIR', chair: CHAIR_FINANCE, ask: 'money', target: { ...c.look } });
}

const request = (c: Crisis) => c.view.requests.find((r) => r.chair === c.chair);
const press = (c: Crisis, text: string, id: string): NextStep | null => {
  const card = cardOf(c.chair, id);
  return card && !card.off(c) ? { text, act: card.press(c), card: id } : null;
};

/** So much of a target should be hit before it is worth a salvo; without such a target less will do. */
const WORTH_PCT = 45;
const LAST_PCT = 25;
/** The least that goes out as a wave of its own. */
const WAVE: Readonly<Record<StockId, number>> = { drone: 4, cruise: 2, ballistic: 2, strike_jet: 2, fighter: 2, recon_drone: 1 };
/** How many of a part should arrive. */
const arriving = (p: StrikePart): number => slowed(p.kind, p.through) / 100;
/** A wave goes when at least one in so many of it should arrive. */
const ONE_IN = 3;
const arrives = (p: StrikePart): boolean => arriving(p) * ONE_IN >= p.count;
/** Other targets are looked for so many times when the air defence of the best is too strong. */
const TRIES = 5;
/** ": about 4 get through", where more than a few are likely to be stopped. */
const forecast = (p: StrikePart): string => {
  const n = Math.max(1, Math.round(arriving(p)));
  return n * 10 >= p.count * 9 ? '' : `: about ${n} get${n === 1 ? 's' : ''} through`;
};
/** For this long after the first weapon others are offered to arrive with it. */
const JOIN_TICKS = 160;
/** The share of what is loaded that one press may send. */
const SHARE_PCT = 75;
const CARDS: Readonly<Partial<Record<FlightKind, string>>> = { drone: 'drones', cruise: 'cruise', ballistic: 'ballistic', strike_jet: 'jets' };

/** What the bot of this chair would think with. Its dice fall the same way for a minute, so the advice holds still. */
const botContext = ({ sim, view, nationId, seatId, posted }: Crisis): ChairContext => ({
  // Troops at a post of theirs are not free.
  sim: withBusy(sim, new Set(posted?.keys())),
  view,
  nationId,
  seatId,
  rng: new Mulberry32(1 + Math.floor(view.tick / 1_200)),
  plan: { ...newPlan(), aim: view.aim?.id ?? null },
  sharePct: SHARE_PCT,
  issue: () => {},
});

/** What the bot of a chair would order now, in its order. */
export function botOrders(c: Crisis, think: (ctx: ChairContext) => void): LocalCommand[] {
  const orders: LocalCommand[] = [];
  think({
    ...botContext(c),
    issue(o) {
      // A bot sends one by one; a person sends all who go the same way with one press.
      const same = o.type === 'MOVE' ? orders.find((q) => q.type === 'MOVE' && q.target.x === o.target.x && q.target.y === o.target.y && !!q.attackMove === !!o.attackMove) : undefined;
      if (same?.type === 'MOVE' && o.type === 'MOVE') same.unitIds = [...same.unitIds, ...o.unitIds];
      else orders.push(o as LocalCommand);
    },
  });
  return orders;
}

const isFree = (o: LocalCommand): boolean => o.type === 'RUN_OP' && OPS[o.op].everyTicks !== undefined;
/** What costs nothing and can be ordered again and again: it comes when nothing better is to be done. */
function freeStep(c: Crisis, think: (ctx: ChairContext) => void): NextStep | null {
  const o = botOrders(c, think).find((q) => isFree(q) && refusal(c, q as TheatreOrder) === null);
  const said = o && describe(c, o);
  return said ? step(said.text, o, cardOf(c.chair, said.card ?? null)?.id) : null;
}

/** The first of the bot's orders that is a step of its own and that the match would take. */
function fromBot(c: Crisis, think: (ctx: ChairContext) => void, not: readonly LocalCommand['type'][] = []): NextStep | null {
  for (const o of botOrders(c, think)) {
    if (isFree(o)) continue;
    // Strikes are weighed for a person by attack(): no wave of one or two; a rescue by special(): a bot dares more.
    const said = not.includes(o.type) || (o.type === 'RUN_OP' && o.op === 'rescue') || (o.type === 'LAUNCH' && FLIGHTS[o.weapon].damage > 0) ? null : describe(c, o);
    if (said && refusal(c, o as TheatreOrder) === null) return step(said.text, o, cardOf(c.chair, said.card ?? null)?.id);
  }
  return null;
}

/** The first request another chair can take now. */
function askOthers(c: Crisis, list: readonly (Wish | null)[]): NextStep | null {
  for (const w of list) {
    const s = wishStep(c, w);
    if (s) return step(s.text, s.order, undefined, 'They have your request');
  }
  return null;
}
/** So many targets take turns in what is asked of the Air Forces. */
const PREY = 6;
/** When the own work is done: what the others could do for the side. */
function teamwork(c: Crisis): NextStep | null {
  const planes = c.own.filter((e) => e.load && e.complete && !isDown(e) && (!e.naval || e.typeId === 'carrier'));
  const raid = botOrders(c, thinkSpecial).find((o) => o.type === 'RUN_OP' && o.op === 'sabotage');
  // Another target every minute: nobody can know from here how often the first was struck already.
  const skip = new Set<number>();
  let prey: number | null = null;
  for (let i = Math.floor(c.view.tick / 1_200) % PREY; i >= 0; i--) {
    const next = planStrike(botContext(c), planes, SHARE_PCT, WORTH_PCT, { skip });
    if (!next) break;
    prey = next.target.id;
    skip.add(prey);
  }
  return askOthers(c, wishes(c, prey, raid?.type === 'RUN_OP' ? (raid.targetId ?? null) : null));
}

/**
 * The attack a chair can send now, chosen as its bot chooses (planStrike): what gets through the known air defence, for the war
 * aim. While a salvo is on its way another kind is offered to arrive with it.
 */
function attack(c: Crisis, near: TilePos | null, hold: Aimed | null): NextStep | null {
  const { view } = c;
  const ctx = botContext(c);
  const fleet = c.chair === CHAIR_NAVY;
  const sources = c.own.filter((e) => e.load && e.complete && !isDown(e) && (fleet ? e.naval && e.typeId !== 'carrier' : !e.naval || e.typeId === 'carrier'));
  /** Null when the match would not take it: the side has all in the air that it may. */
  const send = (strike: Strike, part: StrikePart, first?: FlightView): NextStep | null => {
    const { id, x, y } = strike.target;
    const foe = c.foes.find((e) => e.id === id);
    const what = countOf(c, part.count, part.kind);
    const harm = harmTo(c, { x, y });
    const order: LocalCommand & TheatreOrder = { type: 'LAUNCH', sourceIds: part.sourceIds, weapon: part.kind, count: part.count, target: { x, y }, targetId: id, ...(first ? { withId: first.id } : {}) };
    if (refusal(c, order) !== null) return null;
    return step(
      first ? `Add ${what}: arrive with the ${flightWords(c, first.kind)}` : `Send ${what} to ${foe ? foeWords(c, foe) : placeName(c, { x, y })}${forecast(part)}${harm ? `. ${harm.name}: goodwill -${harm.standing}` : ''}`,
      order,
      fleet ? 'cruise_strike' : CARDS[part.kind],
      `${what} on the way`,
    );
  };
  const going = view.flights.filter((f) => f.own && f.targetId !== null && (f.phase === 'ready' || f.phase === 'out'));
  for (const f of going) {
    if (view.tick - f.legStart > JOIN_TICKS) continue;
    const kinds = going.filter((g) => g.targetId === f.targetId).map((g) => g.kind as StockId);
    const more = planStrike(ctx, sources, SHARE_PCT, 1, { id: f.targetId!, not: kinds });
    if (more) return send(more, more.parts[0], f);
  }
  const skip = new Set(going.map((f) => f.targetId!));
  const again = hold && !near && !skip.has(hold.targetId) ? planStrike(ctx, sources, SHARE_PCT, 1, { id: hold.targetId }) : null;
  const same = again?.parts.find((p) => p.kind === hold!.weapon && p.count >= WAVE[p.kind] && arrives(p));
  if (again && same) return send(again, same);
  // A few that are shot down one by one empty the store for nothing: a small wave waits for more, and one that would not arrive for a larger one.
  const wave = (s: Strike | null, least: boolean) => s?.parts.find((p) => arrives(p) && (!least || p.count >= WAVE[p.kind]));
  let weak: Strike | null = null;
  const wished = near && planStrike(ctx, sources, SHARE_PCT, 1, { at: near });
  if (wished) {
    const part = wave(wished, true) ?? wave(wished, false);
    if (part) return send(wished, part);
    weak = wished;
  }
  for (const least of [WORTH_PCT, LAST_PCT])
    for (let i = 0; i < TRIES; i++) {
      const strike = planStrike(ctx, sources, SHARE_PCT, least, { skip });
      if (!strike) break;
      const part = wave(strike, true);
      if (part) return send(strike, part);
      weak ??= strike;
      skip.add(strike.target.id);
    }
  const small = weak?.parts[0];
  if (!weak || !small) return null;
  const more = Math.max(1, WAVE[small.kind] - small.count);
  const seconds = loadedIn(c, small.kind, sources, more);
  // What is not in the store is not loaded either.
  if (seconds === null) return null;
  if (small.count < WAVE[small.kind]) return wait(`Next wave: ${small.count} of ${WAVE[small.kind]} ${flightWords(c, small.kind)} loaded, the rest in ${seconds} s`, 'targets');
  const foe = c.foes.find((e) => e.id === weak.target.id);
  return wait(`${foe ? capital(foeWords(c, foe)) : 'Their air defence'} would stop most of ${countOf(c, small.count, small.kind)}: ${more} more in ${seconds} s`, 'targets');
}

/** One that is being built will guard as well. */
const guardsOf = (v: Cover): number => v.guns + Number(v.building);

/** Ground for a battery beside the own base that matters most and is guarded least. */
export function batterySpot(c: Crisis, typeId: string): { at: TilePos; base: Entity } | null {
  const def = c.sim.findPlayer(c.nationId)?.techTree.structures[typeId];
  if (!def) return null;
  const bases = c.own
    .filter((e) => e.kind === 'structure' && WORTH[e.typeId] !== undefined && !c.sim.getStructureDef(e)?.airDefence)
    .map((e) => ({ e, score: WORTH[e.typeId] - 40 * guardsOf(coverOf(c, e)) }))
    .sort((a, b) => b.score - a.score || a.e.id - b.e.id);
  for (const { e } of bases.slice(0, 5)) {
    const at = spotBeside(c, typeId, e);
    if (at) return { at, base: e };
  }
  return null;
}

/** A host that is about to close its bases comes before anything else: what it asks for, an envoy, aid, or somebody who can still win it back. */
function keepHosts(c: Crisis): NextStep | null {
  const { view } = c;
  const leaving = view.states.filter((s) => s.endsAt[c.side] >= 0 && s.grant[c.side] >= 2).sort((a, b) => a.endsAt[c.side] - b.endsAt[c.side]);
  for (const s of leaving) {
    const why = `${s.name}: it is about to close its bases`;
    const missing = grantNeeds(view.def.states.find((q) => q.id === s.id)!, s.grant[c.side]) - GRANT_SLACK - s.standing[c.side];
    const tier = AID_TIERS.findIndex((t) => t.standing >= missing);
    const deal = view.deals.find((d) => d.stateId === s.id && DEALS[d.deal].yes > 0);
    const site = view.def.sites.find((q) => q.stateId === s.id && q.owner === null);
    const court = (chair: number): Wish | null => (site ? { chair, ask: 'court', target: site, what: `keep ${why}` } : null);
    const go =
      (deal && offer(c, `Pay ${why}`, { type: 'ACCEPT_DEAL', dealId: deal.id }, 'envoy')) ??
      (view.tick + ENVOY.ticks < s.endsAt[c.side] && s.envoyAt < 0 ? offer(c, `Envoy to ${why}`, { type: 'ASK_STATE', stateId: s.id, act: 'envoy' }, 'envoy') : null) ??
      offer(c, `Aid for ${why}`, { type: 'SEND_AID', stateId: s.id, tier: tier < 0 ? AID_TIERS.length - 1 : tier }, 'aid') ??
      askOthers(c, [court(CHAIR_FINANCE), court(CHAIR_INTEL)]);
    if (go) return go;
  }
  return null;
}

function president(c: Crisis): NextStep | null {
  const { view } = c;
  const aim = betterAim(botContext(c));
  if (aim) return step(describe(c, { type: 'SET_AIM', aim })!.text, { type: 'SET_AIM', aim }, 'aim');
  // One press must never give a war away: to give in takes the panel.
  if (view.offer?.terms === 'demand') return offer(c, 'Refuse to give in: we go on', { type: 'ANSWER_PEACE', accept: false }, 'peace');
  if (view.offer) return open('Answer their offer of a truce', 'peace', 'peace');
  // The first to answer has it.
  const quarrel = view.deals.find((d) => d.deal === 'quarrel');
  const settle = quarrel && offer(c, `${dealTitle(c, quarrel)} before they do: ${dealTerms(quarrel)}`, { type: 'ACCEPT_DEAL', dealId: quarrel.id }, 'envoy');
  if (settle) return settle;
  return keepHosts(c) ?? askOthers(c, counters(c)) ?? fromBot(c, thinkPresident) ?? freeStep(c, thinkPresident) ?? teamwork(c);
}

/** With this much in the treasury half of it goes to whoever has the least. */
const GRANT_FROM = 300;

/** Little in the treasury: it goes to whoever can buy something at once with it, first to what hits the enemy. */
function completes(c: Crisis): NextStep | null {
  const units = c.sim.findPlayer(c.nationId)?.techTree.units;
  const side = c.view.def.sides[c.side];
  const salvo = side.arms[0];
  const buys: readonly (readonly [number, number, string])[] = [
    [CHAIR_AIR, WAVE[salvo] * stockPrice(side, salvo), countOf(c, WAVE[salvo], salvo)],
    [CHAIR_NAVY, units?.missile_boat?.cost ?? 0, unitIn(c, 'missile_boat')],
    [CHAIR_SPECIAL, OPS.sabotage.cost + OPS.rescue.cost, 'a raid'],
    [CHAIR_INTEL, OPS.trace.cost, 'a search for launchers'],
  ];
  for (const [chair, price, what] of buys) {
    const amount = Math.ceil((price - purseOf(c, chair)) / GRANT_MIN) * GRANT_MIN;
    // A larger share costs the treasury nothing.
    const gift = amount > 0 ? give(c, chair, amount, `enough for ${what}`) : null;
    if (gift) return gift;
  }
  return null;
}

/** A gift, or for a service that had one a moment ago a larger share for good; null when it has both. */
function give(c: Crisis, chair: number, amount: number, why: string): NextStep | null {
  const shares = isFresh(c, chair) ? raisedShares(c, chair) : null;
  if (!shares) return isFresh(c, chair) || amount < GRANT_MIN || amount > c.view.treasury ? null : step(`Give ${service(chair)} ${money(amount)}: ${why}`, { type: 'GRANT_FUNDS', chair, amount }, 'grant');
  const i = SERVICE_CHAIRS.indexOf(chair);
  return step(`${capital(service(chair))} ran dry again: ${c.view.shares[i]}% to ${shares[i]}% of the income for good`, { type: 'SET_BUDGET', shares }, 'budget');
}

/** A base worth striking that nothing guards, and a Defence Minister who cannot pay for a battery there. */
function coverGift(c: Crisis): NextStep | null {
  const price = c.sim.findPlayer(c.nationId)?.techTree.structures.sam_medium?.cost ?? 0;
  const lacks = Math.ceil((price - purseOf(c, CHAIR_DEFENCE)) / GRANT_MIN) * GRANT_MIN;
  if (lacks <= 0 || lacks > c.view.treasury) return null;
  const bare = worthCovering(c);
  return bare ? give(c, CHAIR_DEFENCE, lacks, `${nameOf(c, bare)} has no cover`) : null;
}

function finance(c: Crisis): NextStep | null {
  const { view } = c;
  const asked = view.requests.find((r) => r.chair === CHAIR_FINANCE && r.ask === 'money' && r.forChair !== 0);
  if (asked && view.treasury >= 100) {
    const amount = Math.min(MONEY_ASK_CREDITS, view.treasury);
    const gift = give(c, asked.forChair, amount, 'they asked');
    if (gift) return gift;
  }
  const keep = keepHosts(c);
  if (keep) return keep;
  // Launchers without missiles are the most expensive thing a side can own.
  const side = view.def.sides[c.side];
  const bare = side.arms.slice(0, 3).filter((id) => view.stock[id] === 0 && launchers(c, id).length > 0);
  if (bare.length >= 2 && view.treasury >= GRANT_FROM && purseOf(c, CHAIR_AIR) < 6 * stockPrice(side, bare[0])) {
    const amount = Math.min(5_000, Math.floor(view.treasury / 100) * 100);
    const gift = give(c, CHAIR_AIR, amount, 'their stores are empty');
    if (gift) return gift;
  }
  const boat = c.sim.findPlayer(c.nationId)?.techTree.units.missile_boat?.cost ?? 0;
  const lacks = Math.ceil((boat - purseOf(c, CHAIR_NAVY)) / 100) * 100;
  if (lacks > 0 && view.treasury >= lacks && !fitShips(c).length) {
    const gift = give(c, CHAIR_NAVY, lacks, 'it has no ship left');
    if (gift) return gift;
  }
  const cover = coverGift(c);
  if (cover) return cover;
  if (view.states.filter((s) => s.pact[c.side]).length < PACT.most)
    for (const s of [...view.states].sort((a, b) => b.standing[c.side] - a.standing[c.side])) {
      const trade = s.pact[c.side] ? null : offer(c, `Trade with ${s.name}`, { type: 'TRADE_PACT', stateId: s.id, on: true }, 'trade');
      if (trade) return trade;
    }
  // Aid where it opens the next door at once.
  for (const [i, s] of view.states.entries()) {
    const level = s.grant[c.side];
    const missing = level < 3 && s.grant[1 - c.side] < 2 ? grantNeeds(view.def.states[i], (level + 1) as GrantLevel) - s.standing[c.side] : 0;
    const tier = AID_TIERS.findIndex((t) => t.standing >= missing);
    const aid = missing > 0 && tier >= 0 ? offer(c, `Aid for ${s.name}, ${money(AID_TIERS[tier].cost)}: it wavers`, { type: 'SEND_AID', stateId: s.id, tier }, 'aid') : null;
    if (aid) return aid;
  }
  // Whoever has set the shares himself is not asked to take them back.
  const deal = fromBot(c, thinkFinance, c.funds?.raised.size ? ['GRANT_FUNDS', 'SET_BUDGET'] : ['GRANT_FUNDS']) ?? freeStep(c, thinkFinance);
  if (deal) return deal;
  if (view.treasury < GRANT_FROM) return completes(c) ?? teamwork(c);
  const amount = Math.min(5_000, Math.floor(view.treasury / 200) * 100);
  // Whoever had something a moment ago comes last.
  const poorest = [...SERVICE_CHAIRS].sort((a, b) => Number(isFresh(c, a)) - Number(isFresh(c, b)) || purseOf(c, a) - purseOf(c, b));
  for (const chair of poorest) {
    const gift = give(c, chair, amount, 'they have the least');
    if (gift) return gift;
  }
  // Everybody has something: the rest wins friends.
  const next = courted(botContext(c), CHAIR_FINANCE);
  const tier = next ? AID_TIERS.findLastIndex((t) => t.cost <= view.treasury) : -1;
  const aid = next && tier >= 0 ? offer(c, `Aid for ${view.states.find((s) => s.id === next.id)!.name}, ${money(AID_TIERS[tier].cost)}: goodwill +${AID_TIERS[tier].standing}`, { type: 'SEND_AID', stateId: next.id, tier }, 'aid') : null;
  if (aid) return aid;
  return teamwork(c);
}

function defence(c: Crisis): NextStep | null {
  const alert = botOrders(c, thinkDefence).find((o) => o.type === 'RUN_OP' && !isFree(o));
  if (alert) return step(describe(c, alert)!.text, alert);
  const hurt = damaged(c).filter((e) => !e.repairing && share(e) < 0.9);
  if (hurt.length) return step(hurt.length === 1 ? `Repair ${nameOf(c, hurt[0])}` : `Repair ${hurt.length} damaged places`, { type: 'REPAIR', structureIds: hurt.map((e) => e.id), enabled: true }, 'repair_all');
  const crews = freeStep(c, thinkDefence);
  if (crews) return crews;
  const purse = purseOf(c, CHAIR_DEFENCE);
  const tree = c.sim.findPlayer(c.nationId)?.techTree.structures;
  for (const id of ['sam_medium', 'sam_point'] as const) {
    if (!tree || purse < tree[id].cost + 200) continue;
    const spot = batterySpot(c, id);
    if (spot) return step(`${tree[id].name} beside ${nameOf(c, spot.base)}`, { type: 'BUILD_STRUCTURE', structureTypeId: id, position: spot.at }, id);
  }
  return fromBot(c, thinkDefence, ['REPAIR']) ?? standBy(c) ?? askMoney(c, 800) ?? teamwork(c) ?? (c.own.some((e) => e.kind === 'structure' && isBare(c, e)) ? saving(c, 'sam_medium') : null);
}

function sendUnits(c: Crisis, units: readonly Entity[], to: TilePos, text: string): NextStep | null {
  // Those that fight or are on their way there need no second order.
  const away = units.filter((e) => distance(tileOf(e), to) > 5 && e.order !== 'attack' && !(e.moveTarget && distance(e.moveTarget, to) <= 12)).slice(0, 60);
  return away.length ? step(text, { type: 'MOVE', unitIds: away.map((e) => e.id), target: { x: to.x, y: to.y }, attackMove: true }) : null;
}

/** Between the waves: the batteries of one place are made ready before anything flies there, another place each time. */
function standBy(c: Crisis): NextStep | null {
  if (c.view.alert || purseOf(c, CHAIR_DEFENCE) < OPS.alert.cost) return null;
  const guns = c.own.filter((e) => e.battery && e.battery.rounds > 0);
  const places = c.own.filter((e) => e.kind === 'structure' && (WORTH[e.typeId] ?? 0) >= 55 && e.complete && !isDown(e) && guns.some((g) => distance(tileOf(g), tileOf(e)) <= ALERT.withinTiles)).sort((a, b) => WORTH[b.typeId] - WORTH[a.typeId] || a.id - b.id);
  const next = places.length ? places[Math.floor(c.view.tick / ALERT.ticks) % Math.min(places.length, 6)] : null;
  return next && offer(c, `Ready the batteries at ${withThe(nameOf(c, next))}`, { type: 'RUN_OP', op: 'alert', target: middleOf(next) }, 'sam_medium');
}

/** Every other minute the step is a bold one: an attack over land, or a landing and what is still missing for it. */
const BOLD_TICKS = 1_200;
const BOLD_ARMY = 10;
function boldMove(c: Crisis, land: readonly Entity[]): NextStep | null {
  const attack = land.length >= BOLD_ARMY ? march(c, land.filter((e) => !e.load), true) : null;
  if (attack) return step(attack.text, attack.order);
  const card = cardOf(CHAIR_GROUND, 'landing_group')!;
  const cost = priceOf(c, card) ?? 0;
  if (!buildersOf(c, 'landing_group').length || c.own.some((e) => e.typeId === 'hover_transport')) return null;
  const missing = cost - purseOf(c, CHAIR_GROUND);
  if (missing <= 0) return press(c, `Order a landing on their coast, ${money(cost)}`, 'landing_group');
  const ask = askMoney(c, cost);
  return ask && { ...ask, text: `Ask for ${money(MONEY_ASK_CREDITS)} for a landing: ${money(missing)} of ${money(cost)} missing` };
}

/** Nobody goes alone: idle troops beside those that are sent go with them. */
const TOGETHER = 6;
const TOGETHER_TILES = 12;
function together(c: Crisis, land: readonly Entity[], s: NextStep | null): NextStep | null {
  const order = s?.act.do === 'command' ? s.act.cmds[0] : null;
  if (!s || order?.type !== 'MOVE' || order.unitIds.length >= TOGETHER) return s;
  const lead = land.find((e) => e.id === order.unitIds[0]);
  if (!lead) return s;
  const from = tileOf(lead);
  const more = land
    .filter((e) => !order.unitIds.includes(e.id) && !c.posted?.has(e.id) && !e.load && e.order === 'idle' && distance(tileOf(e), from) <= TOGETHER_TILES && c.sim.sameGroundRegion(tileOf(e), from))
    .sort((a, b) => distance(tileOf(a), from) - distance(tileOf(b), from) || a.id - b.id)
    .slice(0, TOGETHER - order.unitIds.length)
    .map((e) => e.id);
  if (!more.length) return s;
  const all = { ...order, unitIds: [...order.unitIds, ...more] };
  return step(describe(c, all)?.text ?? s.text, all, s.card);
}

const ARMY_LEAST = 6;
/** With so many on the ground some of them can leave their posts. */
const ARMY_READY = 18;

/** Money that buys nothing now, and troops who stand about: they march. */
const IDLE_ARMY = 4;
function idleArmy(c: Crisis, land: readonly Entity[]): NextStep | null {
  const away = land.length >= IDLE_ARMY ? march(c, land.filter((e) => !e.load)) : null;
  return away && step(away.text, away.order);
}

function ground(c: Crisis, _: Aimed | null, goal: string | null): NextStep | null {
  const asked = request(c);
  const land = c.own.filter((e) => e.kind === 'unit' && !e.naval && e.layer === 'ground' && e.transportId === null && c.sim.getUnitDef(e)?.duty === CHAIR_GROUND);
  if (asked && (asked.ask === 'hold' || asked.ask === 'land')) {
    const near = [...land].sort((a, b) => distance(tileOf(a), asked.target) - distance(tileOf(b), asked.target)).slice(0, 12);
    const go = sendUnits(c, near, asked.target, `${ASK_WORDS[asked.ask].short}: ${placeName(c, asked.target)}`);
    if (go) return go;
  }
  const bold = Math.floor(c.view.tick / BOLD_TICKS) % 2 === 1 ? boldMove(c, land) : null;
  if (bold) return bold;
  // A shore, a post, a host or a damaged base that nobody stands at.
  const move = together(c, land, fromBot(c, thinkGround, ['BUILD_UNIT']));
  if (move) return move;
  // Beyond that an army is there to be used.
  const away = land.length >= ARMY_READY ? march(c, land.filter((e) => !e.load)) : null;
  if (away) return step(away.text, away.order);
  const dig = freeStep(c, thinkGround);
  if (dig) return dig;
  // Whoever can only come over the sea saves for the next landing once somebody guards what there is.
  const lands = land.length >= ARMY_LEAST && c.view.def.sides[c.side].offMap && buildersOf(c, 'landing_group').length > 0 && !c.own.some((e) => e.typeId === 'hover_transport');
  if (!lands) for (const [id, text, most] of [['tanks', 'Order a tank', 40], ['infantry', 'Train a squad', 30]] as const) {
    const card = cardOf(CHAIR_GROUND, id)!;
    // Room is left for whoever is needed later.
    if (card.off(c) || land.length >= most) continue;
    const base = buildersOf(c, id === 'tanks' ? 'heavy_tank' : 'rifleman')[0];
    return press(c, `${text} at ${nameOf(c, base)}`, id);
  }
  const abroad = cardOf(CHAIR_GROUND, 'landing_group')!;
  return (abroad.off(c) ? null : press(c, 'Order a landing group', 'landing_group')) ?? askMoney(c, buildersOf(c, 'rifleman').length ? 700 : (priceOf(c, abroad) ?? 700)) ?? teamwork(c) ?? idleArmy(c, land) ?? saving(c, lands ? 'landing_group' : goal);
}

/** Mines in a strait the own ships hold otherwise. */
function clearStrait(c: Crisis): NextStep | null {
  const lane = c.view.def.lanes[0];
  const { forces } = c.view.lanes[0];
  const act = forces[1 - c.side].ships <= forces[c.side].ships ? sweepAct(c) : null;
  const cmd = act?.do === 'command' ? act.cmds[0] : null;
  if (!act || cmd?.type !== 'MOVE' || sweeping(c)) return null;
  return { text: `Sweep the mines in ${withThe(lane.name)}`, act, card: 'sweep' };
}

/** A ship with less strength than this goes home for repair, whoever calls. */
const FIT = 0.5;

/** The destroyer that sweeps in the strait or is on its way to it, and how long it takes yet, in seconds. */
function sweeping(c: Crisis): { ship: Entity; seconds: number } | null {
  const lane = c.view.def.lanes[0];
  const fields = c.view.minefields.filter((m) => m.side !== c.side && distance(m, lane) <= lane.radius);
  for (const ship of c.own) {
    if (ship.typeId !== 'destroyer') continue;
    const at = ship.moveTarget ?? tileOf(ship);
    const field = fields.find((m) => distance(m, at) <= MINES.sweepTiles);
    const speed = c.sim.getUnitDef(ship)?.speed ?? 0;
    if (field && speed > 0) return { ship, seconds: Math.ceil((field.left * MINES.sweepTicks + (distance(tileOf(ship), at) * SUBTILES_PER_TILE) / speed) / TICK_RATE_HZ) };
  }
  return null;
}

/** An enemy ship that holds the strait while his aim counts there, the strongest first; what is struck already is left out. */
function blocker(c: Crisis): TilePos | null {
  if (c.view.foeAim?.id !== 'strait') return null;
  const lane = c.view.def.lanes[0];
  const struck = new Set(c.view.flights.flatMap((f) => (f.own && f.targetId !== null && f.phase !== 'back' ? [f.targetId] : [])));
  const ship = c.view.contacts.filter((e) => LANE_WEIGHTS[e.typeId] && e.typeId !== 'carrier' && !struck.has(e.id) && distance(e, lane) <= lane.radius + 2).sort((a, b) => LANE_WEIGHTS[b.typeId] - LANE_WEIGHTS[a.typeId] || a.hpPct - b.hpPct || a.id - b.id)[0];
  return ship ? { x: ship.x, y: ship.y } : null;
}

const isHomeward = (c: Crisis, to: TilePos): boolean => c.own.some((b) => b.kind === 'structure' && distance(tileOf(b), to) <= 8);
/** The bot's next order for ships that wait for one: who is under way arrives first, unless he goes home for repair. */
function sail(c: Crisis): NextStep | null {
  for (const o of botOrders(c, thinkNavy)) {
    if (isFree(o) || o.type === 'LAUNCH' || o.type === 'BUY') continue;
    // He wants the money for a new ship first.
    if (c.shipsFirst && o.type === 'MOVE' && isHomeward(c, o.target) && o.unitIds.every((id) => c.own.some((e) => e.id === id && share(e) < 1))) continue;
    const units = o.type === 'MOVE' ? o.unitIds.filter((id) => c.own.some((e) => e.id === id && (!e.moveTarget || (share(e) < FIT && !isHomeward(c, e.moveTarget))))) : null;
    if (units && !units.length) continue;
    const order = units && o.type === 'MOVE' ? { ...o, unitIds: units } : o;
    const said = describe(c, order);
    if (said && refusal(c, order as TheatreOrder) === null) return step(said.text, order, cardOf(c.chair, said.card ?? null)?.id);
  }
  return null;
}

function navy(c: Crisis, hold: Aimed | null): NextStep | null {
  const asked = request(c);
  if (asked && asked.ask !== 'strike') {
    const go = sendUnits(c, fitShips(c), asked.target, `${ASK_WORDS[asked.ask].short}: ${placeName(c, asked.target)}`);
    if (go) return go;
  }
  const target = asked?.ask === 'strike' ? asked.target : blocker(c);
  const strike = attack(c, target, hold);
  if (target && strike?.act.do === 'command') return strike;
  const sweep = clearStrait(c);
  if (sweep) return sweep;
  const ships = c.own.filter((e) => e.kind === 'unit' && e.naval && c.sim.getUnitDef(e)?.duty === CHAIR_NAVY);
  // The next ship is saved for: nothing else is bought until it is ordered.
  const next = shipWanted(botContext(c), ships);
  const price = c.sim.findPlayer(c.nationId)?.techTree.units[next ?? 'missile_boat']?.cost ?? 0;
  const own = (strike?.act.do === 'command' ? strike : null) ?? sail(c) ?? (next ? press(c, `Order ${unitIn(c, next)}`, next) : fromBot(c, thinkNavy)) ?? freeStep(c, thinkNavy) ?? askMoney(c, price) ?? teamwork(c);
  if (own) return own;
  const busy = sweeping(c);
  if (busy) return wait(`${nameOf(c, busy.ship)} sweeps, ${busy.seconds} s left`, 'lanes', 'sweep');
  return (next ? saving(c, next) : null) ?? strike;
}

/** "an Arleigh Burke Destroyer", "a submarine": one of what the own side orders. */
function unitIn(c: Crisis, id: UnitTypeId): string {
  const def = c.sim.findPlayer(c.nationId)?.techTree.units[id];
  return withArticle(def ? inSentence(def) : id.replace('_', ' '));
}

function air(c: Crisis, hold: Aimed | null): NextStep | null {
  const asked = request(c);
  const order = asked?.ask === 'strike' ? asked.target : blocker(c);
  // Missiles that nothing can launch: the launcher comes before more of anything.
  const short = launchersShort(botContext(c)) && buildersOf(c, 'ballistic_launcher').length > 0;
  const launcher = short ? fromBot(c, thinkAir, ['BUY']) : null;
  const refill = launcher ?? (short ? null : refillAir(c));
  // What arrives with a wave that is under way, and what a friend asked for, comes first; then the store; then a wave of its own.
  const go = attack(c, order, hold);
  const sends = go?.act.do === 'command' ? go.act.cmds[0] : null;
  if (sends && (order || !refill || (sends.type === 'LAUNCH' && sends.withId !== undefined))) return go;
  if (refill) return refill;
  if (asked?.ask === 'cover' && ready(c, 'fighter') >= 2) {
    const plan = planAttack(c, 'fighter', asked.target, 2);
    if (plan) return step(`Fighters over ${plan.place}`, { type: 'LAUNCH', sourceIds: plan.sourceIds, weapon: 'fighter', count: 2, target: asked.target }, 'patrol');
  }
  const price = short ? (c.sim.findPlayer(c.nationId)?.techTree.units.ballistic_launcher?.cost ?? 0) : 420;
  return fromBot(c, thinkAir, ['BUY']) ?? askMoney(c, price) ?? teamwork(c) ?? (short ? wait(`Saving for ${unitIn(c, 'ballistic_launcher')}: ${money(purseOf(c, CHAIR_AIR))} of ${money(price)}${savedIn(c, CHAIR_AIR, price)}`, 'stores', 'ballistic') : go);
}

/** What the Air Forces keep in store, and what they buy at once when less is left. */
const KEEP: readonly { item: StockId; least: number; lot: number }[] = [
  { item: 'drone', least: 6, lot: 6 },
  { item: 'cruise', least: 2, lot: 4 },
  { item: 'ballistic', least: 4, lot: 4 },
];
/** With so many lots loaded and ready the store can wait: they are sent first. */
const LOADED_LOTS = 2;
function refillAir(c: Crisis): NextStep | null {
  const purse = purseOf(c, CHAIR_AIR);
  const { arms } = c.view.def.sides[c.side];
  for (const { item, least, lot } of [...KEEP].sort((a, b) => arms.indexOf(a.item) - arms.indexOf(b.item))) {
    if (c.view.stock[item] >= least || ready(c, item) >= lot * LOADED_LOTS || purse < stockPrice(c.view.def.sides[c.side], item) * lot || !launchers(c, item).length) continue;
    return step(`Buy ${countOf(c, lot, item)}: ${c.view.stock[item] ? `only ${c.view.stock[item]} in store` : 'the store is empty'}`, { type: 'BUY', item, count: lot }, 'buy');
  }
  return null;
}

function special(c: Crisis, _: Aimed | null, goal: string | null): NextStep | null {
  const crew = c.view.crews.find((q) => !struckNear(c, q) && raidOdds(c, 'rescue', q) >= RESCUE_ODDS);
  const home = crew && offer(c, `Bring the crew near ${placeName(c, crew)} home`, { type: 'RUN_OP', op: 'rescue', targetId: crew.id, target: { x: crew.x, y: crew.y } }, 'rescue');
  if (home) return home;
  const opened = askOthers(c, [...c.view.crews].sort((a, b) => b.untilTick - a.untilTick).map((q) => opensWay(c, q)));
  if (opened) return opened;
  const asked = request(c);
  const wanted = asked && foeAt(c, asked.target, true);
  // The bot knows which ways are quiet.
  const raid = wanted ? undefined : botOrders(c, thinkSpecial).find((o) => o.type === 'RUN_OP' && o.op === 'sabotage');
  const prey = raid?.type === 'RUN_OP' ? c.foes.find((e) => e.id === raid.targetId) : undefined;
  if (raid && prey) return step(`Sabotage ${nameOf(c, prey)}`, raid, 'sabotage');
  const go = wanted && offer(c, `Sabotage ${nameOf(c, wanted)}`, { type: 'RUN_OP', op: 'sabotage', targetId: wanted.id, target: middleOf(wanted) }, 'sabotage');
  if (go) return go;
  return fromBot(c, thinkSpecial) ?? moreForTeams(c) ?? askMoney(c, OPS.sabotage.cost) ?? teamwork(c) ?? saving(c, goal) ?? teamsNow(c);
}

/** A crew at home is worth more than a helicopter: 40 times in 100 is enough. Over 8 wars more came home so than on quiet ways alone. */
const RESCUE_ODDS = 40;
/** Where one was just shot down stands what nobody knows of. */
const STRUCK = { ticks: 1_200, tiles: 12 } as const;
const struckNear = (c: Crisis, to: TilePos): boolean =>
  c.view.news.some((n) => n.kind === 'aircraft_lost' && n.id === 'raid_helo' && c.view.tick - n.tick < STRUCK.ticks && n.x !== undefined && n.y !== undefined && distance({ x: n.x, y: n.y }, to) < STRUCK.tiles);

/** What lets a helicopter through to a crew: a strike on the battery that reaches its way the longest. */
function opensWay(c: Crisis, crew: TilePos): Wish | null {
  const [worst] = raidWay(c, 'rescue', crew).batteries;
  const battery = worst && foeAt(c, worst.at, true);
  return battery ? { chair: CHAIR_AIR, ask: 'strike', target: middleOf(battery), what: `strike ${foeWords(c, battery)}: it keeps us from our crew` } : null;
}

/** The ground nearest to the middle of a lane. */
function shoreOf(c: Crisis, lane: Readonly<TilePos & { radius: number }>): TilePos | null {
  let best: TilePos | null = null;
  for (let y = lane.y - lane.radius - SPOT.radiusTiles; y <= lane.y + lane.radius + SPOT.radiusTiles; y++)
    for (let x = lane.x - lane.radius - SPOT.radiusTiles; x <= lane.x + lane.radius + SPOT.radiusTiles; x++)
      if (c.sim.groundRegionAt(x, y) >= 0 && (!best || distance({ x, y }, lane) < distance(best, lane))) best = { x, y };
  return best;
}

/** Nothing to order: what the teams wait for. */
function teamsNow(c: Crisis): NextStep | null {
  const out = c.view.ops.filter((o) => OPS[o.op].chair === CHAIR_SPECIAL).length;
  const crew = out ? undefined : c.view.crews[0];
  if (crew) return wait(`The way to the crew ${nearWords(c, crew)} is guarded: ${secondsOf(crew.untilTick - c.view.tick)} s left to open it`, 'raids');
  const back = out ? comingBack(c) : null;
  return back && wait(`${teamsOut(out)}. ${back.text}`, 'raids');
}

/** Beyond what its bot does: strikes that are under way are guided in, and a team goes to look at what is worth a strike and not guarded. */
function moreForTeams(c: Crisis): NextStep | null {
  const { view } = c;
  const struck = view.flights.filter((f) => f.own && f.targetId !== null && FLIGHTS[f.kind].damage > 0 && (f.phase === 'ready' || f.phase === 'out'));
  for (const f of struck) {
    const base = c.foes.find((e) => e.id === f.targetId && e.kind === 'structure');
    const guide = base && offer(c, `Guide the ${flightWords(c, f.kind)} onto ${nameOf(c, base)}`, { type: 'RUN_OP', op: 'guide', targetId: base.id, target: middleOf(base) }, 'guide');
    if (guide) return guide;
  }
  // The money to bring a crew home stays. A raid its bot would not fly costs more crews than it is worth.
  if (purseOf(c, CHAIR_SPECIAL) < OPS.rescue.cost + OPS.spot.cost) return null;
  const unseen = targetsOf(c).filter(({ e, guards }) => guards === 0 && e.kind === 'structure' && !isDown(e) && !view.watches.some((w) => distance(w, middleOf(e)) <= SPOT.radiusTiles)).slice(0, PREY);
  // One that is about to be struck before the others: the team then guides the next strike.
  const at = unseen.find(({ e }) => struck.some((f) => f.targetId === e.id)) ?? unseen[0];
  const base = at && offer(c, `Watch team at ${nameOf(c, at.e)}`, { type: 'RUN_OP', op: 'spot', target: middleOf(at.e) }, 'spot');
  if (base) return base;
  // Ships that pass a lane are seen from its shore, first where the enemy keeps it closed.
  const held = (l: (typeof view.def.lanes)[number]): boolean => view.lanes[view.def.lanes.indexOf(l)].closed[c.side];
  for (const lane of [...view.def.lanes].sort((a, b) => Number(held(b)) - Number(held(a)))) {
    const target = shoreOf(c, lane);
    if (!target || [...view.watches, ...view.ops.filter((o) => o.op === 'spot').map((o) => o.target)].some((w) => distance(w, target) <= SPOT.radiusTiles)) continue;
    const go = offer(c, `Watch team on the shore of ${withThe(lane.name)}`, { type: 'RUN_OP', op: 'spot', target }, 'spot');
    if (go) return go;
  }
  return null;
}

/** A scout drone, or a satellite when it is free, over the enemy base nobody has looked at for longest. */
function eyes(c: Crisis): NextStep | null {
  const out = c.view.flights.filter((f) => f.own && f.kind === 'recon_drone' && f.phase !== 'back');
  const nests = c.view.contacts.filter((q) => (q.typeId === 'missile_garrison' || q.typeId === 'air_base' || q.typeId === 'naval_base' || q.typeId === 'carrier') && !out.some((f) => distance(f.target, q) <= (FLIGHTS.recon_drone.seesTiles ?? 0))).sort((a, b) => a.tick - b.tick || a.id - b.id);
  const oldest = nests[0] && nests.filter((q) => q.tick <= nests[0].tick + 200);
  const at = oldest?.[Math.floor(c.view.tick / 1_200) % oldest.length];
  if (!at) return null;
  const target = { x: at.x, y: at.y };
  const satellite = offer(c, `Satellite over ${placeName(c, target)}`, { type: 'RUN_OP', op: 'satellite', target }, 'satellite');
  if (satellite) return satellite;
  if (out.length >= SCOUTS) return null;
  const plan = planAttack(c, 'recon_drone', target, 1);
  return plan && offer(c, `Scout drone over ${plan.place}`, { type: 'LAUNCH', sourceIds: plan.sourceIds, weapon: 'recon_drone', count: 1, target }, 'recon');
}
const SCOUTS = 4;

/** Too little for anything larger: what was seen last is found again, so that our missiles hit it. Over 48 matches the side does as well by it as by saving. */
function holdOn(c: Crisis): NextStep | null {
  const prey = c.view.contacts.filter((q) => q.typeId.endsWith('_launcher') || q.typeId === 'submarine' || q.typeId === 'destroyer').sort((a, b) => b.tick - a.tick || a.id - b.id);
  for (const q of prey) {
    const order: LocalCommand = { type: 'RUN_OP', op: 'confirm', targetId: q.id };
    const said = refusal(c, order) === null ? describe(c, order) : null;
    if (said) return step(said.text, order, cardOf(c.chair, said.card ?? null)?.id);
  }
  return null;
}

function intel(c: Crisis): NextStep | null {
  const asked = request(c);
  const look = asked?.ask === 'scout' ? offer(c, `Satellite over ${placeName(c, asked.target)}`, { type: 'RUN_OP', op: 'satellite', target: { ...asked.target } }, 'satellite') : null;
  if (look) return look;
  if (c.view.contacts.filter((q) => q.typeId.endsWith('_launcher')).length < 3) {
    const garrison = c.foes.find((e) => e.typeId === 'missile_garrison' || e.typeId === 'forward_base');
    const trace = garrison && !c.view.ops.some((o) => o.op === 'trace') && offer(c, `Trace launchers near ${nameOf(c, garrison)}`, { type: 'RUN_OP', op: 'trace', target: middleOf(garrison) }, 'trace');
    if (trace) return trace;
  }
  for (const s of c.view.states) {
    const sway = s.grant[1 - c.side] >= 2 ? offer(c, `Influence in ${s.name}: it hosts them`, { type: 'RUN_OP', op: 'influence', stateId: s.id }, 'influence') : null;
    if (sway) return sway;
  }
  return fromBot(c, thinkIntel) ?? eyes(c) ?? freeStep(c, thinkIntel) ?? holdOn(c) ?? askMoney(c, OPS.trace.cost) ?? teamwork(c);
}

/** What is saved for, in a sentence: a card has only room for a word. Every card with a price is here (__checks__/desk.ts). */
export const SAVED_FOR: Readonly<Record<string, string>> = {
  sam_point: 'a point defence', sam_medium: 'a medium battery', sam_long: 'a long-range battery', early_radar: 'a radar', forward_base: 'an outpost',
  aid: 'aid to a neighbour', convoy: 'a convoy',
  infantry: 'a squad of infantry', tanks: 'a tank', artillery: 'artillery', landing_group: 'a landing', dig_in: 'digging in', muster: 'volunteers',
  missile_boat: 'a missile boat', destroyer: 'a destroyer', submarine: 'a submarine', mines: 'mines',
  sabotage: 'a sabotage raid', spot: 'a watch team', rescue: 'a rescue', guide: 'a team to guide strikes',
  satellite: 'a satellite picture', trace: 'a search for launchers', influence: 'influence on a neighbour', decoy: 'a false launcher', counter_spy: 'a guard against spies',
};
/** The same with the side's own name, where the card is of one type: "a Moudge Frigate". */
function savedFor(c: Crisis, card: CrisisCard): string {
  const own = card.own?.(c);
  return own?.name ? withArticle(own.name) : (SAVED_FOR[card.id] ?? card.label.toLowerCase());
}
/** Nothing to decide for now: what this chair saves for, and how far it is. What was named once stays the goal until it can be had. */
function saving(c: Crisis, goal: string | null): NextStep | null {
  const purse = purseOf(c, c.chair);
  const wants = (CHAIR_DECKS[c.chair] ?? []).map((card) => ({ card, price: priceOf(c, card) ?? 0 })).filter(({ card, price }) => price > 0 && (lacksMoney(card.off(c)) || (card.id === goal && card.off(c) === null)));
  const wish = wants.find((q) => q.card.id === goal) ?? wants.sort((a, b) => a.price - b.price)[0];
  if (!wish) return null;
  const what = savedFor(c, wish.card);
  if (wish.price <= purse) {
    const act = wish.card.press(c);
    return { text: act.do === 'command' ? `Order ${what}, ${money(wish.price)}` : `${wish.card.label}, ${money(wish.price)}: choose the place`, act, card: wish.card.id };
  }
  const { units, cost } = mending(c, c.chair);
  const sum = `${money(purse)} of ${money(wish.price)}${savedIn(c, c.chair, wish.price)}`;
  if (cost > 0 && c.shipsFirst) return wait(`The damaged ${units.length === 1 ? 'ship leaves' : 'ships leave'} repair, then ${what}: ${sum}`, FIRST_PANEL[c.chair], wish.card.id);
  if (cost > 0) return wait(`Repairs of ${units.length} ${c.chair === CHAIR_NAVY ? (units.length === 1 ? 'ship' : 'ships') : units.length === 1 ? 'unit' : 'units'} (${money(cost)}), then ${what}: ${sum}`, FIRST_PANEL[c.chair], wish.card.id);
  return wait(`Saving for ${what}: ${sum}`, FIRST_PANEL[c.chair], wish.card.id);
}

const BLOW_S = 20;
/** Nothing to order and nothing to save for: a blow that can be watched, what is back in a moment, and what the war aim still takes. */
function held(c: Crisis): NextStep {
  const aim = c.view.aim?.id;
  const need = aim ? `${capital(aimWords(c.view.def.sides[c.side], aim).short)}: ${aimNow(c, aim).need}` : 'No war aim is chosen yet';
  const next = comingBack(c);
  const blow = blowComing(c);
  // A blow in a moment is more to look at than anything that only comes back.
  if (blow?.at && (!next || blow.seconds < Math.max(next.seconds, BLOW_S))) return { ...wait(capital(blow.text), 'aims'), act: { do: 'look', at: blow.at } };
  // The aim counts by the minute, the money comes every few seconds.
  if (next?.at) return { ...wait(next.text, 'aims'), act: { do: 'look', at: next.at } };
  return wait(next ? (c.chair === CHAIR_PRESIDENT ? `${need}. ${next.text}` : next.text) : `${need}. Money comes in ${secondsOf(INCOME_TICKS - (c.view.tick % INCOME_TICKS))} s`, 'aims');
}
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

const STEPS: Readonly<Record<number, (c: Crisis, hold: Aimed | null, goal: string | null) => NextStep | null>> = {
  [CHAIR_PRESIDENT]: president,
  [CHAIR_DEFENCE]: defence,
  [CHAIR_FINANCE]: finance,
  [CHAIR_GROUND]: ground,
  [CHAIR_NAVY]: navy,
  [CHAIR_AIR]: air,
  [CHAIR_SPECIAL]: special,
  [CHAIR_INTEL]: intel,
};

/** The chair's own work, or what it waits for. */
export const ownStep = (c: Crisis, hold: Aimed | null = null, goal: string | null = null): NextStep | null => (chairIndex(c.chair) < 0 || c.sim.state.phase !== 'running' ? null : (STEPS[c.chair]?.(c, hold, goal) ?? saving(c, goal) ?? held(c)));
/** What this chair should do now. `hold`: the target offered a moment ago is offered on while it can be struck. `goal`: the card the chair saves for. */
export const nextStep = (c: Crisis, hold: Aimed | null = null, goal: string | null = null): NextStep | null => orMeanwhile(c, ownStep(c, hold, goal));
/** Whoever only waits gets something that helps now, if there is anything. */
function orMeanwhile(c: Crisis, s: NextStep | null): NextStep | null {
  const free = s?.wait ? meanwhile(c) : null;
  return free ? { ...free, ...(s?.card && { saves: s.card }) } : s;
}
