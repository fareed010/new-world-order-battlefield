/** What a player in the seat ought to know of his danger: who in sight aims at him, where the nearest cover from them is, and which shells are on their way. */

import { reachTo } from '@/config/reach';
import { SUBTILES_PER_TILE as S, Terrain, aimedBy, coverBetween, entityCenter, type Entity, type IncomingShell, type Simulation } from '@/engine';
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

/** None of `foes` has a straight shot at this place (subtiles). */
function hiddenFrom({ state }: Pick<Simulation, 'state'>, x: number, y: number, foes: readonly Readonly<Entity>[]): boolean {
  return foes.every((f) => {
    const c = entityCenter(f);
    return coverBetween(state, x, y, c.x, c.y, f.kind === 'structure' ? f.id : 0) !== null;
  });
}

/** The nearest free tile that a unit can drive straight to and that none of `foes` has a straight shot at; null = none in reach, or it stands on one. */
export function nearestCover(sim: Pick<Simulation, 'state'>, unit: Readonly<Entity>, foes: readonly Readonly<Entity>[]): CoverSpot | null {
  const { state } = sim;
  const hidden = (x: number, y: number) => hiddenFrom(sim, x, y, foes);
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

/** Guns are counted this far ahead on the unit's present course (ticks). */
const AHEAD_TICKS = 60;

export class SeatWatch {
  /** Enemies in sight that aim at the unit, nearest first. */
  aimers: readonly Entity[] = [];
  readonly aiming = new Set<EntityId>();
  cover: CoverSpot | null = null;
  /** It ought to be in cover, and there is none to drive to. */
  bare = false;
  /** Guns in sight that reach the place where the unit is in a few seconds if it goes on like this. */
  ahead = 0;
  /** Shells coming down where the player can see it. */
  shells: readonly IncomingShell[] = [];
  private tick = NaN;
  private unitId: EntityId = 0;
  private lookedAt = -Infinity;
  private lookedFor: EntityId = -1;

  update(sim: Simulation, unit: Readonly<Entity>, sees: (e: Readonly<Entity>) => boolean, seesTile: (x: number, y: number) => boolean): void {
    if (this.unitId !== unit.id) {
      this.unitId = unit.id;
      this.tick = NaN;
      this.lookedAt = -Infinity;
    }
    if (sim.tick === this.tick) return;
    this.tick = sim.tick;
    const reach = (e: Entity) => {
      const w = e.kind === 'structure' ? sim.getStructureDef(e)?.weapon : sim.getUnitDef(e)?.weapon;
      return w ? reachTo(w, unit) : 0;
    };
    this.aimers = aimedBy(sim.state, unit, reach, sees);
    this.aiming.clear();
    for (const e of this.aimers) this.aiming.add(e.id);
    this.shells = sim.state.incoming.filter((s) => s.landTick > sim.tick && seesTile(Math.floor(s.x / S), Math.floor(s.y / S)));
    const wanted = unit.layer === 'ground' && (this.aimers.length >= MANY || (this.aimers.length > 0 && unit.hp / unit.maxHp < HURT));
    if (!wanted) {
      this.cover = null;
      this.bare = false;
    }
    else if (sim.tick - this.lookedAt >= LOOK_TICKS) {
      this.lookedAt = sim.tick;
      this.cover = nearestCover(sim, unit, this.aimers);
      // Two guns against a sound hull are what a fight is; more, or a hurt one, is a mistake to be told of.
      const grave = this.aimers.length > MANY || unit.hp / unit.maxHp < HURT;
      this.bare = grave && this.cover === null && !hiddenFrom(sim, unit.x, unit.y, this.aimers);
    }
    if (sim.tick % LOOK_TICKS === 0 || this.lookedFor !== unit.id) {
      this.lookedFor = unit.id;
      const at = { x: unit.x + (unit.x - unit.prevX) * AHEAD_TICKS, y: unit.y + (unit.y - unit.prevY) * AHEAD_TICKS };
      this.ahead = sim.state.entities.filter((e) => {
        if (e.hp <= 0 || e.transportId !== null || !e.complete || !sim.isHostile(unit.ownerId, e.ownerId)) return false;
        const w = e.kind === 'structure' ? sim.getStructureDef(e)?.weapon : sim.getUnitDef(e)?.weapon;
        const c = entityCenter(e);
        return !!w && w.targets.includes(unit.layer) && Math.hypot(c.x - at.x, c.y - at.y) <= (reachTo(w, unit) + e.tileW / 2) * S && sees(e);
      }).length;
    }
  }
}
