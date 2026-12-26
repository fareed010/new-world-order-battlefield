/** The state of a World Crisis beside SimState (docs/theatre-design.md, section 15). All of it is hashed; nobody outside this folder sees it. */
import {
  AIM_CHOICE_TICKS,
  AIM_IDS,
  DEFAULT_SHARES,
  FIRE_POLICIES,
  FLIGHT_KINDS,
  HYPERSONIC_READY_TICKS,
  STOCK_IDS,
  TREASURY_INDEX,
  WILL_CAUSES,
  WILL_START,
  type AimId,
  type AskId,
  type FirePolicy,
  type FlightKind,
  type GrantLevel,
  type PeaceTerms,
  type StockId,
  type TheatreDefinition,
} from '@/config/theatre';
import type { EntityId, TilePos } from '@/shared/types';
import { hashInt } from '../math';
import { Mulberry32 } from '../prng';

export type SideIndex = 0 | 1;
export const SIDES: readonly SideIndex[] = [0, 1];
export const otherSide = (side: SideIndex): SideIndex => (side === 0 ? 1 : 0);

/** 'ready' = being prepared, 'loiter' = circling over its target, 'back' = on the way home. */
export type FlightPhase = 'ready' | 'out' | 'loiter' | 'back';

/** A group of equal munitions or aircraft moving together (section 9). */
export interface Flight {
  readonly id: number;
  readonly kind: FlightKind;
  readonly side: SideIndex;
  /** Where it started and where it wants to return to; -1 = the homeland. */
  readonly sourceId: EntityId;
  /** Alive now, and at the start. */
  count: number;
  readonly launched: number;
  phase: FlightPhase;
  /** This leg in subtiles; the position is derived from it (flightPosition). */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  legStart: number;
  legEnd: number;
  /** When it is over its target: the end of its last leg out. */
  arriveAt: number;
  via: TilePos | null;
  target: TilePos;
  targetId: EntityId | null;
  loiterUntil: number;
  /** By side index: that side knows where it is before this tick. */
  readonly trackedUntil: [number, number];
  /** Those it is aimed at have been warned. */
  warned: boolean;
  /** Volleys of a patrol. */
  shots: number;
}

/** Aircraft that landed and are made ready. */
export interface Returning {
  readonly item: StockId;
  readonly count: number;
  readonly readyAt: number;
}

/** What a side knows of an enemy: where and in what state it was last seen. */
export interface Contact {
  readonly id: EntityId;
  readonly typeId: string;
  /** Its middle tile. */
  x: number;
  y: number;
  tick: number;
  hpPct: number;
  /** A base that stands since the start: known to all, and never forgotten. */
  readonly site: boolean;
}

/** People of a lost aircraft, waiting to be found. */
export interface Crew {
  readonly id: number;
  readonly side: SideIndex;
  readonly x: number;
  readonly y: number;
  readonly untilTick: number;
}

export interface Minefield {
  readonly id: number;
  readonly side: SideIndex;
  readonly x: number;
  readonly y: number;
  left: number;
}

/** A boat on its way to lay a field. */
export interface MineOrder {
  readonly unitId: EntityId;
  readonly side: SideIndex;
  readonly x: number;
  readonly y: number;
}

export interface PeaceOffer {
  readonly side: SideIndex;
  readonly terms: PeaceTerms;
  readonly untilTick: number;
}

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
  policy: FirePolicy;
  aim: AimId | null;
  /** When it was chosen, and until when the next must be. */
  aimSetAt: number;
  aimDueAt: number;
  /** By the index of AIM_IDS: ticks it was fulfilled while it was the aim. */
  aimTicks: number[];
  /** Bits by the index of AIM_IDS: reached, and known to the enemy. */
  aimsDone: number;
  aimsKnown: number;
  /** Worth of what it began to strike with, and of what it lost of that kind. */
  strikeStart: number;
  strikeLost: number;
  /** What exports and pacts brought at the start. */
  tradeStart: number;
  hyperReadyAt: number;
  /** By id. */
  contacts: Contact[];
  returning: Returning[];
  /** The last offer of peace this side made, or -1. */
  peaceAt: number;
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
  readonly prng: Mulberry32;
  readonly sides: [SideState, SideState];
  /** In the order of def.states. */
  readonly states: StateState[];
  /** By lane, a bit for each side it is closed to. */
  readonly closed: number[];
  requests: ChairRequest[];
  /** By id. */
  flights: Flight[];
  crews: Crew[];
  minefields: Minefield[];
  mineOrders: MineOrder[];
  offers: PeaceOffer[];
  nextId: number;
}

export function createTheatreState(def: TheatreDefinition, matchSeed: number): TheatreState {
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
    policy: 'save',
    aim: null,
    aimSetAt: -1,
    aimDueAt: AIM_CHOICE_TICKS,
    aimTicks: AIM_IDS.map(() => 0),
    aimsDone: 0,
    aimsKnown: 0,
    strikeStart: 0,
    strikeLost: 0,
    tradeStart: 0,
    hyperReadyAt: HYPERSONIC_READY_TICKS,
    contacts: [],
    returning: [],
    peaceAt: -1,
  });
  const grantOf = (stateId: string, i: 0 | 1): GrantLevel => def.sides[i].startGrants.find((g) => g.stateId === stateId)?.level ?? 0;
  return {
    def,
    prng: new Mulberry32((matchSeed ^ 0x54484541) >>> 0),
    sides: [side(0), side(1)],
    states: def.states.map((s) => ({ standing: [s.standing[0], s.standing[1]], grant: [grantOf(s.id, 0), grantOf(s.id, 1)], pact: [false, false] })),
    closed: def.lanes.map(() => 0),
    requests: [],
    flights: [],
    crews: [],
    minefields: [],
    mineOrders: [],
    offers: [],
    nextId: 1,
  };
}

const FLIGHT_PHASES: readonly FlightPhase[] = ['ready', 'out', 'loiter', 'back'];

export function hashTheatre(s: TheatreState, start: number, strHash: (s: string) => number): number {
  let h = hashInt(hashInt(hashInt(start, 0x5443), s.nextId), s.prng.state);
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
    all([FIRE_POLICIES.indexOf(p.policy), p.aim === null ? -1 : AIM_IDS.indexOf(p.aim), p.aimSetAt, p.aimDueAt, p.aimsDone, p.aimsKnown, p.strikeStart, p.strikeLost, p.tradeStart, p.hyperReadyAt, p.peaceAt]);
    all(p.aimTicks);
    h = hashInt(h, p.contacts.length);
    for (const c of p.contacts) all([c.id, c.x, c.y, c.tick, c.hpPct, c.site ? 1 : 0]);
    h = hashInt(h, p.returning.length);
    for (const r of p.returning) all([STOCK_IDS.indexOf(r.item), r.count, r.readyAt]);
  }
  for (const n of s.states) all([...n.standing, ...n.grant, n.pact[0] ? 1 : 0, n.pact[1] ? 1 : 0]);
  all(s.closed);
  h = hashInt(h, s.requests.length);
  for (const r of s.requests) {
    all([r.id, r.side, r.chair, r.target.x, r.target.y, r.fromSeat, r.forChair, r.tick]);
    h = hashInt(h, strHash(r.ask));
  }
  h = hashInt(h, s.flights.length);
  for (const f of s.flights) {
    all([f.id, FLIGHT_KINDS.indexOf(f.kind), f.side, f.sourceId, f.count, f.launched, FLIGHT_PHASES.indexOf(f.phase), f.x0, f.y0, f.x1, f.y1, f.legStart, f.legEnd, f.arriveAt]);
    all([f.via?.x ?? -1, f.via?.y ?? -1, f.target.x, f.target.y, f.targetId ?? -1, f.loiterUntil, ...f.trackedUntil, f.warned ? 1 : 0, f.shots]);
  }
  h = hashInt(h, s.crews.length);
  for (const c of s.crews) all([c.id, c.side, c.x, c.y, c.untilTick]);
  h = hashInt(h, s.minefields.length);
  for (const m of s.minefields) all([m.id, m.side, m.x, m.y, m.left]);
  h = hashInt(h, s.mineOrders.length);
  for (const m of s.mineOrders) all([m.unitId, m.side, m.x, m.y]);
  h = hashInt(h, s.offers.length);
  for (const o of s.offers) all([o.side, o.terms === 'truce' ? 0 : 1, o.untilTick]);
  return h;
}
