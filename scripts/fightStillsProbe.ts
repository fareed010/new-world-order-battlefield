/** What test:fight runs inside the page: installFight is sent there as source, so it may use nothing outside itself. */
import type { Object3D } from 'three';
import type { AIController, Entity, LockstepTransport } from '../src/engine';
import type { PlayerId } from '../src/shared/types';
import type { GameController } from '../src/app/play/[matchId]/game/controller';
import type { World3D } from '../src/app/play/[matchId]/game3d/World3D';

export interface Reading {
  tick: number;
  /** Camera over the ground, tiles. */
  height: number;
  own: number;
  allied: number;
  enemy: number;
  /** Middle height on the screen of a soldier's and a vehicle's picking box, CSS px. */
  footPx: number;
  machinePx: number;
  /** How large a unit is drawn against life size, and its picking box against life size. */
  drawn: { foot: number; machine: number };
  boxed: { foot: number; machine: number };
  /** Share of the soldiers' pixels that trees do not hide, 0..1; and how far soldiers differ from what is behind them (0..255). */
  shown: number;
  contrast: number;
  /** Units of this fight whose middle is on the screen, 0..1. */
  framed: number;
  drawCalls: number;
  triangles: number;
  cpuMs: number;
}

export interface FightProbe {
  landed(): boolean;
  /** Two armies `size` strong (and a third as many allies) face each other near the middle of the map, every AI silent. */
  begin(size: number, gap: number): { x: number; y: number };
  /** Let them at each other. */
  charge(): void;
  until(tick: number): Promise<number>;
  look(zoom: number | null): void;
  /** Fly to the whole fight, as Space does. */
  frame(): void;
  /** Into the first tank of the player. */
  sit(): void;
  /** Look at the enemy's line. */
  face(): void;
  /** What the seat is told of who aims at it. */
  danger(): string;
  read(): Reading;
}

export function installFight(seed: number): void {
  const S = 256;
  const TOUGH = 3;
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
  const frame = () => new Promise<number>((r) => requestAnimationFrame(r));
  let spot = { x: 0, y: 0 };
  let orders: { playerId: PlayerId; units: number[]; to: { x: number; y: number } }[] = [];
  const cast = new Map<number, string>();
  let start = 0;

  const api: FightProbe = {
    landed: () => (((window as { __game?: GameController }).__game?.views.battle?.world as unknown as { stage?: string } | undefined)?.stage ?? '') === 'drawing',
    begin: (size, gap) => {
      const g = need();
      const { sim } = g;
      const { transport } = g.loop as unknown as { transport: LockstepTransport & { bots: AIController[] } };
      const queue = new Map<PlayerId, unknown[]>();
      transport.bots = sim.state.players.map((p) => {
        queue.set(p.id, []);
        return { playerId: p.id, update: () => queue.get(p.id)!.splice(0) } as unknown as AIController;
      });
      (window as unknown as { __orders: typeof queue }).__orders = queue;
      const { width, height } = sim.state;
      const open = (x: number, y: number) => x > 1 && y > 1 && x < width - 2 && y < height - 2 && [0, 4].includes(sim.state.tiles[y * width + x]);
      const { kinds } = (worldOf(g).terrain as unknown as { parts: { flora: { kinds: { scatter: { data: Float32Array } }[] } } }).parts.flora;
      const trees: [number, number][] = [];
      for (const { scatter } of kinds) for (let i = 0; i < scatter.data.length; i += 8) if (scatter.data[i + 3] > 0.5) trees.push([scatter.data[i], scatter.data[i + 2]]);
      // Open ground near the middle of the map with trees among the soldiers, far from every base.
      const WOODED = 70;
      let best = Infinity;
      for (let y = 10; y < height - 10; y += 2)
        for (let x = 12; x < width - 12; x += 2) {
          if (sim.state.entities.some((e) => e.kind === 'structure' && Math.hypot(e.x / S - x, e.y / S - y) < 13)) continue;
          let bad = 0;
          for (let v = -6; v <= 6; v++) for (let u = -9; u <= 9; u++) if (!open(x + u, y + v)) bad++;
          if (bad > 40) continue;
          let near = 0;
          for (const [tx, tz] of trees) if (Math.abs(tx - x) < 8 && Math.abs(tz - y) < 6) near++;
          const d = Math.max(0, WOODED - near) * 0.6 + bad * 1.5 + Math.hypot(x - width / 2, y - height / 2) * 0.4;
          if (d < best) [best, spot] = [d, { x, y }];
        }
      if (best === Infinity) throw new Error('no open ground on this map');
      const me = g.localNationId;
      const others = sim.state.players.filter((p) => p.id !== me);
      const foe = others.find((p) => sim.isHostile(me, p.id))!;
      const friend = others.find((p) => !sim.isHostile(me, p.id));
      const spawn = (sim as unknown as { spawnUnitNear(p: unknown, def: unknown, near: unknown): Entity }).spawnUnitNear.bind(sim);
      const kit = ['light_tank', 'rifleman', 'rifleman', 'rocket_trooper', 'heavy_tank', 'rifleman', 'light_tank', 'rocket_trooper', 'recon_buggy', 'rifleman'];
      const line = (p: (typeof others)[number], side: number, n: number, shift: number) => {
        const units: number[] = [];
        for (let i = 0; i < n; i++) {
          const def = p.techTree.units[kit[i % kit.length]] ?? p.techTree.units.rifleman;
          const row = i % 6;
          const rank = Math.floor(i / 6);
          const e = spawn(p, def, { x: (spot.x + side * (gap / 2 + rank * 1.2)) * S, y: (spot.y + shift + (row - 2.5) * 1.5) * S, tileW: 1, tileH: 1 });
          // Long enough for pictures of a fight, whatever the rules make of one.
          e.hp = e.maxHp = e.maxHp * TOUGH;
          units.push(e.id);
          cast.set(e.id, p.id);
        }
        orders.push({ playerId: p.id, units, to: { x: spot.x + Math.round(-side * gap * 0.3), y: spot.y } });
      };
      orders = [];
      line(sim.findPlayer(me)!, -1, size, 0);
      if (friend) line(friend, -1, Math.ceil(size / 3), -6);
      line(foe, 1, size + (friend ? Math.ceil(size / 3) : 0), 0);
      return spot;
    },
    charge: () => {
      const queue = (window as unknown as { __orders: Map<PlayerId, unknown[]> }).__orders;
      start = need().sim.tick;
      for (const o of orders) queue.get(o.playerId)!.push({ type: 'MOVE', unitIds: o.units, target: o.to, attackMove: true });
    },
    until: async (tick) => {
      const g = need();
      const patience = performance.now() + 90_000;
      while (g.sim.tick < start + tick) {
        if (performance.now() > patience) throw new Error(`the match stands still at tick ${g.sim.tick}`);
        await frame();
      }
      return g.sim.tick - start;
    },
    look: (zoom) => {
      const g = need();
      g.views.skipOpening();
      if (zoom !== null) (g as unknown as { cam: { zoom: number } }).cam.zoom = zoom;
      g.centerOnTile(spot.x, spot.y);
    },
    frame: () => {
      (need() as unknown as { frameFightAt(at: { x: number; y: number }): boolean }).frameFightAt(spot);
    },
    sit: () => {
      const g = need() as unknown as { sim: GameController['sim']; views: GameController['views']; localNationId: PlayerId; selection: Set<number> };
      const { sim } = g;
      const own = sim.state.entities.find((e) => cast.get(e.id) === g.localNationId && e.typeId === 'light_tank');
      const foe = sim.state.players.find((p) => sim.isHostile(g.localNationId, p.id));
      if (!own || !foe) throw new Error('no tank to sit in');
      own.hp = own.maxHp *= 4;
      const { spawnUnitNear } = sim as unknown as { spawnUnitNear(p: unknown, def: unknown, near: unknown): Entity };
      const shell = Object.values(foe.techTree.units).find((u) => u.category === 'vehicle' && u.weapon?.warhead === 'he_shell');
      if (!shell) throw new Error('no artillery');
      const guns = [-3, 3].map((off) => spawnUnitNear.call(sim, foe, shell, { x: (spot.x + 5) * S, y: (spot.y + off) * S, tileW: 1, tileH: 1 }).id);
      (window as unknown as { __orders: Map<PlayerId, unknown[]> }).__orders.get(foe.id)!.push({ type: 'ATTACK', unitIds: guns, targetId: own.id });
      g.selection.clear();
      g.selection.add(own.id);
      g.views.ride('third');
    },
    face: () => {
      const g = need();
      const { pilot } = g.views;
      if (pilot?.unit) pilot.lookYaw = Math.atan2(spot.y * S - pilot.unit.y, (spot.x + 3) * S - pilot.unit.x);
    },
    danger: () => {
      const { seatWatch: w } = need() as unknown as { seatWatch: { aimers: unknown[]; cover: { away: number } | null; shells: unknown[] } };
      return `${w.aimers.length} aim at the tank, cover ${w.cover ? `${w.cover.away.toFixed(1)} tiles away` : 'none'}, ${w.shells.length} shells on their way`;
    },
    read: () => {
      const g = need();
      const world = worldOf(g);
      const battle = g.views.battle!;
      const { sim, localNationId } = g;
      const alive = sim.state.entities.filter((e) => cast.has(e.id) && e.hp > 0);
      const held = (world.modules.units as unknown as { held: Map<number, { grow: number }> }).held;
      const middle = (a: number[]) => (a.length ? a.sort((x, y) => x - y)[a.length >> 1] : 0);
      const px = { foot: [] as number[], machine: [] as number[] };
      const drawn = { foot: [] as number[], machine: [] as number[] };
      const boxed = { foot: [] as number[], machine: [] as number[] };
      const { clientWidth: W, clientHeight: H } = world.canvas;
      let framed = 0;
      for (const e of alive) {
        const at = battle.toScreen(e.x / S, e.y / S);
        if (at.x > 0 && at.y > 0 && at.x < W && at.y < H) framed++;
        const kind = sim.getUnitDef(e)?.category === 'infantry' ? 'foot' : 'machine';
        const size = battle.unitSize(e.typeId);
        const life = world.modules.units?.sizeOf(e.typeId);
        if (!size || !life) continue;
        const h = held.get(e.id);
        // What the eye sees: the model as drawn, from its feet to its top.
        if (h) {
          drawn[kind].push(h.grow);
          px[kind].push(Math.max(life.height, life.radius * 1.2) * h.grow * battle.pxPerTile(e.x / S, e.y / S));
        }
        boxed[kind].push(size.height / life.height);
      }
      // The picture with and without the soldiers, and the same without a tree.
      const { composer } = world as unknown as { composer: { render(dt: number): void } };
      const parts = (world.terrain as unknown as { parts: { flora: { object: Object3D } } }).parts;
      const { batches } = world.modules.units as unknown as { batches: Map<string, { object: Object3D }> };
      const foot = [...batches].filter(([id]) => sim.findPlayer(localNationId)!.techTree.units[id.split('@')[0]]?.category === 'infantry').map(([, b]) => b.object);
      if (px.foot.length && !foot.length) throw new Error('no batch of soldiers found: how does units/models/index.ts name shapes now?');
      const show = (on: boolean) => foot.forEach((o) => void (o.visible = on));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(W / 1);
      canvas.height = Math.round(H / 1);
      const pen = canvas.getContext('2d', { willReadFrequently: true })!;
      const shoot = () => {
        composer.render(0);
        pen.drawImage(world.canvas, 0, 0, canvas.width, canvas.height);
        return pen.getImageData(0, 0, canvas.width, canvas.height).data;
      };
      const differ = () => {
        show(true);
        const a = shoot();
        show(false);
        const b = shoot();
        show(true);
        let n = 0;
        let sum = 0;
        for (let i = 0; i < a.length; i += 4) {
          const d = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]));
          if (d < 14) continue;
          n++;
          sum += d;
        }
        return { n, mean: n ? sum / n : 0 };
      };
      world.renderer.info.reset();
      const { drawCalls, triangles, cpuMs } = world.stats;
      const with_ = differ();
      parts.flora.object.visible = false;
      const bare = differ();
      parts.flora.object.visible = true;
      const count = (f: (id: string) => boolean) => alive.filter((e) => f(e.ownerId)).length;
      const two = (n: number) => Math.round(n * 100) / 100;
      const eye = world.camera.position;
      return {
        tick: sim.tick - start,
        height: two(eye.y - Math.max(world.terrain.heightAt(eye.x, eye.z), world.terrain.waterLevel)),
        own: count((id) => id === localNationId),
        allied: count((id) => id !== localNationId && !sim.isHostile(localNationId, id)),
        enemy: count((id) => sim.isHostile(localNationId, id)),
        footPx: Math.round(middle(px.foot)),
        machinePx: Math.round(middle(px.machine)),
        drawn: { foot: two(middle(drawn.foot)), machine: two(middle(drawn.machine)) },
        boxed: { foot: two(middle(boxed.foot)), machine: two(middle(boxed.machine)) },
        shown: two(bare.n ? Math.min(1, with_.n / bare.n) : 0),
        contrast: Math.round(with_.mean),
        framed: two(alive.length ? framed / alive.length : 0),
        drawCalls,
        triangles,
        cpuMs: two(cpuMs),
      };
    },
  };
  (window as unknown as { __fight: FightProbe }).__fight = api;
}
