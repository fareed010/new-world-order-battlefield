/** Which neighbour a side works on: the President's envoys, the Finance Minister's aid and Intelligence all ask this. */
import { grantNeeds } from '@/config/theatre';
import type { TheatreOrder } from '../../theatre/Theatre';
import type { StateView } from '../../theatre/view';
import { asked, distSq } from './field';
import type { ChairContext } from './index';

/** Supply is worth this much less effort than the first base. */
const SUPPLY_PENALTY = 14;
/** A state this far from the war is worth one point of standing less. */
const TILES_A_POINT = 12;

export interface Courted {
  readonly id: string;
  /** Standing it takes to the next grant, or to keep the one that is ending. */
  readonly missing: number;
}

/** Whether the match would take this order from the bot now. */
export const may = ({ sim, seatId }: ChairContext, order: TheatreOrder): boolean => sim.theatreRefusal(seatId, order) === null;

/** What it is worth to win a neighbour from the other camp, in points of standing. */
const WOOED_BONUS = 22;

export function courted({ view, plan }: ChairContext, chair: number): Courted | null {
  const me = view.side;
  const wish = asked(view, chair, 'court');
  const siteOf = (n: StateView) => view.def.sites.find((s) => s.stateId === n.id && s.owner === null);
  let best: (Courted & { score: number }) | null = null;
  for (const n of view.states) {
    const site = siteOf(n);
    const spec = view.def.states.find((s) => s.id === n.id)!;
    const wooed = view.def.states[plan.wooed]?.id === n.id;
    if (!site || (n.grant[1 - me] >= 2 && !wooed)) continue;
    const ending = n.endsAt[me] >= 0;
    const level = ending ? n.grant[me] : n.grant[me] < 2 ? 2 : 3;
    const missing = grantNeeds(spec, level) - n.standing[me];
    if (missing <= 0) continue;
    let far = 0;
    while ((far + TILES_A_POINT) ** 2 <= distSq(site, view.def.lanes[0])) far += TILES_A_POINT;
    const near = wish && distSq(site, wish) <= 400 ? 200 : 0;
    const score = near + (ending ? 100 : 0) - missing - (level === 3 ? SUPPLY_PENALTY : 0) - far / TILES_A_POINT + (wooed ? WOOED_BONUS : 0);
    if (!best || score > best.score) best = { id: n.id, missing, score };
  }
  return best;
}
