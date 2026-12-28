/** A real match for /dev3d: AI plays every nation, and events come from the same differ the game uses. */

import { Mulberry32, SUBTILES_PER_TILE, SkirmishHost, Simulation, Visibility, entityCenter, type Entity } from '@/engine';
import { LocalAIDriver } from '@/engine/ai/LocalAIDriver';
import { displaySlot, slotColor } from '@/app/components/slotColors';
import { planSkirmish, skirmishAiSeats, skirmishPlayers, HUMAN_PLAYER_ID, type SkirmishSetup } from '@/lib/skirmish';
import { TICK_RATE_HZ, type EntityId, type PlayerId, type TheatreId } from '@/shared/types';
import { CHAIR_AIR, getTheatre, matchConfigFor } from '@/config/theatre';
import { damageClassOf, firedOf } from '../play/[matchId]/game/fired';
import { FogMemory } from '../play/[matchId]/game/fogMemory';
import { MatchAudio } from '../play/[matchId]/game/matchAudio';
import { seesAsOwn } from '../play/[matchId]/game/relations';
import {
  COMPLETE_FX_MS,
  DEFENCE_MUZZLE_UP,
  HIT_FLASH_MS,
  INCOME_FX_MS,
  PROMOTE_FX_MS,
  STRIKE_FX_MS,
  deathFxLifetime,
  shotFxLifetime,
  type CompleteFx,
  type DeathFx,
  type IncomeFx,
  type ShotFx,
  type StrikeFx,
} from '../play/[matchId]/game/renderer';
import { gridToWorld, type Camera } from '../play/[matchId]/game/iso';
import type { WorldInput } from '../play/[matchId]/game3d/frame';
import type { Dev3DParams } from './params';
import { stageCrisis } from './stagedCrisis';

const STEP_MS = 1000 / TICK_RATE_HZ;
const INPUT_DELAY_TICKS = 1;
/** Longest stretch of simulation between two paints while stepping to the start tick. */
const SLICE_MS = 40;

interface Match {
  sim: Simulation;
  host: SkirmishHost;
  localId: PlayerId;
}

/** World Crisis: a match as the menu starts it, with one person in the air force's chair who does nothing. */
function crisisMatch({ side, seed, staged }: Dev3DParams, theatre: TheatreId): Match {
  const def = getTheatre(theatre);
  const config = matchConfigFor({
    def,
    matchId: `dev3d-${seed}`,
    matchSeed: seed,
    tickRateHz: TICK_RATE_HZ,
    inputDelayTicks: INPUT_DELAY_TICKS,
    people: [{ id: HUMAN_PLAYER_ID, name: 'Commander', countryId: def.sides[side].countryId, chairs: CHAIR_AIR }],
  });
  const sim = new Simulation(config);
  if (staged) stageCrisis(sim, staged);
  return { sim, host: new SkirmishHost(sim, HUMAN_PLAYER_ID, []), localId: sim.state.players[side].id };
}

function skirmish(params: Dev3DParams): Match {
  const { seed, difficulty, mapId, countryId, mode } = params;
  const rng = new Mulberry32(seed);
  const rivals = Math.min(params.nations - 1, skirmishAiSeats(mapId));
  const setup: SkirmishSetup = {
    playerName: 'Commander',
    countryId,
    mapId,
    mode,
    opponents: Array.from({ length: rivals }, () => ({ countryId: 'random' as const, difficulty })),
  };
  const { players, bots } = skirmishPlayers(setup, planSkirmish(setup, () => rng.nextU32()));
  const diplomacy = planSkirmish(setup).diplomacy;
  const sim = new Simulation({
    matchId: `dev3d-${seed}`,
    matchSeed: seed,
    tickRateHz: TICK_RATE_HZ,
    inputDelayTicks: INPUT_DELAY_TICKS,
    mapId,
    players,
    ...(diplomacy ? { diplomacy } : {}),
    ...(params.events ? { mapEvents: true } : {}),
    airlift: true,
    raids: true,
    navies: true,
    steadyWar: true,
    longGuns: true,
    spacing: true,
    lastingOre: true,
    bigFights: true,
    finalRules: true,
    ...(params.arms ? { nativeArms: true } : {}),
  });
  return { sim, localId: HUMAN_PLAYER_ID, host: new SkirmishHost(sim, HUMAN_PLAYER_ID, [{ playerId: HUMAN_PLAYER_ID, difficulty }, ...bots]) };
}

export class DevBattle {
  readonly sim: Simulation;
  readonly localId: PlayerId;
  readonly selection = new Set<EntityId>();
  readonly cam: Camera = { x: 0, y: 0, zoom: 1, viewW: 1, viewH: 1 };
  private readonly host: SkirmishHost;
  /** The cabinets of a World Crisis, when they are to fight. */
  private readonly cabinets: LocalAIDriver | null;
  private readonly memory: FogMemory;
  private readonly colors = new Map<PlayerId, string>();
  private readonly allVisible: Uint8Array;
  private differ: MatchAudio | null = null;
  private readonly events = {
    shots: [] as ShotFx[],
    deaths: [] as DeathFx[],
    strikes: [] as StrikeFx[],
    completes: [] as CompleteFx[],
    incomes: [] as IncomeFx[],
    hits: new Map<EntityId, number>(),
    promotes: new Map<EntityId, number>(),
  };
  private lastMs = -1;
  private owedMs = 0;

  constructor(private readonly params: Dev3DParams) {
    const { sim, host, localId } = params.theatre ? crisisMatch(params, params.theatre) : skirmish(params);
    this.sim = sim;
    this.host = host;
    this.localId = localId;
    this.cabinets = params.war ? LocalAIDriver.forSim(sim) : null;
    this.memory = new FogMemory(localId);
    for (const p of this.sim.state.players) this.colors.set(p.id, slotColor(displaySlot(p.slot, 0)));
    this.allVisible = new Uint8Array(this.sim.state.width * this.sim.state.height).fill(Visibility.Visible);
  }

  get tick(): number {
    return this.sim.state.tick;
  }

  private step(): void {
    for (const t of this.host.drainTicks()) {
      this.sim.step(this.cabinets?.merge(t.tick, t.commands) ?? t.commands);
      this.cabinets?.afterStep(t.tick);
    }
    this.host.submit(this.sim.state.tick + INPUT_DELAY_TICKS, []);
    this.memory.update(this.sim, this.vis);
  }

  /** Step to the start tick, yielding to the page between slices. `cancelled` stops it. */
  async runTo(tick: number, onProgress: (tick: number) => void, cancelled: () => boolean): Promise<void> {
    while (this.tick < tick && this.sim.state.phase === 'running' && !cancelled()) {
      const until = performance.now() + SLICE_MS;
      while (this.tick < tick && this.sim.state.phase === 'running' && performance.now() < until) this.step();
      onProgress(this.tick);
      await new Promise((r) => setTimeout(r));
    }
    if (this.tick < 0) this.step();
    this.differ = new MatchAudio(this.sim, this.localId, this.localId, () => ({ x: 0, y: 0, viewW: 1, viewH: 1 }), {
      destroyed: (x, y, size, tileW, tileH, air) => this.events.deaths.push({ x, y, size, tileW, tileH, air, bornMs: performance.now() }),
      hit: (id) => this.events.hits.set(id, performance.now()),
      completed: (x, y, tileW, tileH) => this.events.completes.push({ x, y, tileW, tileH, bornMs: performance.now() }),
      promoted: (id) => this.events.promotes.set(id, performance.now()),
      income: (x, y, amount) => this.events.incomes.push({ x, y, amount, bornMs: performance.now() }),
      shot: (shooter, target) => this.shot(shooter, target),
    });
    this.differ.update();
  }

  /** As GameController.pushShot. */
  private shot(shooter: Entity, target: Entity): void {
    const fired = firedOf(this.sim, shooter, damageClassOf(this.sim, target));
    if (!fired) return;
    const from = entityCenter(shooter);
    const to = entityCenter(target);
    this.events.shots.push({
      shooterId: shooter.id,
      targetId: target.id,
      fromX: from.x,
      fromY: from.y,
      fromUp: shooter.kind === 'structure' ? (DEFENCE_MUZZLE_UP[shooter.tileW] ?? 12) : shooter.layer === 'air' ? 26 : 4,
      toX: to.x,
      toY: to.y,
      toUp: target.kind === 'structure' ? 12 : target.layer === 'air' ? 24 : 2,
      warhead: fired.warhead,
      at: fired.at,
      splashTiles: fired.splashTiles,
      damage: fired.damage,
      bornMs: performance.now(),
    });
  }

  private strikes(now: number): void {
    const { width } = this.sim.state;
    for (const ev of this.sim.getPowerEvents(this.tick)) {
      if (ev.kind !== 'strike' || this.sim.findPlayer(ev.ownerId)?.techTree.superweapon.id !== ev.powerId) continue;
      if (!seesAsOwn(this.sim, this.localId, ev.ownerId) && this.vis[ev.y * width + ev.x] !== Visibility.Visible) continue;
      this.events.strikes.push({ x: ev.x, y: ev.y, radiusTiles: ev.radiusTiles, bornMs: now });
    }
  }

  private advance(now: number): void {
    const dt = this.lastMs < 0 ? 0 : Math.min(250, now - this.lastMs);
    this.lastMs = now;
    if (this.params.freeze) return;
    this.owedMs += dt;
    while (this.owedMs >= STEP_MS) {
      this.owedMs -= STEP_MS;
      if (this.sim.state.phase !== 'running') continue;
      this.step();
      this.differ?.update();
      this.strikes(now);
    }
  }

  private prune(now: number): void {
    const e = this.events;
    const keep = <T extends { bornMs: number }>(list: T[], life: (f: T) => number) => {
      let n = 0;
      for (const f of list) if (now - f.bornMs < life(f)) list[n++] = f;
      list.length = n;
    };
    keep(e.shots, (f) => shotFxLifetime(f, this.params.reducedMotion));
    keep(e.deaths, deathFxLifetime);
    keep(e.strikes, () => STRIKE_FX_MS);
    keep(e.completes, () => COMPLETE_FX_MS);
    keep(e.incomes, () => INCOME_FX_MS);
    for (const [id, at] of e.hits) if (now - at >= HIT_FLASH_MS) e.hits.delete(id);
    for (const [id, at] of e.promotes) if (now - at >= PROMOTE_FX_MS) e.promotes.delete(id);
  }

  private get vis(): Uint8Array {
    return this.params.fog ? this.sim.getVisibility(this.localId) : this.allVisible;
  }

  /** Advance to `now` and return what the game would hand its renderer. */
  frame(now: number): WorldInput {
    this.advance(now);
    this.prune(now);
    const e = this.events;
    return {
      dpr: window.devicePixelRatio || 1,
      cam: this.cam,
      sim: this.sim,
      localNationId: this.localId,
      vis: this.vis,
      memory: this.memory,
      alpha: this.params.freeze ? 1 : this.owedMs / STEP_MS,
      selection: this.selection,
      colorOf: (id) => this.colors.get(id) ?? '#9ca3af',
      placement: null,
      dragRect: null,
      markers: [],
      deathFx: e.deaths,
      hitFlash: e.hits,
      completeFx: e.completes,
      promoteFx: e.promotes,
      shotFx: e.shots,
      incomeFx: e.incomes,
      strikeFx: e.strikes,
      reducedMotion: this.params.reducedMotion,
      nowMs: now,
    };
  }

  private seen(e: Entity): boolean {
    const x = Math.floor(e.x / SUBTILES_PER_TILE);
    const y = Math.floor(e.y / SUBTILES_PER_TILE);
    return e.hp > 0 && e.transportId === null && this.vis[y * this.sim.state.width + x] === Visibility.Visible;
  }

  /** Centre the command view as the parameters ask. */
  aimCommandView(viewW: number, viewH: number): void {
    const { params, cam } = this;
    const { players, entities } = this.sim.state;
    const spawn = players.find((p) => p.id === this.localId)!.spawn;
    let at = { x: params.x ?? spawn.x + 0.5, y: params.z ?? spawn.y + 0.5 };
    if (params.focusFight) {
      let latest: Entity | null = null;
      for (const e of entities) if (e.lastFireTick >= 0 && this.seen(e) && e.lastFireTick > (latest?.lastFireTick ?? -1)) latest = e;
      if (latest) at = { x: latest.x / SUBTILES_PER_TILE, y: latest.y / SUBTILES_PER_TILE };
      else console.warn('[dev3d] focus=fight: nobody visible has fired yet; showing the base');
    }
    const w = gridToWorld(at.x, at.y);
    Object.assign(cam, { x: w.x, y: w.y, zoom: params.zoom, viewW, viewH });
  }

  /** The unit third and first person show: by id, by type (own first, then any), else an armed own one. */
  followed(): Entity | null {
    const { follow, fog } = this.params;
    const units = this.sim.state.entities.filter((e) => e.kind === 'unit' && e.hp > 0 && e.transportId === null);
    const own = units.filter((e) => e.ownerId === this.localId);
    if (follow === null) return own.find((e) => e.layer === 'ground' && !e.naval && this.sim.getUnitDef(e)?.weapon) ?? own[0] ?? null;
    const match = (e: Entity) => e.typeId === follow || String(e.id) === follow;
    const found = own.find(match) ?? (fog ? undefined : units.find(match));
    if (!found) throw new Error(`follow=${follow}: no such own unit at tick ${this.tick} (own: ${[...new Set(own.map((e) => e.typeId))].join(', ') || 'none'})`);
    return found;
  }

  dispose(): void {
    this.differ?.dispose();
  }
}
