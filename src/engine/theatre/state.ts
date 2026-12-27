/** The state of a World Crisis beside SimState (docs/theatre-design.md, section 15). All of it is hashed; nobody outside this folder sees it. */
import {
  AIM_CHOICE_TICKS,
  AIM_IDS,
  DEAL_IDS,
  DEFAULT_SHARES,
  FIRE_POLICIES,
  FLIGHT_KINDS,
  HYPERSONIC_READY_TICKS,
  OP_IDS,
  QUARREL,
  STOCK_IDS,
  TREASURY_INDEX,
  UPKEEP,
  WILL_CAUSES,
  WILL_START,
  type AimId,
  type AskId,
  type DealId,
  type FirePolicy,
  type FlightKind,
  type GrantLevel,
  type OpId,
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
  /** 'raid_helo': the operation whose team is aboard. */
  readonly opId?: number;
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

/** Work of the Special Forces or of Intelligence under way (section 12). */
export interface Operation {
  readonly id: number;
  readonly op: OpId;
  readonly side: SideIndex;
  /** By index in def.states, or -1. */
  readonly state: number;
  /** An enemy structure, or the crew to be found. */
  readonly targetId: number | null;
  readonly target: TilePos;
  readonly startTick: number;
  /** When it is decided. */
  readonly endTick: number;
}

/** A place a side sees all of: a team on the ground, or a satellite overhead. */
export interface Watch {
  readonly side: SideIndex;
  readonly x: number;
  readonly y: number;
  readonly radiusTiles: number;
  /** People on the ground: only they guide a strike. */
  readonly team: boolean;
  readonly untilTick: number;
}

/** A false launcher. The enemy has a contact with this id, which no entity has. */
export interface Decoy {
  readonly id: number;
  readonly side: SideIndex;
  readonly x: number;
  readonly y: number;
  readonly untilTick: number;
}

/** An enemy the side follows and whose place it gives its missiles. */
export interface Mark {
  readonly side: SideIndex;
  readonly id: EntityId;
  readonly untilTick: number;
}

/** A neighbour's question to a side, open until a tick. */
export interface Deal {
  readonly id: number;
  readonly side: SideIndex;
  readonly deal: DealId;
  /** By index in def.states. */
  readonly state: number;
  readonly untilTick: number;
}

/** Money that a deal brings or takes later. */
export interface Due {
  readonly side: SideIndex;
  readonly state: number;
  readonly credits: number;
  readonly tick: number;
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
  /** What is left of the line for interceptors and repairs. */
  upkeep: number;
  /** What it still owes a lender it could not pay. */
  debt: number;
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
  /** When it last came nearer. */
  aimMovedAt: number;
  /** The fewest tenths of its strength the carrier was seen at. */
  carrierTenths: number;
  /** By the index of AIM_IDS: ticks it was fulfilled while it was the aim. */
  aimTicks: number[];
  /** Bits by the index of AIM_IDS: reached, and known to the enemy. */
  aimsDone: number;
  aimsKnown: number;
  /** Worth of what it began to strike with, and of what it lost of that kind. */
  strikeStart: number;
  strikeLost: number;
  hyperReadyAt: number;
  /** By id. */
  contacts: Contact[];
  returning: Returning[];
  /** The last offer of peace this side made, or -1. */
  peaceAt: number;
  /** Its counter-spies are at work until this tick. */
  guardUntil: number;
  /** The next satellite, no earlier than this. */
  satelliteAt: number;
  /** The place whose batteries are on alert, and until when; -1 = none yet. */
  alert: { x: number; y: number; untilTick: number };
  /** The place where its troops dug in, likewise. */
  dugIn: { x: number; y: number; untilTick: number };
  /** By the index of OP_IDS: what costs nothing can be ordered again from here on. */
  opAt: number[];
}

/** One neutral state, by side index. */
export interface StateState {
  /** Where its standing began in this match, and drifts back to. */
  home: [number, number];
  standing: [number, number];
  grant: [GrantLevel, GrantLevel];
  pact: [boolean, boolean];
  /** The tick the grant ends, or -1 while nothing speaks against it. */
  endsAt: [number, number];
  /** When its bases were opened to a side, or -1. */
  givenAt: [number, number];
  /** Forces of a side whose base grant ended may still leave until this tick. */
  leaveBy: [number, number];
  /** Envoys sent so far, and when the one on the way arrives, or -1. */
  envoys: [number, number];
  envoyAt: [number, number];
  /** The last aid and the last warning, or -1. */
  aidAt: [number, number];
  warnAt: [number, number];
  /** When it has built its destroyed bases again, or -1. */
  rebuildAt: number;
  /** Standing taken for strikes on guests and flights without leave since the last whole minute. */
  grudge: [number, number];
}

/** Whether a side may use the bases of a state now: it was let in, and one of them stands. */
export const isHost = (n: { readonly grant: readonly [GrantLevel, GrantLevel]; readonly rebuildAt: number }, side: SideIndex): boolean => n.grant[side] >= 2 && n.rebuildAt < 0;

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
  ops: Operation[];
  watches: Watch[];
  decoys: Decoy[];
  marks: Mark[];
  deals: Deal[];
  dues: Due[];
  /** Friends that will fall out with their side, by index in def.states, and when. */
  quarrels: { readonly state: number; readonly tick: number }[];
  nextId: number;
}

export function createTheatreState(def: TheatreDefinition, matchSeed: number): TheatreState {
  const side = (i: 0 | 1): SideState => ({
    purses: def.sides[i].purses.map((n, chair) => (chair === TREASURY_INDEX ? 0 : n)),
    shares: [...DEFAULT_SHARES],
    upkeep: UPKEEP.start,
    debt: 0,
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
    aimMovedAt: 0,
    carrierTenths: 10,
    aimTicks: AIM_IDS.map(() => 0),
    aimsDone: 0,
    aimsKnown: 0,
    strikeStart: 0,
    strikeLost: 0,
    hyperReadyAt: HYPERSONIC_READY_TICKS,
    contacts: [],
    returning: [],
    peaceAt: -1,
    guardUntil: 0,
    satelliteAt: 0,
    alert: { x: 0, y: 0, untilTick: -1 },
    dugIn: { x: 0, y: 0, untilTick: -1 },
    opAt: OP_IDS.map(() => 0),
  });
  const grantOf = (stateId: string, i: 0 | 1): GrantLevel => def.sides[i].startGrants.find((g) => g.stateId === stateId)?.level ?? 0;
  // A generator of its own: how the states stand moves no other die.
  const mood = new Mulberry32((matchSeed ^ 0x4d4f4f44) >>> 0);
  const spread = def.standingSpread ?? 0;
  const start = (n: number): number => (spread ? n + mood.nextInt(2 * spread + 1) - spread : n);
  const quarrel = new Mulberry32((matchSeed ^ 0x51554152) >>> 0);
  const quarrels = SIDES.flatMap((i) => {
    const firm = def.states.flatMap((n, k) => (!n.swing && !n.wary && n.standing[i] > n.standing[otherSide(i)] ? [k] : []));
    const tick = QUARREL.from + quarrel.nextInt(QUARREL.spread);
    return firm.length ? [{ state: firm[quarrel.nextInt(firm.length)], tick }] : [];
  });
  return {
    def,
    quarrels,
    prng: new Mulberry32((matchSeed ^ 0x54484541) >>> 0),
    sides: [side(0), side(1)],
    states: def.states.map((s) => {
      const home: [number, number] = [start(s.standing[0]), start(s.standing[1])];
      return { home, standing: [home[0], home[1]], grant: [grantOf(s.id, 0), grantOf(s.id, 1)], pact: [false, false], endsAt: [-1, -1], givenAt: [grantOf(s.id, 0) >= 2 ? 0 : -1, grantOf(s.id, 1) >= 2 ? 0 : -1], leaveBy: [0, 0], envoys: [0, 0], envoyAt: [-1, -1], aidAt: [-1, -1], warnAt: [-1, -1], grudge: [0, 0], rebuildAt: -1 };
    }),
    closed: def.lanes.map(() => 0),
    requests: [],
    flights: [],
    crews: [],
    minefields: [],
    mineOrders: [],
    offers: [],
    ops: [],
    watches: [],
    decoys: [],
    marks: [],
    deals: [],
    dues: [],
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
    all([FIRE_POLICIES.indexOf(p.policy), p.aim === null ? -1 : AIM_IDS.indexOf(p.aim), p.aimSetAt, p.aimDueAt, p.aimsDone, p.aimsKnown, p.strikeStart, p.strikeLost, p.hyperReadyAt, p.peaceAt, p.guardUntil, p.satelliteAt, p.aimMovedAt, p.carrierTenths, p.alert.x, p.alert.y, p.alert.untilTick, p.upkeep, p.debt, p.dugIn.x, p.dugIn.y, p.dugIn.untilTick]);
    all(p.opAt);
    all(p.aimTicks);
    h = hashInt(h, p.contacts.length);
    for (const c of p.contacts) all([c.id, c.x, c.y, c.tick, c.hpPct, c.site ? 1 : 0]);
    h = hashInt(h, p.returning.length);
    for (const r of p.returning) all([STOCK_IDS.indexOf(r.item), r.count, r.readyAt]);
  }
  for (const n of s.states) all([...n.home, ...n.standing, ...n.grant, n.pact[0] ? 1 : 0, n.pact[1] ? 1 : 0, ...n.endsAt, ...n.givenAt, ...n.leaveBy, ...n.envoys, ...n.envoyAt, ...n.aidAt, ...n.warnAt, ...n.grudge, n.rebuildAt]);
  all(s.closed);
  h = hashInt(h, s.requests.length);
  for (const r of s.requests) {
    all([r.id, r.side, r.chair, r.target.x, r.target.y, r.fromSeat, r.forChair, r.tick]);
    h = hashInt(h, strHash(r.ask));
  }
  h = hashInt(h, s.flights.length);
  for (const f of s.flights) {
    all([f.id, FLIGHT_KINDS.indexOf(f.kind), f.side, f.sourceId, f.count, f.launched, FLIGHT_PHASES.indexOf(f.phase), f.x0, f.y0, f.x1, f.y1, f.legStart, f.legEnd, f.arriveAt]);
    all([f.via?.x ?? -1, f.via?.y ?? -1, f.target.x, f.target.y, f.targetId ?? -1, f.loiterUntil, ...f.trackedUntil, f.warned ? 1 : 0, f.shots, f.opId ?? -1]);
  }
  h = hashInt(h, s.crews.length);
  for (const c of s.crews) all([c.id, c.side, c.x, c.y, c.untilTick]);
  h = hashInt(h, s.minefields.length);
  for (const m of s.minefields) all([m.id, m.side, m.x, m.y, m.left]);
  h = hashInt(h, s.mineOrders.length);
  for (const m of s.mineOrders) all([m.unitId, m.side, m.x, m.y]);
  h = hashInt(h, s.offers.length);
  for (const o of s.offers) all([o.side, o.terms === 'truce' ? 0 : 1, o.untilTick]);
  h = hashInt(h, s.ops.length);
  for (const o of s.ops) all([o.id, OP_IDS.indexOf(o.op), o.side, o.state, o.targetId ?? -1, o.target.x, o.target.y, o.startTick, o.endTick]);
  h = hashInt(h, s.watches.length);
  for (const w of s.watches) all([w.side, w.x, w.y, w.radiusTiles, w.untilTick, w.team ? 1 : 0]);
  h = hashInt(h, s.decoys.length);
  for (const d of s.decoys) all([d.id, d.side, d.x, d.y, d.untilTick]);
  h = hashInt(h, s.marks.length);
  for (const m of s.marks) all([m.side, m.id, m.untilTick]);
  h = hashInt(h, s.deals.length);
  for (const d of s.deals) all([d.id, d.side, DEAL_IDS.indexOf(d.deal), d.state, d.untilTick]);
  h = hashInt(h, s.dues.length);
  for (const d of s.dues) all([d.side, d.state, d.credits, d.tick]);
  h = hashInt(h, s.quarrels.length);
  for (const q of s.quarrels) all([q.state, q.tick]);
  return h;
}
