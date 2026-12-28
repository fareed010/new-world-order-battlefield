/**
 * A player who only does what Field orders say, headless: his base goes up in the order they teach (a Regular AI builds it, its
 * army orders are left out), he trains what they offer, a batch at a time, and presses Attack when it turns bright.
 */
import type { AIDifficulty } from '@/config/ai';
import { NEW_BATTLE } from '@/config/countries';
import { AIController, MCV_UNIT_ID, SUBTILES_PER_TILE as S, Simulation, type Entity, type LocalCommand } from '@/engine';
import { TICK_RATE_HZ, compareCommands, type CountryId, type EntityId, type GameCommand, type MatchConfig, type TilePos } from '@/shared/types';
import { armyMix, nextToTrain } from '../armyAdvice';
import { Assault, type AssaultHost, type AssaultNews } from '../assault';
import { ENEMY_ARMY_SEEN_SECONDS, SURPLUS_CREDITS, attackReadyUnits, losingFight, strengthTrainCount, unitStrength, shownStrength } from '../hudText';

export interface March {
  begin(): boolean;
  step(): AssaultNews | null;
  readonly gathering: boolean;
}

export interface Follows {
  seed: number;
  level: AIDifficulty;
  mapId: string;
  nation: CountryId;
  enemy: CountryId;
  minutes: number;
  /** Other rules than a new battle has, to compare. */
  rules?: Partial<MatchConfig>;
  /** Seconds between two things he does at the panel (a building, a batch of units, Attack). */
  pace?: number;
  /** Other marches and other advice, to compare. */
  march?: (host: AssaultHost, ids: readonly EntityId[], target: TilePos) => March;
  advise?: (f: Follower) => { unit: string; count: number } | null;
  readyAt?: (defences: number | null, wiped: number, seen: number) => number;
  /** He pulls the rest back once Field orders call the fight lost. */
  recalls?: boolean;
}

export interface Push {
  /** Minute he pressed Attack, units and strength sent, and what the orders asked for. */
  minute: number;
  units: number;
  strength: number;
  readyAt: number;
  /** Seconds from the press until it went in, how many of the sent had come together by then, and seconds between the first and the last tenth to reach the enemy's base. */
  waited: number;
  together: number;
  gap: number | null;
  /** Units left when it was over, and seconds that took. */
  left: number;
  lasted: number;
  how: 'wiped' | 'recalled' | 'over' | 'won';
}

export interface FollowResult {
  won: boolean;
  finished: boolean;
  minute: number;
  pushes: Push[];
  /** Units trained, by type. */
  trained: Record<string, number>;
  lost: number;
  killed: number;
}

/** A newcomer's pace: he reads, finds the spot, looks at the battlefield. */
const PACE_S = 10;
const MOST_RESUMES = 3;
const NEAR_BASE = 13;
const HOME_TILES = 9;

export class Follower {
  readonly sim: Simulation;
  readonly me: string;
  private readonly foe: string;
  private readonly builder: AIController;
  private readonly rival: AIController;
  private readonly seen = new Map<EntityId, { strength: number; tick: number }>();
  private readonly defences = new Set<EntityId>();
  private known = false;
  private wiped = 0;
  private busyUntil = 0;
  private out: LocalCommand[] = [];
  private march: March | null = null;
  private group: EntityId[] = [];
  private push: (Push & { from: number; at: Map<EntityId, number>; losing: boolean; idle: number; resumes: number; standing: number }) | null = null;
  readonly pushes: Push[] = [];
  readonly trained: Record<string, number> = {};

  constructor(private readonly how: Follows) {
    const config: MatchConfig = {
      matchId: 'FOLLOW', matchSeed: how.seed, tickRateHz: TICK_RATE_HZ, inputDelayTicks: 1, mapId: how.mapId,
      players: [how.nation, how.enemy].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
      ...NEW_BATTLE,
      mapEvents: true,
      ...how.rules,
    };
    this.sim = new Simulation(config);
    [this.me, this.foe] = config.players.map((p) => p.id);
    this.builder = new AIController(this.sim, this.me, 'medium', new Set());
    this.rival = new AIController(this.sim, this.foe, how.level, new Set([this.me]));
  }

  private armed(e: Entity): boolean {
    return e.kind === 'unit' && e.hp > 0 && e.typeId !== MCV_UNIT_ID && !(e.cargoCapacity > 0) && !!this.sim.getUnitDef(e)?.weapon;
  }
  strength(e: Entity): number {
    const def = this.sim.getUnitDef(e);
    return def ? unitStrength(def.cost, def.category === 'infantry') : 0;
  }
  private sees(e: Entity): boolean {
    const vis = this.sim.getVisibility(this.me);
    const [x, y] = [e.x + (e.tileW * S) / 2, e.y + (e.tileH * S) / 2];
    return vis[Math.floor((e.kind === 'unit' ? e.y : y) / S) * this.sim.state.width + Math.floor((e.kind === 'unit' ? e.x : x) / S)] === 2;
  }
  army(): Entity[] {
    return this.sim.state.entities.filter((e) => e.ownerId === this.me && e.transportId === null && this.armed(e));
  }
  /** What of his own is queued, by type. */
  queued(): string[] {
    return this.sim.state.entities.flatMap((e) => (e.ownerId === this.me && e.kind === 'structure' && e.hp > 0 ? e.productionQueue : []));
  }
  readyAt(): number {
    const seen = [...this.seen.values()].reduce((n, s) => n + s.strength, 0);
    return (this.how.readyAt ?? attackReadyUnits)(this.known ? this.defences.size : null, this.wiped, seen);
  }
  totalStrength(es: readonly Entity[] = this.army()): number {
    return es.reduce((n, e) => n + this.strength(e), 0);
  }

  private look(): void {
    const { sim } = this;
    for (const e of sim.state.entities) {
      if (e.ownerId !== this.foe || e.hp <= 0 || !this.sees(e)) continue;
      if (e.kind === 'structure') {
        this.known = true;
        if (sim.getStructureDef(e)?.role === 'defense') this.defences.add(e.id);
      } else if (this.armed(e)) this.seen.set(e.id, { strength: this.strength(e), tick: sim.tick });
    }
    for (const id of this.defences) if ((sim.getEntity(id)?.hp ?? 0) <= 0) this.defences.delete(id);
    for (const [id, s] of this.seen) if ((sim.getEntity(id)?.hp ?? 0) <= 0 || sim.tick - s.tick > ENEMY_ARMY_SEEN_SECONDS * TICK_RATE_HZ) this.seen.delete(id);
  }

  private advice(): { unit: string; count: number } | null {
    if (this.how.advise) return this.how.advise(this);
    const { sim } = this;
    const me = sim.getPlayer(this.me);
    const built = sim.getBuildableUnits(this.me);
    const defs = me.techTree.units;
    const options = built.filter(({ def }) => def.weapon?.targets.includes('ground') && def.category !== 'naval' && def.category !== 'aircraft').map(({ def, available }) => ({ id: def.id, cost: def.cost, warhead: def.weapon!.warhead, infantry: def.category === 'infantry', available }));
    const factory = sim.state.entities.some((e) => e.ownerId === this.me && e.typeId === 'war_factory' && e.hp > 0);
    const queued = this.queued();
    const mix = armyMix([...this.army().map((e) => e.typeId), ...queued].flatMap((id) => (defs[id]?.weapon?.targets.includes('ground') ? [{ cost: defs[id].cost, warhead: defs[id].weapon.warhead, infantry: defs[id].category === 'infantry' }] : [])));
    const pick = nextToTrain(options, mix, { rich: me.credits >= SURPLUS_CREDITS, factory });
    if (!pick) return null;
    const per = unitStrength(pick.cost, pick.infantry);
    const waiting = queued.reduce((n, id) => n + (defs[id]?.weapon ? unitStrength(defs[id].cost, defs[id].category === 'infantry') : 0), 0);
    return { unit: pick.id, count: Math.min(3, strengthTrainCount(this.readyAt(), this.totalStrength(), waiting, per)) };
  }

  private train(): void {
    const { sim } = this;
    if (this.queued().filter((id) => sim.getPlayer(this.me).techTree.units[id]?.weapon).length >= 5) return;
    const a = this.advice();
    if (!a || a.count <= 0) return;
    const makers = sim.state.entities.filter((e) => e.ownerId === this.me && e.kind === 'structure' && e.complete && e.hp > 0 && e.typeId === sim.getPlayer(this.me).techTree.units[a.unit].producedBy);
    const maker = makers.sort((p, q) => p.productionQueue.length - q.productionQueue.length || p.id - q.id)[0];
    if (!maker) return;
    this.out.push({ type: 'BUILD_UNIT', producerId: maker.id, unitTypeId: a.unit, count: a.count });
    this.trained[a.unit] = (this.trained[a.unit] ?? 0) + a.count;
  }

  private target(from?: { x: number; y: number }): TilePos {
    const { sim } = this;
    const theirs = sim.state.entities.filter((e) => e.ownerId === this.foe && e.hp > 0);
    const yard = theirs.find((e) => sim.getStructureDef(e)?.role === 'construction');
    const homes = theirs.filter((e) => e.kind === 'structure');
    const near = from && homes.sort((a, b) => Math.hypot(a.x - from.x, a.y - from.y) - Math.hypot(b.x - from.x, b.y - from.y))[0];
    const e = near ?? yard ?? homes[0] ?? theirs[0];
    return e ? { x: Math.floor((e.x + (e.tileW * S) / 2) / S), y: Math.floor((e.y + (e.tileH * S) / 2) / S) } : sim.getPlayer(this.foe).spawn;
  }

  private attack(): void {
    const { sim } = this;
    const units = this.army();
    const strength = this.totalStrength(units);
    const readyAt = this.readyAt();
    if (strength < readyAt) return;
    this.group = units.map((e) => e.id);
    const host: AssaultHost = { sim, nationId: this.me, order: (c) => (this.out.push(c), true), strength: (e) => this.strength(e) };
    this.march = (this.how.march ?? ((h, ids, t) => new Assault(h, ids, t)))(host, this.group, this.target());
    this.march.begin();
    this.push = { minute: sim.tick / TICK_RATE_HZ / 60, units: units.length, strength, readyAt, waited: -1, together: 0, gap: null, left: 0, lasted: 0, how: 'over', from: sim.tick, at: new Map(), losing: false, idle: -1, resumes: 0, standing: this.standing() };
  }

  private standing(): number {
    return this.sim.state.entities.filter((e) => e.ownerId === this.foe && e.kind === 'structure' && e.hp > 0).length;
  }

  private end(how: Push['how'], left: number): void {
    const p = this.push!;
    const at = [...p.at.values()].sort((a, b) => a - b);
    const { minute, units, strength, readyAt, waited, together } = p;
    const secs = (t: number) => t / TICK_RATE_HZ;
    this.pushes.push({ minute, units, strength, readyAt, waited: secs(waited), together, gap: at.length >= 5 ? secs(at[Math.floor(at.length * 0.9)] - at[Math.floor(at.length * 0.1)]) : null, left, lasted: secs(this.sim.tick - p.from), how });
    if (how === 'wiped') this.wiped = Math.max(this.wiped, shownStrength(strength));
    this.push = this.march = null;
    this.group = [];
  }

  private follow(): void {
    const { sim } = this;
    const p = this.push;
    if (!p) return;
    const live = this.group.map((id) => sim.getEntity(id)).filter((e): e is Entity => !!e && e.hp > 0);
    if (!live.length) return this.end('wiped', 0);
    const news = this.march?.step();
    if (news) {
      p.waited = sim.tick - p.from;
      p.together = news.together;
    }
    const home = this.target();
    for (const e of live) if (!p.at.has(e.id) && Math.hypot(e.x / S - home.x, e.y / S - home.y) <= NEAR_BASE) p.at.set(e.id, sim.tick);
    if (sim.tick % 20) return;
    const theirs = sim.state.entities.filter((e) => e.ownerId === this.foe && e.hp > 0 && (e.kind === 'structure' ? sim.getStructureDef(e)?.role === 'defense' : this.armed(e)) && live.some((u) => Math.hypot(u.x - e.x, u.y - e.y) <= 10 * S) && this.sees(e));
    const hull = (es: readonly Entity[]) => es.reduce((n, e) => n + ((e.kind === 'structure' ? unitStrength(sim.getStructureDef(e)!.cost, false) : this.strength(e)) * e.hp) / e.maxHp, 0);
    p.losing = losingFight(live.length, p.units, hull(live), hull(theirs), p.losing);
    if (p.losing && this.how.recalls) {
      this.out.push({ type: 'MOVE', unitIds: live.map((e) => e.id), target: sim.getPlayer(this.me).spawn });
      return this.end('recalled', live.length);
    }
    // Whoever stands idle for four seconds is sent on, as the controller does.
    if (this.march?.gathering) return;
    const idle = live.filter((e) => e.order === 'idle');
    if (!idle.length) {
      p.idle = -1;
      return;
    }
    if (p.idle < 0) p.idle = sim.tick;
    if (sim.tick - p.idle < 4 * TICK_RATE_HZ) return;
    p.idle = -1;
    if (idle.length === live.length) {
      const now = this.standing();
      if (now < p.standing) p.resumes = 0;
      p.standing = now;
      if (p.resumes++ >= MOST_RESUMES) return this.end('over', live.length);
    }
    this.out.push({ type: 'MOVE', unitIds: idle.map((e) => e.id), target: this.target(idle[0]), attackMove: true });
  }

  /** Whoever stands about at home goes for the enemies at his buildings. */
  private defend(): void {
    const { sim } = this;
    const mine = sim.state.entities.filter((e) => e.ownerId === this.me && e.kind === 'structure' && e.hp > 0);
    const at = sim.state.entities.find((e) => e.ownerId === this.foe && this.armed(e) && e.transportId === null && this.sees(e) && mine.some((b) => Math.hypot(b.x - e.x, b.y - e.y) <= HOME_TILES * S));
    if (!at) return;
    const away = new Set(this.push ? this.group : []);
    const idle = this.army().filter((e) => e.order === 'idle' && !away.has(e.id));
    if (idle.length) this.out.push({ type: 'MOVE', unitIds: idle.map((e) => e.id), target: { x: Math.floor(at.x / S), y: Math.floor(at.y / S) }, attackMove: true });
  }

  /** Only what builds and feeds the base. */
  private base(): LocalCommand[] {
    const defs = this.sim.getPlayer(this.me).techTree.units;
    const armed = (id: EntityId) => {
      const e = this.sim.getEntity(id);
      return !!e && this.armed(e);
    };
    const may = this.sim.tick >= this.busyUntil;
    return this.builder.update().filter((c) => (c.type === 'BUILD_STRUCTURE' ? may && this.acted() : c.type === 'BUILD_UNIT' ? !defs[c.unitTypeId]?.weapon : 'unitIds' in c && Array.isArray(c.unitIds) ? !c.unitIds.some(armed) : true));
  }

  /** It took him this long. */
  private acted(): boolean {
    this.busyUntil = this.sim.tick + (this.how.pace ?? PACE_S) * TICK_RATE_HZ;
    return true;
  }

  step(): void {
    const { sim } = this;
    this.out = this.base();
    if (sim.tick % 10 === 0) this.look();
    this.follow();
    if (sim.tick % 100 === 0) this.defend();
    if (sim.tick % TICK_RATE_HZ === 0 && sim.tick >= this.busyUntil) {
      const before = this.out.length;
      if (!this.push) this.attack();
      if (this.out.length === before) this.train();
      if (this.out.length > before) this.acted();
    }
    const both = [
      ...this.out.map((c, seq) => ({ ...c, playerId: this.me, tick: sim.tick + 1, seq })),
      ...this.rival.update().map((c, seq) => ({ ...c, playerId: this.foe, tick: sim.tick + 1, seq })),
    ] as GameCommand[];
    sim.step(both.sort(compareCommands));
  }

  run(): FollowResult {
    const { sim } = this;
    while (sim.state.phase !== 'finished' && sim.tick < this.how.minutes * 60 * TICK_RATE_HZ) this.step();
    const won = sim.state.winnerId === this.me;
    if (this.push) this.end(won ? 'won' : 'over', this.group.filter((id) => (sim.getEntity(id)?.hp ?? 0) > 0).length);
    const me = sim.getPlayer(this.me);
    return { won, finished: sim.state.phase === 'finished', minute: sim.tick / TICK_RATE_HZ / 60, pushes: this.pushes, trained: this.trained, lost: me.unitsLost, killed: me.unitsKilled };
  }
}
