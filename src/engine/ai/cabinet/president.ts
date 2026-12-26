/** The President's program: the war aim, the one strike that is his, and the word that ends the war. */
import { AIM_CHANGE_TICKS, LANE_WEIGHTS, PEACE, type AimId } from '@/config/theatre';
import { willOf } from '../../theatre/aims';
import type { TheatreView } from '../../theatre/view';
import { near, own, tileOf } from './field';
import type { ChairContext } from './index';

/** Another aim must look this much better to be worth the change. */
const CHANGE_GAIN = 25;
const YIELDS_UNDER = 120;
const TRUCE_BEHIND = 100;
const OFFER_BEHIND = 200;
/** Nobody thinks of a truce while the people still stand behind the war. */
const TRUCE_UNDER = 400;

export function thinkPresident(ctx: ChairContext): void {
  const { view, issue, rng } = ctx;
  const now = view.aim?.id ?? null;
  if (now === null || view.tick - view.aimSetAt >= AIM_CHANGE_TICKS) {
    const scored = view.aims.filter((a) => a.progress < 100).map((a) => ({ aim: a.id, score: feasible(ctx, a.id) + (a.progress >> 1) + rng.nextInt(16) }));
    const best = scored.reduce<(typeof scored)[number] | null>((a, b) => (!a || b.score > a.score ? b : a), null);
    const held = scored.find((a) => a.aim === now)?.score ?? -CHANGE_GAIN;
    if (best && best.aim !== now && best.score >= held + CHANGE_GAIN) issue({ type: 'SET_AIM', aim: best.aim });
  }
  if (view.tick >= view.hyperReadyAt) hypersonic(ctx);
  peace(view, issue);
}

/** 0..100 or so: how near the aim is with what is there. */
function feasible(ctx: ChairContext, aim: AimId): number {
  const { view } = ctx;
  const lane = view.def.lanes[0];
  const mine = own(ctx);
  const ships = mine.reduce((n, e) => n + (e.typeId === 'carrier' ? 0 : (LANE_WEIGHTS[e.typeId] ?? 0)), 0);
  const theirs = view.contacts.reduce((n, c) => n + (c.typeId === 'carrier' ? 0 : (LANE_WEIGHTS[c.typeId] ?? 0)), 0);
  switch (aim) {
    case 'strait':
      return 40 + (ships - theirs) * 2 + (mine.some((e) => near(tileOf(e), lane, lane.radius) && e.naval) ? 6 : 0);
    case 'blockade':
      return 40 + (ships - theirs) * 2;
    case 'disarm':
      return 48;
    case 'coalition':
      return view.states.filter((n) => n.grant[view.side] >= 2).length * 25;
    case 'foothold':
      return mine.some((e) => e.typeId === 'hover_transport') ? 48 : 25;
    case 'expel':
      return 60 - view.states.filter((n) => n.grant[1 - view.side] >= 2).length * 40;
  }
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
