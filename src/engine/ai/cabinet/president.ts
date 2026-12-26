/** The President's program: the war aim, the one strike that is his, and the word that ends the war. */
import { AIM_CHANGE_TICKS, CHAIR_PRESIDENT, COALITION_STATES, LANE_WEIGHTS, PEACE, type AimId } from '@/config/theatre';
import { willOf } from '../../theatre/aims';
import type { TheatreView } from '../../theatre/view';
import { courted, may } from './court';
import { near, own, tileOf } from './field';
import type { ChairContext } from './index';

/** Another aim must look this much better to be worth the change. */
const CHANGE_GAIN = 40;
/** Luck in the choice of an aim, so that wars differ. */
const CHOICE_SPREAD = 30;
const YIELDS_UNDER = 120;
const TRUCE_BEHIND = 100;
const OFFER_BEHIND = 200;
/** Nobody thinks of a truce while the people still stand behind the war. */
const TRUCE_UNDER = 400;

export function thinkPresident(ctx: ChairContext): void {
  const { view, issue, rng } = ctx;
  const now = view.aim?.id ?? null;
  if (now === null || view.tick - view.aimSetAt >= AIM_CHANGE_TICKS) {
    const scored = view.aims.filter((a) => a.progress < 100).map((a) => ({ aim: a.id, score: feasible(ctx, a.id) + a.progress + rng.nextInt(CHOICE_SPREAD) }));
    const best = scored.reduce<(typeof scored)[number] | null>((a, b) => (!a || b.score > a.score ? b : a), null);
    const held = scored.find((a) => a.aim === now)?.score ?? -CHANGE_GAIN;
    if (best && best.aim !== now && best.score >= held + CHANGE_GAIN) issue({ type: 'SET_AIM', aim: best.aim });
  }
  if (view.tick >= view.hyperReadyAt) hypersonic(ctx);
  neighbours(ctx);
  peace(view, issue);
}

/** What is so already counts towards an aim, which is worth more than any plan. */
const HOLDS_NOW = 30;

/** 0..100 or so: how near the aim is with what is there. */
function feasible(ctx: ChairContext, aim: AimId): number {
  const { view } = ctx;
  const [me, foe] = [view.side, 1 - view.side];
  const mine = own(ctx);
  const weight = (typeId: string) => (typeId === 'carrier' ? 0 : (LANE_WEIGHTS[typeId] ?? 0));
  const ships = Math.max(-10, Math.min(10, mine.reduce((n, e) => n + weight(e.typeId), 0) - view.contacts.reduce((n, c) => n + weight(c.typeId), 0)));
  const shut = view.lanes[0].closed[foe] ? HOLDS_NOW : 0;
  const hosts = (side: number) => view.states.filter((n) => n.grant[side] >= 2).length;
  switch (aim) {
    case 'strait':
      return 50 + ships * 2 + shut;
    case 'blockade':
      return 35 + ships + shut;
    case 'disarm':
      return 45;
    case 'coalition':
      return hosts(me) >= COALITION_STATES ? 45 + HOLDS_NOW : 15 + 10 * hosts(me);
    case 'foothold':
      return mine.some((e) => e.typeId === 'hover_transport') ? 45 : 20;
    case 'expel':
      return hosts(foe) === 0 ? 50 + HOLDS_NOW : 50 - 20 * hosts(foe);
  }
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

function peace(view: TheatreView, issue: ChairContext['issue']): void {
  const [mine, theirs] = [view.will[view.side], view.will[1 - view.side]];
  const offer = view.offer;
  if (offer) {
    const accept = offer.terms === 'demand' ? mine < YIELDS_UNDER : mine < TRUCE_UNDER && mine <= theirs - TRUCE_BEHIND && mine >= theirs - PEACE.truceWithin;
    if (accept) return issue({ type: 'ANSWER_PEACE', accept });
  }
  if (view.tick < PEACE.fromTick || (view.peaceAt >= 0 && view.tick - view.peaceAt < PEACE.betweenTicks)) return;
  if (theirs < YIELDS_UNDER && mine > theirs) issue({ type: 'OFFER_PEACE', terms: 'demand' });
  else if (mine < TRUCE_UNDER && mine <= theirs - OFFER_BEHIND && mine >= theirs - PEACE.truceWithin) issue({ type: 'OFFER_PEACE', terms: 'truce' });
}
