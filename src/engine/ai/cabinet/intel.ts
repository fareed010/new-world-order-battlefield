/** The program of Intelligence: what was asked for, guards after a spy was caught, targets for the Air Forces, neighbours, and false launchers. */
import { CHAIR_INTEL, OPS, OPS_AT_ONCE, STANDING_MAX, chairIndex, type OpId } from '@/config/theatre';
import type { TilePos } from '@/shared/types';
import type { TheatreOrder } from '../../theatre/Theatre';
import { courted, may } from './court';
import { asked, near, own, tileOf } from './field';
import type { ChairContext } from './index';

/** Launchers seen this recently can still be struck. */
const FRESH_TICKS = 300;
const TARGETS_WANTED = 2;
/** After a spy was caught others will follow for this long. */
const ALERT_TICKS = 600;
/** What stays in the purse for the next request. */
const RESERVE = OPS.satellite.cost;
const DECOYS_WANTED = 2;

export function thinkIntel(ctx: ChairContext): void {
  const { view } = ctx;
  if (view.ops.filter((o) => OPS[o.op].chair === CHAIR_INTEL).length >= OPS_AT_ONCE) return;
  const purse = view.purses[chairIndex(CHAIR_INTEL)];
  const run = (op: OpId, more: { stateId?: string; target?: TilePos } = {}): boolean => {
    const order: TheatreOrder = { type: 'RUN_OP', op, ...more };
    if (!may(ctx, order)) return false;
    ctx.issue(order);
    return true;
  };

  const wish = asked(view, CHAIR_INTEL, 'scout');
  if (wish && !view.watches.some((w) => near(w, wish, 6)) && run('satellite', { target: { ...wish } })) return;
  if (view.news.some((n) => n.kind === 'spy_caught' && view.tick - n.tick < ALERT_TICKS) && run('counter_spy')) return;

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
