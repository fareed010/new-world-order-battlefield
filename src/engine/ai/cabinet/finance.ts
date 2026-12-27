/** The Finance Minister's program: a budget that follows the requests, and grants from what the treasury can spare. */
import { AID_TIERS, CHAIR_FINANCE, DEALS, DEFAULT_SHARES, GRANT_MAX, LANE_CLOSE_WEIGHT, MONEY_ASK_CREDITS, PURSE_MAX, SERVICE_CHAIRS, chairIndex } from '@/config/theatre';
import { courted, may } from './court';
import type { DealView } from '../../theatre/view';
import type { TilePos } from '@/shared/types';
import type { ChairContext } from './index';

/** The treasury keeps this much. */
const RESERVE = 600;
/** What a service that asked for money gets on top, in percent of the income. To be asked for help brings none: a talkative President would starve the Defence Minister. */
const REQUEST_BONUS = 8;
const SURPLUS_GRANT = 500;
/** Aid leaves this much for a service that asks. */
const AID_KEEPS = 300;
/** A service with this much unspent, more than anything costs that is bought again and again, passes its share on: half to the one that has the least, the rest to all others. */
const RICH_PURSE = 2_700;

function spread(shares: readonly number[], purses: readonly number[]): number[] {
  const rich = purses.map((n) => n >= RICH_PURSE);
  const poor = rich.filter((r) => !r).length;
  if (poor === 0 || poor === rich.length) return [...shares];
  const given = shares.reduce((n, s, i) => n + (rich[i] ? s : 0), 0);
  const poorest = purses.indexOf(Math.min(...purses));
  return shares.map((s, i) => (rich[i] ? 0 : s + Math.floor((given - (given >> 1)) / poor) + (i === poorest ? given >> 1 : 0)));
}

export function thinkFinance(ctx: ChairContext): void {
  const { view, issue } = ctx;
  const wanted = spread(
    budgetFor(new Set(view.requests.filter((r) => r.ask === 'money').map((r) => r.forChair))),
    SERVICE_CHAIRS.map((c) => view.purses[chairIndex(c)]),
  );
  if (wanted.some((n, i) => n !== view.shares[i])) issue({ type: 'SET_BUDGET', shares: wanted });

  const route = convoyRoute(ctx);
  if (route) issue({ type: 'RUN_OP', op: 'convoy', target: route });

  const deal = view.deals.find((d) => worthIt(ctx, d));
  if (deal) issue({ type: 'ACCEPT_DEAL', dealId: deal.id });

  const asked = view.requests.find((r) => r.ask === 'money');
  if (asked) {
    if (view.treasury >= MONEY_ASK_CREDITS) issue({ type: 'GRANT_FUNDS', chair: asked.forChair, amount: MONEY_ASK_CREDITS });
    return;
  }
  if (neighbours(ctx) || view.treasury < RESERVE + SURPLUS_GRANT) return;
  const poorest = SERVICE_CHAIRS.reduce((a, b) => (view.purses[chairIndex(b)] < view.purses[chairIndex(a)] ? b : a));
  if (view.purses[chairIndex(poorest)] < PURSE_MAX) issue({ type: 'GRANT_FUNDS', chair: poorest, amount: Math.min(GRANT_MAX, view.treasury - RESERVE) });
}

/** The lane that pays most among those where no enemy ship is known; a lane he is in may be shut before the convoy is through. */
function convoyRoute(ctx: ChairContext): TilePos | null {
  const { view } = ctx;
  const quiet = view.def.lanes
    .filter((l, i) => view.lanes[i].forces[1 - view.side].ships < LANE_CLOSE_WEIGHT && may(ctx, { type: 'RUN_OP', op: 'convoy', target: { x: l.x, y: l.y } }))
    .sort((a, b) => b.convoy - a.convoy)[0];
  return quiet ? { x: quiet.x, y: quiet.y } : null;
}

/** Below this much in all purses together money now is worth more than money later. */
const POOR = 2_500;
/** Whether the Finance Minister says yes to this. */
export function worthIt(ctx: ChairContext, d: DealView): boolean {
  const { view } = ctx;
  const spec = DEALS[d.deal];
  if (spec.chair !== CHAIR_FINANCE || !may(ctx, { type: 'ACCEPT_DEAL', dealId: d.id })) return false;
  if (spec.now < 0) return view.treasury + spec.now >= 200;
  return view.purses.reduce((a, b) => a + b, 0) < POOR && view.dues.every((o) => o.credits > 0);
}

/** Trade with whoever will, and aid for the state the side works on, when it is enough to win it or money lies idle. True when money was spent. */
function neighbours(ctx: ChairContext): boolean {
  const { view, issue } = ctx;
  const partner = view.states.filter((n) => may(ctx, { type: 'TRADE_PACT', stateId: n.id, on: true })).sort((a, b) => b.standing[view.side] - a.standing[view.side])[0];
  if (partner) issue({ type: 'TRADE_PACT', stateId: partner.id, on: true });
  const next = courted(ctx, CHAIR_FINANCE);
  if (!next) return false;
  const enough = AID_TIERS.findIndex((t) => t.standing >= next.missing);
  const tier = enough >= 0 ? enough : view.treasury >= RESERVE + AID_TIERS[0].cost ? 0 : -1;
  if (tier < 0 || view.treasury < AID_TIERS[tier].cost + AID_KEEPS || !may(ctx, { type: 'SEND_AID', stateId: next.id, tier })) return false;
  issue({ type: 'SEND_AID', stateId: next.id, tier });
  return true;
}

/** The usual shares, with more for the services that asked for money; the others pay for it evenly. */
function budgetFor(asked: ReadonlySet<number>): number[] {
  const busy = SERVICE_CHAIRS.map((c) => asked.has(c));
  const n = busy.filter(Boolean).length;
  if (n === 0 || n === busy.length) return [...DEFAULT_SHARES];
  const free = 100 - DEFAULT_SHARES.reduce((a, b) => a + b, 0);
  const cut = Math.max(0, Math.ceil((n * REQUEST_BONUS - free) / (busy.length - n)));
  return DEFAULT_SHARES.map((share, i) => (busy[i] ? share + Math.min(REQUEST_BONUS, Math.floor((cut * (busy.length - n) + free) / n)) : Math.max(0, share - cut)));
}
