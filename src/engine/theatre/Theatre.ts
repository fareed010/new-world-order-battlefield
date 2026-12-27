/**
 * World Crisis (MatchConfig.theatre; docs/theatre-design.md): what the mode adds to a simulation. Deterministic like
 * mapEvents.ts: integers, entities in id order. Without the setting nothing here exists. The only way to its state is view().
 */
import {
  BUILD_GAP_TILES,
  CHAIR_AIR,
  CHAIR_DEFENCE,
  CHAIR_FINANCE,
  CHAIR_GROUND,
  CHAIR_NAVY,
  FIRE_POLICIES,
  HYPERSONIC_POWER_ID,
  INCOME_TICKS,
  STOCK_IDS,
  MAX_BOUGHT_STRUCTURES,
  PRIORITY_PCT,
  SUPPLY_REPAIR_TILES,
  TREASURY_INDEX,
  WILL,
  isWarship,
  chairIndex,
  getTheatre,
  validShares,
  type NewsKind,
  type WillCause,
} from '@/config/theatre';
import { ZONE_HOME, ZONE_NONE, zonesOf } from '@/config/theatre/zones';
import type { AskChairCommand, EntityId, GameCommand, GameCommandInput, GrantFundsCommand, LaunchCommand, PlayerId, SetBudgetCommand, SetPriorityCommand, TheatreId, Tick, TilePos } from '@/shared/types';
import { SUBTILES_PER_TILE as S, entityCenter, type Entity, type PlayerState, type SeatState } from '../types';
import { acceptRefusal, aimRefusal, answerPeace, countLoss, dropOldOffers, loseWill, measureStart, offerPeace, offerRefusal, outcomeNow, setAim, updateAims, isolate, carrierHurt, wear, type TheatreOutcome as Ending } from './aims';
import { airDefence, armBattery, refillMagazines, type Intercept } from './airDefence';
import { distSqTo, isDown, tileCentre, within, type Field, type TheatreHost } from './field';
import { armLoads, arrivals, hypersonicRefusal, launch, launchHypersonic, moveFlights, planLaunch, reloadLoads } from './flights';
import { layMines, minesRefusal, updateMines } from './mines';
import { buy, buyRefusal, closedTo, grant, grantRefusal, incomeOf, laneForces, laneWeights, payOut, payUpkeep, upkeepFunds, type IncomeLine, type Sides } from './money';
import { NewsLog, type TheatreNews } from './news';
import { acceptDeal, dealRefusal, updateDeals } from './deals';
import { decoysStruck, planOp, runOp, updateOps } from './ops';
import { addRequest, askRefusal, dropOldRequests } from './requests';
import { revealers, updateSight } from './sight';
import { isSupplied, overfly, stateOrder, stateRefusal, struck, updateStates } from './states';
import { createTheatreState, hashTheatre, type SideIndex, type TheatreState } from './state';
import { mend } from './troops';
import { buildView, type TheatreView } from './view';

const isInt = (v: unknown): v is number => Number.isInteger(v);

export { isDown, type TheatreHost } from './field';

/** A command as a screen would send it. */
export type TheatreOrder = GameCommandInput extends infer C ? (C extends { seq: number } ? Omit<C, 'seq'> : never) : never;

export interface TheatreOutcome {
  reason: Ending['reason'];
  /** What each side lost its will by, in the order of WILL_CAUSES. */
  causes: readonly [readonly number[], readonly number[]];
}

/** Intercepts kept for drawing. */
const INTERCEPTS_KEPT = 128;

export class Theatre implements Field {
  readonly s: TheatreState;
  private readonly zones: readonly string[];
  private readonly news = new NewsLog();
  /** The structures the sites became; the rest of the match knows them by entity id. */
  private readonly siteIds = new Map<string, EntityId>();
  private readonly sites = new Set<EntityId>();
  /** By index in def.states: the ids of its bases. */
  private readonly stateSites: EntityId[][];
  private readonly stateOfZone: ReadonlyMap<string, number>;
  /** For news only: bases that are down, and when a side was told that a store is empty. */
  private readonly downNow = new Set<EntityId>();
  private readonly toldEmpty = new Map<string, number>();
  private hits: Intercept[] = [];
  /** Both Presidents agreed. */
  private agreed: Ending | null = null;
  private readonly views: [TheatreView | null, TheatreView | null] = [null, null];
  private ended: TheatreOutcome | null = null;

  constructor(
    readonly host: TheatreHost,
    id: TheatreId,
    matchSeed: number,
  ) {
    this.s = createTheatreState(getTheatre(id), matchSeed);
    this.zones = zonesOf(id);
    this.stateSites = this.s.def.states.map(() => []);
    this.stateOfZone = new Map(this.s.def.states.map((n, i) => [n.mapChar, i]));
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
    this.sites.add(e.id);
    const site = this.s.def.sites.find((q) => q.id === siteId);
    // What a side brought there itself is no base of the state.
    if (site?.owner === null) this.stateSites[this.s.def.states.findIndex((n) => n.id === site.stateId)].push(e.id);
  }

  /** Something new stands or drives: what it can launch and shoot down with. Full only at the start of the match. */
  arm(e: Entity): void {
    const def = this.host.defOf(e);
    const full = this.tick < 0;
    const side = this.sideOf(e);
    if (def?.launches) armLoads(e, def.launches, full ? ((side === -1 ? null : this.s.def.sides[side].startLoads) ?? {}) : null);
    if (def?.airDefence) armBattery(e, def.airDefence, full);
  }

  /** Everything is in its place. */
  started(): void {
    measureStart(this);
  }

  // --- what the parts work with (Field) ------------------------------------------------------

  get tick(): number {
    return this.host.state.tick;
  }

  sideOf(e: Readonly<Entity>): SideIndex | -1 {
    const { players } = this.host.state;
    return e.ownerId === players[0].id ? 0 : e.ownerId === players[1].id ? 1 : -1;
  }

  zoneAt(x: number, y: number): string {
    return this.zones[y]?.[x] ?? ZONE_NONE;
  }

  stateAt(x: number, y: number, near = 0): number {
    const ground = this.stateOfZone.get(this.zoneAt(x, y));
    if (ground !== undefined) return ground;
    if (near === 0) return -1;
    const at = tileCentre({ x, y });
    return this.stateSites.findIndex((_, i) => this.basesOf(i).some((e) => within(distSqTo(e, at.x, at.y), near)));
  }

  isLent(e: Readonly<Entity>): boolean {
    return this.stateSites.some((ids) => ids.includes(e.id));
  }

  basesOf(state: number): Entity[] {
    return this.stateSites[state].flatMap((id) => {
      const e = this.host.entity(id);
      return e && e.hp > 0 ? [e] : [];
    });
  }

  rebuild(state: number): void {
    for (const site of this.s.def.sites) {
      if (site.owner !== null || site.stateId !== this.s.def.states[state].id) continue;
      const old = this.siteIds.get(site.id)!;
      if (this.host.entity(old)?.hp) continue;
      const e = this.host.restore(site);
      if (!e) continue;
      this.sites.delete(old);
      this.stateSites[state] = this.stateSites[state].filter((id) => id !== old);
      this.sitePlaced(site.id, e);
    }
  }

  loseWill(side: SideIndex, cause: WillCause, amount: number): void {
    loseWill(this, side, cause, amount);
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

  /** Money to mend something of this duty with. What the Defence Minister looks after has a line of its own. */
  repairFunds(p: PlayerState, duty: number): number {
    return duty === CHAIR_DEFENCE ? upkeepFunds(this.s.sides[p.index]) : this.funds(p, duty);
  }

  chargeRepair(p: PlayerState, duty: number, amount: number): void {
    if (duty === CHAIR_DEFENCE) payUpkeep(this.s.sides[p.index], amount);
    else this.charge(p, duty, amount);
  }

  /** Whether the ground is another's than the side's own homeland. */
  isAbroad(p: PlayerState, x: number, y: number): boolean {
    return this.zones[y]?.[x] !== ZONE_HOME[p.index];
  }

  /** Whether the side may build there: at home, or in a state that opened its bases. */
  private isOpenGround(p: PlayerState, x: number, y: number): boolean {
    const c = this.zones[y]?.[x];
    if (c === ZONE_HOME[p.index]) return true;
    const i = this.stateOfZone.get(c ?? ZONE_NONE);
    return i !== undefined && this.s.states[i].grant[p.index] >= 2;
  }

  /** How far this base repairs the units of its side, in tiles: a state at supply level looks after them too. */
  repairsTiles(e: Readonly<Entity>, usual: number): number {
    return Math.max(usual, isSupplied(this, e, this.stateSites.findIndex((ids) => ids.includes(e.id))) ? SUPPLY_REPAIR_TILES : 0);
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

  /** Destroyed, by whatever. */
  lost(e: Entity): void {
    const side = this.sideOf(e);
    if (side === -1) return;
    countLoss(this, side, e);
    if (e.naval) this.tell(side, CHAIR_NAVY, 'ship_lost', { x: Math.floor(e.x / S), y: Math.floor(e.y / S), id: e.typeId });
    else if (e.kind === 'structure') this.tell(side, 0, 'base_down', { x: Math.floor(e.x / S), y: Math.floor(e.y / S), id: e.typeId, n: 0 });
  }

  /** Circles the side sees besides what its own people see. */
  revealers(side: SideIndex): { x: number; y: number; radiusTiles: number }[] {
    return revealers(this, side);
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

  /** A command of this mode from an active seat that holds a chair for it. */
  command(p: PlayerState, seat: SeatState, seatIndex: number, cmd: GameCommand): void {
    const side = this.s.sides[p.index];
    const i = p.index as SideIndex;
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
      case 'BUY':
        return buy(this.s, i, seat.roles, cmd);
      case 'LAUNCH':
        return this.launch(i, seat, cmd);
      case 'ASK_STATE':
      case 'TRADE_PACT':
      case 'SEND_AID':
        return stateOrder(this, i, cmd);
      case 'ACCEPT_DEAL':
        return acceptDeal(this, i, seat.roles, cmd.dealId);
      case 'RUN_OP':
        return runOp(this, i, seat.roles, cmd);
      case 'LAY_MINES':
        return layMines(this, i, cmd);
      case 'SET_FIRE_POLICY':
        if (FIRE_POLICIES.includes(cmd.policy)) side.policy = cmd.policy;
        return;
      case 'SET_AIM':
        return setAim(this, i, cmd.aim);
      case 'OFFER_PEACE':
        return offerPeace(this, i, cmd.terms);
      case 'ANSWER_PEACE':
        if (typeof cmd.accept === 'boolean') this.agreed ??= answerPeace(this, i, cmd.accept);
        return;
      case 'USE_POWER':
        if (cmd.powerId === HYPERSONIC_POWER_ID) launchHypersonic(this, i, cmd.target);
        return;
      default:
        return;
    }
  }

  /** Why this order of a seat would be refused right now, or null. The same rules as command(). */
  refusal(seat: SeatState, cmd: TheatreOrder): string | null {
    const i = seat.nationIndex as SideIndex;
    switch (cmd.type) {
      case 'ASK_CHAIR':
        return askRefusal(this.s, seat, cmd, this.tick);
      case 'SET_BUDGET':
        return validShares(cmd.shares) ? null : 'At most 100 percent in all';
      case 'GRANT_FUNDS':
        return grantRefusal(this.s.sides[i], this.host.state.players[i], cmd.chair, cmd.amount);
      case 'BUY':
        return buyRefusal(this.s, i, seat.roles, cmd);
      case 'LAUNCH': {
        const plan = planLaunch(this, i, seat.roles, cmd);
        return typeof plan === 'string' ? plan : null;
      }
      case 'LAY_MINES':
        return minesRefusal(this, i, cmd);
      case 'ASK_STATE':
      case 'TRADE_PACT':
      case 'SEND_AID':
        return stateRefusal(this, i, cmd);
      case 'RUN_OP': {
        const plan = planOp(this, i, seat.roles, cmd);
        return typeof plan === 'string' ? plan : null;
      }
      case 'ACCEPT_DEAL':
        return dealRefusal(this, i, seat.roles, cmd.dealId);
      case 'SET_AIM':
        return aimRefusal(this, i, cmd.aim);
      case 'OFFER_PEACE':
        return offerRefusal(this, i, cmd.terms);
      case 'ANSWER_PEACE':
        return cmd.accept ? acceptRefusal(this, i) : this.s.offers.some((o) => o.side !== i) ? null : 'There is no offer';
      case 'USE_POWER':
        return cmd.powerId === HYPERSONIC_POWER_ID ? hypersonicRefusal(this, i, cmd.target) : 'No such power';
      default:
        return null;
    }
  }

  private launch(side: SideIndex, seat: SeatState, cmd: LaunchCommand): void {
    const sent = launch(this, side, seat.roles, cmd);
    for (const { e } of sent?.parts ?? []) overfly(this, side, cmd.weapon, entityCenter(e), sent!.via, sent!.target);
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
    dropOldOffers(this);
    this.reinforce();
    reloadLoads(this, this.toldEmpty);
    refillMagazines(this);
    moveFlights(this);
    updateSight(this, (id) => this.sites.has(id));
    airDefence(this, (hit) => {
      this.hits.push(hit);
      if (this.hits.length > INTERCEPTS_KEPT) this.hits.shift();
    });
    arrivals(this, (f, at, reachSq) => {
      decoysStruck(this, f.side, at, reachSq, f.count);
      struck(this, f.side, at, f.targetId !== null);
    });
    updateMines(this);
    updateOps(this);
    updateStates(this);
    updateDeals(this);
    mend(this);
    this.missCrews();
    this.watchBases();
    if (tick % INCOME_TICKS === 0) {
      this.watchLanes();
      if (tick > 0) for (const i of [0, 1] as const) payOut(this.s.sides[i], this.sides[i], this.incomeOf(i).reduce((n, l) => n + l.credits, 0));
    }
    updateAims(this, (side) => this.incomeOf(side));
    isolate(this);
    carrierHurt(this);
    wear(this);
  }

  /** Nobody found them in time. */
  private missCrews(): void {
    const { s, tick } = this;
    if (!s.crews.some((c) => c.untilTick <= tick)) return;
    for (const c of s.crews) if (c.untilTick <= tick) this.loseWill(c.side, 'crews', WILL.crewLost);
    s.crews = s.crews.filter((c) => c.untilTick > tick);
  }

  private watchBases(): void {
    for (const e of this.host.state.entities) {
      if (e.kind !== 'structure' || e.hp <= 0 || !e.complete || isDown(e) === this.downNow.has(e.id)) continue;
      const side = this.sideOf(e);
      if (isDown(e)) this.downNow.add(e.id);
      else this.downNow.delete(e.id);
      if (side >= 0) this.tell(side, 0, isDown(e) ? 'base_down' : 'base_up', { x: Math.floor(e.x / S), y: Math.floor(e.y / S), id: e.typeId, n: Math.ceil((e.hp * 100) / e.maxHp) });
    }
  }

  private get sides(): Sides {
    const { players } = this.host.state;
    return [players[0], players[1]];
  }

  private watchLanes(): void {
    this.s.def.lanes.forEach((lane, k) => {
      const now = closedTo(laneWeights(lane, this.host.state.entities, this.sides, this.s.minefields));
      const before = this.s.closed[k];
      for (const i of [0, 1]) if (((now ^ before) >> i) & 1) this.tell(i, 0, (now >> i) & 1 ? 'lane_closed' : 'lane_open', { x: lane.x, y: lane.y, id: lane.id });
      this.s.closed[k] = now;
    });
  }

  shipsIn(lane: number, side: SideIndex): number {
    return laneForces(this.s.def.lanes[lane], this.host.state.entities, this.sides, this.s.minefields).ships[side];
  }

  /** What the homeland sends. */
  private reinforce(): void {
    for (const i of [0, 1] as const)
      for (const r of this.s.def.sides[i].reserves) {
        if (r.tick !== this.tick) continue;
        STOCK_IDS.forEach((id, k) => (this.s.sides[i].stock[k] += r.stock[id] ?? 0));
        this.tell(i, 0, 'reserves', { n: Object.values(r.stock).reduce((a, b) => a + b, 0) });
        // Ships replace what was lost: a fleet that is whole gets none.
        const { units } = this.s.def.sides[i];
        const began = units.reduce((n, u) => n + (isWarship(u.typeId) ? u.count : 0), 0);
        let room = began - this.host.state.entities.filter((e) => e.hp > 0 && this.sideOf(e) === i && isWarship(e.typeId)).length;
        let come = 0;
        for (const { typeId, x, y, count } of r.ships ?? [])
          for (let k = 0; k < count && room > 0; k++)
            if (this.host.deliver(i, typeId, { x, y })) {
              come++;
              room--;
            }
        // And missiles need something to be launched from: so many launchers as were lost.
        for (const { typeId, x, y, count } of r.launchers ?? []) {
          const left = units.reduce((n, u) => n + (u.typeId === typeId ? u.count : 0), 0) - this.host.state.entities.filter((e) => e.hp > 0 && this.sideOf(e) === i && e.typeId === typeId).length;
          for (let k = 0; k < Math.min(count, left); k++) this.host.deliver(i, typeId, { x, y });
        }
        if (come) this.tell(i, 0, 'fleet', { n: come, x: r.ships![0].x, y: r.ships![0].y });
      }
  }

  private incomeOf(side: SideIndex): IncomeLine[] {
    return incomeOf(this.s, side, this.tick, (siteId) => {
      const e = this.host.entity(this.siteIds.get(siteId) ?? -1);
      return !!e && e.ownerId === this.sides[side].id && !isDown(e);
    });
  }

  /** Ends the match when it is over: the winning side, -1 for a draw, or null while it goes on. */
  winner(): number | null {
    const [a, b] = this.s.sides;
    const byWill = a.will <= 0 || b.will <= 0 ? outcomeNow(this.s, 0) : null;
    const end = byWill ?? this.agreed ?? outcomeNow(this.s, this.tick);
    if (!end) return null;
    this.ended = { reason: end.reason, causes: [[...a.willLost], [...b.willLost]] };
    return end.side;
  }

  get outcome(): TheatreOutcome | null {
    return this.ended;
  }

  // --- looking in ----------------------------------------------------------------------------

  tell(side: number, chair: number, kind: NewsKind, more: Partial<TheatreNews> = {}): void {
    this.news.add({ ...more, tick: this.host.state.tick, side, chair, kind });
  }

  newsSince(tick: Tick): TheatreNews[] {
    return this.news.since(tick);
  }

  intercepts(sinceTick: Tick): readonly Intercept[] {
    return this.hits.filter((h) => h.tick > sinceTick);
  }

  /** Made at most once a tick for each side. */
  view(nationId: PlayerId): TheatreView | null {
    const { players, seats, tick } = this.host.state;
    const side = players.findIndex((p) => p.id === nationId);
    if (side !== 0 && side !== 1) return null;
    const known = this.views[side];
    if (known?.tick === tick) return known;
    const view = buildView(this.s, side, tick, players[side].credits, seats, this.incomeOf(side), this.news.since(-1), this.ended !== null, this.host.state.entities.filter((e) => e.naval && this.sideOf(e) === side), this.s.def.lanes.map((l) => laneForces(l, this.host.state.entities, this.sides, this.s.minefields)));
    this.views[side] = view;
    return view;
  }

  hash(h: number): number {
    return hashTheatre(this.s, h, (s) => this.host.strHash(s));
  }
}

function isPriority(cmd: SetPriorityCommand): boolean {
  return [0, CHAIR_GROUND, CHAIR_NAVY, CHAIR_AIR].includes(cmd.chair);
}
