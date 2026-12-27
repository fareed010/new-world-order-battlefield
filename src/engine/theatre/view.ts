/** What one side may know of a World Crisis. Screens, sound and bots read this and never the state itself. */
import { AIM_IDS, AIM_KNOWN_PCT, CHAIR_ORDER, LANE_CLOSE_WEIGHT, LANE_WEIGHTS, MINEFIELD_LANE_WEIGHT, MINES, STOCK_IDS, TREASURY_INDEX, type AimId, type DealId, type FirePolicy, type FlightKind, type GrantLevel, type OpId, type PeaceTerms, type StockId, type TheatreDefinition } from '@/config/theatre';
import type { EntityId, PlayerId, Tick, TilePos } from '@/shared/types';
import { SUBTILES_PER_TILE as S, type Entity, type SeatState } from '../types';
import { aimProgress } from './aims';
import type { IncomeLine, LaneForces } from './money';
import type { TheatreNews } from './news';
import { otherSide, type ChairRequest, type Contact, type Crew, type FlightPhase, type SideIndex, type TheatreState, type Watch } from './state';
import { envoyGain } from './states';

export interface ChairView {
  chair: number;
  seatId: PlayerId;
  name: string;
  bot: boolean;
}

/** A flight as a side knows it: all of its own, and of the enemy's what is on its sensors. flightPosition() says where it is. */
export interface FlightView {
  readonly id: number;
  readonly kind: FlightKind;
  readonly side: SideIndex;
  readonly own: boolean;
  readonly count: number;
  readonly launched: number;
  readonly phase: FlightPhase;
  /** This leg, in subtiles and ticks. */
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly legStart: number;
  readonly legEnd: number;
  readonly arriveAt: number;
  readonly via: TilePos | null;
  readonly target: TilePos;
  /** Only of the own ones, and of what is aimed at the side itself. */
  readonly targetId: EntityId | null;
  readonly loiterUntil: number;
}

export interface OfferView {
  readonly terms: PeaceTerms;
  readonly until: Tick;
}

export interface AimView {
  readonly id: AimId;
  /** 0..100. */
  readonly progress: number;
}

/** A neighbour as a side knows it. How it stands and what it grants is public; envoys and gifts are the side's own. */
export interface StateView {
  readonly id: string;
  readonly name: string;
  readonly standing: readonly [number, number];
  readonly grant: readonly [GrantLevel, GrantLevel];
  readonly pact: readonly [boolean, boolean];
  /** The tick each grant ends, or -1. */
  readonly endsAt: readonly [number, number];
  /** When the own envoy arrives, or -1, and what the next one to it would bring. */
  readonly envoyAt: number;
  readonly envoyGain: number;
  /** The last own aid and warning, or -1. */
  readonly aidAt: number;
  readonly warnAt: number;
  /** All its bases were destroyed, and they stand again at this tick; -1 = one stands. Until then it counts as nobody's host. */
  readonly rebuildAt: number;
}

/** A neighbour's question. */
export interface DealView {
  readonly id: number;
  readonly deal: DealId;
  readonly stateId: string;
  readonly until: Tick;
}

/** What one side has in a lane. Of the enemy: the ships that are known of, his minefields, against which all shipping is warned, and `more` when it takes unseen ones to explain that the lane is closed. */
export interface LaneForce {
  readonly weight: number;
  readonly ships: number;
  readonly fields: number;
  readonly more: boolean;
}

/** An own operation under way. */
export interface OpView {
  readonly id: number;
  readonly op: OpId;
  readonly stateId: string | null;
  readonly targetId: number | null;
  readonly target: TilePos;
  readonly startTick: number;
  readonly endTick: number;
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
  /** The own aim, its progress and when it can be changed; what is known of the enemy's. */
  readonly aim: AimView | null;
  readonly aimSetAt: number;
  /** When it last came nearer. */
  readonly aimMovedAt: number;
  readonly aims: readonly AimView[];
  readonly foeAim: AimView | null;
  /** The enemy's open offer of peace, and the own one. */
  readonly offer: OfferView | null;
  readonly ownOffer: OfferView | null;
  readonly peaceAt: number;
  readonly policy: FirePolicy;
  /** The tick the President's strike is ready. */
  readonly hyperReadyAt: number;
  readonly returning: readonly { readonly item: StockId; readonly count: number; readonly readyAt: number }[];
  readonly flights: readonly FlightView[];
  /** What is known of the enemy's launchers, ships and structures, by id. */
  readonly contacts: readonly Readonly<Contact>[];
  readonly crews: readonly Crew[];
  readonly minefields: readonly { readonly id: number; readonly side: SideIndex; readonly x: number; readonly y: number; readonly left: number }[];
  readonly states: readonly StateView[];
  readonly ops: readonly OpView[];
  /** Places the own teams and satellites see. */
  readonly watches: readonly Watch[];
  /** The own false launchers. */
  readonly decoys: readonly { readonly x: number; readonly y: number; readonly untilTick: number }[];
  /** The own counter-spies work until, and the next satellite can be asked for from. */
  readonly guardUntil: number;
  readonly satelliteAt: number;
  /** The place whose batteries are on alert, or null. */
  readonly alert: { readonly x: number; readonly y: number; readonly untilTick: number } | null;
  /** The place where the own troops dug in, or null, and by the index of OP_IDS when what costs nothing can be ordered again. */
  readonly dugIn: { readonly x: number; readonly y: number; readonly untilTick: number } | null;
  readonly opAt: readonly number[];
  /** The enemies the side follows, by entity id. */
  readonly marked: readonly EntityId[];
  /** What neighbours ask the side, and money that comes or goes later. */
  readonly deals: readonly DealView[];
  readonly dues: readonly { readonly stateId: string; readonly credits: number; readonly tick: number }[];
  readonly lanes: readonly { readonly id: string; readonly name: string; readonly closed: readonly [boolean, boolean]; readonly forces: readonly [LaneForce, LaneForce] }[];
  /** What the line for interceptors and repairs still holds, and what is owed to lenders. */
  readonly upkeep: number;
  readonly debt: number;
  /** Open requests to the own side's chairs. */
  readonly requests: readonly ChairRequest[];
  readonly news: readonly TheatreNews[];
}

function laneForcesSeen(s: TheatreState, side: SideIndex, i: number, { ships, others }: LaneForces): [LaneForce, LaneForce] {
  const lane = s.def.lanes[i];
  const inside = (o: { x: number; y: number }) => (o.x - lane.x) ** 2 + (o.y - lane.y) ** 2 <= lane.radius ** 2;
  const fields = (q: SideIndex) => s.minefields.filter((m) => m.side === q && inside(m)).length;
  const mine: LaneForce = { weight: ships[side] + others[side], ships: ships[side], fields: fields(side), more: false };
  const known = s.sides[side].contacts.filter(inside).reduce((n, c) => n + (LANE_WEIGHTS[c.typeId] ?? 0), 0);
  const other = otherSide(side);
  const seen = known + fields(other) * MINEFIELD_LANE_WEIGHT;
  // That a lane is closed is told to everybody, and with it that so much is there.
  const least = (s.closed[i] >> side) & 1 ? Math.max(LANE_CLOSE_WEIGHT, mine.weight + 1) : 0;
  const foe: LaneForce = { weight: Math.max(seen, least), ships: known, fields: fields(other), more: seen < least };
  return side === 0 ? [mine, foe] : [foe, mine];
}

export function buildView(s: TheatreState, side: 0 | 1, tick: Tick, treasury: number, seats: readonly SeatState[], income: readonly IncomeLine[], news: readonly TheatreNews[], over: boolean, ships: readonly Entity[], ownForces: readonly LaneForces[]): TheatreView {
  const own = s.sides[side];
  const other = otherSide(side);
  const enemy = s.sides[other];
  const shown = (aim: AimId | null): AimView | null => (aim ? { id: aim, progress: aimProgress(s, side, aim) } : null);
  const offerOf = (q: SideIndex): OfferView | null => {
    const o = s.offers.find((p) => p.side === q);
    return o ? { terms: o.terms, until: o.untilTick } : null;
  };
  const enemyKnown = enemy.aim !== null && (over || aimProgress(s, other, enemy.aim) >= AIM_KNOWN_PCT || ((enemy.aimsKnown >> AIM_IDS.indexOf(enemy.aim)) & 1) === 1);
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
    aim: shown(own.aim),
    aimSetAt: own.aimSetAt,
    aimMovedAt: own.aimMovedAt,
    aims: s.def.sides[side].aims.map((aim) => shown(aim)!),
    foeAim: enemyKnown ? { id: enemy.aim!, progress: aimProgress(s, other, enemy.aim!) } : null,
    offer: offerOf(other),
    ownOffer: offerOf(side),
    peaceAt: own.peaceAt,
    policy: own.policy,
    hyperReadyAt: own.hyperReadyAt,
    returning: own.returning.map((r) => ({ ...r })),
    flights: s.flights
      .filter((f) => f.side === side || over || (f.phase !== 'ready' && f.trackedUntil[side] > tick))
      .map((f) => ({
        id: f.id,
        kind: f.kind,
        side: f.side,
        own: f.side === side,
        count: f.count,
        launched: f.launched,
        phase: f.phase,
        x0: f.x0,
        y0: f.y0,
        x1: f.x1,
        y1: f.y1,
        legStart: f.legStart,
        legEnd: f.legEnd,
        arriveAt: f.arriveAt,
        via: f.via,
        target: f.target,
        targetId: f.side === side || f.phase === 'out' ? f.targetId : null,
        loiterUntil: f.loiterUntil,
      })),
    contacts: own.contacts.map((c) => ({ ...c })),
    crews: s.crews.filter((c) => c.side === side),
    minefields: s.minefields
      .filter((m) => m.side === side || over || ships.some((e) => Math.max(Math.abs(Math.floor(e.x / S) - m.x), Math.abs(Math.floor(e.y / S) - m.y)) <= MINES.seenTiles))
      .map((m) => ({ id: m.id, side: m.side, x: m.x, y: m.y, left: m.left })),
    states: s.states.map((n, i) => ({ id: s.def.states[i].id, name: s.def.states[i].name, standing: [...n.standing], grant: [...n.grant], pact: [...n.pact], endsAt: [...n.endsAt], envoyAt: n.envoyAt[side], envoyGain: envoyGain(n.envoys[side]), aidAt: n.aidAt[side], warnAt: n.warnAt[side], rebuildAt: n.rebuildAt })),
    ops: s.ops.filter((o) => o.side === side).map((o) => ({ id: o.id, op: o.op, stateId: o.state < 0 ? null : s.def.states[o.state].id, targetId: o.targetId, target: o.target, startTick: o.startTick, endTick: o.endTick })),
    watches: s.watches.filter((w) => w.side === side),
    decoys: s.decoys.filter((d) => d.side === side).map(({ x, y, untilTick }) => ({ x, y, untilTick })),
    guardUntil: own.guardUntil,
    satelliteAt: own.satelliteAt,
    alert: own.alert.untilTick > tick ? { ...own.alert } : null,
    dugIn: own.dugIn.untilTick > tick ? { ...own.dugIn } : null,
    opAt: [...own.opAt],
    marked: s.marks.filter((m) => m.side === side).map((m) => m.id),
    deals: s.deals.filter((d) => d.side === side).map((d) => ({ id: d.id, deal: d.deal, stateId: s.def.states[d.state].id, until: d.untilTick })),
    dues: s.dues.filter((d) => d.side === side).map((d) => ({ stateId: s.def.states[d.state].id, credits: d.credits, tick: d.tick })),
    lanes: s.def.lanes.map((l, i) => ({ id: l.id, name: l.name, closed: [(s.closed[i] & 1) !== 0, (s.closed[i] & 2) !== 0], forces: laneForcesSeen(s, side, i, ownForces[i]) })),
    upkeep: own.upkeep,
    debt: own.debt,
    requests: s.requests.filter((r) => r.side === side),
    news: news.filter((n) => n.side === side || n.side === -1),
  };
}
