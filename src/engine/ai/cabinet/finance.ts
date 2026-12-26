/** The Finance Minister's program: a budget that follows the requests, and grants from what the treasury can spare. */
import { DEFAULT_SHARES, GRANT_MAX, MONEY_ASK_CREDITS, PURSE_MAX, SERVICE_CHAIRS, chairIndex } from '@/config/theatre';
import type { ChairContext } from './index';

/** The treasury keeps this much. */
const RESERVE = 1_500;
/** What a service with an open request gets on top, in percent of the income. */
const REQUEST_BONUS = 8;
const SURPLUS_GRANT = 500;
/** A service with this much unspent passes half of its share on to the others. */
const RICH_PURSE = 3_000;

function spread(shares: readonly number[], rich: readonly boolean[]): number[] {
  const poor = rich.filter((r) => !r).length;
  if (poor === 0 || poor === rich.length) return [...shares];
  const given = shares.reduce((n, s, i) => n + (rich[i] ? s - (s >> 1) : 0), 0);
  return shares.map((s, i) => (rich[i] ? s >> 1 : s + Math.floor(given / poor)));
}

export function thinkFinance({ view, issue }: ChairContext): void {
  const rich = SERVICE_CHAIRS.map((c) => view.purses[chairIndex(c)] >= RICH_PURSE);
  const wanted = spread(budgetFor(new Set(view.requests.map((r) => r.chair))), rich);
  if (wanted.some((n, i) => n !== view.shares[i])) issue({ type: 'SET_BUDGET', shares: wanted });

  const asked = view.requests.find((r) => r.ask === 'money');
  if (asked) {
    if (view.treasury >= MONEY_ASK_CREDITS) issue({ type: 'GRANT_FUNDS', chair: asked.forChair, amount: MONEY_ASK_CREDITS });
    return;
  }
  if (view.treasury < RESERVE + SURPLUS_GRANT) return;
  const poorest = SERVICE_CHAIRS.reduce((a, b) => (view.purses[chairIndex(b)] < view.purses[chairIndex(a)] ? b : a));
  if (view.purses[chairIndex(poorest)] < PURSE_MAX) issue({ type: 'GRANT_FUNDS', chair: poorest, amount: Math.min(GRANT_MAX, view.treasury - RESERVE) });
}

/** The usual shares, with more for the services that were asked for something; the others pay for it evenly. */
function budgetFor(asked: ReadonlySet<number>): number[] {
  const busy = SERVICE_CHAIRS.map((c) => asked.has(c));
  const n = busy.filter(Boolean).length;
  if (n === 0 || n === busy.length) return [...DEFAULT_SHARES];
  const free = 100 - DEFAULT_SHARES.reduce((a, b) => a + b, 0);
  const cut = Math.max(0, Math.ceil((n * REQUEST_BONUS - free) / (busy.length - n)));
  return DEFAULT_SHARES.map((share, i) => (busy[i] ? share + Math.min(REQUEST_BONUS, Math.floor((cut * (busy.length - n) + free) / n)) : Math.max(0, share - cut)));
}
