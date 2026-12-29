/**
 * New units come out of the building that made them. The simulation puts a finished unit on a tile beside it at
 * once; here it is shown inside first, waits for the doors, and drives, walks, sails or lifts off to where it is.
 */

import { BASE_UNITS } from '@/config/units';
import type { StructureTypeId } from './kinds';
import { SUBTILES_PER_TILE, isTerrainNavigable, isTerrainPassable, type Entity } from '@/engine';
import type { EntityId } from '@/shared/types';
import type { Frame, GuidedPose, MapState, ModuleContext } from '../contract';
import { flightUp } from '../drawnAt';
import { EXITS, Track, deckOf, type Exit } from './routes';

/** A unit this near its maker's walls when first seen, in tiles, came out of it. */
const NEAR = 4.7;
/** Within this distance of its real place it is on its own. */
const ARRIVED = 0.25;
/** Room kept to the one in front, in tiles. */
const HEADWAY = { worker: 0.3, machine: 1.3 } as const;
/** However long it takes, after this many seconds the unit is where the simulation has it. */
const LONGEST_S = 9;
/** How far out of the yard a ground unit is let down onto the soil. */
const RAMP_REACH = 0.45;
/** Half the width a unit needs between buildings, and how far round the two ends a way is looked for, in tiles. */
const SHOULDER = 0.2;
const WINDOW = 5;
const BESIDE = [[1, 0], [0, 1], [-1, 0], [0, -1]] as const;
const LIFT_S = 1.5;

/** What an exit needs to know of a building. */
export interface Gate {
  readonly id: EntityId;
  readonly type: StructureTypeId;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
  readonly d: number;
  readonly complete: boolean;
  /** Seconds it has been in plain sight. */
  readonly seenS: number;
  readonly look: { readonly door: number };
}

interface Leaver extends GuidedPose {
  gate: Gate;
  exit: Exit;
  age: number;
  /** Distance along the exit's path; past its end the unit makes for its real place. */
  s: number;
  out: boolean;
  /** Middle of the tile to make for while buildings stand between the unit and its place. */
  viaX: number;
  viaZ: number;
  /** Seconds until the way is looked at again. */
  look: number;
}

export class Exits {
  private readonly leavers = new Map<EntityId, Leaver>();
  private readonly tracks = new Map<StructureTypeId, Track>();
  /** Highest unit id seen so far: ids only grow, so anything above it is new. */
  private newest = -1;
  private tick = -1;

  constructor(private readonly ctx: ModuleContext) {}

  /** Whether something waits for this building's doors or is on its way through them. */
  busy(gate: Gate): boolean {
    for (const l of this.leavers.values()) if (l.gate.id === gate.id && l.exit.doors && !l.out) return true;
    return false;
  }

  pose(id: EntityId, out: GuidedPose): boolean {
    const l = this.leavers.get(id);
    if (!l) return false;
    out.x = l.x;
    out.y = l.y;
    out.z = l.z;
    out.yaw = l.yaw;
    return true;
  }

  update(frame: Frame, gates: ReadonlyMap<EntityId, Gate>): void {
    const { tick } = frame.state;
    // After a jump in time everything is simply where it is.
    const steady = this.tick >= 0 && tick - this.tick < 20 && !frame.reducedMotion;
    this.tick = tick;
    let newest = this.newest;
    for (const u of frame.units) {
      if (u.id > this.newest) {
        newest = Math.max(newest, u.id);
        if (steady) this.start(u, frame, gates);
      }
      const l = this.leavers.get(u.id);
      if (l && !this.move(l, u, frame)) this.leavers.delete(u.id);
    }
    this.newest = newest;
    for (const [id, l] of this.leavers) if (!frame.sim.getEntity(id) || !gates.has(l.gate.id)) this.leavers.delete(id);
  }

  private track(type: StructureTypeId, exit: Exit): Track {
    let t = this.tracks.get(type);
    if (!t) this.tracks.set(type, (t = new Track(exit.path)));
    return t;
  }

  private start(u: Entity, frame: Frame, gates: ReadonlyMap<EntityId, Gate>): void {
    const maker = Object.hasOwn(BASE_UNITS, u.typeId) ? BASE_UNITS[u.typeId as keyof typeof BASE_UNITS].producedBy : frame.sim.getUnitDef(u)?.producedBy;
    if (!maker || u.drive) return;
    const [x, z] = [u.x / SUBTILES_PER_TILE, u.y / SUBTILES_PER_TILE];
    let best: Gate | null = null;
    let nearest = NEAR;
    for (const e of frame.structures) {
      if (e.typeId !== maker || e.ownerId !== u.ownerId) continue;
      const g = gates.get(e.id);
      if (!g || !g.complete || g.seenS < 1) continue;
      const away = Math.hypot(Math.max(0, Math.abs(x - g.x) - g.w / 2), Math.max(0, Math.abs(z - g.z) - g.d / 2));
      if (away < nearest) [best, nearest] = [g, away];
    }
    const exit = best && EXITS[best.type];
    if (!best || !exit) return;
    const track = this.track(best.type, exit);
    // Boxed in by another building: no way out to show.
    const [ex, ez] = [Math.floor(best.x + track.x(track.length)), Math.floor(best.z + track.z(track.length))];
    if (exit.liftOff === undefined && !isOpen(frame.state, ex, ez, u.naval)) return;
    const yaw = track.length > 0 ? track.yaw(0.03) : Math.PI / 4;
    this.leavers.set(u.id, { gate: best, exit, age: 0, s: 0, out: false, viaX: NaN, viaZ: NaN, look: 0, x: best.x + track.x(0), z: best.z + track.z(0), y: best.y + deckOf(best.type), yaw });
  }

  /** False once the unit has reached its real place. */
  private move(l: Leaver, u: Entity, frame: Frame): boolean {
    const { gate, exit } = l;
    const { dt } = frame;
    l.age += dt;
    if (l.age > LONGEST_S || frame.drive?.unitId === u.id) return false;
    const track = this.track(gate.type, exit);
    if (exit.liftOff !== undefined) return this.lift(l, u, frame, exit.liftOff);
    const moved = Math.hypot(u.x - u.prevX, u.y - u.prevY) / SUBTILES_PER_TILE * 20;
    const pace = l.out ? Math.max(exit.speed, moved * 1.5) * (1 + l.age * 0.12) : exit.speed;
    if (!l.out) {
      if (l.s === 0 && ((exit.doors && gate.look.door < 0.8) || this.blocked(l, u))) return true;
      l.s += pace * dt * Math.min(1, 0.25 + l.s * 2.5);
      if (l.s === 0) l.s = 1e-4;
      l.x = gate.x + track.x(l.s);
      l.z = gate.z + track.z(l.s);
      l.yaw = turn(l.yaw, track.yaw(Math.min(l.s, track.length - 0.03)), dt * 6);
      l.out = l.s >= track.length;
    } else {
      const [px, pz] = [this.at(u.prevX, u.x, frame), this.at(u.prevY, u.y, frame)];
      if (Math.hypot(px - l.x, pz - l.z) < ARRIVED) return false;
      l.look -= dt;
      if (l.look <= 0 || Math.hypot(l.viaX - l.x, l.viaZ - l.z) < 0.3) this.findWay(l, px, pz, u.naval, frame.state);
      const [dx, dz] = [(Number.isNaN(l.viaX) ? px : l.viaX) - l.x, (Number.isNaN(l.viaZ) ? pz : l.viaZ) - l.z];
      const left = Math.max(1e-3, Math.hypot(dx, dz));
      const step = Math.min(left, pace * dt);
      // It steers: the nose comes round and the machine follows it.
      l.yaw = turn(l.yaw, Math.atan2(dz, dx), dt * 3.4);
      const along = Math.max(0.15, (Math.cos(l.yaw) * dx + Math.sin(l.yaw) * dz) / left);
      l.x += (Math.cos(l.yaw) * 0.6 + (dx / left) * 0.4) * step * along;
      l.z += (Math.sin(l.yaw) * 0.6 + (dz / left) * 0.4) * step * along;
    }
    l.y = u.naval ? null : this.surface(l);
    return true;
  }

  /** Straight to (px, pz) where nothing stands between, else by way of the next tile of the shortest way round. */
  private findWay(l: Leaver, px: number, pz: number, naval: boolean, state: MapState): void {
    l.look = 0.4;
    l.viaX = l.viaZ = NaN;
    const open = (x: number, z: number) => isOpen(state, x, z, naval);
    const clear = (x: number, z: number) => {
      const far = Math.hypot(x - l.x, z - l.z);
      const [ox, oz] = [((z - l.z) / (far || 1)) * SHOULDER, ((x - l.x) / (far || 1)) * SHOULDER];
      for (let d = 0.2; d < far; d += 0.2) {
        const [cx, cz] = [l.x + ((x - l.x) * d) / far, l.z + ((z - l.z) * d) / far];
        if (!open(Math.floor(cx + ox), Math.floor(cz - oz)) || !open(Math.floor(cx - ox), Math.floor(cz + oz))) return false;
      }
      return true;
    };
    if (clear(px, pz)) return;
    // Flood out from the goal over a window round both, then go down the steps.
    const [x0, z0] = [Math.floor(Math.min(px, l.x)) - WINDOW, Math.floor(Math.min(pz, l.z)) - WINDOW];
    const [w, h] = [Math.floor(Math.max(px, l.x)) + WINDOW + 1 - x0, Math.floor(Math.max(pz, l.z)) + WINDOW + 1 - z0];
    const steps = new Int16Array(w * h).fill(-1);
    const goal = (Math.floor(pz) - z0) * w + Math.floor(px) - x0;
    const start = (Math.floor(l.z) - z0) * w + Math.floor(l.x) - x0;
    const queue = [goal];
    steps[goal] = 0;
    for (let q = 0; q < queue.length && steps[start] < 0; q++) {
      const i = queue[q];
      const [x, z] = [i % w, Math.floor(i / w)];
      for (const [ax, az] of BESIDE) {
        const [nx, nz] = [x + ax, z + az];
        if (nx < 0 || nz < 0 || nx >= w || nz >= h || steps[nz * w + nx] >= 0 || !open(nx + x0, nz + z0)) continue;
        steps[nz * w + nx] = steps[i] + 1;
        queue.push(nz * w + nx);
      }
    }
    if (steps[start] < 1) return;
    // As far down the steps as it can see.
    let i = start;
    while (steps[i] > 0) {
      let next = -1;
      for (const [ax, az] of BESIDE) {
        const [nx, nz] = [(i % w) + ax, Math.floor(i / w) + az];
        if (nx >= 0 && nz >= 0 && nx < w && nz < h && steps[nz * w + nx] === steps[i] - 1) next = nz * w + nx;
      }
      if (next < 0) return;
      const [x, z] = [(next % w) + x0 + 0.5, Math.floor(next / w) + z0 + 0.5];
      if (i !== start && !clear(x, z)) return;
      [i, l.viaX, l.viaZ] = [next, x, z];
    }
  }

  private at(before: number, now: number, frame: Frame): number {
    return (before + (now - before) * frame.alpha) / SUBTILES_PER_TILE;
  }

  /** The yard's deck, then its ramp, then the soil. */
  private surface({ gate, x, z }: Leaver): number {
    const soil = this.ctx.terrain.heightAt(x, z);
    const off = Math.max(Math.abs(x - gate.x) - gate.w / 2, Math.abs(z - gate.z) - gate.d / 2);
    if (off >= RAMP_REACH) return soil;
    const deck = gate.y + deckOf(gate.type);
    return Math.max(soil, off <= 0 ? deck : deck + (soil - deck) * (off / RAMP_REACH));
  }

  private lift(l: Leaver, u: Entity, frame: Frame, wait: number): boolean {
    const up = Math.min(1, Math.max(0, (l.age - wait) / LIFT_S));
    const deck = deckOf(l.gate.type);
    l.y = l.gate.y + deck + (flightUp(u) - deck) * up * up * (3 - 2 * up);
    if (up < 0.6) return true;
    const [dx, dz] = [this.at(u.prevX, u.x, frame) - l.x, this.at(u.prevY, u.y, frame) - l.z];
    const left = Math.hypot(dx, dz);
    if (up === 1) l.y = null;
    if (left < ARRIVED) return false;
    const k = Math.min(1, (frame.dt * (0.6 + (l.age - wait) * 0.9)) / left);
    l.x += dx * k;
    l.z += dz * k;
    l.yaw = turn(l.yaw, Math.atan2(dz, dx), frame.dt * 2.5);
    return true;
  }

  /** Somebody who came first is still in the way. */
  private blocked(l: Leaver, u: Entity): boolean {
    const room = u.category === 'infantry' ? HEADWAY.worker : HEADWAY.machine;
    for (const [id, o] of this.leavers) if (id < u.id && o.gate.id === l.gate.id && !o.out && o.s < room) return true;
    return false;
  }
}

/** Whether a unit can cross a tile: on the map, its kind of ground or water, and not built on. */
function isOpen({ width, height, tiles, structureGrid }: MapState, x: number, z: number, naval: boolean): boolean {
  if (x < 0 || z < 0 || x >= width || z >= height) return false;
  const i = z * width + x;
  return structureGrid[i] === 0 && (naval ? isTerrainNavigable : isTerrainPassable)(tiles[i]);
}

/** Turn angle `a` towards `b` by at most `most`. */
export function turn(a: number, b: number, most: number): number {
  const d = b - a - Math.PI * 2 * Math.round((b - a) / (Math.PI * 2));
  return a + Math.max(-most, Math.min(most, d));
}
