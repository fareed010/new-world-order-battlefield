/**
 * An army on the march sends everybody down one line, often on one spot. Here those who walk together fall in: soldiers
 * in ranks five abreast, machines three abreast, each kind behind a leader of its own. Only the picture moves, never
 * onto ground a unit could not stand on; room.ts brings them to their places and keeps the kinds apart.
 */

import { SUBTILES_PER_TILE, isTerrainPassable, type Entity } from '@/engine';
import type { MapState } from '../contract';
import type { UnitRig } from './rig';

/** Tiles between two files and two ranks, and files on either side of the leader. */
const ORDER = { foot: { across: 0.29, along: 0.34, files: 2 }, machine: { across: 0.56, along: 1.25, files: 1 } } as const;
/** Ranks before and behind its own place that a unit looks for a free one. */
const RANKS = { foot: 2, machine: 1 } as const;
/** Who is this near, in tiles, and bound the same way within this many of 256 steps, marches together. */
const TOGETHER = { foot: 1.3, machine: 2.4 } as const;
const SAME_WAY = 36;
/** Seconds between two looks at who belongs where. A unit that stands still for longer than the last has arrived. */
const FALL_IN_S = 0.25;
const ARRIVED_S = 0.5;
/** A place somebody has counts as this much nearer, in tiles squared. */
const KEEPS = 0.12;
/** How much a free place in the next rank counts as farther than one in its own: an army marches wide, not long. */
const WIDE = 0.25;
/** A place counts as walled off this long before the wall, in tiles. */
const LOOKS_AHEAD = 0.5;

/** One unit's place in a formation. */
export class March {
  leader: March = this;
  /** File and rank it holds; the leader has the first of both. */
  file = 0;
  rank = 0;
  /** Falls in with others: `x`, `z` is then its place, in tiles from the simulated one. */
  joined = false;
  x = 0;
  z = 0;
  e!: Readonly<Entity>;
  rig!: UnitRig;
  private still = ARRIVED_S;
  private most = 0;

  get foot(): boolean {
    return this.rig.model.motion === 'foot';
  }

  /** `most`: farthest from its simulated place it may be drawn. */
  see(e: Readonly<Entity>, rig: UnitRig, most: number, held: boolean, dt: number): void {
    this.e = e;
    this.rig = rig;
    this.most = most;
    this.still = held ? ARRIVED_S : e.x !== e.prevX || e.y !== e.prevY ? 0 : this.still + dt;
    if (!this.marching) {
      this.joined = false;
      this.leader = this;
    }
  }

  get marching(): boolean {
    return this.still < ARRIVED_S;
  }

  /** It leads, or has a place behind its leader. */
  get placed(): boolean {
    return this.joined || (this.leader === this && this.marching);
  }

  /** Where a file and rank behind the leader lies from this unit's simulated place. */
  at(file: number, rank: number): void {
    const { across, along } = ORDER[this.foot ? 'foot' : 'machine'];
    const { e, rig } = this.leader;
    const [c, s] = [Math.cos(rig.pose.yaw), Math.sin(rig.pose.yaw)];
    this.x = (e.x - this.e.x) / SUBTILES_PER_TILE + c * rank * along - s * file * across;
    this.z = (e.y - this.e.y) / SUBTILES_PER_TILE + s * rank * along + c * file * across;
  }

  /** Take the nearest free place behind the leader. */
  fallIn(taken: Set<number>, map: Readonly<MapState>): void {
    const kind = this.foot ? 'foot' : 'machine';
    const { along, files } = ORDER[kind];
    const { e, rig } = this.leader;
    const [dx, dz] = [(this.e.x - e.x) / SUBTILES_PER_TILE, (this.e.y - e.y) / SUBTILES_PER_TILE];
    const [c, s] = [Math.cos(rig.pose.yaw), Math.sin(rig.pose.yaw)];
    const mine = Math.round((dx * c + dz * s) / along);
    const [hadFile, hadRank, had] = [this.file, this.rank, this.joined];
    let least = Infinity;
    for (let rank = mine - RANKS[kind]; rank <= mine + RANKS[kind]; rank++)
      for (let file = -files; file <= files; file++) {
        if (taken.has(cell(e.id, file, rank))) continue;
        this.at(file, rank);
        const far = this.x * this.x + this.z * this.z;
        const cost = far + (rank - mine) ** 2 * WIDE - (had && file === hadFile && rank === hadRank ? KEEPS : 0);
        if (far > this.most * this.most || cost >= least) continue;
        const [x, z] = [this.e.x / SUBTILES_PER_TILE + this.x, this.e.y / SUBTILES_PER_TILE + this.z];
        if (!isOpen(map, x, z) || (file !== 0 && !isOpen(map, x + c * LOOKS_AHEAD, z + s * LOOKS_AHEAD))) continue;
        least = cost;
        this.file = file;
        this.rank = rank;
      }
    this.joined = least < Infinity;
    if (this.joined) taken.add(cell(e.id, this.file, this.rank));
  }

}

/** Whether a unit on land can stand at a point: on the map, passable, and not built on. */
export function isOpen({ width, height, tiles, structureGrid }: Readonly<MapState>, x: number, z: number): boolean {
  if (x < 0 || z < 0 || x >= width || z >= height) return false;
  const i = Math.floor(z) * width + Math.floor(x);
  return structureGrid[i] === 0 && isTerrainPassable(tiles[i]);
}

const cell = (leader: number, file: number, rank: number): number => (leader * 4096 + rank + 2048) * 8 + file + 4;

export class Formation {
  private readonly all: March[] = [];
  private readonly taken = new Set<number>();
  private wait = 0;
  private someNew = false;

  begin(): void {
    this.all.length = 0;
    this.someNew = false;
  }

  add(m: March, isNew: boolean): void {
    if (!m.marching) return;
    this.all.push(m);
    this.someNew ||= isNew;
  }

  update(dt: number, map: Readonly<MapState>): void {
    this.wait -= dt;
    if (this.wait <= 0 || this.someNew) {
      this.wait = FALL_IN_S;
      this.muster(map);
    }
    for (const m of this.all) if (m.joined) m.at(m.file, m.rank);
  }

  /** The first of each group leads it; the others follow whoever leads their nearest neighbour. */
  private muster(map: Readonly<MapState>): void {
    const { all, taken } = this;
    all.sort((a, b) => a.e.id - b.e.id);
    taken.clear();
    for (let i = 0; i < all.length; i++) {
      const m = all[i];
      let least = (TOGETHER[m.foot ? 'foot' : 'machine'] * SUBTILES_PER_TILE) ** 2;
      let leader = m;
      for (let j = 0; j < i; j++) {
        const o = all[j];
        if (o.foot !== m.foot || o.e.ownerId !== m.e.ownerId) continue;
        const d = (o.e.x - m.e.x) ** 2 + (o.e.y - m.e.y) ** 2;
        if (d >= least || Math.abs((((o.e.heading - m.e.heading) % 256) + 384) % 256 - 128) > SAME_WAY) continue;
        least = d;
        leader = o.leader;
      }
      if (leader !== m.leader) m.joined = false;
      m.leader = leader;
      if (leader === m) {
        m.file = m.rank = 0;
        m.joined = false;
        taken.add(cell(m.e.id, 0, 0));
      } else m.fallIn(taken, map);
    }
  }
}
