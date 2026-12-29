/** What an attack would mean before it is ordered: the way, whose sky it crosses, how long it takes and what waits there. Pure. */
import { FLIGHTS, HIT_CLASSES, OFFENCE, OPS, RAID_SOURCES, type FlightKind, type OpId, type StockId } from '@/config/theatre';
import { SUBTILES_PER_TILE } from '@/config/units';
import type { LocalCommand } from '@/engine';
import { entityCenter, type Entity } from '@/engine/types';
import { batteries, leak } from '@/engine/ai/cabinet/strike';
import { pathLength, ticksFor } from '@/engine/theatre/flights';
import type { EntityId, TilePos } from '@/shared/types';
import { FLIES_ABOVE, batteriesOf, defendersAt, distance, groundAt, inReach, isDown, launchers, middleOf, placeName, readyOn, secondsOf, sourcesFor, tileOf, withThe, type Crisis } from './view';

export interface AttackPlan {
  kind: FlightKind;
  to: TilePos;
  place: string;
  sourceIds: EntityId[];
  /** Where each source stands. */
  from: TilePos[];
  count: number;
  /** The most that could go. */
  most: number;
  seconds: number;
  /** States crossed without leave. */
  crosses: string[];
  /** Standing it costs with each of them. */
  costs: number;
  /** Known batteries whose reach the way or the target touches. */
  batteries: number;
  /** How many should get past them, or null for what does not strike. */
  through: number | null;
}

/** The tiles a straight line passes, ends included. */
export function lineTiles(a: TilePos, b: TilePos): TilePos[] {
  const n = Math.max(1, Math.ceil(distance(a, b)));
  return Array.from({ length: n + 1 }, (_, i) => ({ x: Math.round(a.x + ((b.x - a.x) * i) / n), y: Math.round(a.y + ((b.y - a.y) * i) / n) }));
}

const RING_STEPS = 120;
/** The edge of what a weapon reaches from every launcher that has one ready, as open lines in tiles; none for a weapon without a limit. */
export function reachLines(c: Crisis, kind: FlightKind): { x: number; y: number }[][] {
  const r = FLIGHTS[kind].rangeTiles;
  if (!r) return [];
  const from = launchers(c, kind).filter((e) => readyOn(e, kind) > 0).map(middleOf);
  return from.flatMap((f) => {
    const lines: { x: number; y: number }[][] = [];
    let open = false;
    for (let i = 0; i <= RING_STEPS; i++) {
      const a = (i / RING_STEPS) * Math.PI * 2;
      const p = { x: f.x + Math.cos(a) * r, y: f.y + Math.sin(a) * r };
      const inside = p.x < 0 || p.y < 0 || p.x > c.sim.state.width || p.y > c.sim.state.height || from.some((o) => o !== f && Math.hypot(o.x - p.x, o.y - p.y) < r - 0.01);
      if (inside) open = false;
      else if (open) lines[lines.length - 1].push(p);
      else {
        lines.push([p]);
        open = true;
      }
    }
    return lines;
  });
}

/** `count` over the sources one at a time, as the simulation deals them. */
function deal(ready: readonly number[], count: number): number[] {
  const out = ready.map(() => 0);
  let left = Math.min(count, ready.reduce((n, r) => n + r, 0));
  for (let i = 0; left > 0; i = (i + 1) % ready.length)
    if (out[i] < ready[i]) {
      out[i]++;
      left--;
    }
  return out;
}

/** Seconds until all of a salvo is there: the last to arrive sets the time, or the own flight they arrive with. */
function arrival(c: Crisis, kind: FlightKind, from: readonly Entity[], to: TilePos, withId?: number | null): number {
  const other = withId == null ? undefined : c.view.flights.find((f) => f.id === withId && f.side === c.side && (f.phase === 'ready' || f.phase === 'out'));
  const ticks = FLIGHTS[kind].prepareTicks + Math.max(...from.map((e) => ticksFor(pathLength(entityCenter(e), null, to), kind)));
  return secondsOf(Math.max(ticks, other ? other.arriveAt - c.view.tick : 0));
}

/** What a LAUNCH that is given now sends, and when it is there; null when nothing of it can go. */
export function launchOf(c: Crisis, o: Extract<LocalCommand, { type: 'LAUNCH' }>): { count: number; seconds: number } | null {
  const seen = o.targetId === undefined ? undefined : c.view.contacts.find((q) => q.id === o.targetId);
  const to = seen ?? o.target;
  const able = c.own.filter((e) => o.sourceIds.includes(e.id) && readyOn(e, o.weapon) > 0 && inReach(e, o.weapon, to)).sort((a, b) => a.id - b.id);
  const dealt = deal(able.map((e) => readyOn(e, o.weapon)), o.count);
  const count = dealt.reduce((n, k) => n + k, 0);
  return count ? { count, seconds: arrival(c, o.weapon, able.filter((_, i) => dealt[i] > 0), to, o.withId) } : null;
}

/** What is slow meets patrols, batteries on alert and some nobody knew of: of the drones and cruise missiles that pass the known ones so many percent arrive (16 matches). */
const SLOW_PCT = 62;
export const slowed = (kind: FlightKind, passed: number): number => (passed * (kind === 'drone' || kind === 'cruise' ? SLOW_PCT : 100)) / 100;

/** `withId`: the own flight they arrive with. */
export function planAttack(c: Crisis, kind: FlightKind, to: TilePos, count: number, withId?: number | null): AttackPlan | null {
  const all = sourcesFor(c, kind, to);
  if (!all.length) return null;
  const most = Math.min(24, all.reduce((n, s) => n + s.ready, 0));
  const want = Math.max(1, Math.min(count, most));
  // The nearest alone if they can: the shortest warning.
  let n = 0;
  let sum = 0;
  while (n < all.length && sum < want) sum += all[n++].ready;
  // Dealt in the order of the simulation.
  const used = all.slice(0, n).sort((a, b) => a.e.id - b.e.id);
  const dealt = deal(used.map((s) => s.ready), want);
  const going = used.flatMap(({ e }, i) => (dealt[i] > 0 ? [{ e, count: dealt[i] }] : []));
  const from = going.map((s) => middleOf(s.e));
  const way = from.flatMap((f) => lineTiles(f, to));
  const crosses = new Set<string>();
  if (!FLIES_ABOVE.includes(kind))
    for (const t of way) {
      const g = groundAt(c, t);
      if (g.kind === 'state' && c.view.states[g.index].grant[c.side] < 1) crosses.add(g.state.name);
    }
  return {
    kind,
    to,
    place: placeName(c, to),
    sourceIds: used.map((s) => s.e.id),
    from,
    count: want,
    most,
    seconds: arrival(c, kind, going.map((s) => s.e), to, withId),
    crosses: [...crosses],
    costs: crosses.size ? Math.min(OFFENCE.mostAMinute, OFFENCE.overflown.here * from.length) : 0,
    batteries: batteriesOf(c).filter((b) => way.some((t) => distance(middleOf(b.e), t) <= b.reach)).length,
    through: FLIGHTS[kind].damage > 0 ? Math.round(slowed(kind, leak(going.map((s) => ({ kind: kind as StockId, count: s.count, from: tileOf(s.e) })), to, batteries(c)).reduce((a, k) => a + k, 0)) / 100) : null,
  };
}

/** The way of a raid helicopter to a place, from the base it would start from: the known batteries that reach it, the worst first, and how likely it comes through, percent. */
export function raidWay(c: Crisis, op: OpId, to: TilePos): { batteries: { at: TilePos; volleys: number }[]; pct: number } {
  const from = c.own.filter((e) => RAID_SOURCES.includes(e.typeId) && e.complete && !isDown(e)).map(middleOf).sort((a, b) => distance(a, to) - distance(b, to))[0];
  if (!from) return { batteries: [], pct: 100 };
  const way = lineTiles(from, to);
  const speed = FLIGHTS.raid_helo.speed / SUBTILES_PER_TILE;
  let pct = 100;
  const on = batteries(c).flatMap(({ x, y, spec }) => {
    const chance = spec.chances[HIT_CLASSES.indexOf('helicopter')];
    const near = chance > 0 ? way.filter((t) => distance({ x, y }, t) <= spec.rangeTiles) : [];
    if (!near.length) return [];
    // Over the place it waits for the team.
    const ticks = near.length / speed + (distance({ x, y }, to) <= spec.rangeTiles ? OPS[op].ticks : 0);
    const volleys = Math.min(spec.magazine, 1 + Math.floor(ticks / spec.volleyTicks));
    pct *= (1 - chance / 100) ** volleys;
    return [{ at: { x, y }, volleys }];
  });
  return { batteries: on.sort((a, b) => b.volleys - a.volleys), pct };
}

/** What the known batteries leave out: some nobody knew of stand on a clear way, and some known ones never see what flies so low. Of 100 teams that should have come through so many did, and so many of those that should not (479 flights in 10 wars; said and happened agree in 10 others). */
const MET = { clear: 82, guarded: 12 } as const;
/** How many times in 100 such a team does its work, the batteries on its way counted. */
export function raidOdds(c: Crisis, op: OpId, to: TilePos): number {
  const { pct } = raidWay(c, op, to);
  return Math.round((OPS[op].chancePct * (MET.guarded + ((MET.clear - MET.guarded) * pct) / 100)) / 100);
}

/** What striking the enemy there costs with the neighbour who lets him in, or null. */
export function harmTo(c: Crisis, at: TilePos): { name: string; standing: number } | null {
  const g = groundAt(c, at);
  return g.kind === 'state' ? { name: g.state.name, standing: OFFENCE.guestStruck.here } : null;
}
export const harmWords = (h: ReturnType<typeof harmTo>): string => (h ? `costs ${h.standing} goodwill with ${withThe(h.name)}` : '');

/** The plan in the words of its strip, the worst last. */
export function planLines(p: AttackPlan): { text: string; bad?: boolean }[] {
  return [
    { text: `${p.seconds} s to ${p.place}` },
    { text: p.batteries === 0 ? 'No known air defence' : `${p.batteries} known ${p.batteries === 1 ? 'battery' : 'batteries'} on the way`, bad: p.batteries > 1 },
    ...(p.through === null ? [] : [{ text: p.through === 0 ? 'Hardly any will get through' : p.through >= p.count ? (p.count === 1 ? 'It should get through' : 'All should get through') : `About ${p.through} of ${p.count} get${p.through === 1 ? 's' : ''} through`, bad: p.through * 3 < p.count }]),
    ...(p.crosses.length ? [{ text: `Crosses ${p.crosses.join(', ')}: standing -${p.costs}`, bad: true }] : []),
  ];
}

export { defendersAt };
