/** Income, purses and sea lanes of World Crisis (docs/theatre-design.md, section 7). */
import {
  BUY_MAX_COUNT,
  CHAIR_ORDER,
  GRANT_MAX,
  GRANT_MIN,
  HOMELAND_INCOME,
  LANE_CLOSE_WEIGHT,
  LANE_WEIGHTS,
  MINEFIELD_LANE_WEIGHT,
  SHORE,
  PACT_INCOME,
  PURSE_MAX,
  SERVICE_CHAIRS,
  STOCK,
  STOCK_IDS,
  SUPPLY_INCOME,
  chairIndex,
  type LaneSpec,
  type StockId,
  type TheatreDefinition,
} from '@/config/theatre';
import type { BuyCommand } from '@/shared/types';
import { SUBTILES_PER_TILE as S, type Entity, type PlayerState } from '../types';
import { SIDES, type SideState, type TheatreState } from './state';
import { isTroop } from './troops';

export type Sides = readonly [PlayerState, PlayerState];

/** How strong each side is in a lane. */
export function laneWeights(lane: LaneSpec, entities: readonly Entity[], sides: Sides, minefields: TheatreState['minefields']): [number, number] {
  const out: [number, number] = [0, 0];
  const r = lane.radius * S;
  const shore = (lane.radius + SHORE.beyondTiles) * S;
  const troops: [number, number] = [0, 0];
  const cx = lane.x * S + (S >> 1);
  const cy = lane.y * S + (S >> 1);
  for (const e of entities) {
    const w = e.kind === 'unit' && e.hp > 0 ? (LANE_WEIGHTS[e.typeId] ?? 0) : 0;
    const ashore = w === 0 && isTroop(e);
    if (w === 0 && !ashore) continue;
    const i = e.ownerId === sides[0].id ? 0 : e.ownerId === sides[1].id ? 1 : null;
    if (i === null) continue;
    const away = (e.x - cx) ** 2 + (e.y - cy) ** 2;
    if (ashore && away <= shore * shore) troops[i]++;
    else if (away <= r * r) out[i] += w;
  }
  for (const m of minefields) if ((m.x - lane.x) ** 2 + (m.y - lane.y) ** 2 <= lane.radius ** 2) out[m.side] += MINEFIELD_LANE_WEIGHT;
  for (const i of SIDES) out[i] += Math.min(SHORE.most, Math.floor(troops[i] / SHORE.units));
  return out;
}

/** A bit for each side the lane is closed to. */
export function closedTo([a, b]: readonly [number, number]): number {
  return (b >= LANE_CLOSE_WEIGHT && b > a ? 1 : 0) | (a >= LANE_CLOSE_WEIGHT && a > b ? 2 : 0);
}

export const laneOf = (def: TheatreDefinition, id: string | null): LaneSpec | undefined => def.lanes.find((l) => l.id === id);

export interface IncomeLine {
  kind: 'homeland' | 'export' | 'pact' | 'supply';
  /** The export's or the state's id. */
  id: string;
  name: string;
  /** What it brings now. */
  credits: number;
  /** What it would bring if nothing stood in its way. */
  full: number;
}

/** Where a side's money comes from right now. `works`: whether a site of that id stands and is not down. */
export function incomeOf(s: TheatreState, side: 0 | 1, works: (siteId: string) => boolean): IncomeLine[] {
  const spec = s.def.sides[side];
  const open = (laneId: string | null) => laneId === null || (s.closed[s.def.lanes.findIndex((l) => l.id === laneId)] & (1 << side)) === 0;
  const lines: IncomeLine[] = [{ kind: 'homeland', id: spec.countryId, name: 'Homeland', credits: HOMELAND_INCOME, full: HOMELAND_INCOME }];
  for (const e of spec.exports) {
    const flows = open(e.laneId) && (e.siteId === null || works(e.siteId));
    lines.push({ kind: 'export', id: e.id, name: e.name, credits: flows ? e.credits : 0, full: e.credits });
  }
  s.def.states.forEach((state, i) => {
    if (s.states[i].pact[side]) lines.push({ kind: 'pact', id: state.id, name: state.name, credits: open(state.laneId) ? PACT_INCOME : 0, full: PACT_INCOME });
    if (s.states[i].grant[side] === 3) lines.push({ kind: 'supply', id: state.id, name: state.name, credits: SUPPLY_INCOME, full: SUPPLY_INCOME });
  });
  return lines;
}

/** Puts up to `amount` into a purse and returns what fitted. */
function fill(side: SideState, chair: number, amount: number): number {
  const i = chairIndex(chair);
  const put = Math.min(amount, Math.max(0, PURSE_MAX - side.purses[i]));
  side.purses[i] += put;
  return put;
}

/** Payday: each service its share, rounded down; the treasury gets the rest and whatever a full purse cannot hold. */
export function payOut(side: SideState, p: PlayerState, income: number): void {
  side.income = income;
  let rest = income;
  SERVICE_CHAIRS.forEach((chair, i) => (rest -= fill(side, chair, Math.floor((income * side.shares[i]) / 100))));
  p.credits += rest;
}

/** GRANT_FUNDS: why not, or null. */
export function grantRefusal(side: SideState, p: PlayerState, chair: unknown, amount: unknown): string | null {
  if (typeof chair !== 'number' || !SERVICE_CHAIRS.includes(chair)) return 'This chair has no purse';
  if (!Number.isInteger(amount) || (amount as number) < GRANT_MIN || (amount as number) > GRANT_MAX) return `Between ${GRANT_MIN} and ${GRANT_MAX}`;
  if (p.credits < (amount as number)) return 'Not enough in the treasury';
  return side.purses[chairIndex(chair)] >= PURSE_MAX ? 'That purse is full' : null;
}

export function grant(side: SideState, p: PlayerState, chair: number, amount: number): number {
  const put = fill(side, chair, amount);
  p.credits -= put;
  return put;
}

/** Whose purse pays when a seat with these chairs buys it, as a chair index, or -1: with two of them, the fuller one. */
function buyer(purses: readonly number[], roles: number, item: StockId): number {
  const chairs = CHAIR_ORDER.filter((c) => (c & roles & STOCK[item].chairs) !== 0).map(chairIndex);
  return chairs.reduce((a, b) => (a < 0 || purses[b] > purses[a] ? b : a), -1);
}

/** BUY: why not, or null. */
export function buyRefusal(s: TheatreState, side: 0 | 1, roles: number, { item, count }: Pick<BuyCommand, 'item' | 'count'>): string | null {
  if (!STOCK_IDS.includes(item)) return 'Not for sale';
  const { purses } = s.sides[side];
  const from = buyer(purses, roles, item);
  if (from < 0) return 'Another service buys this';
  if (!Number.isInteger(count) || count < 1 || count > BUY_MAX_COUNT) return `Between 1 and ${BUY_MAX_COUNT}`;
  return purses[from] < STOCK[item].cost * count ? 'Not enough in your purse' : null;
}

export function buy(s: TheatreState, side: 0 | 1, roles: number, cmd: Pick<BuyCommand, 'item' | 'count'>): void {
  if (buyRefusal(s, side, roles, cmd) !== null) return;
  const { purses } = s.sides[side];
  purses[buyer(purses, roles, cmd.item)] -= STOCK[cmd.item].cost * cmd.count;
  s.sides[side].stock[STOCK_IDS.indexOf(cmd.item)] += cmd.count;
}
