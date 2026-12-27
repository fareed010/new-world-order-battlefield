/** The Special Forces' program: crews first, then the base whose loss helps most and that no battery guards, then eyes on the enemy's garrisons. */
import { CHAIR_SPECIAL, OPS, OPS_AT_ONCE, RAID_SOURCES, SPOT, chairIndex } from '@/config/theatre';
import type { TilePos } from '@/shared/types';
import { willOf } from '../../theatre/aims';
import type { Contact } from '../../theatre/state';
import { may } from './court';
import { asked, isUp, near, nearest, own, tileOf } from './field';
import type { ChairContext } from './index';
import { AIM_WORTH, batteries, passes } from './strike';

/** Kept for a crew that may need it. */
const RESERVE = OPS.rescue.cost * 2;
/** What the Air Forces strike at is worth this much more, in percent. */
const PLAN_WORTH = 150;
const PLAN_TILES = 14;
/** Where a helicopter was shot down or a team was found out no other goes for some minutes, and for twice as long after a second time: the place is guarded. */
const SHUN_TILES = 12;
const SHUN_TICKS = 3_600;
const SHUN_MOST = 2;
/** Nobody raids what was looked at longer ago: batteries were built there since. */
const SEEN_TICKS = 1_200;

export function thinkSpecial(ctx: ChairContext): void {
  const { view, issue, plan } = ctx;
  const known = batteries(ctx);
  const bases = own(ctx).filter((e) => isUp(e) && RAID_SOURCES.includes(e.typeId)).map(tileOf);
  const fresh = view.news.filter((n) => ((n.kind === 'aircraft_lost' && n.id === 'raid_helo') || (n.kind === 'op_failed' && n.id === 'sabotage')) && !plan.burnt.some((b) => b.tick === n.tick && b.x === n.x && b.y === n.y));
  plan.burnt = [...plan.burnt, ...fresh.map((n) => ({ x: n.x!, y: n.y!, tick: n.tick }))];
  /** Whether no known battery reaches the way there from the nearest base: one helicopter does not survive a volley. */
  const safe = (to: TilePos): boolean => {
    const failed = plan.burnt.filter((b) => near(b, to, SHUN_TILES));
    if (failed.length && view.tick - Math.max(...failed.map((b) => b.tick)) < SHUN_TICKS * Math.min(SHUN_MOST, failed.length)) return false;
    const from = nearest(to, bases);
    return from !== null && !known.some((b) => passes(from, to, b, b.spec.rangeTiles + 1));
  };
  for (const c of view.crews) {
    if (!safe(c)) continue;
    const order = { type: 'RUN_OP', op: 'rescue', targetId: c.id, target: { x: c.x, y: c.y } } as const;
    if (may(ctx, order)) return issue(order);
  }
  // Onto what the Air Forces strike, or else what is worth most in sight of a team.
  const inSight = view.contacts.filter((c) => c.hpPct >= 40 && may(ctx, { type: 'RUN_OP', op: 'guide', targetId: c.id }));
  const { structures } = ctx.sim.getPlayer(ctx.nationId).techTree;
  const guided = inSight.find((c) => c.id === plan.targetId) ?? inSight.reduce<Contact | null>((a, c) => (!a || willOf(c.typeId, structures[c.typeId].cost, true) > willOf(a.typeId, structures[a.typeId].cost, true) ? c : a), null);
  if (guided && view.purses[chairIndex(CHAIR_SPECIAL)] >= OPS.guide.cost + RESERVE) return issue({ type: 'RUN_OP', op: 'guide', targetId: guided.id, target: { x: guided.x, y: guided.y } });
  const purse = view.purses[chairIndex(CHAIR_SPECIAL)] - RESERVE;
  // One place stays free for a rescue.
  if (view.ops.filter((o) => OPS[o.op].chair === CHAIR_SPECIAL).length >= OPS_AT_ONCE - 1) return;
  if (purse >= OPS.sabotage.cost && sabotage(ctx, safe)) return;
  if (purse >= OPS.sabotage.cost + OPS.spot.cost) watch(ctx, safe);
}

function sabotage(ctx: ChairContext, safe: (to: TilePos) => boolean): boolean {
  const { view, sim, nationId, issue, plan, rng } = ctx;
  const { structures } = sim.getPlayer(nationId).techTree;
  const wish = asked(view, CHAIR_SPECIAL, 'raid');
  const prey = view.contacts.find((c) => c.id === plan.targetId);
  let best: Contact | null = null;
  let most = 0;
  for (const c of view.contacts) {
    const def = structures[c.typeId];
    if (!def || c.hpPct < 40 || !may(ctx, { type: 'RUN_OP', op: 'sabotage', targetId: c.id })) continue;
    const asks = wish !== null && near(c, wish, 8);
    if (!asks && (!safe(c) || view.tick - c.tick > SEEN_TICKS)) continue;
    const helps = prey && (c === prey || ((def.airDefence || c.typeId === 'early_radar') && near(c, prey, PLAN_TILES))) ? PLAN_WORTH : 100;
    const worth = Math.floor((willOf(c.typeId, def.cost, true) * (view.aim ? AIM_WORTH[view.aim.id](c.typeId) : 100) * helps * (80 + rng.nextInt(41))) / 10_000) + (asks ? 1_000_000 : 0);
    if (worth <= most) continue;
    most = worth;
    best = c;
  }
  if (!best) return false;
  issue({ type: 'RUN_OP', op: 'sabotage', targetId: best.id, target: { x: best.x, y: best.y } });
  return true;
}

/** A team beside a base that sends out what hides. */
function watch(ctx: ChairContext, safe: (to: TilePos) => boolean): void {
  const { view, rng, issue } = ctx;
  const posts = view.contacts.filter((c) => (c.typeId === 'missile_garrison' || c.typeId === 'naval_base' || c.typeId === 'forward_base' || c.typeId === 'army_base') && !view.watches.some((w) => near(w, c, SPOT.radiusTiles)));
  if (!posts.length) return;
  const at = posts[rng.nextInt(posts.length)];
  const target = { x: at.x + rng.nextInt(9) - 4, y: at.y + rng.nextInt(9) - 4 };
  if (safe(target) && may(ctx, { type: 'RUN_OP', op: 'spot', target })) issue({ type: 'RUN_OP', op: 'spot', target });
}
