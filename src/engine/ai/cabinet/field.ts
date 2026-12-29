/** Small questions the bots' programs share. All of them are answered from TheatreView and the side's own entities. */
import { ASK_CHAIRS, type AskId } from '@/config/theatre';
import { ZONE_HOME, zonesOf } from '@/config/theatre/zones';
import type { TilePos, UnitTypeId } from '@/shared/types';
import { SUBTILES_PER_TILE as S, entityCenter, isTerrainNavigable, type Entity } from '../../types';
import { isDown } from '../../theatre/field';
import type { TheatreView } from '../../theatre/view';
import type { ChairContext } from './index';

export const tileOf = (e: Entity): TilePos => {
  const c = entityCenter(e);
  return { x: Math.floor(c.x / S), y: Math.floor(c.y / S) };
};
export const distSq = (a: Readonly<TilePos>, b: Readonly<TilePos>): number => (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
export const near = (a: Readonly<TilePos>, b: Readonly<TilePos>, tiles: number): boolean => distSq(a, b) <= tiles * tiles;

/** The first of the nearest. */
export function nearest<T extends Readonly<TilePos>>(from: Readonly<TilePos>, list: readonly T[]): T | null {
  return list.reduce<T | null>((best, o) => (!best || distSq(from, o) < distSq(from, best) ? o : best), null);
}

export const isUp = (e: Entity): boolean => e.complete && e.hp > 0 && !isDown(e);
/** The one look at all that exists: only the two questions below may ask it. */
const living = ({ sim }: ChairContext, which: (e: Entity) => boolean): Entity[] => sim.state.entities.filter((e) => e.hp > 0 && e.transportId === null && which(e));
export const own = (ctx: ChairContext): Entity[] => living(ctx, (e) => e.ownerId === ctx.nationId);
/** Hostile units, bases and FPV drones that the side sees now. */
export const seenEnemies = (ctx: ChairContext): Entity[] => living(ctx, (e) => ctx.sim.isHostile(ctx.nationId, e.ownerId) && ctx.sim.canSee(ctx.nationId, e));
export const idle = (e: Entity): boolean => e.order === 'idle' && !e.drive;

/** A live request to this chair. `since`: only one that came after this tick, because what was done then answered the others. */
export const asked = (view: TheatreView, chair: number, ask: AskId, since = -1): TilePos | null =>
  (ASK_CHAIRS[ask] & chair) !== 0 ? (view.requests.find((r) => r.chair === chair && r.ask === ask && r.tick > since)?.target ?? null) : null;

/** The nearest sea tile to `from` within `radius` of a place. */
export function seaNear({ sim }: ChairContext, at: Readonly<TilePos>, radius: number, from: Readonly<TilePos> = at): TilePos | null {
  const { width, height, tiles } = sim.state;
  let best: TilePos | null = null;
  for (let y = Math.max(0, at.y - radius); y <= Math.min(height - 1, at.y + radius); y++) {
    for (let x = Math.max(0, at.x - radius); x <= Math.min(width - 1, at.x + radius); x++) {
      if (isTerrainNavigable(tiles[y * width + x]) && (!best || distSq(from, { x, y }) < distSq(from, best))) best = { x, y };
    }
  }
  return best;
}

/** Orders one unit at the first base that makes it and has nothing else to do. */
export function build(ctx: ChairContext, unitTypeId: UnitTypeId, prefer: Readonly<TilePos> | null = null): boolean {
  if (ctx.sim.unitRoom(ctx.nationId, unitTypeId) === 0) return false;
  const p = ctx.sim.getPlayer(ctx.nationId);
  const makers = own(ctx).filter((e) => e.kind === 'structure' && isUp(e) && e.productionQueue.length === 0 && ctx.sim.producedAt(p, e).includes(unitTypeId));
  const at = prefer ? nearest(prefer, makers.map((e) => ({ ...tileOf(e), e })))?.e : makers[0];
  if (!at) return false;
  ctx.issue({ type: 'BUILD_UNIT', producerId: at.id, unitTypeId });
  return true;
}

/** Whether the side's people may stand there without anger: at home, or where a state opened its bases. */
export function isOpen({ view }: ChairContext, { x, y }: Readonly<TilePos>): boolean {
  const zone = zonesOf(view.def.id)[y]?.[x];
  return zone === ZONE_HOME[view.side] || view.def.states.some((n, i) => n.mapChar === zone && view.states[i].grant[view.side] >= 2);
}

/** The neighbour whose ground that is, or null. */
export function stateOf(view: TheatreView, { x, y }: Readonly<TilePos>): string | null {
  const zone = zonesOf(view.def.id)[y]?.[x];
  return view.def.states.find((n) => n.mapChar === zone)?.id ?? null;
}
