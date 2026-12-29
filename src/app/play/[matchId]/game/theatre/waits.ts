/** What a chair with nothing to order waits for: always something that comes, with its seconds. Pure. */
import { CHAIR_DEFENCE, CHAIR_FINANCE, CHAIR_GROUND, CHAIR_INTEL, CHAIR_NAVY, CHAIR_PRESIDENT, DEBT_PCT, FLIGHTS, FLIGHT_KINDS, INCOME_TICKS, OPS, OP_IDS, SERVICE_CHAIRS, type FlightKind, type OpId, type StockId } from '@/config/theatre';
import type { Entity } from '@/engine';
import { REPAIR_COST_PCT } from '@/engine/constants';
import { TICK_RATE_HZ, type TilePos } from '@/shared/types';
import { CHAIR_DECKS } from './decks';
import { ATTACKS } from './strikes';
import { countOf, distance, foeWords, middleOf, money, nameOf, placeName, purseOf, readyOn, secondsOf, tileOf, withThe, type Crisis } from './view';

// --- money -----------------------------------------------------------------------------------------

/** What a chair's purse gets a second, by its share of what comes in now. */
export function payRate(c: Crisis, chair: number): number {
  const i = SERVICE_CHAIRS.indexOf(chair);
  if (i < 0) return 0;
  const income = c.view.income.reduce((n, l) => n + l.credits, 0);
  const free = income - Math.min(c.view.debt, Math.floor((income * DEBT_PCT) / 100));
  return (Math.floor((free * c.view.shares[i]) / 100) * TICK_RATE_HZ) / INCOME_TICKS;
}

/** Units of a chair that are being mended at a base, from its own purse, and what that still takes. */
export function mending(c: Crisis, chair: number): { units: Entity[]; cost: number } {
  const units = c.own.filter((e) => e.kind === 'unit' && e.repairing && c.sim.getUnitDef(e)?.duty === chair);
  const cost = units.reduce((n, e) => n + (((c.sim.getUnitDef(e)?.cost ?? 0) * REPAIR_COST_PCT) / 100) * (1 - e.hp / e.maxHp), 0);
  return { units, cost: Math.ceil(cost) };
}

/** ", in about 40 s": when the purse holds `price` after what is mended, or nothing where no money comes. */
export function savedIn(c: Crisis, chair: number, price: number): string {
  const rate = payRate(c, chair);
  const left = price + mending(c, chair).cost - purseOf(c, chair);
  if (rate <= 0) return ', but no money comes in';
  const s = Math.max(1, Math.ceil(left / rate / 5) * 5);
  return `, about ${s < 120 ? `${s} s` : `${Math.round(s / 60)} min`}`;
}

// --- weapons ---------------------------------------------------------------------------------------

/** Seconds until so many more of a kind are loaded on these, or null when the store does not hold them or nothing has room. */
export function loadedIn(c: Crisis, kind: FlightKind, sources: readonly Entity[], more: number): number | null {
  if ((c.view.stock[kind as StockId] ?? 0) < more) return null;
  const i = FLIGHT_KINDS.indexOf(kind);
  const { reloadTicks } = FLIGHTS[kind];
  const times: number[] = [];
  for (const e of sources) {
    const holds = (e.kind === 'unit' ? c.sim.getUnitDef(e) : c.sim.getStructureDef(e))?.launches?.[kind] ?? 0;
    const first = Math.max(e.loadAt?.[i] ? e.loadAt[i] - c.view.tick : reloadTicks, 0);
    for (let k = 0; k < holds - readyOn(e, kind); k++) times.push(first + k * reloadTicks);
  }
  return times.length < more ? null : secondsOf(times.sort((a, b) => a - b)[more - 1]);
}

// --- everything that comes back --------------------------------------------------------------------

const AGAIN: Readonly<Partial<Record<OpId, { chair: number; text: string }>>> = {
  call: { chair: CHAIR_PRESIDENT, text: 'The next call to a neighbour' },
  convoy: { chair: CHAIR_FINANCE, text: 'The next convoy' },
  engineers: { chair: CHAIR_DEFENCE, text: 'The engineers are free again' },
  dig_in: { chair: CHAIR_GROUND, text: 'Troops can dig in again' },
  muster: { chair: CHAIR_GROUND, text: 'More volunteers' },
  resupply: { chair: CHAIR_GROUND, text: 'More interceptors for a battery' },
  sonar: { chair: CHAIR_NAVY, text: 'The next search for submarines' },
  listen: { chair: CHAIR_INTEL, text: 'We can listen in again' },
};
/** What comes back later than this is nothing to wait for with open eyes. */
const SOON_S = 30;

export interface Coming {
  text: string;
  seconds: number;
  /** Where it can be watched. */
  at?: TilePos;
}

/** What the chair can order again soon, the first one first. */
export function comingBack(c: Crisis): Coming | null {
  const { view } = c;
  const list: Coming[] = [];
  for (const card of CHAIR_DECKS[c.chair] ?? []) {
    const seconds = card.back?.(c) ?? 0;
    if (seconds > 0 && !AGAIN[card.id as OpId]) list.push({ text: `${card.label} again`, seconds });
  }
  for (const [op, { chair, text }] of Object.entries(AGAIN)) {
    // Before the next one sails the last one arrives, and that is to be seen.
    if (op === 'convoy' && view.ops.some((o) => o.op === op)) continue;
    const seconds = secondsOf(view.opAt[OP_IDS.indexOf(op as OpId)] - view.tick);
    if (chair === c.chair && seconds > 0) list.push({ text, seconds });
  }
  for (const o of view.ops) if (OPS[o.op].chair === c.chair && !OPS[o.op].everyTicks) list.push({ text: `Our team at ${placeName(c, o.target)} is done`, seconds: secondsOf(o.endTick - view.tick), at: o.target });
  const sails = c.chair === CHAIR_FINANCE ? view.ops.find((o) => o.op === 'convoy') : undefined;
  if (sails) {
    const lane = view.def.lanes.find((l) => distance(l, sails.target) <= l.radius);
    if (lane) list.push({ text: `Our convoy brings ${money(lane.convoy)} through ${withThe(lane.name)}`, seconds: secondsOf(sails.endTick - view.tick), at: lane });
  }
  if (c.chair === CHAIR_PRESIDENT) for (const s of view.states) if (s.envoyAt > view.tick) list.push({ text: `Our envoy reaches ${withThe(s.name)}`, seconds: secondsOf(s.envoyAt - view.tick) });
  const next = list.filter((q) => q.seconds > 0 && q.seconds <= SOON_S).sort((a, b) => a.seconds - b.seconds)[0];
  return next ? { ...next, text: `${next.text} in ${next.seconds} s` } : null;
}

/** The next blow that can be watched: an own one on its way, or one that comes at us. */
export function blowComing(c: Crisis): (Coming & { own: boolean; where: string }) | null {
  const f = c.view.flights.filter((q) => q.phase === 'out' && ATTACKS.includes(q.kind) && q.legEnd - c.view.tick > TICK_RATE_HZ).sort((a, b) => Number(b.side === c.side) - Number(a.side === c.side) || a.legEnd - b.legEnd || a.id - b.id)[0];
  if (!f) return null;
  const foe = c.foes.find((e) => e.id === f.targetId);
  const own = c.own.find((e) => e.id === f.targetId);
  const where = foe ? foeWords(c, foe) : withThe(own?.kind === 'structure' ? nameOf(c, own) : placeName(c, f.target));
  const seconds = secondsOf(f.legEnd - c.view.tick);
  return { text: `${f.side === c.side ? '' : 'Theirs: '}${countOf(c, f.count, f.kind, f.side)} ${f.count === 1 ? 'reaches' : 'reach'} ${where} in ${seconds} s`, seconds, at: f.target, own: f.side === c.side, where };
}

// --- the yards -------------------------------------------------------------------------------------

/** Ships this far from every yard are not mended, but still under its guns. */
const BERTH_TILES = 9;
const CLEAR_TILES = 7;
const yards = (c: Crisis): Entity[] => c.own.filter((e) => e.kind === 'structure' && e.complete && (c.sim.getStructureDef(e)?.repairsUnitsTiles ?? 0) > 0 && c.sim.waterRegionAt(tileOf(e).x, tileOf(e).y) >= 0);

/** Water beside the yard where the ships that are mended now wait until the new ship is paid, or null. */
export function berthFor(c: Crisis, ships: readonly Entity[]): TilePos | null {
  if (!ships.length) return null;
  const from = tileOf(ships[0]);
  const all = yards(c).map(middleOf);
  const water = c.sim.waterRegionAt(from.x, from.y);
  let best: TilePos | null = null;
  for (let y = from.y - BERTH_TILES * 2; y <= from.y + BERTH_TILES * 2; y++)
    for (let x = from.x - BERTH_TILES * 2; x <= from.x + BERTH_TILES * 2; x++) {
      const p = { x, y };
      if (c.sim.waterRegionAt(x, y) !== water || all.some((q) => distance(p, q) < CLEAR_TILES)) continue;
      if (!best || distance(p, from) < distance(best, from)) best = p;
    }
  return best;
}
/** The yard nearest to a ship. */
export const yardOf = (c: Crisis, ship: Entity): Entity | undefined => yards(c).sort((a, b) => distance(middleOf(a), tileOf(ship)) - distance(middleOf(b), tileOf(ship)))[0];
