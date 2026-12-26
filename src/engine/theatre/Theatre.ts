/**
 * World Crisis (MatchConfig.theatre; docs/theatre-design.md): what the mode adds to a simulation. Deterministic like
 * mapEvents.ts: integers, entities in id order. Without the setting nothing here exists. The only way to its state is view().
 */
import {
  BUILD_GAP_TILES,
  CHAIR_AIR,
  CHAIR_FINANCE,
  CHAIR_GROUND,
  CHAIR_NAVY,
  DOWN_HP_PCT,
  INCOME_TICKS,
  MAX_BOUGHT_STRUCTURES,
  PRIORITY_PCT,
  TIME_LIMIT_MARGIN,
  TIME_LIMIT_TICKS,
  TREASURY_INDEX,
  chairIndex,
  getTheatre,
  validShares,
  type NewsKind,
} from '@/config/theatre';
import { ZONE_HOME, zonesOf } from '@/config/theatre/zones';
import type { AskChairCommand, EntityId, GameCommand, GrantFundsCommand, PlayerId, SetBudgetCommand, SetPriorityCommand, TheatreId, Tick, TilePos } from '@/shared/types';
import { SUBTILES_PER_TILE as S, type Entity, type PlayerState, type SeatState, type SimState } from '../types';
import { closedTo, grant, grantRefusal, incomeOf, laneWeights, payOut, type Sides } from './money';
import { NewsLog, type TheatreNews } from './news';
import { addRequest, askRefusal, dropOldRequests } from './requests';
import { createTheatreState, hashTheatre, type TheatreState } from './state';
import { buildView, type TheatreView } from './view';

const isInt = (v: unknown): v is number => Number.isInteger(v);

export interface TheatreHost {
  readonly state: SimState;
  entity(id: EntityId): Entity | undefined;
  strHash(s: string): number;
}

export interface TheatreOutcome {
  reason: 'will' | 'peace' | 'time';
  /** What each side lost its will by, in the order of WILL_CAUSES. */
  causes: readonly [readonly number[], readonly number[]];
}

/** A base under DOWN_HP_PCT of its hp does nothing until it is repaired. */
export function isDown(e: Readonly<Entity>): boolean {
  return e.hp * 100 < e.maxHp * DOWN_HP_PCT;
}

export class Theatre {
  private readonly s: TheatreState;
  private readonly zones: readonly string[];
  private readonly news = new NewsLog();
  /** The structures the sites became; the rest of the match knows them by entity id. */
  private readonly siteIds = new Map<string, EntityId>();
  private readonly views: [TheatreView | null, TheatreView | null] = [null, null];
  private ended: TheatreOutcome | null = null;

  constructor(
    private readonly host: TheatreHost,
    id: TheatreId,
  ) {
    this.s = createTheatreState(getTheatre(id));
    this.zones = zonesOf(id);
  }

  // --- start ---------------------------------------------------------------------------------

  /** Who has a site at the start: its owner, else the side that may use the bases of its state, else nobody (-1). */
  startOwner(site: { owner: string | null; stateId: string | null }): number {
    if (site.owner !== null) return this.s.def.sides.findIndex((q) => q.countryId === site.owner);
    const i = this.s.def.states.findIndex((n) => n.id === site.stateId);
    return i < 0 ? -1 : this.s.states[i].grant.findIndex((g) => g >= 2);
  }

  sitePlaced(siteId: string, e: Entity): void {
    this.siteIds.set(siteId, e.id);
  }

  // --- rules the simulation asks for ---------------------------------------------------------

  /** Money for something of this duty: the treasury, or the purse of its chair. */
  funds(p: PlayerState, duty: number): number {
    const i = chairIndex(duty);
    return i < 0 || i === TREASURY_INDEX ? p.credits : this.s.sides[p.index].purses[i];
  }

  /** Takes money for something of this duty; a negative amount gives it back. */
  charge(p: PlayerState, duty: number, amount: number): void {
    const i = chairIndex(duty);
    if (i < 0 || i === TREASURY_INDEX) p.credits -= amount;
    else this.s.sides[p.index].purses[i] -= amount;
  }

  /** Whether the ground is another's than the side's own homeland. */
  isAbroad(p: PlayerState, x: number, y: number): boolean {
    return this.zones[y]?.[x] !== ZONE_HOME[p.index];
  }

  /** Whether the side may build there: at home, or in a state that opened its bases. */
  private isOpenGround(p: PlayerState, x: number, y: number): boolean {
    const c = this.zones[y]?.[x];
    if (c === ZONE_HOME[p.index]) return true;
    const i = this.s.def.states.findIndex((n) => n.mapChar === c);
    return i >= 0 && this.s.states[i].grant[p.index] >= 2;
  }

  /** What the side may build beside. */
  private anchors(p: PlayerState): Entity[] {
    return this.host.state.entities.filter((e) => e.kind === 'structure' && e.ownerId === p.id && e.hp > 0 && e.complete && !p.techTree.structures[e.typeId]?.tech);
  }

  /** The part of the placement rules that is about ground and distance. */
  placementError(p: PlayerState, x: number, y: number, w: number, h: number): string | null {
    if (this.s.sides[p.index].bought.length >= MAX_BOUGHT_STRUCTURES) return `At most ${MAX_BOUGHT_STRUCTURES} at a time`;
    for (let ty = y; ty < y + h; ty++) for (let tx = x; tx < x + w; tx++) if (!this.isOpenGround(p, tx, ty)) return 'Only at home or in a state that opened its bases to you';
    for (const e of this.anchors(p)) {
      const ex = Math.floor(e.x / S);
      const ey = Math.floor(e.y / S);
      const gap = Math.max(ex - (x + w - 1), x - (ex + e.tileW - 1), ey - (y + h - 1), y - (ey + e.tileH - 1));
      if (gap <= BUILD_GAP_TILES) return null;
    }
    return 'Too far from your bases';
  }

  /** width * height, 1 where the side may build. */
  buildZone(p: PlayerState): Uint8Array {
    const { width, height } = this.host.state;
    const zone = new Uint8Array(width * height);
    for (const e of this.anchors(p)) {
      const [ex, ey] = [Math.floor(e.x / S), Math.floor(e.y / S)];
      const x0 = Math.max(0, ex - BUILD_GAP_TILES);
      const x1 = Math.min(width, ex + e.tileW + BUILD_GAP_TILES);
      for (let y = Math.max(0, ey - BUILD_GAP_TILES); y < Math.min(height, ey + e.tileH + BUILD_GAP_TILES); y++) zone.fill(1, y * width + x0, y * width + x1);
    }
    for (let i = 0; i < zone.length; i++) if (zone[i] && !this.isOpenGround(p, i % width, Math.floor(i / width))) zone[i] = 0;
    return zone;
  }

  bought(p: PlayerState, e: Entity): void {
    this.s.sides[p.index].bought.push(e.id);
  }

  mayBeSold(p: PlayerState, e: Readonly<Entity>): boolean {
    return this.s.sides[p.index].bought.includes(e.id);
  }

  removed(e: Readonly<Entity>): void {
    for (const side of this.s.sides) {
      const i = side.bought.indexOf(e.id);
      if (i >= 0) side.bought.splice(i, 1);
    }
  }

  /** How far production of this duty gets in this tick. */
  buildStep(p: PlayerState, duty: number): number {
    const first = this.s.sides[p.index].priority;
    const pct = first === 0 ? PRIORITY_PCT.none : first === duty ? PRIORITY_PCT.first : PRIORITY_PCT.others;
    const { tick } = this.host.state;
    return Math.floor(((tick + 1) * pct) / 100) - Math.floor((tick * pct) / 100);
  }

  // --- commands ------------------------------------------------------------------------------

  /** A command of this mode from an active seat that holds a chair for it. What a later rule needs is accepted and does nothing. */
  command(p: PlayerState, seat: SeatState, seatIndex: number, cmd: GameCommand): void {
    const side = this.s.sides[p.index];
    switch (cmd.type) {
      case 'SET_BUDGET':
        return this.setBudget(p, cmd);
      case 'GRANT_FUNDS':
        return this.grantFunds(p, cmd);
      case 'SET_PRIORITY':
        if (isPriority(cmd)) side.priority = cmd.chair;
        return;
      case 'ASK_CHAIR':
        return this.ask(seat, seatIndex, cmd);
      default:
        return;
    }
  }

  private setBudget(p: PlayerState, cmd: SetBudgetCommand): void {
    if (validShares(cmd.shares)) this.s.sides[p.index].shares = [...cmd.shares];
  }

  private grantFunds(p: PlayerState, { chair, amount }: GrantFundsCommand): void {
    const side = this.s.sides[p.index];
    if (grantRefusal(side, p, chair, amount) !== null) return;
    const put = grant(side, p, chair, amount);
    const open = this.s.requests.find((r) => r.side === p.index && r.ask === 'money' && r.forChair === chair);
    if (!open) return;
    side.moneyAskAt[chairIndex(chair)] = this.host.state.tick;
    this.s.requests = this.s.requests.filter((r) => r !== open);
    this.tell(p.index, CHAIR_FINANCE, 'request_done', { n: put, id: open.ask });
  }

  private ask(seat: SeatState, seatIndex: number, cmd: AskChairCommand): void {
    const { tick, width, height } = this.host.state;
    const t: Partial<TilePos> | null = cmd.target;
    if (!t || !isInt(t.x) || !isInt(t.y) || t.x < 0 || t.y < 0 || t.x >= width || t.y >= height) return;
    if (askRefusal(this.s, seat, cmd, tick) !== null) return;
    const r = addRequest(this.s, seat, seatIndex, cmd, { x: t.x, y: t.y }, tick);
    this.tell(seat.nationIndex, r.chair, 'request', { ...r.target, id: r.ask });
  }

  /** Who holds a chair changed. */
  chairMoved(side: number, chair: number, to: SeatState | undefined): void {
    this.tell(side, chair, to?.kind === 'ai' ? 'chair_bot' : 'chair_taken', { id: to?.id });
  }

  // --- a tick --------------------------------------------------------------------------------

  update(): void {
    const { tick, phase } = this.host.state;
    if (phase !== 'running') return;
    dropOldRequests(this.s, tick);
    if (tick % INCOME_TICKS !== 0) return;
    this.watchLanes();
    if (tick === 0) return;
    for (const i of [0, 1] as const) payOut(this.s.sides[i], this.sides[i], this.incomeOf(i).reduce((n, l) => n + l.credits, 0));
  }

  private get sides(): Sides {
    const { players } = this.host.state;
    return [players[0], players[1]];
  }

  private watchLanes(): void {
    this.s.def.lanes.forEach((lane, k) => {
      const now = closedTo(laneWeights(lane, this.host.state.entities, this.sides));
      const before = this.s.closed[k];
      for (const i of [0, 1]) if (((now ^ before) >> i) & 1) this.tell(i, 0, (now >> i) & 1 ? 'lane_closed' : 'lane_open', { x: lane.x, y: lane.y, id: lane.id });
      this.s.closed[k] = now;
    });
  }

  private incomeOf(side: 0 | 1) {
    return incomeOf(this.s, side, (siteId) => {
      const e = this.host.entity(this.siteIds.get(siteId) ?? -1);
      return !!e && e.ownerId === this.sides[side].id && !isDown(e);
    });
  }

  /** Ends the match when it is over: the winning side, -1 for a draw, or null while it goes on. */
  winner(): number | null {
    const [a, b] = this.s.sides;
    const end = (reason: TheatreOutcome['reason'], side: number) => {
      this.ended = { reason, causes: [[...a.willLost], [...b.willLost]] };
      return side;
    };
    if (a.will <= 0 || b.will <= 0) return end('will', a.will <= 0 && b.will <= 0 ? -1 : a.will <= 0 ? 1 : 0);
    if (this.host.state.tick < TIME_LIMIT_TICKS) return null;
    return end('time', Math.abs(a.will - b.will) < TIME_LIMIT_MARGIN ? -1 : a.will > b.will ? 0 : 1);
  }

  get outcome(): TheatreOutcome | null {
    return this.ended;
  }

  // --- looking in ----------------------------------------------------------------------------

  private tell(side: number, chair: number, kind: NewsKind, more: Partial<TheatreNews> = {}): void {
    this.news.add({ ...more, tick: this.host.state.tick, side, chair, kind });
  }

  newsSince(tick: Tick): TheatreNews[] {
    return this.news.since(tick);
  }

  /** Made at most once a tick for each side. */
  view(nationId: PlayerId): TheatreView | null {
    const { players, seats, tick } = this.host.state;
    const side = players.findIndex((p) => p.id === nationId);
    if (side !== 0 && side !== 1) return null;
    const known = this.views[side];
    if (known?.tick === tick) return known;
    const view = buildView(this.s, side, tick, players[side].credits, seats, this.incomeOf(side), this.news.since(-1));
    this.views[side] = view;
    return view;
  }

  /** Why asking a chair would be refused, or null. */
  askRefusal(seat: SeatState, cmd: Pick<AskChairCommand, 'chair' | 'ask'>): string | null {
    return askRefusal(this.s, seat, cmd, this.host.state.tick);
  }

  hash(h: number): number {
    return hashTheatre(this.s, h, (s) => this.host.strHash(s));
  }
}

function isPriority(cmd: SetPriorityCommand): boolean {
  return [0, CHAIR_GROUND, CHAIR_NAVY, CHAIR_AIR].includes(cmd.chair);
}
