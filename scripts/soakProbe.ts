/**
 * What test:soak runs inside the page: installSoak is sent there as source, so it may use nothing outside itself.
 * It lets an AI command the player's own nation and turns the look of the unit being driven. Everything it orders
 * goes through the match's own command queue.
 */
import type { AIController, AIDifficulty, Entity, LockstepTransport, Pathfinder, Simulation } from '../src/engine';
import type { GameCommandInput } from '../src/shared/types';
import type { GameController } from '../src/app/play/[matchId]/game/controller';

/** Private parts of the match the probe uses. */
interface LoopInside {
  _speedPct: number;
  transport: LockstepTransport & { bots: AIController[] };
}
interface SimInside {
  pathfinder: Pathfinder;
  passFor(e: Entity): (i: number) => boolean;
}

export interface Pace {
  frames: number;
  /** Milliseconds between frames. */
  middle: number;
  p95: number;
  worst: number;
  /** Frames more than 100 ms after the one before. */
  hitches: number;
  /** World3D's own time per frame. */
  cpuMs: number;
  drawCalls: number;
  triangles: number;
}

export interface Soak {
  landed(): boolean;
  /** Hand the nation to an AI and run the clock at `speed` times real time. */
  begin(difficulty: AIDifficulty, speed: number): number;
  speed(times: number): void;
  /** The enemies sell every building they have and order nothing else, so the match ends by the ordinary surrender. */
  callOff(): void;
  state(): { tick: number; units: number; structures: number; riding: string | null; fallen: boolean; step: number; stalled: boolean; finished: boolean; won: boolean; failures: string[] };
  /** Look along a walkable way to the nearest enemy; true = one is in the sights. */
  steer(): boolean;
  restart(): void;
  pace(): Pace;
  /** Units that meant to go somewhere and stood still for a minute of the match, and a driven one that did not answer. */
  stuck(): string[];
  geometry(): { geometries: number; textures: number };
  /** How many of the matches played so far are still in memory. */
  kept(): number;
}

declare global {
  interface Window {
    __soak: Soak;
  }
}

export function installSoak(): void {
  const S = 256;
  const STILL_TICKS = 1200;
  const DRIVEN_STILL_TICKS = 160;
  const game = () => (window as { __game?: GameController }).__game;
  const need = (): GameController => {
    const g = game();
    if (!g || g.isDisposed) throw new Error('no match on this page');
    return g;
  };
  const inside = (g: GameController) => g.loop as unknown as LoopInside;

  let watched: GameController | null = null;
  const played: WeakRef<Simulation>[] = [];
  let gaps: number[] = [];
  let last = -1;
  let lookedTick = 0;
  let still = new Map<number, { x: number; y: number; tick: number; told: boolean }>();
  let driven: { id: number; x: number; y: number; tick: number; told: boolean } | null = null;
  let stuck: string[] = [];

  const name = (e: Entity) => `${e.typeId} ${e.id} of ${e.ownerId} at ${(e.x / S).toFixed(1)},${(e.y / S).toFixed(1)}`;
  const watchUnits = (sim: Simulation) => {
    const seen = new Map<number, { x: number; y: number; tick: number; told: boolean }>();
    for (const e of sim.state.entities) {
      if (e.kind !== 'unit' || e.hp <= 0 || e.transportId !== null) continue;
      const going = e.order === 'move' ? e.moveTarget !== null : e.order === 'harvest' ? e.harvestState === 'to_ore' : false;
      const was = still.get(e.id);
      const moved = !was || Math.hypot(e.x - was.x, e.y - was.y) > S;
      if (!going || moved || e.lastFireTick > sim.tick - 200) {
        seen.set(e.id, { x: e.x, y: e.y, tick: sim.tick, told: false });
        continue;
      }
      seen.set(e.id, was);
      if (was.told || sim.tick - was.tick < STILL_TICKS) continue;
      was.told = true;
      const goal = e.moveTarget ? ` to ${e.moveTarget.x},${e.moveTarget.y}` : '';
      stuck.push(`tick ${sim.tick}: ${name(e)} stands still on its way${goal} (${e.order}, path ${e.pathIndex}/${e.path.length})`);
    }
    still = seen;
  };
  const watchDriven = (g: GameController) => {
    const { sim } = g;
    const p = g.views.pilot;
    const u = p?.driving && !g.views.mourning ? p.unit : undefined;
    if (!p || !u || Math.hypot(p.ahead, p.side) < 0.5) return (driven = null);
    if (driven?.id !== u.id || Math.hypot(u.x - driven.x, u.y - driven.y) > S / 2) return (driven = { id: u.id, x: u.x, y: u.y, tick: sim.tick, told: false });
    if (driven.told || sim.tick - driven.tick < DRIVEN_STILL_TICKS) return driven;
    driven.told = true;
    stuck.push(`tick ${sim.tick}: driven ${name(u)} does not move with the key held (look ${p.lookYaw.toFixed(2)})`);
    return driven;
  };
  const watch = (t: number) => {
    requestAnimationFrame(watch);
    const g = game();
    if (!g || g !== watched || g.isDisposed) return;
    if (last > 0) gaps.push(t - last);
    last = t;
    if (g.sim.tick - lookedTick < 20) return;
    lookedTick = g.sim.tick;
    watchUnits(g.sim);
    watchDriven(g);
  };
  requestAnimationFrame(watch);

  const restart = () => {
    gaps = [];
    last = -1;
  };

  window.__soak = {
    landed: () => {
      const g = game();
      return !!g && !g.isDisposed && g !== watched && (g.views.battle?.world as unknown as { stage?: string } | undefined)?.stage === 'drawing';
    },
    begin: (difficulty, speed) => {
      const g = need();
      const { transport } = inside(g);
      const Ai = transport.bots[0].constructor as typeof AIController;
      const mine = new Ai(g.sim, g.localNationId, difficulty);
      const submit = transport.submit.bind(transport);
      let seq = 1_000_000;
      transport.submit = (tick, commands) => submit(tick, [...commands, ...mine.update().map((c) => ({ ...c, seq: seq++ }) as GameCommandInput)]);
      watched = g;
      played.push(new WeakRef(g.sim));
      still = new Map();
      driven = null;
      stuck = [];
      lookedTick = g.sim.tick;
      restart();
      inside(g)._speedPct = speed * 100;
      return g.config.matchSeed;
    },
    speed: (times) => {
      inside(need())._speedPct = times * 100;
      restart();
    },
    callOff: () => {
      const g = need();
      const { sim } = g;
      const friend = sim.findPlayer(g.localNationId)?.allianceId;
      for (const bot of inside(g).transport.bots) {
        if (sim.findPlayer(bot.playerId)?.allianceId === friend) continue;
        bot.update = () =>
          sim.state.entities
            .filter((e) => e.kind === 'structure' && e.ownerId === bot.playerId && e.hp > 0)
            .map((e) => ({ type: 'SELL', playerId: bot.playerId, structureId: e.id }));
      }
    },
    state: () => {
      const g = need();
      const { sim } = g;
      const { battle } = g.views;
      const i = sim.state.players.findIndex((p) => p.id === g.localNationId);
      return {
        tick: sim.tick,
        units: sim.state.entities.filter((e) => e.kind === 'unit' && e.hp > 0).length,
        structures: sim.state.entities.filter((e) => e.kind === 'structure' && e.hp > 0).length,
        riding: g.views.pilot?.unit?.typeId ?? null,
        fallen: g.views.mourning,
        step: battle?.effortStep ?? -1,
        stalled: g.loop.stalled,
        finished: sim.state.phase === 'finished',
        won: sim.state.phase === 'finished' && (sim.state.winnerMask & (1 << (sim.state.players[i]?.index ?? 31))) !== 0,
        failures: battle ? [...battle.world.failures].map(([m, e]) => `${m}: ${String(e)}`) : ['no 3D view'],
      };
    },
    steer: () => {
      const g = need();
      const p = g.views.pilot;
      const u = p?.unit;
      if (!p || !u || g.views.mourning) return false;
      const { sim } = g;
      const friend = sim.findPlayer(g.localNationId)?.allianceId;
      let foe: Entity | null = null;
      let near = Infinity;
      for (const e of sim.state.entities) {
        if (e.hp <= 0 || e.ownerId === '' || sim.findPlayer(e.ownerId)?.allianceId === friend || e.transportId !== null) continue;
        const d = Math.hypot(e.x - u.x, e.y - u.y) / S;
        if (d < near) [foe, near] = [e, d];
      }
      if (!foe) return false;
      const half = foe.kind === 'structure' ? foe.tileW / 2 : 0;
      let [x, y] = [foe.x / S + half, foe.y / S + half];
      const inSights = near < 5;
      if (!inSights) {
        const W = sim.state.width;
        const { pathfinder } = sim as unknown as SimInside;
        const way = pathfinder.findPath(Math.floor(u.y / S) * W + Math.floor(u.x / S), Math.floor(y) * W + Math.floor(x), (sim as unknown as SimInside).passFor(u), 20_000);
        const next = way[Math.min(1, way.length - 1)];
        if (next !== undefined) [x, y] = [(next % W) + 0.5, Math.floor(next / W) + 0.5];
      }
      const to = Math.atan2(y - p.drive.z, x - p.drive.x) - p.lookYaw;
      p.turn(Math.atan2(Math.sin(to), Math.cos(to)), -p.lookPitch - 0.06);
      return inSights;
    },
    restart,
    pace: () => {
      const sorted = [...gaps].sort((a, b) => a - b);
      const at = (k: number) => Math.round((sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * k))] ?? 0) * 10) / 10;
      const stats = need().views.battle?.world.stats;
      return { frames: sorted.length, middle: at(0.5), p95: at(0.95), worst: at(1), hitches: sorted.filter((g) => g > 100).length, cpuMs: Math.round((stats?.cpuMs ?? 0) * 10) / 10, drawCalls: stats?.drawCalls ?? 0, triangles: stats?.triangles ?? 0 };
    },
    stuck: () => stuck,
    geometry: () => {
      const stats = need().views.battle?.world.stats;
      return { geometries: stats?.geometries ?? 0, textures: stats?.textures ?? 0 };
    },
    kept: () => played.filter((r) => r.deref()).length,
  };
}
