/** What a player in the seat ought to know of his danger: who in sight aims at him, where the nearest cover from them is, and which shells are on their way. */

import { SUBTILES_PER_TILE as S, Terrain, aimedBy, coverBetween, type Entity, type IncomingShell, type Simulation } from '@/engine';
import type { EntityId } from '@/shared/types';

/** How far (tiles) it is worth driving for cover. */
const COVER_REACH = 7;
/** Cover is looked for again this often (ticks): it is a hint, not a sight. */
const LOOK_TICKS = 8;
/** Named when so many aim at him, or less than this share of the hull is left. */
const MANY = 2;
const HURT = 0.6;

export interface CoverSpot {
  /** Tiles, the middle of one. */
  x: number;
  y: number;
  /** Tiles from the unit. */
  away: number;
}

const OPEN: ReadonlySet<number> = new Set([Terrain.Grass, Terrain.Ore, Terrain.Beach, Terrain.Ford]);

/** The nearest free tile that a unit can drive straight to and that none of `foes` has a straight shot at; null = none in reach, or it stands on one. */
export function nearestCover(sim: Pick<Simulation, 'state'>, unit: Readonly<Entity>, foes: readonly Readonly<Entity>[]): CoverSpot | null {
  const { state } = sim;
  const hidden = (x: number, y: number) => foes.every((f) => coverBetween(state, x, y, f.x, f.y, f.kind === 'structure' ? f.id : 0) !== null);
  if (!foes.length || hidden(unit.x, unit.y)) return null;
  const [ux, uy] = [Math.floor(unit.x / S), Math.floor(unit.y / S)];
  let best: CoverSpot | null = null;
  for (let y = Math.max(0, uy - COVER_REACH); y <= Math.min(state.height - 1, uy + COVER_REACH); y++)
    for (let x = Math.max(0, ux - COVER_REACH); x <= Math.min(state.width - 1, ux + COVER_REACH); x++) {
      const i = y * state.width + x;
      const [cx, cy] = [x * S + S / 2, y * S + S / 2];
      const away = Math.hypot(cx - unit.x, cy - unit.y) / S;
      if (away > (best?.away ?? COVER_REACH) || away < 0.5 || state.structureGrid[i] !== 0 || !OPEN.has(state.tiles[i])) continue;
      if (hidden(cx, cy) && coverBetween(state, unit.x, unit.y, cx, cy) === null) best = { x: x + 0.5, y: y + 0.5, away };
    }
  return best;
}

export class SeatWatch {
  /** Enemies in sight that aim at the unit, nearest first. */
  aimers: readonly Entity[] = [];
  readonly aiming = new Set<EntityId>();
  cover: CoverSpot | null = null;
  /** Shells coming down where the player can see it. */
  shells: readonly IncomingShell[] = [];
  private tick = NaN;
  private unitId: EntityId = 0;
  private lookedAt = -Infinity;

  update(sim: Simulation, unit: Readonly<Entity>, sees: (e: Readonly<Entity>) => boolean, seesTile: (x: number, y: number) => boolean): void {
    if (this.unitId !== unit.id) {
      this.unitId = unit.id;
      this.tick = NaN;
      this.lookedAt = -Infinity;
    }
    if (sim.tick === this.tick) return;
    this.tick = sim.tick;
    const reach = (e: Entity) => (e.kind === 'structure' ? sim.getStructureDef(e)?.weapon : sim.getUnitDef(e)?.weapon)?.rangeTiles ?? 0;
    this.aimers = aimedBy(sim.state, unit, reach, sees);
    this.aiming.clear();
    for (const e of this.aimers) this.aiming.add(e.id);
    this.shells = sim.state.incoming.filter((s) => s.landTick > sim.tick && seesTile(Math.floor(s.x / S), Math.floor(s.y / S)));
    const wanted = unit.layer === 'ground' && (this.aimers.length >= MANY || (this.aimers.length > 0 && unit.hp / unit.maxHp < HURT));
    if (!wanted) this.cover = null;
    else if (sim.tick - this.lookedAt >= LOOK_TICKS) {
      this.lookedAt = sim.tick;
      this.cover = nearestCover(sim, unit, this.aimers);
    }
  }
}
