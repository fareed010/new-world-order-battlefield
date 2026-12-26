/**
 * Choosing what to strike and with what (docs/theatre-design.md, section 16): every known enemy is worth something to the
 * side's aim; what its known batteries are likely to stop is reckoned with the tables of section 10; and an attack waits until
 * enough of it would get through.
 */
import { BATTERIES, FLIGHTS, HIT_CLASSES, STOCK, STOCK_IDS, STRIKE_TYPES, type AimId, type StockId } from '@/config/theatre';
import { WARHEAD_VS } from '@/config/units';
import type { EntityId, TilePos } from '@/shared/types';
import { SUBTILES_PER_TILE as S, type Entity } from '../../types';
import { willOf } from '../../theatre/aims';
import { loadOf } from '../../theatre/flights';
import type { Contact } from '../../theatre/state';
import type { TheatreView } from '../../theatre/view';
import { distSq, near, tileOf } from './field';
import type { ChairContext } from './index';

export interface StrikePart {
  readonly kind: StockId;
  readonly count: number;
  readonly sourceIds: EntityId[];
}
export interface Strike {
  readonly target: Readonly<Contact>;
  readonly parts: readonly StrikePart[];
  /** Percent of what is left of the target that it should take. */
  readonly takesPct: number;
}

/** Percent that hitting this kind of thing is worth more for an aim. */
export const AIM_WORTH: Readonly<Record<AimId, (typeId: string) => number>> = {
  strait: (t) => (['naval_base', 'missile_boat', 'destroyer', 'submarine', 'carrier', 'cruise_launcher'].includes(t) ? 220 : 100),
  disarm: (t) => (STRIKE_TYPES.includes(t) ? 240 : 100),
  blockade: (t) => (t === 'oil_terminal' ? 450 : ['naval_base', 'missile_boat', 'destroyer'].includes(t) ? 180 : 100),
  coalition: () => 100,
  foothold: (t) => (['army_base', 'naval_base', 'missile_boat'].includes(t) ? 180 : 100),
  expel: (t) => (['air_base', 'forward_base', 'naval_base'].includes(t) ? 220 : 100),
};
/** An order to a unit that is no longer where it was seen is wasted. */
const MOVING_TICKS = 40;
const HIDDEN_TICKS = 300;
/** A carrier hardly moves while its aircraft work. */
const CARRIER_TICKS = 500;
/** Will lost with an aircraft and its crew, as the bots count it. */
const JET_WORTH = 20;
/** No order for jets of which more than this many in a hundred would not come back: they pass the batteries twice. */
const JETS_LOST_PCT = 30;
/** What the store replaces at once counts for this much less than its price. */
const PLENTY = 5;
/** Shares of what may be sent that are weighed against each other. */
const SIZES = [25, 50, 100] as const;
const KINDS: readonly StockId[] = STOCK_IDS.filter((k) => FLIGHTS[k].damage > 0).sort((a, b) => FLIGHTS[a].speed - FLIGHTS[b].speed);

function defOf(ctx: ChairContext, typeId: string) {
  const { techTree } = ctx.sim.getPlayer(ctx.nationId);
  return techTree.structures[typeId] ?? techTree.units[typeId];
}

const techUnit = (ctx: ChairContext, typeId: string) => ctx.sim.getPlayer(ctx.nationId).techTree.units[typeId];

/** Batteries of the enemy that are known and work. */
export function batteries(ctx: ChairContext) {
  return ctx.view.contacts.flatMap((c) => {
    const id = defOf(ctx, c.typeId)?.airDefence;
    return id && c.hpPct >= 40 ? [{ x: c.x, y: c.y, spec: BATTERIES[id] }] : [];
  });
}

/** Whether the straight way from `a` to `b` leads within `tiles` of `c`. */
export function passes(a: Readonly<TilePos>, b: Readonly<TilePos>, c: Readonly<TilePos>, tiles: number): boolean {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const long = dx * dx + dy * dy;
  // The nearest point of the way, in thousandths of it.
  const k = long === 0 ? 0 : Math.max(0, Math.min(1_000, Math.floor((((c.x - a.x) * dx + (c.y - a.y) * dy) * 1_000) / long)));
  return near({ x: a.x + Math.trunc((dx * k) / 1_000), y: a.y + Math.trunc((dy * k) / 1_000) }, c, tiles);
}

/** What of a combined attack should get through, per kind, in hundredths. `from`: where most of it starts. */
function leak(parts: readonly { kind: StockId; count: number; from: Readonly<TilePos> }[], at: Readonly<TilePos>, around: ReturnType<typeof batteries>): number[] {
  const left = parts.map((p) => p.count * 100);
  for (const { x, y, spec } of around) {
    const seen = parts.map((p, i) => (spec.chances[HIT_CLASSES.indexOf(FLIGHTS[p.kind].hitClass)] > 0 && left[i] > 0 && passes(p.from, at, { x, y }, spec.rangeTiles - 1) && !(FLIGHTS[p.kind].hitClass === 'drone' && spec.volleyTicks !== BATTERIES.point.volleyTicks) ? p.count : 0));
    const all = seen.reduce((a, b) => a + b, 0);
    if (all === 0) continue;
    const slowest = Math.min(...parts.filter((_, i) => seen[i] > 0).map((p) => FLIGHTS[p.kind].speed));
    const rounds = Math.min(spec.magazine, spec.shots * (1 + Math.floor((spec.rangeTiles * S) / slowest / spec.volleyTicks)));
    parts.forEach((p, i) => {
      if (seen[i] > 0) left[i] = Math.max(0, left[i] - Math.floor((rounds * seen[i] * spec.chances[HIT_CLASSES.indexOf(FLIGHTS[p.kind].hitClass)]) / all));
    });
  }
  return left;
}

/** The best attack these sources can make now that takes at least `leastPct` of its target, or null. `only`: just this enemy, or what is near a tile, and what to leave out. */
export function planStrike(ctx: ChairContext, sources: readonly Entity[], sharePct: number, leastPct: number, only: { id?: EntityId; at?: TilePos; not?: readonly StockId[]; skip?: ReadonlySet<EntityId> } = {}): Strike | null {
  const { view, rng } = ctx;
  const known = batteries(ctx);
  const from = sources.map((e) => ({ e, at: tileOf(e) }));
  let best: Strike | null = null;
  let bestScore = 0;
  for (const c of view.contacts) {
    if ((only.id !== undefined && c.id !== only.id) || (only.at && !near(c, only.at, 6)) || only.skip?.has(c.id)) continue;
    const def = defOf(ctx, c.typeId);
    if (!def || c.typeId === 'sea_post') continue;
    const unit = techUnit(ctx, c.typeId);
    const moves = unit !== undefined;
    const age = view.tick - c.tick;
    const hidden = unit?.stealth === true;
    if (moves && age > (hidden ? HIDDEN_TICKS : c.typeId === 'carrier' ? CARRIER_TICKS : MOVING_TICKS)) continue;
    const cls = def.armorClass ?? 'structure';
    const hp = Math.max(1, Math.floor((def.hp * c.hpPct) / 100));
    const kinds = KINDS.flatMap((kind) => {
      if (only.not?.includes(kind) || (moves && !hidden && !FLIGHTS[kind].steers && c.typeId !== 'carrier')) return [];
      const reach = FLIGHTS[kind].rangeTiles ** 2;
      const able = from.filter((s) => loadOf(s.e, kind) > 0 && distSq(s.at, c) <= reach);
      const loaded = able.reduce((n, s) => n + loadOf(s.e, kind), 0);
      const each = Math.floor((Math.floor((FLIGHTS[kind].damage * WARHEAD_VS.he_shell[cls]) / 100) * (100 - def.armor)) / 100);
      return loaded > 0 ? [{ kind, each, max: Math.min(24, Math.max(1, Math.floor((loaded * sharePct) / 100))), sourceIds: able.slice(0, 12).map((s) => s.e.id), from: able[0].at }] : [];
    });
    if (!kinds.length) continue;
    const worth = Math.floor((willOf(c.typeId, def.cost, !moves) * (view.aim ? AIM_WORTH[view.aim.id](c.typeId) : 100) * (85 + rng.nextInt(31))) / 100);
    for (const size of SIZES) {
      let parts = kinds.map((k) => ({ ...k, count: Math.max(1, Math.floor((k.max * size) / 100)) }));
      let through = leak(parts, c, known);
      const j = parts.findIndex((p) => p.kind === 'strike_jet');
      if (j >= 0 && 2 * (parts[j].count * 100 - through[j]) > parts[j].count * JETS_LOST_PCT) {
        parts = parts.filter((_, i) => i !== j);
        through = leak(parts, c, known);
      }
      if (!parts.length) continue;
      const damage = parts.reduce((n, p, i) => n + Math.floor((through[i] * p.each) / 100), 0);
      const takesPct = Math.min(100, Math.floor((damage * 100) / hp));
      if (takesPct < leastPct) continue;
      const jets = parts.reduce((n, p, i) => n + (p.kind === 'strike_jet' ? 2 * (p.count * 100 - through[i]) : 0), 0);
      const cost = parts.reduce((n, p) => n + (p.kind === 'strike_jet' ? 0 : p.count * Math.floor(STOCK[p.kind].cost / (view.stock[p.kind] >= p.count ? PLENTY : 1))), 0);
      const score = Math.floor(((worth * (takesPct >= 100 ? 130 : takesPct) - jets * JET_WORTH) * 100) / (cost + 900));
      if (score <= bestScore) continue;
      bestScore = score;
      best = { target: c, parts, takesPct };
    }
  }
  return best;
}

/** Own flights on their way to an enemy. */
export const flyingTo = (view: TheatreView, id: EntityId) => view.flights.filter((f) => f.own && f.targetId === id && (f.phase === 'ready' || f.phase === 'out'));

export function sendPart(ctx: ChairContext, strike: Strike, part: StrikePart, withId?: number): void {
  const { x, y, id } = strike.target;
  ctx.issue({ type: 'LAUNCH', sourceIds: part.sourceIds, weapon: part.kind, count: part.count, target: { x, y }, targetId: id, ...(withId === undefined ? {} : { withId }) });
}
