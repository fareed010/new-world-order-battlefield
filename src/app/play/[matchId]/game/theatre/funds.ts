/** What this person gave which service, so that the same gift is not offered again and again: who runs dry a second time gets a larger share for good. Pure but for its memory. */
import { SERVICE_CHAIRS } from '@/config/theatre';
import type { LocalCommand } from '@/engine';
import { purseOf, type Crisis, type Funds } from './view';

/** A service that runs dry this short a time after a gift gets a larger share instead, and no second gift. */
const GIFT_TICKS = 1_800;
/** A raise is given so long to work, and is not taken back meanwhile for somebody else. */
const RAISE_TICKS = 1_800;
/** Percent of the income more for a service that runs dry, and the most the lit step gives to one. */
const RAISE = 8;
const SHARE_MOST = 36;
/** The treasury keeps this much for neighbours and requests, and no service is brought below this. */
const TREASURY_KEEPS = 15;
const SHARE_LEAST = 4;

export class FundsMemory implements Funds {
  readonly given = new Map<number, number>();
  readonly raised = new Map<number, number>();

  order(c: Crisis, cmd: LocalCommand): void {
    if (cmd.type === 'GRANT_FUNDS') this.given.set(cmd.chair, c.view.tick);
    else if (cmd.type === 'SET_BUDGET') SERVICE_CHAIRS.forEach((chair, i) => cmd.shares[i] > c.view.shares[i] && this.raised.set(chair, c.view.tick));
  }
}

const isSoon = (c: Crisis, at: number | undefined, ticks: number): boolean => at !== undefined && c.view.tick - at < ticks;
/** This person gave it money a moment ago. */
export const isFresh = (c: Crisis, chair: number): boolean => isSoon(c, c.funds?.given.get(chair), GIFT_TICKS);

/** The shares with more for one service: from what the treasury keeps, then from whoever has the most unspent and was not raised himself. Null when it was raised a moment ago or there is nothing worth moving. */
export function raisedShares(c: Crisis, chair: number): number[] | null {
  const i = SERVICE_CHAIRS.indexOf(chair);
  if (i < 0 || isSoon(c, c.funds?.raised.get(chair), RAISE_TICKS)) return null;
  const shares = [...c.view.shares];
  const want = Math.min(RAISE, SHARE_MOST - shares[i]);
  if (want < RAISE / 2) return null;
  let kept = 100 - shares.reduce((a, b) => a + b, 0);
  const givers = SERVICE_CHAIRS.map((_, k) => k).filter((k) => k !== i && !isSoon(c, c.funds?.raised.get(SERVICE_CHAIRS[k]), RAISE_TICKS)).sort((a, b) => purseOf(c, SERVICE_CHAIRS[b]) - purseOf(c, SERVICE_CHAIRS[a]) || a - b);
  let got = 0;
  for (; got < want; got++) {
    if (kept > TREASURY_KEEPS) kept--;
    else {
      const from = givers.find((k) => shares[k] > SHARE_LEAST);
      if (from === undefined) break;
      shares[from]--;
    }
  }
  shares[i] += got;
  return got >= RAISE / 2 ? shares : null;
}
