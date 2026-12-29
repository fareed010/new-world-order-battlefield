/** The President's program: the war aim, the one strike that is his, and the word that ends the war. */
import { AIM_CHANGE_TICKS, AIM_COUNT_FROM_TICK, AIM_STUCK_TICKS, BLOCKADE_PCT, CHAIR_PRESIDENT, DEALS, DOWN_HP_PCT, EXPEL_STATES, LANE_HOLD, LANE_WEIGHTS, PACT_INCOME, PEACE, coalitionOf, grantNeeds, type AimId } from '@/config/theatre';
import { willOf } from '../../theatre/aims';
import { isHost, otherSide, type SideIndex } from '../../theatre/state';
import type { DealView, TheatreView } from '../../theatre/view';
import { courted, may } from './court';
import { near, own } from './field';
import type { ChairContext } from './index';

/** Another aim must look this much better to be worth the change. */
const CHANGE_GAIN = 40;
/** From here on an aim is seen through. */
const NEARLY_DONE_PCT = 60;
/** Luck in the choice of an aim, so that wars differ. */
const CHOICE_SPREAD = 30;
/** What an aim that is stuck has lost of its promise. */
const STUCK_LOSS = 45;
const YIELDS_UNDER = 120;
/** A demand is only taken by who is this far behind: a close war is fought to its end. */
const YIELDS_BEHIND = 200;
/** Two peoples who are both this tired, and this near to each other, would rather stop. */
export const TRUCE_UNDER = 330;
export const TRUCE_WITHIN = 90;

/** The aim to choose now: the most promising one, or another when it is much better than the one that is set. */
export function betterAim(ctx: ChairContext): AimId | null {
  const { view, rng } = ctx;
  const now = view.aim?.id ?? null;
  if (now !== null && view.tick - view.aimSetAt < AIM_CHANGE_TICKS) return null;
  const stuck = now !== null && view.tick >= AIM_COUNT_FROM_TICK && view.tick - Math.max(view.aimMovedAt, view.aimSetAt, AIM_COUNT_FROM_TICK) >= AIM_STUCK_TICKS;
  if (stuck) {
    // What stands still, however near it is, gives way to what would count this minute: its progress is kept.
    const ready = view.aims.filter((a) => a.id !== now && a.progress < 100 && countsNow(view, a.id)).sort((a, b) => b.progress - a.progress)[0];
    if (ready) return ready.id;
  }
  // What is nearly reached is not given up for a new beginning.
  if (!stuck && (view.aim?.progress ?? 0) >= NEARLY_DONE_PCT) return null;
  const scored = view.aims.filter((a) => a.progress < 100).map((a) => ({ aim: a.id, score: feasible(ctx, a.id) + a.progress + rng.nextInt(CHOICE_SPREAD) }));
  for (const a of scored) if (stuck && a.aim === now) a.score -= STUCK_LOSS;
  const best = scored.reduce<(typeof scored)[number] | null>((a, b) => (!a || b.score > a.score ? b : a), null);
  const held = scored.find((a) => a.aim === now)?.score ?? -CHANGE_GAIN;
  return best && best.aim !== now && best.score >= held + CHANGE_GAIN ? best.aim : null;
}

export function thinkPresident(ctx: ChairContext): void {
  const { view, issue } = ctx;
  const aim = betterAim(ctx);
  if (aim) issue({ type: 'SET_AIM', aim });
  if (view.tick >= view.hyperReadyAt) hypersonic(ctx);
  neighbours(ctx);
  const deal = view.deals.find((d) => agrees(ctx, d));
  if (deal) issue({ type: 'ACCEPT_DEAL', dealId: deal.id });
  peace(ctx);
}

/** Whether time would count for this aim now, were it the chosen one, as far as the side can see. Of 'disarm' nobody can tell: it goes by losses. */
export function countsNow(view: TheatreView, aim: AimId): boolean {
  const me = view.side;
  const foe = otherSide(me);
  const [lane] = view.lanes;
  const hosts = (side: SideIndex) => view.states.filter((n) => isHost(n, side)).length;
  switch (aim) {
    case 'strait':
      return lane.closed[foe] && lane.forces[me].ships >= LANE_HOLD.own && lane.forces[foe].ships < LANE_HOLD.enemy;
    case 'blockade': {
      const spec = view.def.sides[foe];
      const open = (laneId: string | null) => laneId === null || !view.lanes.find((l) => l.id === laneId)?.closed[foe];
      const site = (id: string | null) => view.def.sites.find((s) => s.id === id);
      const works = (id: string | null) => {
        const at = site(id);
        return !at || view.contacts.some((c) => c.site && c.typeId === at.typeId && c.hpPct >= DOWN_HP_PCT && near(c, at, 3));
      };
      const lines = [...spec.exports.map((e) => ({ full: e.credits, flows: open(e.laneId) && works(e.siteId) })), ...view.states.flatMap((n, i) => (n.pact[foe] ? [{ full: PACT_INCOME, flows: open(view.def.states[i].laneId) }] : []))];
      const now = lines.reduce((n, l) => n + (l.flows ? l.full : 0), 0);
      return now * 100 < lines.reduce((n, l) => n + l.full, 0) * BLOCKADE_PCT;
    }
    case 'coalition':
      return hosts(me) >= coalitionOf(view.def.sides[me]);
    case 'expel':
      return hosts(foe) <= EXPEL_STATES;
    case 'foothold':
      return false;
    case 'disarm':
      return false;
  }
}

/** From here on the pace of the losses so far says whether the enemy can be disarmed before most wars end. */
const DISARM_FORECAST_FROM = 4_800;
const DISARM_FORECAST_TO = 20_000;
/** A neighbour this far from lending its bases will do so before time counts. */
const NEARLY = 12;
/** Money for keeping a distance is only taken from who is a stranger anyway: anybody warmer could still become a host, of either side. */
const DISTANT = 3;
/** What is so already counts towards an aim, which is worth more than any plan. */
const HOLDS_NOW = 30;

/** 0..100 or so: how near the aim is with what is there. */
function feasible(ctx: ChairContext, aim: AimId): number {
  const { view } = ctx;
  const me = view.side;
  const foe = otherSide(me);
  const mine = own(ctx);
  const weight = (typeId: string) => (typeId === 'carrier' ? 0 : (LANE_WEIGHTS[typeId] ?? 0));
  const ships = Math.max(-10, Math.min(10, mine.reduce((n, e) => n + weight(e.typeId), 0) - view.contacts.reduce((n, c) => n + weight(c.typeId), 0)));
  const shut = view.lanes[0].closed[foe] ? HOLDS_NOW : 0;
  const hosts = (side: SideIndex) => view.states.filter((n) => isHost(n, side)).length;
  /** Neighbours that host the side or are about to: at the start that says more than who hosts it already. */
  const willing = view.states.filter((n) => n.grant[me] >= 2 || (n.grant[foe] < 2 && n.standing[me] >= grantNeeds(view.def.states.find((s) => s.id === n.id)!, 2) - NEARLY)).length;
  switch (aim) {
    case 'strait':
      // Without ships nobody holds it.
      return (mine.reduce((n, e) => n + weight(e.typeId), 0) >= LANE_HOLD.own + LANE_HOLD.enemy ? 50 : 10) + ships * 2 + shut;
    case 'blockade':
      return 35 + ships + shut;
    case 'disarm': {
      if (view.tick < DISARM_FORECAST_FROM) return 45;
      const now = view.aims.find((a) => a.id === 'disarm')?.progress ?? 0;
      return Math.min(80, Math.floor((now * DISARM_FORECAST_TO * 45) / (view.tick * 100))) - now;
    }
    case 'coalition':
      return hosts(me) >= coalitionOf(view.def.sides[me]) ? 45 + HOLDS_NOW : view.tick < AIM_COUNT_FROM_TICK ? 25 + 10 * Math.min(4, willing) : 15 + 10 * hosts(me);
    case 'foothold':
      return mine.some((e) => e.typeId === 'hover_transport') ? 45 : 20;
    case 'expel':
      return hosts(foe) <= EXPEL_STATES ? 50 + HOLDS_NOW : 60 - 15 * hosts(foe);
  }
}

/** Of the looks at a quarrel, how many in a hundred end in an answer: neither side's President is always the first. */
const QUICK_PCT = 10;

/** Whether the President says yes to this: friends are kept, and money is taken from those who will not be friends anyway. */
export function agrees(ctx: ChairContext, d: DealView): boolean {
  const { view, rng } = ctx;
  if (d.deal === 'quarrel' && rng.nextInt(100) >= QUICK_PCT) return false;
  const spec = DEALS[d.deal];
  if (spec.chair !== CHAIR_PRESIDENT || !may(ctx, { type: 'ACCEPT_DEAL', dealId: d.id })) return false;
  if (spec.yes < 0) return d.stateId !== courted(ctx, CHAIR_PRESIDENT)?.id && view.states.find((s) => s.id === d.stateId)!.standing[view.side] < DISTANT;
  return view.treasury + spec.now >= 100;
}

/** Asks for whatever a neighbour would give, sends the envoy where it brings the most, and speaks against who hosts the enemy. */
function neighbours(ctx: ChairContext): void {
  const { view, issue } = ctx;
  for (const act of ['base', 'supply', 'overflight'] as const) {
    const willing = view.states.find((n) => may(ctx, { type: 'ASK_STATE', stateId: n.id, act }));
    if (!willing) continue;
    issue({ type: 'ASK_STATE', stateId: willing.id, act });
    break;
  }
  const next = courted(ctx, CHAIR_PRESIDENT);
  // On the telephone: who is about to leave, who is nearly won, or else whoever thinks least of the enemy's guest.
  const called = [...view.states.filter((n) => n.endsAt[view.side] >= 0).map((n) => n.id), ...(next ? [next.id] : []), ...[...view.states].sort((a, b) => b.standing[view.side] - a.standing[view.side]).map((n) => n.id)].find((stateId) => may(ctx, { type: 'RUN_OP', op: 'call', stateId }));
  if (called) issue({ type: 'RUN_OP', op: 'call', stateId: called });
  if (next && may(ctx, { type: 'ASK_STATE', stateId: next.id, act: 'envoy' })) issue({ type: 'ASK_STATE', stateId: next.id, act: 'envoy' });
  // Whoever hosts the enemy and likes it least is the first to change its mind.
  const [me, foe] = [view.side, 1 - view.side];
  const host = view.states.filter((n) => n.grant[foe] >= 2).sort((a, b) => a.standing[foe] - b.standing[foe] || a.standing[me] - b.standing[me])[0];
  if (host && may(ctx, { type: 'ASK_STATE', stateId: host.id, act: 'warn' })) issue({ type: 'ASK_STATE', stateId: host.id, act: 'warn' });
}

/** Where it takes the most will: what stands close to falling, or else the dearest. */
function hypersonic({ view, sim, nationId, issue }: ChairContext): void {
  const { structures } = sim.getPlayer(nationId).techTree;
  let best = null;
  let most = 0;
  for (const c of view.contacts) {
    const def = structures[c.typeId];
    if (!def || c.typeId === 'sea_post') continue;
    const worth = willOf(c.typeId, def.cost, true) * (c.hpPct <= 55 ? 3 : 1);
    if (worth <= most) continue;
    most = worth;
    best = c;
  }
  if (best) issue({ type: 'USE_POWER', powerId: 'hypersonic', target: { x: best.x, y: best.y } });
}

/** Both peoples are tired and about level: a bot signs a truce only then. */
export const truceDue = (mine: number, theirs: number): boolean => mine < TRUCE_UNDER && theirs < TRUCE_UNDER && Math.abs(mine - theirs) <= TRUCE_WITHIN;

/** Peace is offered by who is nearly done, or when both are. While people sit in the cabinet a bot gives nothing up for them. */
function peace({ view, plan, issue }: ChairContext): void {
  const [mine, theirs] = [view.will[view.side], view.will[1 - view.side]];
  const people = view.chairs.some((c) => !c.bot);
  const tired = truceDue(mine, theirs);
  const { offer } = view;
  if (offer && !people) {
    const accept = offer.terms === 'demand' ? plan.yields && mine < YIELDS_UNDER && theirs - mine >= YIELDS_BEHIND : plan.yields && tired;
    if (accept) return issue({ type: 'ANSWER_PEACE', accept });
  }
  if (view.tick < PEACE.fromTick || (view.peaceAt >= 0 && view.tick - view.peaceAt < PEACE.betweenTicks)) return;
  if (theirs < YIELDS_UNDER && mine > theirs) issue({ type: 'OFFER_PEACE', terms: 'demand' });
  else if (tired && plan.yields && !people) issue({ type: 'OFFER_PEACE', terms: 'truce' });
}
