/**
 * What becomes of the two things a chair sends out and then has to wait for on the ground: a group of troops, and a scout drone.
 * A march has a line with its time while it is under way and a report at its end; a scout reports what it sees. Pure but for its memory.
 */
import type { Entity, LocalCommand } from '@/engine';
import { FLIGHTS } from '@/config/theatre';
import { SUBTILES_PER_TILE } from '@/config/units';
import type { TilePos } from '@/shared/types';
import { pluralUnit } from '../hudText';
import type { Report } from './strikes';
import { distance, foeWords, middleOf, nameOf, placeWords, secondsOf, tileOf, unitCount, type Crisis } from './view';

/** A place on the ground is reached from this many tiles. */
const THERE = 6;
/** The way of troops is longer than the straight line. */
const DETOUR = 1.2;
/** An order may take this long to be taken up. */
const TAKE_UP_TICKS = 100;
/** From order to order nobody follows more groups than this. */
const MARCHES = 4;
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Seconds until the slowest of a group is there. */
export const wayThere = (c: Crisis, group: readonly Entity[], to: TilePos): number =>
  Math.max(0, ...group.map((e) => secondsOf((distance(tileOf(e), to) * SUBTILES_PER_TILE * DETOUR) / Math.max(1, c.sim.getUnitDef(e)?.speed ?? 1))));

interface March {
  id: number;
  ids: readonly number[];
  sent: number;
  to: TilePos;
  /** The enemy base it goes for, or null: a base of its own to guard. */
  foeId: number | null;
  name: string;
  since: number;
}
export interface MarchLine {
  id: number;
  what: string;
  place: string;
  seconds: number;
  /** Where the group is now. */
  at: TilePos;
  to: TilePos;
}

export class MarchWatch {
  private marches: March[] = [];
  private nextId = 1;

  get busy(): boolean {
    return this.marches.length > 0;
  }

  /** An order this person gave to troops: its first line, or null for every other order. */
  order(c: Crisis, cmd: LocalCommand): string | null {
    if (cmd.type !== 'MOVE' || !cmd.attackMove) return null;
    const group = this.group(c, cmd.unitIds).filter((e) => !e.naval && e.layer === 'ground');
    if (!group.length) return null;
    const foe = c.foes.filter((e) => e.kind === 'structure' && distance(middleOf(e), cmd.target) <= THERE).sort((a, b) => distance(middleOf(a), cmd.target) - distance(middleOf(b), cmd.target))[0];
    const ids = group.map((e) => e.id);
    this.marches = this.marches.filter((m) => !m.ids.some((id) => ids.includes(id))).slice(1 - MARCHES);
    const m = { id: this.nextId++, ids, sent: ids.length, to: { ...cmd.target }, foeId: foe?.id ?? null, name: foe ? foeWords(c, foe) : (placeWords(c, cmd.target).name ?? 'the place'), since: c.view.tick };
    this.marches.push(m);
    return `${unitCount(m.sent)} to ${m.name}, about ${this.seconds(c, m, group)} s`;
  }

  /** Those under way, for the list of what is out. */
  lines(c: Crisis): MarchLine[] {
    return this.marches.map((m) => {
      const group = this.group(c, m.ids);
      const lead = group[0];
      return { id: -m.id, what: unitCount(group.length), place: m.name, seconds: lead ? this.seconds(c, m, group) : 0, at: lead ? tileOf(lead) : m.to, to: m.to };
    });
  }

  step(c: Crisis): Report[] {
    const out: Report[] = [];
    this.marches = this.marches.filter((m) => {
      const end = this.end(c, m);
      if (end) out.push({ ...end, about: `march ${m.id}` });
      return !end;
    });
    return out;
  }

  private end(c: Crisis, m: March): Report | null {
    const group = this.group(c, m.ids);
    const lost = m.sent - group.length;
    const also = lost ? `, ${lost} of ${m.sent} lost` : '';
    if (!group.length) return { text: m.sent === 1 ? `Our unit was lost on the way to ${m.name}` : `Our ${m.sent} units were lost on the way to ${m.name}`, tone: 'err', at: m.to };
    if (m.foeId !== null && !c.foes.some((e) => e.id === m.foeId)) return { text: `${capital(m.name)} fell to our troops${also}`, tone: 'ok', at: m.to };
    if (c.view.tick - m.since < TAKE_UP_TICKS || group.some((e) => e.order !== 'idle')) return null;
    const there = group.filter((e) => distance(tileOf(e), m.to) <= THERE * 2).length;
    if (there) return { text: `${unitCount(there)} reached ${m.name}${also}`, tone: 'ok', at: m.to };
    return { text: `${group.length === 1 ? 'Our unit' : `Our ${group.length} units`} stopped before ${m.name}${also}`, tone: 'warn', at: tileOf(group[0]) };
  }

  private readonly group = (c: Crisis, ids: readonly number[]): Entity[] => c.own.filter((e) => e.kind === 'unit' && ids.includes(e.id));
  /** Until the slowest is there. */
  private readonly seconds = (c: Crisis, m: March, group: readonly Entity[]): number => wayThere(c, group, m.to);
}

/** A drone looks around for so long before it reports. */
const LOOK_TICKS = 40;

interface Scout {
  at: TilePos;
  /** Flights with a greater number may be this one. */
  after: number;
  until: number;
  flight: number | null;
  /** It looks around since this tick. */
  since: number | null;
}

/** The first look of every scout drone this person sent: what stands there, or that it did not come so far. */
export class ScoutWatch {
  private sent: Scout[] = [];

  get busy(): boolean {
    return this.sent.length > 0;
  }

  order(c: Crisis, cmd: LocalCommand): void {
    if (cmd.type !== 'LAUNCH' || cmd.weapon !== 'recon_drone' || !cmd.target) return;
    const after = c.view.flights.reduce((n, f) => Math.max(n, f.id), -1);
    this.sent.push({ at: { ...cmd.target }, after, until: c.view.tick + TAKE_UP_TICKS, flight: null, since: null });
  }

  step(c: Crisis): Report[] {
    const out: Report[] = [];
    const mine = c.view.flights.filter((f) => f.own && f.kind === 'recon_drone');
    this.sent = this.sent.filter((s) => {
      s.flight ??= mine.find((f) => f.id > s.after && distance(f.target, s.at) <= 1 && !this.sent.some((q) => q.flight === f.id))?.id ?? null;
      if (s.flight === null) return c.view.tick < s.until;
      const f = mine.find((q) => q.id === s.flight);
      if (!f) out.push({ text: `Our scout drone was shot down on the way ${placeWords(c, s.at).name ? `to ${placeWords(c, s.at).name}` : 'there'}`, tone: 'err', at: s.at });
      else if (f.phase === 'loiter') {
        s.since ??= c.view.tick;
        if (c.view.tick - s.since < LOOK_TICKS) return true;
        out.push(seenAt(c, s.at));
      } else return true;
      return false;
    });
    return out;
  }
}

/** "Shiraz air base: 2 launchers, 1 radar"; the base itself is what can be struck. */
export function seenAt(c: Crisis, at: TilePos): Report {
  const near = c.foes.filter((e) => distance(middleOf(e), at) <= (FLIGHTS.recon_drone.seesTiles ?? 0)).sort((a, b) => distance(middleOf(a), at) - distance(middleOf(b), at) || a.id - b.id);
  const place = placeWords(c, at);
  if (!near.length) return { text: `Our drone sees nothing ${place.where}`, tone: 'warn', at };
  const lead = near.find((e) => e.kind === 'structure') ?? near[0];
  const kinds = new Map<string, number>();
  // A base has a name of its own, a vehicle is one of a number.
  const bases = near.filter((e) => e !== lead && e.kind === 'structure').map((e) => nameOf(c, e));
  for (const e of near) if (e.kind === 'unit' && e !== lead) kinds.set(nameOf(c, e), (kinds.get(nameOf(c, e)) ?? 0) + 1);
  const rest = [...[...kinds].map(([name, n]) => `${n} ${pluralUnit(name, n).toLowerCase()}`), ...bases].slice(0, 3);
  return { text: `${capital(foeWords(c, lead))}: ${rest.length ? rest.join(', ') : 'nothing else beside it'}`, tone: 'ok', at: middleOf(lead), target: true };
}
