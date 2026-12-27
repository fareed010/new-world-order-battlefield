/** What the parts of a World Crisis (flights, air defence, sight, aims, mines) work with. */
import { DOWN_HP_PCT, type NewsKind, type SiteSpec, type WillCause } from '@/config/theatre';
import type { ResolvedUnit } from '@/config/countries';
import type { StructureDefinition } from '@/config/structures';
import type { EntityId, TilePos } from '@/shared/types';
import { SUBTILES_PER_TILE as S, entityCenter, type Entity, type SimState } from '../types';
import type { TheatreNews } from './news';
import type { SideIndex, TheatreState } from './state';

/** What the rules may do to the rest of the simulation. */
export interface TheatreHost {
  readonly state: SimState;
  entity(id: EntityId): Entity | undefined;
  strHash(s: string): number;
  defOf(e: Entity): ResolvedUnit | StructureDefinition | undefined;
  /** Some of its tiles are in sight of the side. */
  inSight(side: SideIndex, e: Entity): boolean;
  /** The side's munitions hit it: warhead and armour count, `capPct` limits what a structure loses. */
  strike(target: Entity, damage: number, side: SideIndex, capPct?: number): void;
  /** Takes `pct` of a structure's max hp, whatever its armour, but never the last of it. */
  cripple(target: Entity, pct: number, side: SideIndex): void;
  /** A base changes hands, -1 = back to its state: what it was building is refunded, and it is empty. */
  transfer(base: Entity, to: SideIndex | -1): void;
  /** Takes a structure or unit of the side out of the war at half its price. */
  sell(e: Entity): void;
  /** Puts a neutral structure on its old ground, or null when something stands there. */
  restore(site: Readonly<SiteSpec>): Entity | null;
  /** A new unit of the side at a tile, while it may have another. False when it may not. */
  deliver(side: SideIndex, typeId: string, at: TilePos): boolean;
  /** Sends a ship to a tile. */
  sail(ship: Entity, to: TilePos): void;
  /** Circles in which the side sees everything, hidden units too. */
  revealZones(side: SideIndex): readonly { x: number; y: number; radiusTiles: number }[];
}

export interface Field {
  readonly host: TheatreHost;
  readonly s: TheatreState;
  readonly tick: number;
  /** Whose it is, or -1 for a neutral state's. */
  sideOf(e: Readonly<Entity>): SideIndex | -1;
  tell(side: SideIndex | -1, chair: number, kind: NewsKind, more?: Partial<TheatreNews>): void;
  /** Whose ground a tile is: ZONE_HOME of a side, StateSpec.mapChar, or ZONE_NONE. */
  zoneAt(x: number, y: number): string;
  /** The neutral state whose ground this is, or one of whose bases stands within `near` tiles, by its index in def.states; -1 = none. */
  stateAt(x: number, y: number, near?: number): number;
  /** What is left of a state's bases and their batteries, whoever uses them now. */
  basesOf(state: number): Entity[];
  /** A state builds again what it lost. */
  rebuild(state: number): void;
  /** Whether it is a base or battery that belongs to a neutral state, whoever uses it now. */
  isLent(e: Readonly<Entity>): boolean;
  /** What the ships of a side in a lane weigh, by its index in def.lanes. */
  shipsIn(lane: number, side: SideIndex): number;
  /** Takes will from a side, and may lift the other's. */
  loseWill(side: SideIndex, cause: WillCause, amount: number): void;
}

/** A base under DOWN_HP_PCT of its hp does nothing until it is repaired, a sabotaged one until its time is over. */
export function isDown(e: Readonly<Pick<Entity, 'kind' | 'hp' | 'maxHp' | 'downUntil'>>): boolean {
  return e.kind === 'structure' && (e.hp * 100 < e.maxHp * DOWN_HP_PCT || e.downUntil !== undefined);
}

/** Stands, is finished and not down. */
export const works = (e: Entity | undefined): e is Entity => !!e && e.hp > 0 && e.complete && e.transportId === null && !isDown(e);

export const tileCentre = (t: Readonly<TilePos>): { x: number; y: number } => ({ x: t.x * S + (S >> 1), y: t.y * S + (S >> 1) });
export const tileAt = (p: { x: number; y: number }): TilePos => ({ x: Math.floor(p.x / S), y: Math.floor(p.y / S) });
export const middleTile = (e: Entity): TilePos => tileAt(entityCenter(e));

/** Squared distance in subtiles from a point to the nearest point of an entity. */
export function distSqTo(e: Readonly<Entity>, x: number, y: number): number {
  const w = e.kind === 'structure' ? e.tileW * S - 1 : 0;
  const h = e.kind === 'structure' ? e.tileH * S - 1 : 0;
  const dx = Math.max(e.x - x, 0, x - (e.x + w));
  const dy = Math.max(e.y - y, 0, y - (e.y + h));
  return dx * dx + dy * dy;
}

export const within = (dSq: number, tiles: number): boolean => dSq <= (tiles * S) ** 2;
