/**
 * Helicopters with nothing to do near an airfield of their own set down on open, level ground and stop their rotors.
 * The simulation still has them in the air on their station, so they stay within BERTH_REACH of it, and any order, enemy,
 * hit or driver gets them up again. Here is when and where; rig.ts flies the approach and the climb.
 */

import { SUBTILES_PER_TILE, isTerrainPassable, type Entity } from '@/engine';
import type { Frame, Terrain } from '../contract';

export interface Berth {
  readonly x: number;
  readonly z: number;
}

/** Tiles from the walls of an airfield within which its helicopters land. */
const HOME = 7;
/** Seconds without anything to do before it goes down. */
const SETTLES = 3;
/** Seconds between two looks at the ground. */
const LOOK_S = 0.6;
/** Farthest berth from the simulated place, in tiles. */
export const BERTH_REACH = 2.25;
/** Clear ground round the mast, room to a unit on the ground and to the next berth, in tiles. */
const CLEAR = { ground: 0.6, unit: 0.8, berth: 1.25 } as const;
/** Most the ground may rise under it, in tiles. */
const LEVEL = 0.18;

/** Places to try, nearest first, in tiles off the station. */
const TRIES: readonly (readonly [number, number])[] = [
  [0, 0],
  ...[0.45, 0.9, 1.35, 1.8, BERTH_REACH].flatMap((r) => Array.from({ length: 12 }, (_, i): readonly [number, number] => [Math.cos((i * Math.PI) / 6) * r, Math.sin((i * Math.PI) / 6) * r])),
];
/** The rim of a berth, felt for buildings, steps and water; and points all over it. */
const RING = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)] as const);
const SPOTS = [0, 1, 2, 3].flatMap((k) => RING.map(([x, z]) => [(x * CLEAR.ground * k) / 3, (z * CLEAR.ground * k) / 3] as const));

/** One helicopter's wait for a landing. */
export class Landing {
  berth: Berth | null = null;
  private waited = 0;
  private looksIn = 0;

  /** `free`: nobody wants anything of it. `taken`: berths of the others. */
  update(e: Entity, free: boolean, frame: Frame, terrain: Terrain, taken: (x: number, z: number, room: number) => boolean): void {
    if (!free) {
      this.berth = null;
      this.waited = 0;
      return;
    }
    this.waited += frame.dt;
    this.looksIn -= frame.dt;
    if (this.waited < SETTLES || this.looksIn > 0) return;
    this.looksIn = LOOK_S;
    if (this.berth) {
      if (isClear(this.berth.x, this.berth.z, e, frame, terrain)) return;
      this.berth = null;
      this.waited = 0;
      return;
    }
    if (!nearHome(e, frame)) return;
    for (const [dx, dz] of TRIES) {
      const [x, z] = [e.x / SUBTILES_PER_TILE + dx, e.y / SUBTILES_PER_TILE + dz];
      if (taken(x, z, CLEAR.berth) || !isClear(x, z, e, frame, terrain)) continue;
      this.berth = { x, z };
      return;
    }
  }
}

function nearHome(e: Entity, frame: Frame): boolean {
  const home = frame.sim.getUnitDef(e)?.producedBy;
  const [x, z] = [e.x / SUBTILES_PER_TILE, e.y / SUBTILES_PER_TILE];
  for (const s of frame.structures) {
    if (s.typeId !== home || s.ownerId !== e.ownerId || !s.complete || s.hp <= 0) continue;
    const [x0, z0] = [s.x / SUBTILES_PER_TILE, s.y / SUBTILES_PER_TILE];
    if (Math.hypot(Math.max(0, x0 - x, x - x0 - s.tileW), Math.max(0, z0 - z, z - z0 - s.tileH)) < HOME) return true;
  }
  return false;
}

/** Dry, level and empty ground; for an enemy also in plain sight, or the picture would tell what the fog hides. */
function isClear(x: number, z: number, e: Entity, frame: Frame, terrain: Terrain): boolean {
  const { width, height, tiles, structureGrid } = frame.state;
  if (frame.relationOf(e.ownerId) === 'enemy' && !frame.seesPoint(x, z)) return false;
  const middle = terrain.heightAt(x, z);
  if (middle <= terrain.waterLevel) return false;
  for (const [cx, cz] of RING) {
    const [px, pz] = [x + cx * CLEAR.ground, z + cz * CLEAR.ground];
    if (px < 0 || pz < 0 || px >= width || pz >= height) return false;
    const i = Math.floor(pz) * width + Math.floor(px);
    if (structureGrid[i] !== 0 || !isTerrainPassable(tiles[i])) return false;
    const ground = terrain.heightAt(px, pz);
    if (Math.abs(ground - middle) > LEVEL || ground <= terrain.waterLevel) return false;
  }
  // Fences are thin: feel all over the berth for them.
  if (terrain.solidAt) for (const [cx, cz] of SPOTS) {
    const [px, pz] = [x + cx, z + cz];
    if (terrain.solidAt(px, pz) > terrain.heightAt(px, pz) + 0.05) return false;
  }
  for (const u of frame.units) if (u.layer !== 'air' && u.transportId === null && Math.hypot(u.x / SUBTILES_PER_TILE - x, u.y / SUBTILES_PER_TILE - z) < CLEAR.unit) return false;
  return true;
}
