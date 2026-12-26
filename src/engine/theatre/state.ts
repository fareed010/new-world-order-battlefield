/** The state of a World Crisis beside SimState (docs/theatre-design.md, section 15). All of it is hashed; nobody outside this folder sees it. */
import { DEFAULT_SHARES, STOCK_IDS, TREASURY_INDEX, WILL_CAUSES, WILL_START, type AskId, type GrantLevel, type TheatreDefinition } from '@/config/theatre';
import type { EntityId, TilePos } from '@/shared/types';
import { hashInt } from '../math';

export interface SideState {
  /** By chair index; the treasury is PlayerState.credits, so the Finance Minister's entry stays 0. */
  purses: number[];
  /** Percent of the income, in the order of SERVICE_CHAIRS. */
  shares: number[];
  /** In the order of STOCK_IDS. */
  stock: number[];
  /** The chair whose production is hurried, or 0. */
  priority: number;
  will: number;
  /** What it lost by cause, in the order of WILL_CAUSES. */
  willLost: number[];
  /** What the last payday brought. */
  income: number;
  /** Structures this side bought, by id. */
  bought: EntityId[];
  /** By chair index: when a request for money last brought any, or -1. */
  moneyAskAt: number[];
}

/** One neutral state, by side index. */
export interface StateState {
  standing: [number, number];
  grant: [GrantLevel, GrantLevel];
  pact: [boolean, boolean];
}

export interface ChairRequest {
  readonly id: number;
  readonly side: number;
  readonly chair: number;
  readonly ask: AskId;
  readonly target: TilePos;
  /** Index into SimState.seats. */
  readonly fromSeat: number;
  /** 'money': whose purse. */
  readonly forChair: number;
  readonly tick: number;
}

export interface TheatreState {
  readonly def: TheatreDefinition;
  readonly sides: [SideState, SideState];
  /** In the order of def.states. */
  readonly states: StateState[];
  /** By lane, a bit for each side it is closed to. */
  readonly closed: number[];
  requests: ChairRequest[];
  nextId: number;
}

export function createTheatreState(def: TheatreDefinition): TheatreState {
  const side = (i: 0 | 1): SideState => ({
    purses: def.sides[i].purses.map((n, chair) => (chair === TREASURY_INDEX ? 0 : n)),
    shares: [...DEFAULT_SHARES],
    stock: STOCK_IDS.map((id) => def.sides[i].stock[id] ?? 0),
    priority: 0,
    will: WILL_START,
    willLost: WILL_CAUSES.map(() => 0),
    income: 0,
    bought: [],
    moneyAskAt: def.sides[i].purses.map(() => -1),
  });
  const grantOf = (stateId: string, i: 0 | 1): GrantLevel => def.sides[i].startGrants.find((g) => g.stateId === stateId)?.level ?? 0;
  return {
    def,
    sides: [side(0), side(1)],
    states: def.states.map((s) => ({ standing: [s.standing[0], s.standing[1]], grant: [grantOf(s.id, 0), grantOf(s.id, 1)], pact: [false, false] })),
    closed: def.lanes.map(() => 0),
    requests: [],
    nextId: 1,
  };
}

export function hashTheatre(s: TheatreState, start: number, strHash: (s: string) => number): number {
  let h = hashInt(hashInt(start, 0x5443), s.nextId);
  const all = (list: readonly number[]) => {
    h = hashInt(h, list.length);
    for (const n of list) h = hashInt(h, n);
  };
  for (const p of s.sides) {
    all(p.purses);
    all(p.shares);
    all(p.stock);
    h = hashInt(hashInt(hashInt(h, p.priority), p.will), p.income);
    all(p.willLost);
    all(p.bought);
    all(p.moneyAskAt);
  }
  for (const n of s.states) all([...n.standing, ...n.grant, n.pact[0] ? 1 : 0, n.pact[1] ? 1 : 0]);
  all(s.closed);
  h = hashInt(h, s.requests.length);
  for (const r of s.requests) {
    all([r.id, r.side, r.chair, r.target.x, r.target.y, r.fromSeat, r.forChair, r.tick]);
    h = hashInt(h, strHash(r.ask));
  }
  return h;
}
