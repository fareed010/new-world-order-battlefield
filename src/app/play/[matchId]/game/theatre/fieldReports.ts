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
import { distance, foeWords, middleOf, nameOf, placeWords, secondsOf, tileOf, type Crisis } from './view';

/** A place on the ground is reached from this many tiles. */
const THERE = 6;
/** The way of troops is longer than the straight line. */
const DETOUR = 1.2;
/** An order may take this long to be taken up. */
const TAKE_UP_TICKS = 100;
/** From order to order nobody follows more groups than this. */
const MARCHES = 4;
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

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
    return `${m.sent} to ${m.name}, about ${this.seconds(c, m, group)} s`;
  }

  /** Those under way, for the list of what is out. */
  lines(c: Crisis): MarchLine[] {
    return this.marches.map((m) => {
      const group = this.group(c, m.ids);
      const lead = group[0];
      return { id: -m.id, what: `${group.length} troops`, place: m.name, seconds: lead ? this.seconds(c, m, group) : 0, at: lead ? tileOf(lead) : m.to, to: m.to };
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
    if (!group.length) return { text: `Our ${m.sent} were lost on the way to ${m.name}`, tone: 'err', at: m.to };
    if (m.foeId !== null && !c.foes.some((e) => e.id === m.foeId)) return { text: `${capital(m.name)} fell to our troops${also}`, tone: 'ok', at: m.to };
    if (c.view.tick - m.since < TAKE_UP_TICKS || group.some((e) => e.order !== 'idle')) return null;
    const there = group.filter((e) => distance(tileOf(e), m.to) <= THERE * 2).length;
    if (there) return { text: `${there} reached ${m.name}${also}`, tone: 'ok', at: m.to };
    return { text: `Our ${group.length} stopped before ${m.name}${also}`, tone: 'warn', at: tileOf(group[0]) };
  }

  private readonly group = (c: Crisis, ids: readonly number[]): Entity[] => c.own.filter((e) => e.kind === 'unit' && ids.includes(e.id));
  /** Until the slowest is there. */
  private readonly seconds = (c: Crisis, m: March, group: readonly Entity[]): number =>
    Math.max(...group.map((e) => secondsOf((distance(tileOf(e), m.to) * SUBTILES_PER_TILE * DETOUR) / Math.max(1, c.sim.getUnitDef(e)?.speed ?? 1))));
}

/** A drone looks around for so long before it reports. */
const LOOK_TICKS = 40;

/** The first look of every scout drone of the own side that this chair sent: what stands there. */
export class ScoutWatch {
  private readonly arrived = new Map<number, number>();
  private readonly told = new Set<number>();
  private sent: { at: TilePos; until: number }[] = [];

  get busy(): boolean {
    return this.sent.length > 0;
  }

  order(c: Crisis, cmd: LocalCommand): void {
    if (cmd.type === 'LAUNCH' && cmd.weapon === 'recon_drone' && cmd.target) this.sent.push({ at: { ...cmd.target }, until: c.view.tick + 2_400 });
  }

  step(c: Crisis): Report[] {
    const out: Report[] = [];
    this.sent = this.sent.filter((s) => c.view.tick < s.until);
    for (const f of c.view.flights) {
      if (!f.own || f.kind !== 'recon_drone' || f.phase !== 'loiter' || this.told.has(f.id)) continue;
      const since = this.arrived.get(f.id) ?? c.view.tick;
      this.arrived.set(f.id, since);
      if (c.view.tick - since < LOOK_TICKS) continue;
      const i = this.sent.findIndex((s) => distance(s.at, f.target) <= 1);
      if (i < 0) continue;
      this.sent.splice(i, 1);
      this.told.add(f.id);
      out.push(seenAt(c, f.target));
    }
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
  for (const e of near) if (e !== lead) kinds.set(nameOf(c, e), (kinds.get(nameOf(c, e)) ?? 0) + 1);
  const rest = [...kinds].slice(0, 3).map(([name, n]) => `${n} ${pluralUnit(name, n)}`);
  return { text: `${capital(foeWords(c, lead))}: ${rest.length ? rest.join(', ') : 'nothing else beside it'}`, tone: 'ok', at: middleOf(lead), target: true };
}
