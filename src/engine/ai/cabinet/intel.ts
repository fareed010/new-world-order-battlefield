/** The program of Intelligence: what was asked for, guards after a spy was caught, targets for the Air Forces, neighbours, and false launchers. */
import { CHAIR_INTEL, LISTEN, OPS, OPS_AT_ONCE, STANDING_MAX, chairIndex, type OpId } from '@/config/theatre';
import type { TilePos } from '@/shared/types';
import type { TheatreOrder } from '../../theatre/Theatre';
import { carrierAt, hasCarrier, isHunting } from './air';
import { courted, may } from './court';
import { asked, near, own, tileOf } from './field';
import type { ChairContext } from './index';

/** Launchers seen this recently can still be struck. */
const FRESH_TICKS = 300;
/** An older place helps nobody to find it again. */
const CONFIRM_TICKS = 900;
const LOST_TICKS = 100;
const TARGETS_WANTED = 2;
/** After a spy was caught others will follow for this long. */
const ALERT_TICKS = 600;
/** What stays in the purse for the next request. */
const RESERVE = OPS.satellite.cost;
const DECOYS_WANTED = 2;

export function thinkIntel(ctx: ChairContext): void {
  const { view } = ctx;
  const post = listenAt(ctx);
  if (post && may(ctx, { type: 'RUN_OP', op: 'listen', target: post })) ctx.issue({ type: 'RUN_OP', op: 'listen', target: post });
  if (view.ops.filter((o) => OPS[o.op].chair === CHAIR_INTEL && !OPS[o.op].everyTicks).length >= OPS_AT_ONCE) return;
  const purse = view.purses[chairIndex(CHAIR_INTEL)];
  const run = (op: OpId, more: { stateId?: string; targetId?: number; target?: TilePos } = {}): boolean => {
    const order: TheatreOrder = { type: 'RUN_OP', op, ...more };
    if (!may(ctx, order)) return false;
    ctx.issue(order);
    return true;
  };

  const wish = asked(view, CHAIR_INTEL, 'scout');
  if (wish && !view.watches.some((w) => near(w, wish, 6)) && run('satellite', { target: { ...wish } })) return;
  if (view.news.some((n) => n.kind === 'spy_caught' && view.tick - n.tick < ALERT_TICKS) && run('counter_spy')) return;

  // A great strike needs its target: look where it should be, then hold on to it.
  if (isHunting(ctx) && hasCarrier(ctx)) {
    const seen = view.contacts.find((c) => c.typeId === 'carrier');
    if (seen && view.tick - seen.tick < CONFIRM_TICKS && run('confirm', { targetId: seen.id })) return;
    const at = carrierAt(ctx);
    if (at && (!seen || view.tick - seen.tick >= FRESH_TICKS) && run('satellite', { target: at })) return;
  }
  // What was seen a while ago is somewhere else by now.
  const lost = view.contacts.filter((c) => (c.typeId.endsWith('_launcher') || c.typeId === 'submarine' || c.typeId === 'destroyer') && view.tick - c.tick > LOST_TICKS && view.tick - c.tick < CONFIRM_TICKS && may(ctx, { type: 'RUN_OP', op: 'confirm', targetId: c.id })).sort((a, b) => b.tick - a.tick || a.id - b.id)[0];
  if (lost && purse >= OPS.confirm.cost + RESERVE && run('confirm', { targetId: lost.id })) return;

  const swayed = neighbour(ctx);
  // The neighbours and the launchers take turns.
  if (swayed && purse >= OPS.influence.cost + (asked(view, CHAIR_INTEL, 'court') ? 0 : RESERVE) && ctx.rng.nextInt(2) === 0 && run('influence', { stateId: swayed })) return;
  const fresh = view.contacts.filter((c) => c.typeId.endsWith('_launcher') && view.tick - c.tick < FRESH_TICKS).length;
  const nests = view.contacts.filter((c) => c.typeId === 'missile_garrison' || c.typeId === 'forward_base');
  if (nests.length && fresh < TARGETS_WANTED && purse >= OPS.trace.cost + RESERVE) {
    const { x, y } = nests[ctx.rng.nextInt(nests.length)];
    if (run('trace', { target: { x, y } })) return;
  }
  if (purse < OPS.decoy.cost + 2 * RESERVE || view.decoys.length >= DECOYS_WANTED) return;
  const home = own(ctx).filter((e) => e.typeId === 'missile_garrison' || e.typeId === 'forward_base' || e.typeId === 'air_base').map(tileOf);
  if (!home.length) return;
  const at = home[ctx.rng.nextInt(home.length)];
  run('decoy', { target: { x: at.x + 5 + ctx.rng.nextInt(8), y: at.y + ctx.rng.nextInt(17) - 8 } });
}

/** Where the listening post listens: what was asked for, the strait while an enemy may hide in it, or one after another the places launchers come from. */
function listenAt(ctx: ChairContext): TilePos | null {
  const { view } = ctx;
  const dark = (at: TilePos) => !view.watches.some((w) => near(w, at, w.radiusTiles - 2));
  const lane = view.def.lanes[0];
  const wish = asked(view, CHAIR_INTEL, 'scout');
  const nests = view.contacts.filter((c) => c.typeId === 'missile_garrison' || c.typeId === 'naval_base' || c.typeId === 'air_base' || c.typeId === 'fleet_anchorage');
  const turn = Math.floor(view.tick / LISTEN.ticks);
  const list = [...(wish ? [wish] : []), ...(view.lanes[0].closed[view.side] || turn % 3 === 0 ? [lane] : []), ...nests.map((_, i) => nests[(turn + i) % nests.length])];
  const at = list.find(dark);
  return at ? { x: at.x, y: at.y } : null;
}

/** The state whose mind is most worth changing: one that hosts the enemy and wavers, or the one the side courts. */
function neighbour(ctx: ChairContext): string | null {
  const { view } = ctx;
  const foe = 1 - view.side;
  const next = courted(ctx, CHAIR_INTEL);
  if (next && asked(view, CHAIR_INTEL, 'court')) return next.id;
  const host = view.states.filter((n) => n.grant[foe] >= 2).reduce<{ id: string; standing: number } | null>((a, n) => (!a || n.standing[foe] < a.standing ? { id: n.id, standing: n.standing[foe] } : a), null);
  if (host && (view.aim?.id === 'expel' || view.foeAim?.id === 'coalition' || host.standing < STANDING_MAX / 2)) return host.id;
  return next?.id ?? null;
}
