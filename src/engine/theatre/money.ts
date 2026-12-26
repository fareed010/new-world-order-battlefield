/** Income, purses and sea lanes of World Crisis (docs/theatre-design.md, section 7). */
import {
  GRANT_MAX,
  GRANT_MIN,
  HOMELAND_INCOME,
  LANE_CLOSE_WEIGHT,
  LANE_WEIGHTS,
  PACT_INCOME,
  PURSE_MAX,
  SERVICE_CHAIRS,
  SUPPLY_INCOME,
  chairIndex,
  type LaneSpec,
} from '@/config/theatre';
import { SUBTILES_PER_TILE as S, type Entity, type PlayerState } from '../types';
import type { SideState, TheatreState } from './state';

export type Sides = readonly [PlayerState, PlayerState];

/** How strong each side is in a lane. */
export function laneWeights(lane: LaneSpec, entities: readonly Entity[], sides: Sides): [number, number] {
  const out: [number, number] = [0, 0];
  const r = lane.radius * S;
  const cx = lane.x * S + (S >> 1);
  const cy = lane.y * S + (S >> 1);
  for (const e of entities) {
    const w = e.kind === 'unit' && e.hp > 0 ? (LANE_WEIGHTS[e.typeId] ?? 0) : 0;
    if (w === 0) continue;
    const i = e.ownerId === sides[0].id ? 0 : e.ownerId === sides[1].id ? 1 : null;
    if (i !== null && (e.x - cx) ** 2 + (e.y - cy) ** 2 <= r * r) out[i] += w;
  }
  return out;
}

/** A bit for each side the lane is closed to. */
export function closedTo([a, b]: readonly [number, number]): number {
  return (b >= LANE_CLOSE_WEIGHT && b > a ? 1 : 0) | (a >= LANE_CLOSE_WEIGHT && a > b ? 2 : 0);
}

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
