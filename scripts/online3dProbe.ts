/**
 * What test:online3d reads inside the page: installProbe is sent there as source, so it may use nothing
 * outside itself. It steers through the same calls the mouse makes and never writes to the simulation.
 */
import type { Entity, Pathfinder, Simulation } from '../src/engine';
import type { GameController } from '../src/app/play/[matchId]/game/controller';

/** Private parts of the simulation the probe reads. */
interface SimInside {
  pathfinder: Pathfinder;
  passFor(e: Entity): (i: number) => boolean;
}
/** The lists the render modules draw from. */
interface WorldInside {
  frame: { units: readonly Entity[]; structures: readonly Entity[] };
  stage: string;
}

export interface Probe {
  drawing(): boolean;
  ready(): boolean;
  tick(): number;
  inputDelay(): number;
  riding(): number | null;
  isFallen(): boolean;
  driven(): number | null;
  anyDriven(): boolean;
  drivers(): string;
  look(): number;
  place(): [number, number];
  away(x: number, y: number): number;
  /** Turn towards the nearest enemy soldier along a walkable way; `fire` once it is in the sights. */
  hunt(): { fire: boolean; fallen: boolean };
  measure(): boolean;
  measured(): { hz: number; stalled: number; jump: number; walked: number; shots: number; fps: number; seconds: number };
  cooling(a: string, b: string): boolean;
  offered(from: string): boolean;
  /** How many alliances of two or more there are. */
  alliances(): number;
  won(): boolean;
  /** The buttons were up, and then the view was taken back to orbit (loop 359). */
  liftedOff(): boolean;
  fog(): { looks: number; seen: number; hidden: number; leaks: string[] };
}

declare global {
  interface Window {
    __probe: Probe;
  }
}

export function installProbe(): void {
  const S = 256;
  const game = () => (window as { __game?: GameController }).__game;
  const need = (): GameController => {
    const g = game();
    if (!g) throw new Error('no match on this page');
    return g;
  };
  const world = (g: GameController) => (g.views.battle?.world ?? null) as unknown as WorldInside | null;
  const pilot = () => need().views.pilot;
  const nation = (sim: Simulation, id: string) => sim.state.players.find((p) => p.id === id);
  const friends = (sim: Simulation, a: string, b: string) => {
    const [p, q] = [nation(sim, a), nation(sim, b)];
    return !!p && !!q && p.allianceId === q.allianceId;
  };
  const mid = (e: Entity) => ({ x: e.x / S + e.tileW / 2 - (e.kind === 'unit' ? e.tileW / 2 : 0), y: e.y / S + e.tileH / 2 - (e.kind === 'unit' ? e.tileH / 2 : 0) });

  // Fog -----------------------------------------------------------------------
  // Judged from first principles, not with the visibility map the views use: an enemy may be drawn only if
  // something of ours, now or a moment ago (the map is refreshed every 4 ticks), is near enough to see it.
  const fog = { looks: 0, seen: 0, hidden: 0, leaks: [] as string[] };
  let eyes: { tick: number; x: number; y: number; r: number }[] = [];
  let lookedTick = -1;
  let wholeMapTick = -Infinity;
  const SLACK = 2;
  const checkFog = (g: GameController) => {
    const { sim } = g;
    const view = world(g);
    if (!view || view.stage !== 'drawing' || sim.tick === lookedTick || sim.state.phase !== 'running') return;
    if (sim.tick > lookedTick + 10) eyes = [];
    lookedTick = sim.tick;
    const me = g.localNationId;
    // Whoever took a satellite sees the whole map for a while, and until the map of what is seen is drawn anew after it.
    if (sim.mapIntelUntil(me) >= 0) wholeMapTick = sim.tick;
    if (sim.tick - wholeMapTick <= 8) return;
    // A defeated nation that shares no living nation's sight looks on, and sees the whole map (GameController.observerReveal).
    if (nation(sim, me)?.defeated && !sim.state.players.some((p) => p.id !== me && !p.defeated && sim.sharesVision(p.id, me))) return;
    eyes = eyes.filter((e) => e.tick > sim.tick - 8);
    for (const e of sim.state.entities)
      if (e.hp > 0 && e.ownerId !== '' && friends(sim, me, e.ownerId)) {
        const m = mid(e);
        eyes.push({ tick: sim.tick, x: m.x, y: m.y, r: e.sightTiles + (e.drive ? 4 : 0) + Math.max(e.tileW, e.tileH) });
      }
    // A shot gives its place away for a moment; so do recon and strikes.
    for (const z of sim.getPowerZones()) eyes.push({ tick: sim.tick, x: z.x + 0.5, y: z.y + 0.5, r: z.radiusTiles });
    if (eyes.length === 0) return;
    const { units, structures } = view.frame;
    let enemies = 0;
    for (const e of [...units, ...structures]) {
      if (e.ownerId === '' || e.hp <= 0 || friends(sim, me, e.ownerId)) continue;
      enemies++;
      const m = mid(e);
      const near = eyes.some((o) => Math.hypot(o.x - m.x, o.y - m.y) <= o.r + SLACK + Math.max(e.tileW, e.tileH) / 2);
      if (!near && fog.leaks.length < 5) fog.leaks.push(`${e.typeId} ${e.id} of ${e.ownerId} drawn at tick ${sim.tick} with nobody near`);
    }
    const all = sim.state.entities.filter((e) => e.hp > 0 && e.ownerId !== '' && !friends(sim, me, e.ownerId)).length;
    fog.looks++;
    if (enemies > 0) fog.seen++;
    if (all > enemies) fog.hidden++;
  };

  // Pace and smoothness ---------------------------------------------------------
  let m: { t: number; tick: number; frames: number; stalled: number; jump: number; walked: number; shots: number; fireTick: number; last: { id: number; x: number; z: number; t: number } | null } | null = null;
  let [hadButtons, lifted] = [false, false];
  const watch = (t: number) => {
    requestAnimationFrame(watch);
    const g = game();
    if (!g || g.isDisposed) return;
    checkFog(g);
    hadButtons ||= [...document.querySelectorAll('.hud-note')].some((e) => e.textContent?.includes('Your orders work already'));
    lifted ||= hadButtons && g.views.opening;
    if (!m) return;
    m.frames++;
    if (g.loop.stalled) m.stalled++;
    const d = g.views.pilot?.drive;
    const u = d && g.sim.getEntity(d.unitId);
    if (!d || !u) {
      m.last = null;
      return;
    }
    if (u.lastFireTick > m.fireTick) {
      m.fireTick = u.lastFireTick;
      m.shots++;
    }
    if (m.last?.id === d.unitId) {
      const step = Math.hypot(d.x - m.last.x, d.z - m.last.z);
      m.walked += step;
      m.jump = Math.max(m.jump, step - ((t - m.last.t) / 1000) * 2);
    }
    m.last = { id: d.unitId, x: d.x, z: d.z, t };
  };
  requestAnimationFrame(watch);

  // Hunting -----------------------------------------------------------------------
  const turnTo = (x: number, z: number) => {
    const p = pilot();
    if (!p) return 0;
    const to = Math.atan2(z - p.drive.z, x - p.drive.x) - p.lookYaw;
    const by = Math.atan2(Math.sin(to), Math.cos(to));
    p.turn(by, -p.lookPitch - 0.05);
    return Math.abs(by);
  };

  window.__probe = {
    drawing: () => !!game() && world(need())?.stage === 'drawing',
    ready: () => need().views.commanding,
    tick: () => need().sim.tick,
    inputDelay: () => need().loop.lag - 1,
    riding: () => pilot()?.unitId ?? null,
    isFallen: () => need().views.mourning,
    driven: () => need().sim.drivenUnitOf(need().localSeatId)?.id ?? null,
    anyDriven: () => need().sim.state.entities.some((e) => e.drive && e.ownerId === 'n-russia'),
    drivers: () => JSON.stringify(need().sim.state.entities.filter((e) => e.drive).map((e) => ({ id: e.id, owner: e.ownerId, tick: need().sim.tick, drive: e.drive }))),
    look: () => pilot()?.lookYaw ?? 0,
    place: () => {
      const d = pilot()?.drive;
      return d ? [d.x, d.z] : [0, 0];
    },
    away: (x, y) => {
      const d = pilot()?.drive;
      return d ? Math.hypot(d.x - x, d.z - y) : 0;
    },
    hunt: () => {
      const g = need();
      const { sim } = g;
      const p = g.views.pilot;
      const u = p?.unit;
      if (!p || !u || g.views.mourning) return { fire: false, fallen: g.views.mourning };
      const at = mid(u);
      let foe: Entity | null = null;
      let best = Infinity;
      for (const e of sim.state.entities) {
        // Each goes for the other's driven soldier: a scripted appointment, not something the page shows.
        if (e.hp <= 0 || e.kind !== 'unit' || e.ownerId === g.localNationId || !e.drive) continue;
        const d = Math.hypot(e.x / S - at.x, e.y / S - at.y);
        if (d < best) [foe, best] = [e, d];
      }
      if (!foe) return { fire: false, fallen: false };
      const f = mid(foe);
      if (best < 3.6) {
        turnTo(f.x, f.y);
        return { fire: true, fallen: false };
      }
      const W = sim.state.width;
      const inside = sim as unknown as SimInside;
      const way = inside.pathfinder.findPath(Math.floor(at.y) * W + Math.floor(at.x), Math.floor(f.y) * W + Math.floor(f.x), inside.passFor(u), 20_000);
      const next = way[Math.min(1, way.length - 1)];
      if (next !== undefined) turnTo((next % W) + 0.5, Math.floor(next / W) + 0.5);
      return { fire: false, fallen: false };
    },
    measure: () => {
      m = { t: performance.now(), tick: need().sim.tick, frames: 0, stalled: 0, jump: 0, walked: 0, shots: 0, fireTick: need().sim.tick, last: null };
      return true;
    },
    measured: () => {
      if (!m) throw new Error('not measuring');
      const s = (performance.now() - m.t) / 1000;
      return { hz: (need().sim.tick - m.tick) / s, stalled: m.stalled / Math.max(1, m.frames), jump: m.jump, walked: m.walked, shots: m.shots, fps: m.frames / s, seconds: s };
    },
    cooling: (a, b) => need().sim.pairCooldownTicks(a, b) > 0,
    offered: (from) => need().sim.proposalTicksLeft(from, need().localNationId) > 0,
    alliances: () => {
      const n = new Map<number, number>();
      for (const p of need().sim.state.players) n.set(p.allianceId, (n.get(p.allianceId) ?? 0) + 1);
      return [...n.values()].filter((c) => c > 1).length;
    },
    liftedOff: () => lifted,
    won: () => {
      const { sim, localNationId } = need();
      const i = sim.state.players.find((p) => p.id === localNationId)?.index ?? -1;
      return sim.state.phase === 'finished' && i >= 0 && (sim.state.winnerMask & (1 << i)) !== 0;
    },
    fog: () => fog,
  };
}
