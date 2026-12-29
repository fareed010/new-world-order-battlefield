/** What test:long runs inside the page: installLongBattle is sent there as source, so it may use nothing outside itself. */
import type { Object3D } from 'three';
import type { AIController, LockstepTransport } from '../src/engine';
import type { GameCommandInput } from '../src/shared/types';
import type { GameController } from '../src/app/play/[matchId]/game/controller';
import type { Effort } from '../src/app/play/[matchId]/game3d/pacing';
import type { World3D } from '../src/app/play/[matchId]/game3d/World3D';

/** Name, how to make it, how to undo it. */
export type Change = [string, () => void, () => void];

export interface LongBattle {
  /** Asked at every frame until it is true. */
  landed(): boolean;
  /** Drawing programs built after the loading screen, by the name of their material's shader: each may stop the picture. */
  late(): string[];
  /** Hand the nation to an AI as well, always at the same tick; the quality the picture is drawn at. */
  begin(): Promise<string>;
  state(): { tick: number; units: number; finished: boolean };
  skipTo(tick: number): Promise<ReturnType<LongBattle['state']>>;
  /** Put the camera over the thickest of the player's own units. */
  stand(): void;
  watch(ms: number): Promise<{ fps: number; p95: number; worst: number; near: number; step: number; drawCalls: number; triangles: number; cpuMs: number }>;
  /** Graphics milliseconds that each change takes off a whole frame, measured in turns with the frame unchanged. */
  compare(changes: readonly Change[]): Promise<[string, number][]>;
  /** The same for every step of Auto and for every part of the picture; first the frame unchanged. */
  costs(steps: readonly Effort[]): Promise<[string, number][]>;
}

export function installLongBattle(seed: number): void {
  const S = 256;
  // One number is asked for at a time only for the match and its seed: the same match every time.
  const real = crypto.getRandomValues.bind(crypto);
  crypto.getRandomValues = ((a: Uint32Array) => (a instanceof Uint32Array && a.length === 1 ? a.fill(seed) : real(a))) as typeof crypto.getRandomValues;

  const need = (): GameController => {
    const g = (window as { __game?: GameController }).__game;
    if (!g || g.isDisposed) throw new Error('no match on this page');
    return g;
  };
  const worldOf = (g: GameController): World3D => {
    const world = g.views.battle?.world;
    if (!world) throw new Error('no 3D view');
    if (world.failures.size) throw new Error(`switched off: ${[...world.failures.keys()].join(', ')}`);
    return world;
  };
  const own = (g: GameController) => g.sim.state.entities.filter((e) => e.kind === 'unit' && e.hp > 0 && e.ownerId === g.localNationId && e.transportId === null);
  const frame = () => new Promise<number>((r) => requestAnimationFrame(r));
  const NEAR = 10;
  /** Later than the slowest landing. An AI that starts a few ticks sooner or later plays another match, up to two minutes shorter. */
  const BEGIN_TICK = 200;
  let seat = { x: 0, y: 0 };
  /** The newest drawing program while the loading screen was up. */
  let ready = -1;
  type Programs = { id: number; type: string; name: string; cacheKey: string }[];
  const programsOf = (world: World3D | null | undefined) => ((world as unknown as { renderer?: { info: { programs: Programs | null } } } | null | undefined)?.renderer?.info.programs ?? []);

  const state = () => {
    const { sim } = need();
    return { tick: sim.tick, units: sim.state.entities.filter((e) => e.kind === 'unit' && e.hp > 0).length, finished: sim.state.phase === 'finished' };
  };

  const api: LongBattle = {
    landed: () => {
      const g = (window as { __game?: GameController }).__game;
      const world = g?.views.battle?.world;
      if ((world as unknown as { stage?: string } | undefined)?.stage === 'drawing') return true;
      for (const { id } of programsOf(world)) ready = Math.max(ready, id);
      return false;
    },
    late: () => programsOf(worldOf(need())).filter((p) => p.id > ready).map((p) => p.name || /(?:structures|terrain|units|fx)-[\w-]+/.exec(p.cacheKey)?.[0] || p.type),
    begin: async () => {
      const g = need();
      if (g.sim.tick > BEGIN_TICK) throw new Error(`landed at tick ${g.sim.tick}, after the AI should have taken over`);
      await api.skipTo(BEGIN_TICK);
      const { transport } = g.loop as unknown as { transport: LockstepTransport & { bots: AIController[] } };
      const Ai = transport.bots[0].constructor as typeof AIController;
      const mine = new Ai(g.sim, g.localNationId, 'hard');
      const submit = transport.submit.bind(transport);
      let seq = 1_000_000;
      transport.submit = (tick, commands) => submit(tick, [...commands, ...mine.update().map((c) => ({ ...c, seq: seq++ }) as GameCommandInput)]);
      return (worldOf(g) as unknown as { opts: { quality: string } }).opts.quality;
    },
    state,
    skipTo: async (tick) => {
      const g = need();
      while (g.sim.tick < tick && g.sim.state.phase !== 'finished') {
        g.loop.stepAvailable(Math.min(40, tick - g.sim.tick));
        await frame();
      }
      return state();
    },
    stand: () => {
      const g = need();
      const units = own(g);
      let most = -1;
      for (const a of units) {
        const n = units.filter((b) => Math.hypot(a.x - b.x, a.y - b.y) < NEAR * S).length;
        if (n > most) [most, seat] = [n, { x: a.x / S, y: a.y / S }];
      }
      if (most > 0) g.centerOnTile(seat.x, seat.y);
    },
    watch: async (ms) => {
      const g = need();
      const gaps: number[] = [];
      const from = await frame();
      let last = from;
      while (last - from < ms) {
        const t = await frame();
        gaps.push(t - last);
        last = t;
      }
      gaps.sort((a, b) => a - b);
      const { stats } = worldOf(g);
      const round = (n: number) => Math.round(n * 10) / 10;
      return {
        fps: Math.round((gaps.length * 1000) / (last - from)),
        p95: round(gaps[Math.floor(gaps.length * 0.95)]),
        worst: round(gaps[gaps.length - 1]),
        near: g.sim.state.entities.filter((e) => e.kind === 'unit' && e.hp > 0 && Math.hypot(e.x / S - seat.x, e.y / S - seat.y) < NEAR).length,
        step: g.views.battle?.effortStep ?? -1,
        drawCalls: stats.drawCalls,
        triangles: stats.triangles,
        cpuMs: round(stats.cpuMs),
      };
    },
    compare: async (changes) => {
      const world = worldOf(need());
      const { composer } = world as unknown as { composer: { render(dt: number): void } };
      const gl = world.renderer.getContext();
      const pixel = new Uint8Array(4);
      const REPEAT = 4;
      const ROUNDS = 7;
      // Reading one pixel back waits for the card to finish all it was given.
      const time = () => {
        const t = performance.now();
        for (let i = 0; i < REPEAT; i++) composer.render(0.016);
        world.renderer.setRenderTarget(null);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        return (performance.now() - t) / REPEAT;
      };
      const middle = (a: number[]) => a.sort((x, y) => x - y)[a.length >> 1];
      const whole: number[] = [];
      const saved = changes.map(() => [] as number[]);
      const { render } = world;
      // The match goes on underneath; nothing of it is drawn meanwhile.
      world.render = () => {};
      try {
        // The first round compiles.
        for (let round = -1; round < ROUNDS; round++) {
          for (const [i, [, make, undo]] of changes.entries()) {
            time();
            const before = time();
            make();
            time();
            const changed = time();
            undo();
            if (round < 0) continue;
            whole.push(before);
            saved[i].push(before - changed);
          }
          await frame();
        }
      } finally {
        world.render = render;
      }
      return [['the whole frame', middle(whole)], ...changes.map(([name], i): [string, number] => [name, middle(saved[i])])];
    },
    costs: async (steps) => {
      const world = worldOf(need());
      const { passes } = (world as unknown as { composer: { passes: { enabled: boolean; constructor: { name: string } }[] } }).composer;
      const { shadow } = world.modules.sky as unknown as { shadow: { autoUpdate: boolean; needsUpdate: boolean } };
      const auto = shadow.autoUpdate;
      const full = () => world.setEffort(steps[0]);
      const without = (name: string, o: Object3D): Change => {
        const was = o.visible;
        return [name, () => void (o.visible = false), () => void (o.visible = was)];
      };
      full();
      shadow.needsUpdate = false;
      return api.compare([
        ...steps.slice(1).map((e, i): Change => [`step ${i + 1} ${JSON.stringify(e)}`, () => world.setEffort(e), full]),
        ['shadow maps (less than 0: not drawn this frame)', () => void (shadow.autoUpdate = !auto), () => void (shadow.autoUpdate = auto)],
        ...passes.slice(1, -1).filter((p) => p.enabled).map((p): Change => [p.constructor.name, () => void (p.enabled = false), () => void (p.enabled = true)]),
        ...(['terrain', 'units', 'structures', 'fx', 'sky'] as const).flatMap((m) => (world.modules[m] ? [without(m, world.modules[m].object)] : [])),
      ]);
    },
  };
  (window as unknown as { __long: LongBattle }).__long = api;
}
