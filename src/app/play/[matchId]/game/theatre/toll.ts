/**
 * What the own side lost its will by, as it happens: each loss with its name and its price ("Destroyer lost: our will -4%"). The
 * match says how much went to each cause; which ship, base or aircraft it was is read from what stood there a moment ago. Pure but for
 * its memory.
 */
import { FLIGHTS, WILL, WILL_CAUSES, type FlightKind, type WillCause } from '@/config/theatre';
import type { Entity } from '@/engine';
import { willOf } from '@/engine/theatre/aims';
import type { TheatreNews } from '@/engine/theatre/news';
import type { TilePos } from '@/shared/types';
import { flightWords, middleOf, nameOf, placeWords, siteAt, type Crisis } from './view';

/** One thing that was lost; `points` of WILL_START. */
export interface Loss {
  /** "Destroyer", "Shiraz air base". */
  name: string;
  /** What became of it: "lost", "hit", "sabotaged". */
  fate: string;
  n: number;
  points: number;
  at: TilePos | null;
}
export interface TollReport {
  /** "Destroyer lost". */
  what: string;
  /** "our will -4%". */
  price: string;
  points: number;
  at: TilePos | null;
  /** The row it stands in: what is lost while that is shown is added to it. */
  row: number;
}

/** So much at once is told at once. */
const GREAT_LOSS = 50;
/** Losses are gathered until they are worth a line; what goes on all the time waits for more. */
const LINE_POINTS = 10;
const SLOW_POINTS = 20;
const GATHER_TICKS = 80;
/** A loss that is worth less is told after this time all the same. */
const SMALL_TICKS = 600;
/** A row takes what is lost while it is shown (REPORT_MS), for at most so long. */
const ROW_TICKS = 180;
const ROW_MOST_TICKS = 600;
const SLOW_WORDS: Readonly<Partial<Record<WillCause, string>>> = { politics: 'Neighbours side with them', weariness: 'The war drags on' };
/** Of the costliest losses so many are kept for the list. */
const KEPT = 6;

export const percentOf = (points: number, sign: '-' | '+' = '-'): string => `${sign}${Math.max(1, Math.round(points / 10))}%`;
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Longer than this a row pushes the buttons off a phone on its side (`crisis` in scripts/corners3d.ts shows one as long). */
export const WORDS_MOST = 62;
/** "Destroyer lost", "3 × Heavy Tank lost", "Destroyer lost, 2 × Strike jet lost and 4 more"; two long names do not fit: the costliest and how many more. */
export function wordsOf(losses: readonly Loss[]): string {
  const list = [...losses].sort((a, b) => b.points - a.points);
  const say = (named: number) => {
    const more = list.slice(named).reduce((n, l) => n + l.n, 0);
    return `${list.slice(0, named).map((l) => `${l.n > 1 ? `${l.n} × ` : ''}${capital(l.name)} ${l.fate}`).join(', ')}${more ? ` and ${more} more` : ''}`;
  };
  const both = say(2);
  return both.length <= WORDS_MOST ? both : say(1);
}

interface Stood {
  name: string;
  worth: number;
  base: boolean;
  /** Sabotaged until this tick: every raid puts it off, also one on a base that is shut already. */
  shutUntil: number | undefined;
  at: TilePos;
}

export class WillToll {
  private lost: readonly number[] | null = null;
  private stood = new Map<number, Stood>();
  /** The strength a carrier has fallen to, in tenths: what is mended and hit again costs nothing. */
  private tenths = 10;
  private news: TheatreNews[] = [];
  private gathered: Loss[] = [];
  private spokeAt = -GATHER_TICKS;
  /** Since when something small waits. */
  private waitsSince: number | null = null;
  private row: { id: number; since: number; losses: Loss[] } = { id: 0, since: -Infinity, losses: [] };
  private readonly slow = new Map<WillCause, number>();
  private readonly all: Loss[] = [];

  /** The costliest losses of the match. */
  get worst(): readonly Loss[] {
    return [...this.all].sort((a, b) => b.points - a.points).slice(0, KEPT);
  }

  /** Between two looks. */
  hear(news: readonly TheatreNews[]): void {
    for (const n of news) if (n.kind === 'aircraft_lost') this.news.push(n);
  }

  /** A look at the side, about once a second: what is worth telling. */
  step(c: Crisis): TollReport[] {
    const now = c.view.willLost[c.side];
    const before = this.lost;
    const stood = this.stood;
    this.lost = [...now];
    this.stood = this.take(c);
    const news = this.news.splice(0);
    const { tenths } = this;
    const carrier = c.own.find((e) => e.typeId === 'carrier');
    if (carrier) this.tenths = Math.min(tenths, Math.ceil((carrier.hp * 10) / carrier.maxHp));
    if (!before) return [];

    const cost = (cause: WillCause) => now[WILL_CAUSES.indexOf(cause)] - (before[WILL_CAUSES.indexOf(cause)] ?? 0);
    const gone = [...stood].filter(([id]) => !this.stood.has(id)).map(([, s]) => s);
    const field: Loss[] = gone.filter((s) => !s.base).map((s) => ({ name: s.name, fate: 'lost', n: 1, points: s.worth, at: s.at }));
    for (const n of news) if (n.side === c.side && n.id && n.id in FLIGHTS) field.push({ name: flightWords(c, n.id as FlightKind, 1), fate: 'lost', n: n.n ?? 1, points: (n.n ?? 1) * (n.id === 'raid_helo' ? WILL.raidHelo : WILL.aircraft), at: n.x === undefined || n.y === undefined ? null : { x: n.x, y: n.y } });
    if (carrier && this.tenths < tenths) field.push({ name: nameOf(c, carrier), fate: 'hit', n: 1, points: (tenths - this.tenths) * WILL.carrierTenth, at: middleOf(carrier) });
    const bases: Loss[] = gone.filter((s) => s.base).map((s) => ({ name: s.name, fate: 'lost', n: 1, points: s.worth, at: s.at }));
    for (const [id, s] of this.stood) if (s.shutUntil !== undefined && stood.has(id) && stood.get(id)!.shutUntil !== s.shutUntil) bases.push({ name: s.name, fate: 'sabotaged', n: 1, points: WILL.sabotaged, at: s.at });

    this.add(cost('forces'), field, 'Forces');
    this.add(cost('bases'), bases, 'A base');
    this.add(cost('crews'), [{ name: 'A crew', fate: 'left behind', n: 1, points: 1, at: null }], 'A crew');
    const out: TollReport[] = [];
    for (const cause of ['politics', 'weariness'] as const) {
      const sum = (this.slow.get(cause) ?? 0) + cost(cause);
      this.slow.set(cause, sum < SLOW_POINTS ? sum : 0);
      if (sum >= SLOW_POINTS) out.push({ what: SLOW_WORDS[cause]!, price: `our will ${percentOf(sum)}`, points: 0, at: null, row: -1 });
    }
    const sum = this.gathered.reduce((n, l) => n + l.points, 0);
    const { tick } = c.view;
    this.waitsSince = sum > 0 ? (this.waitsSince ?? tick) : null;
    // A row that is still read takes everything at once: that is no new row.
    const open = tick - this.spokeAt < ROW_TICKS && tick - this.row.since < ROW_MOST_TICKS;
    if (sum > 0 && (open ? sum >= GREAT_LOSS || tick - this.spokeAt >= GATHER_TICKS / 4 : (sum >= LINE_POINTS && (sum >= GREAT_LOSS || tick - this.spokeAt >= GATHER_TICKS)) || tick - this.waitsSince! >= SMALL_TICKS)) {
      this.spokeAt = tick;
      this.waitsSince = null;
      if (!open) this.row = { id: this.row.id + 1, since: tick, losses: [] };
      for (const l of this.gathered.splice(0)) join(this.row.losses, l);
      const list = this.row.losses;
      const all = list.reduce((n, l) => n + l.points, 0);
      const most = list.reduce((a, b) => (b.points > a.points ? b : a));
      out.unshift({ what: wordsOf(list), price: `our will ${percentOf(all)}`, points: all, at: most.at, row: this.row.id });
    }
    return out;
  }

  /** The price is what the match took; what is known of the things only shares it out. */
  private add(price: number, things: readonly Loss[], unknown: string): void {
    if (price <= 0) return;
    const worth = things.reduce((n, t) => n + t.points, 0);
    const list = worth ? things.map((t) => ({ ...t, points: (t.points * price) / worth })) : [{ name: unknown, fate: 'lost', n: 1, points: price, at: null }];
    for (const l of list)
      for (const to of [this.gathered, this.all]) join(to, l);
  }

  private take(c: Crisis): Map<number, Stood> {
    const out = new Map<number, Stood>();
    for (const e of c.own) out.set(e.id, { name: this.stood.get(e.id)?.name ?? nameOf(c, e), worth: worthOf(c, e), base: e.kind === 'structure', shutUntil: e.downUntil, at: middleOf(e) });
    return out;
  }
}

/** The same thing lost once more is one entry. */
function join(to: Loss[], l: Loss): void {
  const same = to.find((q) => q.name === l.name && q.fate === l.fate);
  if (same) Object.assign(same, { n: same.n + (l.fate === 'hit' ? 0 : l.n), points: same.points + l.points, at: l.at });
  else to.push({ ...l });
}

/** What its loss takes, by the rules (countLoss in the engine). */
function worthOf(c: Crisis, e: Entity): number {
  const base = e.kind === 'structure';
  const worth = willOf(e.typeId, (base ? c.sim.getStructureDef(e) : c.sim.getUnitDef(e))?.cost ?? 0, base);
  return base && siteAt(c, e)?.stateId ? Math.max(1, Math.floor((worth * WILL.lentPct) / 100)) : worth;
}

const LOST_TILES = 5;
/** The alerts of the battle without what the row of the losses tells: that something is lost, and that it is under attack still. Every other warning stays. */
export function withoutLosses<A extends { kind: string; tileX: number | null; tileY: number | null; atMs: number }>(alerts: readonly A[]): A[] {
  const lost = alerts.filter((a) => a.kind.endsWith('_lost'));
  const gone = (a: A) => a.kind.endsWith('_attack') && lost.some((l) => l.atMs >= a.atMs - 1_000 && l.tileX !== null && a.tileX !== null && Math.hypot(l.tileX - a.tileX, l.tileY! - a.tileY!) <= LOST_TILES);
  return alerts.filter((a) => !lost.includes(a) && !gone(a));
}

/** Where a loss was, behind its name. */
export const lossPlace = (c: Crisis, l: Loss): string => (l.at && !placeWords(c, l.at).name?.includes(l.name) ? placeWords(c, l.at).where : '');
