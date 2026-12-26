/**
 * What lies on the sea of World Crisis: merchant ships on the lanes, which turn back where a lane is closed, mines, the
 * places where hidden launchers and ships were last seen, and crews that wait for rescue.
 */

import { Color, DynamicDrawUsage, Euler, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3, type BufferGeometry } from 'three';
import { SUBTILES_PER_TILE, Terrain } from '@/engine';
import type { Frame, ModuleContext } from '../contract';
import type { CrisisFrame } from '../crisis';
import { freighter, mine, tanker } from './flyers';
import { BORDER, TARGET } from './marks';
import { PUFF } from './particles';
import { between, rand, spread } from './random';
import type { Stage } from './stage';

const SHIPS = 16;
/** Tiles a second. */
const PACE = 0.42;
/** Ships keep to the right of the lane, this many tiles off its middle. */
const ASIDE = 0.8;
/** How far before a closed lane they turn round, in tiles. */
const STOP = 3;
const MINES = 128;
/** Where they lie in their field, in tiles from its middle. */
const LAID: readonly (readonly [number, number])[] = [[0.3, 0.2], [-1.2, 0.5], [0.9, -1.1], [-0.5, -1.4], [1.4, 0.9], [-0.2, 1.5]];
/** Merchant ships keep this far from warships, in tiles. */
const BERTH = 3.4;
/** From this height on, in tiles, a shadow on the water is a pixel or two. */
const SHADOWS_BELOW = 90;
/** A contact fades until it is this old, in ticks. */
const CONTACT_TICKS = 1800;

interface Ship {
  /** Tiles along the route, and which way: 1 out to the ocean, -1 in. */
  s: number;
  way: 1 | -1;
  /** Turning round: 1 = just begun, 0 = on its course. */
  turning: number;
  /** Tiles it has stood off its course, to the right of the route, for a warship in its way. */
  off: number;
  readonly tanker: boolean;
  /** Whose trade it carries: a lane may be closed to one side and open to the other. */
  readonly trade: 0 | 1;
}

/** The way over deep water through the middles of the lanes, from the head of the gulf to the edge of the map. */
export function laneRoute(tiles: ArrayLike<number>, width: number, height: number, lanes: readonly { readonly x: number; readonly y: number }[]): { x: number; z: number }[] {
  const wet = (i: number) => tiles[i] === Terrain.Water;
  // Tiles to the nearest shore, up to 4: ships keep off it.
  const off = new Uint8Array(width * height).fill(4);
  let edge: number[] = [];
  for (let i = 0; i < off.length; i++) {
    if (wet(i)) continue;
    off[i] = 0;
    edge.push(i);
  }
  const around = (i: number): number[] => {
    const [x, y] = [i % width, Math.floor(i / width)];
    return [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, y > 0 ? i - width : -1, y < height - 1 ? i + width : -1].filter((n) => n >= 0);
  };
  for (let d = 1; d < 4; d++) {
    const next: number[] = [];
    for (const i of edge)
      for (const n of around(i)) {
        if (off[n] <= d) continue;
        off[n] = d;
        next.push(n);
      }
    edge = next;
  }
  /** Cheapest way from a tile to every other over water. */
  const field = (from: number) => {
    const cost = new Float32Array(width * height).fill(Infinity);
    const back = new Int32Array(width * height).fill(-1);
    cost[from] = 0;
    let open = [from];
    while (open.length) {
      const next: number[] = [];
      for (const i of open)
        for (const n of around(i)) {
          if (!wet(n)) continue;
          const c = cost[i] + 1 + (4 - off[n]) * 1.5;
          if (c >= cost[n]) continue;
          cost[n] = c;
          back[n] = i;
          next.push(n);
        }
      open = next;
    }
    return { cost, back };
  };
  const at = lanes.map((l) => l.y * width + l.x).filter(wet).sort((a, b) => (a % width) - (b % width));
  if (at.length < 2) return [];
  const [first, last] = [field(at[0]), field(at[at.length - 1])];
  // The far end in the west, and the open sea at the edge of the map in the east.
  let [head, sea] = [at[0], at[at.length - 1]];
  let [longest, shortest] = [-1, Infinity];
  for (let i = 0; i < off.length; i++) {
    const [x, y] = [i % width, Math.floor(i / width)];
    if (off[i] >= 4 && first.cost[i] < Infinity && x < at[0] % width && first.cost[i] < last.cost[i] && first.cost[i] > longest) [longest, head] = [first.cost[i], i];
    if (off[i] >= 3 && (x === width - 1 || y === height - 1) && last.cost[i] < shortest) [shortest, sea] = [last.cost[i], i];
  }
  const stops = [head, ...at, sea];
  const path: number[] = [];
  for (let i = 1; i < stops.length; i++) {
    const { back } = field(stops[i]);
    for (let p = stops[i - 1]; p >= 0 && p !== stops[i]; p = back[p]) path.push(p);
  }
  path.push(sea);
  // Every tile's step evened out over its neighbours along the way, over fewer of them where that would cut a cape.
  return path.map((_, i) => {
    for (let reach = 5; ; reach--) {
      let [x, z, n] = [0, 0, 0];
      for (let j = Math.max(0, i - reach); j <= Math.min(path.length - 1, i + reach); j++) {
        x += (path[j] % width) + 0.5;
        z += Math.floor(path[j] / width) + 0.5;
        n++;
      }
      [x, z] = [x / n, z / n];
      if (reach === 0 || off[Math.floor(z) * width + Math.floor(x)] >= 2) return { x, z };
    }
  });
}

export class SeaLanes {
  readonly object = new Group();
  private route: { x: number; z: number }[] = [];
  private readonly along: number[] = [];
  /** Stretch of the route inside each lane, by lane. */
  private spans: [number, number][] = [];
  private readonly ships: Ship[] = [];
  private readonly material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.15 });
  private readonly hulls: readonly [InstancedMesh<BufferGeometry, MeshStandardMaterial>, InstancedMesh<BufferGeometry, MeshStandardMaterial>];
  private readonly mines: InstancedMesh<BufferGeometry, MeshStandardMaterial>;
  private readonly m = new Matrix4();
  private readonly q = new Quaternion();
  private readonly turn = new Euler(0, 0, 0, 'YZX');
  private readonly at = new Vector3();
  private readonly one = new Vector3(1, 1, 1);
  private readonly tint = new Color();
  private charted = false;
  private ringAt = 0;
  private smokeAt = 0;

  constructor(
    private readonly st: Stage,
    private readonly ctx: ModuleContext,
  ) {
    const mesh = (g: BufferGeometry, most: number) => {
      const m = new InstancedMesh(g, this.material, most);
      m.instanceMatrix.setUsage(DynamicDrawUsage);
      m.setColorAt(0, this.tint.set(0xffffff));
      m.frustumCulled = false;
      m.count = 0;
      m.visible = false;
      this.object.add(m);
      return m;
    };
    this.hulls = [mesh(tanker(), SHIPS), mesh(freighter(), SHIPS)];
    this.mines = mesh(mine(), MINES);
  }

  update(frame: Frame): void {
    const { theatre } = frame;
    this.object.visible = !!theatre;
    if (!theatre) return;
    if (!this.charted) this.chart(theatre);
    this.sail(frame, theatre);
    this.lay(frame, theatre);
    this.signs(frame, theatre);
  }

  private chart(theatre: CrisisFrame): void {
    this.charted = true;
    const { state, width, height } = this.ctx;
    this.route = laneRoute(state.tiles, width, height, theatre.def.lanes);
    const { route, along } = this;
    let run = 0;
    route.forEach((p, i) => {
      if (i) run += Math.hypot(p.x - route[i - 1].x, p.z - route[i - 1].z);
      along.push(run);
    });
    this.spans = theatre.def.lanes.map((l) => {
      let [a, b] = [Infinity, -Infinity];
      route.forEach((p, i) => {
        if (Math.hypot(p.x - l.x - 0.5, p.z - l.y - 0.5) > l.radius) return;
        a = Math.min(a, along[i]);
        b = Math.max(b, along[i]);
      });
      return [a, b];
    });
    if (run < 20) return;
    for (let i = 0; i < SHIPS; i++) this.ships.push({ s: ((i + 0.3 + 0.4 * rand()) / SHIPS) * run, way: i % 2 ? 1 : -1, turning: 0, off: 0, tanker: i % 5 !== 2 && i % 7 !== 3, trade: i % 4 < 2 ? 0 : 1 });
  }

  private sail(frame: Frame, theatre: CrisisFrame): void {
    const [a, b] = this.hulls;
    a.count = b.count = 0;
    const { along, route } = this;
    const end = along[along.length - 1] ?? 0;
    for (const ship of this.ships) {
      if (ship.turning > 0) ship.turning = Math.max(0, ship.turning - frame.dt / 7);
      else {
        for (let i = 0; i < this.spans.length; i++) {
          if (!theatre.lanes[i].closed[ship.trade]) continue;
          const gate = ship.way > 0 ? this.spans[i][0] - ship.s : ship.s - this.spans[i][1];
          if (gate < 0 || gate > STOP) continue;
          ship.way = ship.way > 0 ? -1 : 1;
          ship.turning = 1;
          break;
        }
      }
      ship.s += ship.way * PACE * frame.dt * (ship.turning > 0 ? 0.35 : 1);
      // Through the port at one end, and in from the ocean at the other.
      if (ship.s > end - 1 || ship.s < 1) {
        ship.s = Math.min(end - 1.01, Math.max(1.01, ship.s));
        ship.way = ship.way > 0 ? -1 : 1;
        ship.turning = 1;
      }
      let lo = 0;
      let hi = along.length - 1;
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (along[mid] <= ship.s) lo = mid;
        else hi = mid;
      }
      const [p, q] = [route[lo], route[hi]];
      const k = (ship.s - along[lo]) / Math.max(1e-3, along[hi] - along[lo]);
      const [ahead, behind] = [route[Math.min(route.length - 1, lo + 3)], route[Math.max(0, lo - 2)]];
      const base = Math.atan2(ahead.z - behind.z, ahead.x - behind.x);
      const swing = ship.turning * ship.turning * (3 - 2 * ship.turning);
      const yaw = base + (ship.way > 0 ? 0 : Math.PI) + Math.PI * swing;
      // To the right of the way it goes, and over to the other side while it turns.
      const lane = ASIDE * ship.way * (1 - 2 * swing);
      const [nx, nz] = [-Math.sin(base), Math.cos(base)];
      let off = 0;
      for (const e of frame.units) {
        if (!e.naval) continue;
        const dx = p.x + nx * lane - e.x / SUBTILES_PER_TILE;
        const dz = p.z + nz * lane - e.y / SUBTILES_PER_TILE;
        const near = Math.hypot(dx, dz);
        if (near < BERTH) off += (dx * nx + dz * nz < 0 ? -1 : 1) * (BERTH - near);
      }
      ship.off += (Math.max(-BERTH, Math.min(BERTH, off)) - ship.off) * (1 - Math.exp(-frame.dt * 0.5));
      if (!this.st.isWater(p.x + nx * (lane + ship.off), p.z + nz * (lane + ship.off))) ship.off *= Math.exp(-frame.dt * 3);
      const side = lane + ship.off;
      const [x, z] = [p.x + (q.x - p.x) * k + nx * side, p.z + (q.z - p.z) * k + nz * side];
      const swell = this.st.calm ? 0 : 1;
      this.turn.set(Math.sin(this.st.now * 0.7 + ship.s) * 0.02 * swell, -yaw, Math.sin(this.st.now * 0.5 + ship.s * 2) * 0.012 * swell);
      this.at.set(x, this.ctx.terrain.waterLevel, z);
      const mesh = ship.tanker ? a : b;
      const seen = frame.seesPoint(x, z);
      this.m.compose(this.at, this.q.setFromEuler(this.turn), this.one);
      mesh.setMatrixAt(mesh.count, this.m);
      mesh.setColorAt(mesh.count++, this.tint.setScalar(seen ? 1 : 0.42));
      if (seen && this.st.inView(x, 0, z, 3) && rand() < frame.dt * 5) {
        const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
        this.st.foam(x - c * 1.05 + spread() * 0.1, this.ctx.terrain.waterLevel + 0.02, z - s * 1.05 + spread() * 0.1, 0.12, 0.35, 2.6, 0.35);
      }
    }
    for (const mesh of this.hulls) {
      mesh.castShadow = frame.view.altitude < SHADOWS_BELOW;
      this.flush(mesh);
    }
  }

  private lay(frame: Frame, theatre: CrisisFrame): void {
    const { mines, st } = this;
    mines.count = 0;
    for (const f of theatre.minefields) {
      const n = Math.min(LAID.length, f.left);
      for (let i = 0; i < n && mines.count < MINES; i++) {
        const [x, z] = [f.x + 0.5 + LAID[i][0], f.y + 0.5 + LAID[i][1]];
        const bob = st.calm ? 0 : Math.sin(st.now * 1.1 + i * 1.9 + f.id) * 0.025;
        this.turn.set(bob * 3, i, bob * 2);
        this.at.set(x, this.ctx.terrain.waterLevel + 0.01 + bob, z);
        this.m.compose(this.at, this.q.setFromEuler(this.turn), this.one);
        mines.setMatrixAt(mines.count, this.m);
        mines.setColorAt(mines.count++, this.tint.set(0xffffff));
      }
    }
    this.flush(mines);
  }

  private flush(m: InstancedMesh): void {
    m.visible = m.count > 0;
    m.instanceMatrix.needsUpdate = m.instanceColor!.needsUpdate = m.visible;
  }

  /** Marks that come again and again for as long as they hold. */
  private signs(frame: Frame, theatre: CrisisFrame): void {
    const { st } = this;
    const { tick } = frame.state;
    if (st.now >= this.smokeAt) {
      this.smokeAt = st.now + 0.16;
      for (const c of theatre.crews) {
        const [x, z] = [c.x + 0.5, c.y + 0.5];
        const y = st.ground(x, z);
        if (!st.inView(x, y + 1, z, 3)) continue;
        // Orange smoke, as crews are told to burn.
        const p = st.seed(PUFF, x + spread() * 0.05, y + 0.08, z + spread() * 0.05, between(2, 3.6), 0.07, between(0.35, 0.6));
        [p.r, p.g, p.b] = [0.95, 0.32, 0.06];
        p.alpha = 0.7;
        p.vy = between(0.4, 0.75);
        p.vx = spread() * 0.08;
        p.vz = spread() * 0.08;
        p.wind = 0.8;
        p.lift = 0.2;
        p.fadeIn = 0.1;
        p.spin = spread() * 0.4;
        st.emit();
      }
    }
    if (st.now < this.ringAt) return;
    this.ringAt = st.now + 1;
    for (const c of theatre.contacts) {
      const fresh = 1 - (tick - c.tick) / CONTACT_TICKS;
      // A building that is known stands there to be seen.
      if (fresh > 0 && !this.stands(frame, c.typeId)) st.marks.add(TARGET, st.now, c.x + 0.5, c.y + 0.5, 0.95, 1.7, 2.6, 0.9, 0.2, 0.25 + 0.75 * fresh);
    }
    for (const c of theatre.crews) st.marks.add(TARGET, st.now, c.x + 0.5, c.y + 0.5, 0.8, 1.5, 0.4, 2.2, 1, 0.9);
    for (const f of theatre.minefields) st.marks.add(BORDER, st.now, f.x + 0.5, f.y + 0.5, 2, 2, f.side === theatre.side ? 0.5 : 2.6, f.side === theatre.side ? 1.3 : 0.4, f.side === theatre.side ? 1.7 : 0.2, 0.6, true);
  }

  private stands({ state }: Frame, typeId: string): boolean {
    return state.players.some((p) => p.techTree.structures[typeId] !== undefined);
  }

  dispose(): void {
    for (const m of [...this.hulls, this.mines]) {
      m.geometry.dispose();
      m.dispose();
    }
    this.material.dispose();
  }
}
