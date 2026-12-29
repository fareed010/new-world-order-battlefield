/**
 * The way a driven unit can really take to a place, as the next point to steer at: the compass and the first look show
 * that, where the place itself lies behind a river or rock. Pure TypeScript.
 */

import { isTerrainPassable, type Entity, type Simulation } from '@/engine';
import { WaySearch } from './waySearch';

export interface Point {
  x: number;
  y: number;
}

/** The point to steer at is at most this many tiles on. */
const REACH = 14;
/** Half the width of the lane that must be open towards it, in tiles. */
const LANE = 0.35;
const STEP = 0.25;
/** Farther than this from the way (tiles), or after this many ticks, it is looked for anew. */
const OFF_WAY = 3;
const OLD_TICKS = 200;
/** ...but never more often than this. */
const REST_TICKS = 20;
/** Tiles by which the target may move before the way to it is another. */
const SAME_PLACE = 4;
/** This many tiles away is somewhere else: only from there a way that was not found is looked for again, or after so many ticks. */
const ELSEWHERE = 12;
const FORGET_TICKS = 600;
/** Tiles looked at in one tick: well under a millisecond, and the largest map takes a second or two. */
export const TILES_A_TICK = 2000;

export class DriveWay {
  private search: WaySearch | null = null;
  private way: Point[] = [];
  private to: Point | null = null;
  private from: Point | null = null;
  private atTick = -Infinity;
  /** Where the last search began, if it found that no way leads there. */
  private cutOff: Point | null = null;

  /** `known`: whether the player may know of the building with this id: one in the fog must not bend the way. */
  constructor(private readonly sim: Pick<Simulation, 'state'>, private readonly known: (structureId: number) => boolean) {}

  private passes(x: number, y: number): boolean {
    const { width, height, tiles, structureGrid } = this.sim.state;
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const i = y * width + x;
    return isTerrainPassable(tiles[i]) && (structureGrid[i] === 0 || !this.known(structureGrid[i]));
  }

  /** Nothing solid between two points, for something as wide as a tank. */
  private clear(a: Point, b: Point): boolean {
    const [dx, dy] = [b.x - a.x, b.y - a.y];
    const far = Math.hypot(dx, dy);
    if (far < STEP) return true;
    const [ux, uy] = [dx / far, dy / far];
    for (let d = STEP; d < far; d += STEP)
      for (const side of [-LANE, 0, LANE]) if (!this.passes(Math.floor(a.x + ux * d - uy * side), Math.floor(a.y + uy * d + ux * side))) return false;
    return true;
  }

  /**
   * Where to steer from `at` to come to `to`; null = straight there, or no better way is known (yet).
   * Asked every tick, it searches a part at a time and the old way stays until the new one is there; `whole` = answer now.
   */
  next(unit: Pick<Entity, 'layer' | 'naval'>, at: Point, to: Point, tick: number, whole = false): Point | null {
    if (unit.layer === 'air' || unit.naval) return null;
    const { width, height } = this.sim.state;
    const shift = this.to ? Math.hypot(to.x - this.to.x, to.y - this.to.y) : Infinity;
    const moved = shift > SAME_PLACE;
    const near = () => this.way.reduce((best, p, i) => (Math.hypot(p.x - at.x, p.y - at.y) < Math.hypot(this.way[best].x - at.x, this.way[best].y - at.y) ? i : best), 0);
    const off = () => !this.way.length || Math.hypot(this.way[near()].x - at.x, this.way[near()].y - at.y) > OFF_WAY;
    const age = tick - this.atTick;
    const { cutOff } = this;
    const stale = () => (cutOff ? age >= FORGET_TICKS || (off() && Math.hypot(cutOff.x - at.x, cutOff.y - at.y) > ELSEWHERE) : age >= OLD_TICKS || off());
    if (moved || (!this.search && age >= REST_TICKS && stale())) {
      // To somewhere near, the old way still leads until the new one is there.
      if (shift > ELSEWHERE) this.way = [];
      const index = (p: Point) => Math.floor(p.y) * width + Math.floor(p.x);
      const open = new Uint8Array(width * height);
      for (let i = 0; i < open.length; i++) if (this.passes(i % width, Math.floor(i / width))) open[i] = 1;
      this.search = new WaySearch(width, height, index(at), index(to), open);
      this.from = { ...at };
      this.to = { ...to };
      this.atTick = tick;
    }
    if (this.search?.go(whole ? Infinity : TILES_A_TICK)) {
      this.way = this.search.way!.map((i) => ({ x: (i % width) + 0.5, y: Math.floor(i / width) + 0.5 }));
      this.cutOff = this.search.reached ? null : this.from;
      this.search = null;
    }
    if (!this.way.length) return null;
    const from = near();
    let best: Point = this.way[Math.min(from + 1, this.way.length - 1)];
    for (let i = from + 1; i < this.way.length && i <= from + REACH; i++) if (this.clear(at, this.way[i])) best = this.way[i];
    return best;
  }
}
