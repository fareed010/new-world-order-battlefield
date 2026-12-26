/** What one side may know of a World Crisis. Screens, sound and bots read this and never the state itself. */
import { CHAIR_ORDER, STOCK_IDS, TREASURY_INDEX, type GrantLevel, type StockId, type TheatreDefinition } from '@/config/theatre';
import type { PlayerId, Tick } from '@/shared/types';
import type { SeatState } from '../types';
import type { IncomeLine } from './money';
import type { TheatreNews } from './news';
import type { ChairRequest, TheatreState } from './state';

export interface ChairView {
  chair: number;
  seatId: PlayerId;
  name: string;
  bot: boolean;
}

export interface TheatreView {
  readonly tick: Tick;
  readonly def: TheatreDefinition;
  /** 0 or 1: the index in def.sides, in SimState.players and in every pair below. */
  readonly side: 0 | 1;
  readonly chairs: readonly ChairView[];
  readonly treasury: number;
  /** By chair index; the Finance Minister's is the treasury. */
  readonly purses: readonly number[];
  readonly shares: readonly number[];
  readonly income: readonly IncomeLine[];
  readonly stock: Readonly<Record<StockId, number>>;
  readonly priority: number;
  readonly moneyAskAt: readonly number[];
  /** Both sides' will to fight; public. */
  readonly will: readonly [number, number];
  readonly willLost: readonly [readonly number[], readonly number[]];
  readonly states: readonly { readonly id: string; readonly name: string; readonly standing: readonly [number, number]; readonly grant: readonly [GrantLevel, GrantLevel]; readonly pact: readonly [boolean, boolean] }[];
  readonly lanes: readonly { readonly id: string; readonly name: string; readonly closed: readonly [boolean, boolean] }[];
  /** Open requests to the own side's chairs. */
  readonly requests: readonly ChairRequest[];
  readonly news: readonly TheatreNews[];
}

export function buildView(s: TheatreState, side: 0 | 1, tick: Tick, treasury: number, seats: readonly SeatState[], income: readonly IncomeLine[], news: readonly TheatreNews[]): TheatreView {
  const own = s.sides[side];
  const holders = seats.filter((q) => q.active && q.nationIndex === side);
  return {
    tick,
    def: s.def,
    side,
    chairs: CHAIR_ORDER.flatMap((chair) => {
      const q = holders.find((o) => (o.roles & chair) !== 0);
      return q ? [{ chair, seatId: q.id, name: q.name, bot: q.kind === 'ai' }] : [];
    }),
    treasury,
    purses: own.purses.map((n, i) => (i === TREASURY_INDEX ? treasury : n)),
    shares: [...own.shares],
    income,
    stock: Object.fromEntries(STOCK_IDS.map((id, i) => [id, own.stock[i]])) as Record<StockId, number>,
    priority: own.priority,
    moneyAskAt: [...own.moneyAskAt],
    will: [s.sides[0].will, s.sides[1].will],
    willLost: [[...s.sides[0].willLost], [...s.sides[1].willLost]],
    states: s.states.map((n, i) => ({ id: s.def.states[i].id, name: s.def.states[i].name, standing: [...n.standing], grant: [...n.grant], pact: [...n.pact] })),
    lanes: s.def.lanes.map((l, i) => ({ id: l.id, name: l.name, closed: [(s.closed[i] & 1) !== 0, (s.closed[i] & 2) !== 0] })),
    requests: s.requests.filter((r) => r.side === side),
    news: news.filter((n) => n.side === side || n.side === -1),
  };
}
