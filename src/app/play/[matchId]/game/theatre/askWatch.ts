/**
 * What became of what this person asked another chair: a bot says nothing itself, so its own flights, teams and ships are looked at.
 * One line for each request: what is on its way and when it is there, or that nothing came of it. Pure but for its memory.
 */
import { CHAIR_DEFENCE, CHAIR_FINANCE, CHAIR_PRESIDENT, FLIGHTS, OPS, REQUEST_TICKS, type AskId, type FlightKind } from '@/config/theatre';
import { SUBTILES_PER_TILE } from '@/config/units';
import { CHAIR_SHORT } from '@/lib/crisis';
import type { TilePos } from '@/shared/types';
import { cannot } from './advice';
import type { Report } from './strikes';
import { chairOf, countOf, distance, groundAt, placeWords, secondsOf, tileOf, type Crisis } from './view';

interface Asked {
  chair: number;
  ask: AskId;
  target: TilePos;
  since: number;
  /** Flights with a greater number may answer it. */
  after: number;
  /** Units of that chair that were on their way there already. */
  there: ReadonlySet<number>;
}

const NEAR = 9;
/** A bot has so long to find a way before it is said why there is none. */
const TRIES_TICKS = 600;
const WITH: Readonly<Partial<Record<AskId, (kind: FlightKind) => boolean>>> = {
  strike: (k) => FLIGHTS[k].damage > 0,
  raid: (k) => FLIGHTS[k].damage > 0,
  cover: (k) => k === 'fighter',
  scout: (k) => k === 'recon_drone',
};
const NOTHING: Readonly<Record<AskId, string>> = {
  strike: 'had no strike to spare for',
  raid: 'found no way to',
  cover: 'had nothing to cover',
  scout: 'could not look at',
  land: 'could not land at',
  hold: 'sent nobody to',
  money: 'had no money for you',
  court: 'could not win over',
};
const TEAMS: Readonly<Partial<Record<string, string>>> = { sabotage: 'a raid', satellite: 'a satellite', trace: 'a search', influence: 'their people', spot: 'a watch team', alert: 'the batteries stand ready' };

export class AskWatch {
  private asks: Asked[] = [];

  get busy(): boolean {
    return this.asks.length > 0;
  }

  sent(c: Crisis, { chair, ask, target }: Pick<Asked, 'chair' | 'ask' | 'target'>): void {
    this.asks = this.asks.filter((a) => a.chair !== chair);
    this.asks.push({ chair, ask, target: { ...target }, since: c.view.tick, after: c.view.flights.reduce((n, f) => Math.max(n, f.id), -1), there: new Set(this.goers(c, chair, target).map((e) => e.id)) });
  }

  step(c: Crisis): Report[] {
    const out: Report[] = [];
    this.asks = this.asks.filter((a) => {
      const who = nameFor(c, a.chair);
      const text = this.answer(c, a);
      if (text) out.push({ text: `${who}: ${text}`, tone: 'ok', at: a.ask === 'money' ? null : a.target });
      const age = c.view.tick - a.since;
      if (text || age < TRIES_TICKS) return !text;
      // Whoever asked can help with the reason, or stop waiting.
      const why = cannot(c, a);
      if (why) out.push({ text: `${who} ${why}`, tone: 'warn', at: null });
      else if (age < REQUEST_TICKS) return true;
      else out.push({ text: `${who} ${NOTHING[a.ask]}${a.ask === 'money' ? '' : ` ${where(c, a.target)}`}`, tone: 'warn', at: null });
      return false;
    });
    return out;
  }

  private goers(c: Crisis, chair: number, target: TilePos) {
    return c.own.filter((e) => e.kind === 'unit' && c.sim.getUnitDef(e)?.duty === chair && e.moveTarget && distance(e.moveTarget, target) <= NEAR);
  }

  private answer(c: Crisis, a: Asked): string | null {
    const { view } = c;
    const flight = view.flights.find((f) => f.own && f.id > a.after && WITH[a.ask]?.(f.kind) && distance(f.target, a.target) <= NEAR && f.phase === 'out');
    if (flight) return `${countOf(flight.count, flight.kind)} to ${where(c, a.target)}, ${secondsOf(flight.legEnd - view.tick)} s`;
    const state = groundAt(c, a.target);
    const team = view.ops.find((o) => OPS[o.op].chair === a.chair && o.startTick >= a.since && (o.stateId === null ? distance(o.target, a.target) <= NEAR : state.kind === 'state' && o.stateId === state.state.id));
    if (team && TEAMS[team.op]) return `${TEAMS[team.op]} for ${where(c, a.target)}, ${secondsOf(team.endTick - view.tick)} s`;
    if (a.chair === CHAIR_DEFENCE && view.alert && distance(view.alert, a.target) <= NEAR) return `the batteries at ${where(c, a.target)} stand ready`;
    if (a.ask === 'court' && state.kind === 'state') {
      const s = view.states[state.index];
      if (a.chair === CHAIR_PRESIDENT && s.envoyAt > a.since) return `an envoy is on his way to ${where(c, a.target)}`;
      if (a.chair === CHAIR_FINANCE && s.aidAt > a.since) return `aid for ${where(c, a.target)} is on its way`;
    }
    const units = this.goers(c, a.chair, a.target).filter((e) => !a.there.has(e.id));
    if (!units.length) return null;
    const first = units.reduce((n, e) => Math.min(n, (distance(tileOf(e), a.target) * SUBTILES_PER_TILE) / Math.max(1, c.sim.getUnitDef(e)?.speed ?? 1)), Infinity);
    return `${units.length} ${units.every((e) => e.naval) ? (units.length === 1 ? 'ship is' : 'ships are') : units.length === 1 ? 'unit is' : 'units are'} on the way to ${where(c, a.target)}, about ${secondsOf(first)} s`;
  }
}

const nameFor = (c: Crisis, chair: number): string => {
  const q = chairOf(c.view, chair);
  return q && !q.bot ? q.name : CHAIR_SHORT[chair];
};
const where = (c: Crisis, at: TilePos): string => {
  const w = placeWords(c, at);
  return w.name ?? (w.where === 'at sea' ? 'the open sea' : w.where === 'on our own ground' ? 'our own ground' : 'their ground');
};
