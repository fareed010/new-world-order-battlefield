/**
 * What became of the strikes this person ordered, and of the bases next door: short reports that stand where the countdown was. It
 * reads only what the own side may know: its flights, its news and its picture of the enemy. Pure but for its memory.
 */
import { CHAIR_FINANCE, FLIGHTS, GRANT_SLACK, grantNeeds, type FlightKind } from '@/config/theatre';
import type { TheatreNews } from '@/engine/theatre/news';
import type { Entity, LocalCommand } from '@/engine';
import { willOf } from '@/engine/theatre/aims';
import { isEarthMapId } from '@/config/maps/catalog';
import { metresPerTile } from '@/config/maps/georef';
import type { MapId } from '@/config/maps/catalog';
import { SUBTILES_PER_TILE } from '@/config/units';
import type { TilePos } from '@/shared/types';
import { withThe, countOf, distance, foeWords, isDown, middleOf, placeWords, secondsOf, type Crisis, type Foe } from './view';

export interface Report {
  text: string;
  tone: 'ok' | 'warn' | 'err';
  at: TilePos | null;
  /** The target it is about: a newer line on the same takes its place. */
  about?: string;
  /** It tells what was lost: a press goes there, and the row says so. */
  loss?: boolean;
  /** `at` is something that can be struck: a press aims at it. */
  target?: boolean;
}

/** Things that hit something when they arrive. */
export const ATTACKS: readonly FlightKind[] = ['drone', 'cruise', 'ballistic', 'hypersonic', 'strike_jet', 'raid_helo'];

interface Order {
  kind: FlightKind;
  targetId: number | null;
  at: TilePos;
  /** Flights with a greater number may be its own. */
  after: number;
  until: number;
}
interface Salvo {
  kind: FlightKind;
  targetId: number | null;
  at: TilePos;
  name: string;
  /** Those still on their way: where each is going. */
  flights: Map<number, TilePos>;
  launched: number;
  struck: number;
  /** From the launcher to the target. */
  km: number;
  worth: number;
  /** Health of the target in percent before the first one hit, and whether it was out of action; null = not known. */
  before: { pct: number; down: boolean } | null;
}

/** An order may take this long to come back from the relay. */
const ORDER_TICKS = 200;
const NEAR = 3;

const foeOf = (c: Crisis, id: number | null, at: TilePos): Foe | undefined => (id === null ? c.foes.find((e) => distance(middleOf(e), at) <= NEAR) : c.foes.find((e) => e.id === id));
const stateOf = (e: Foe | undefined): Salvo['before'] => (e ? { pct: Math.ceil((e.hp * 100) / Math.max(1, e.maxHp)), down: isDown(e) } : null);
const kmBetween = (mapId: MapId, a: TilePos, b: TilePos): number => (isEarthMapId(mapId) ? Math.round((distance(a, b) * metresPerTile(mapId, (a.y + b.y) / 2)) / 1_000) : 0);
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

/** One salvo in one line. */
function resultOf(c: Crisis, s: Salvo): Report {
  const lost = s.launched - s.struck;
  const crewed = FLIGHTS[s.kind].crewed;
  const { at } = s;
  if (s.struck === 0) return { text: crewed ? `Shot down: ${countOf(c, lost, s.kind)} lost on the way to ${s.name}` : `Shot down: ${countOf(c, lost, s.kind)} for ${s.name}`, tone: 'err', at };
  const also = lost > 0 ? `, ${lost} of ${s.launched} ${crewed ? 'jets lost' : 'shot down'}` : '';
  const after = stateOf(foeOf(c, s.targetId, at));
  if (!after) return s.before ? { text: `${capital(s.name)} destroyed${also}`, tone: 'ok', at } : { text: `${capital(countOf(c, s.struck, s.kind))} came down at ${s.name}${also}`, tone: 'warn', at };
  if (s.before && after.pct >= s.before.pct && !after.down) return { text: `Missed: ${s.name} took no harm${also}`, tone: 'err', at };
  return { text: `${capital(s.name)} ${after.down && !s.before?.down ? 'is out of action' : 'hit'}, ${after.pct}% left${also}`, tone: 'ok', at };
}

/** What stands in the results as the best strike: what was sent, at what, from how far. */
export interface BestStrike {
  what: string;
  target: string;
  km: number;
  fate: string;
  score: number;
}

export class StrikeWatch {
  best: BestStrike | null = null;
  /** The more it took of what is worth more, the better. */
  private weigh(c: Crisis, s: Salvo): void {
    if (s.struck === 0 || !s.before) return;
    const after = stateOf(foeOf(c, s.targetId, s.at));
    const took = s.before.pct - (after?.pct ?? 0);
    const score = took * s.worth * (after ? 1 : 2);
    if (took <= 0 || score <= (this.best?.score ?? 0)) return;
    this.best = { what: countOf(c, s.launched, s.kind), target: capital(s.name), km: s.km, fate: after ? (after.down && !s.before.down ? 'put out of action' : `${took}% of it destroyed`) : 'destroyed', score };
  }

  private orders: Order[] = [];
  private salvos: Salvo[] = [];

  /** Whether there is anything to look after. */
  get busy(): boolean {
    return this.orders.length > 0 || this.salvos.length > 0;
  }

  /** An order whose flights have not appeared yet. */
  get ordered(): boolean {
    return this.orders.length > 0;
  }

  /** His strikes in the order he would look at them: hypersonic missiles before all, then the last he sent. */
  get favourites(): readonly { flights: ReadonlyMap<number, TilePos> }[] {
    const latest = [...this.salvos].reverse();
    return [...latest.filter((s) => s.kind === 'hypersonic'), ...latest.filter((s) => s.kind !== 'hypersonic')];
  }

  /** An order this person gave. */
  order(c: Crisis, cmd: LocalCommand): void {
    const kind = cmd.type === 'LAUNCH' ? (cmd.weapon as FlightKind) : cmd.type === 'USE_POWER' && cmd.powerId === 'hypersonic' ? 'hypersonic' : null;
    if (!kind || !ATTACKS.includes(kind) || (cmd.type !== 'LAUNCH' && cmd.type !== 'USE_POWER') || !cmd.target) return;
    const after = c.view.flights.reduce((n, f) => Math.max(n, f.id), -1);
    this.orders.push({ kind, targetId: cmd.type === 'LAUNCH' ? (cmd.targetId ?? null) : null, at: cmd.target, after, until: c.view.tick + ORDER_TICKS });
  }

  /** After a tick: what ended in it. */
  step(c: Crisis, news: readonly TheatreNews[]): Report[] {
    this.begin(c);
    const impacts = news.filter((n) => n.kind === 'impact' && n.side === c.side);
    const flying = new Map(c.view.flights.filter((f) => f.side === c.side).map((f) => [f.id, f]));
    const out: Report[] = [];
    const onward: Salvo[] = [];
    for (const s of this.salvos) {
      for (const [id, to] of s.flights) {
        const f = flying.get(id);
        if (f && f.phase === 'out' && s.targetId !== null && f.targetId !== null && f.targetId !== s.targetId) {
          // Its target is gone, and it goes on to the next one: from here on it is another strike.
          s.flights.delete(id);
          s.launched -= f.count;
          const joined = onward.find((o) => o.targetId === f.targetId && o.kind === s.kind);
          if (joined) {
            joined.flights.set(id, f.target);
            joined.launched += f.count;
          } else onward.push(this.salvo(c, s.kind, f.targetId, f.target, [f]));
          continue;
        }
        if (f && (f.phase === 'ready' || f.phase === 'out')) {
          s.flights.set(id, f.target);
          continue;
        }
        s.flights.delete(id);
        const i = impacts.findIndex((n) => n.id === s.kind && distance({ x: n.x ?? -99, y: n.y ?? -99 }, to) <= NEAR);
        if (i < 0) continue;
        s.struck += impacts[i].n ?? 1;
        s.at = to;
        impacts.splice(i, 1);
      }
      if (s.flights.size === 0) this.weigh(c, s);
      if (s.flights.size === 0) {
        if (s.launched > 0) out.push({ ...resultOf(c, s), about: s.name });
      } else if (s.struck === 0) s.before = stateOf(foeOf(c, s.targetId, s.at)) ?? s.before;
    }
    this.salvos = [...this.salvos.filter((s) => s.flights.size > 0), ...onward];
    for (const s of onward) out.push({ text: `Their target is gone: ${countOf(c, s.launched, s.kind)} ${s.launched === 1 ? 'goes' : 'go'} on to ${s.name}`, tone: 'warn', at: s.at, about: s.name });
    return out;
  }

  private salvo(c: Crisis, kind: FlightKind, targetId: number | null, at: TilePos, own: readonly Pick<Crisis['view']['flights'][number], 'id' | 'target' | 'count' | 'x0' | 'y0'>[]): Salvo {
    const foe = foeOf(c, targetId, at);
    return {
      kind,
      targetId: foe?.id ?? null,
      at: { ...at },
      name: foe ? foeWords(c, foe) : (placeWords(c, at).name ?? 'the target'),
      flights: new Map(own.map((f) => [f.id, f.target])),
      launched: own.reduce((n, f) => n + f.count, 0),
      struck: 0,
      km: kmBetween(c.view.def.mapId, { x: own[0].x0 / SUBTILES_PER_TILE, y: own[0].y0 / SUBTILES_PER_TILE }, at),
      worth: foe ? willOf(foe.typeId, (foe.kind === 'unit' ? c.sim.getUnitDef(foe as Entity) : c.sim.getStructureDef(foe as Entity))?.cost ?? 0, foe.kind === 'structure') : 1,
      before: stateOf(foe),
    };
  }

  /** Orders whose flights have appeared become salvos. */
  private begin(c: Crisis): void {
    this.orders = this.orders.filter((o) => {
      const own = c.view.flights.filter((f) => f.side === c.side && f.id > o.after && f.kind === o.kind && (f.phase === 'ready' || f.phase === 'out') && (o.targetId === null ? distance(f.target, o.at) <= NEAR : f.targetId === o.targetId) && !this.salvos.some((s) => s.flights.has(f.id)));
      if (!own.length) return c.view.tick < o.until;
      this.salvos.push(this.salvo(c, o.kind, o.targetId, o.at, own));
      return false;
    });
  }
}

/** Bases next door that open and close: every chair of the side hears it, with the reason. */
export class HostWatch {
  private grants: readonly number[] | null = null;

  /** It has to know how things stood before the first news. */
  get waiting(): boolean {
    return this.grants === null;
  }

  step(c: Crisis, news: readonly TheatreNews[]): Report[] {
    const before = this.grants ?? [];
    this.grants = c.view.states.map((s) => s.grant[c.side]);
    const out: Report[] = [];
    for (const n of news) {
      const i = c.view.states.findIndex((s) => s.id === n.id);
      if (i < 0 || n.side !== c.side || n.chair === CHAIR_FINANCE) continue;
      const s = c.view.states[i];
      const own = s.standing[c.side];
      // Below this goodwill it takes its bases back.
      const keeps = grantNeeds(c.view.def.states[i], 2) - GRANT_SLACK;
      const name = capital(withThe(s.name));
      const base = c.view.def.sites.find((q) => q.stateId === s.id);
      const at = base ? { x: base.x, y: base.y } : null;
      if (n.kind === 'grant_ending' && s.grant[c.side] >= 2) out.push({ text: `${name} closes its bases to us in ${secondsOf(s.endsAt[c.side] - c.view.tick)} s: goodwill fell to ${own}, ${keeps} keeps them open`, tone: 'err', at });
      else if (n.kind === 'grant_lost' && (before[i] ?? 0) >= 2 && s.grant[c.side] < 2) out.push({ text: `${name} closed its bases to us: ${own >= keeps ? 'they were destroyed' : `goodwill is only ${own}`}`, tone: 'err', at });
      else if (n.kind === 'grant_given' && s.grant[c.side] >= 2 && (before[i] ?? 0) < 2) out.push({ text: `${name} opened its bases to us`, tone: 'ok', at });
    }
    return out;
  }
}
