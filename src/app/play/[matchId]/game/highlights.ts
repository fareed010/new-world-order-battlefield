/**
 * What the results card remembers of a match: the costliest kill, the longest shot that killed, and the kills
 * made from the driver's seat. It only reads the simulation, once after every tick, so a page that was reloaded
 * finds the same highlights when it replays the match.
 */

import { SUBTILES_PER_TILE, entityCenter, type Entity, type Simulation } from '@/engine';
import type { EntityId, PlayerId } from '@/shared/types';
import { emptyTally, type BattleTally } from '@/lib/career';
import type { MatchStatsRow } from './results';

export interface Kill {
  /** What fired and what it destroyed, by name. */
  unit: string;
  victim: string;
  cost: number;
  tiles: number;
  driven: boolean;
}

export interface Highlights {
  best: Kill | null;
  longest: Kill | null;
  /** The best kill by the units of each duty (World Crisis: the chair that commands them). */
  byDuty: Map<number, Kill>;
  /** Kills of units while this seat drove them. */
  driven: number;
  /** This seat drove a unit at some time. */
  drove: boolean;
  /** What the battle adds to the driving record. */
  tally: BattleTally;
}

interface Seen {
  tick: number;
  kills: number;
  target: EntityId | null;
  own: boolean;
  hostile: boolean;
  x: number;
  y: number;
  entity: Entity;
}

/** A driven unit that moves further than this in a tick was carried (Airlift), not driven. */
const CARRIED = 1;

/** A kill whose target is not known goes to what fell nearest to the shooter, within this many tiles. */
const NEAR = 16;

function locate(s: Seen): void {
  const at = entityCenter(s.entity);
  s.x = at.x / SUBTILES_PER_TILE;
  s.y = at.y / SUBTILES_PER_TILE;
}

export class HighlightLog {
  private readonly seen = new Map<EntityId, Seen>();
  private readonly fallen: Seen[] = [];
  private readonly scorers: { by: Seen; count: number; target: EntityId | null }[] = [];
  readonly result: Highlights = { best: null, longest: null, byDuty: new Map(), driven: 0, drove: false, tally: emptyTally() };
  private road: { id: EntityId; x: number; y: number; tiles: number } | null = null;

  constructor(
    private readonly sim: Simulation,
    private readonly nationId: PlayerId,
    private readonly seatId: PlayerId,
  ) {}

  afterStep(): void {
    const { sim, seen, fallen, scorers } = this;
    const { tick } = sim.state;
    fallen.length = scorers.length = 0;
    for (const e of sim.state.entities) {
      if (e.hp <= 0) continue;
      let s = seen.get(e.id);
      if (!s) {
        s = { tick, kills: e.kills, target: null, own: false, hostile: false, x: 0, y: 0, entity: e };
        seen.set(e.id, s);
      }
      s.tick = tick;
      s.own = e.ownerId === this.nationId;
      s.hostile = !s.own && sim.isHostile(this.nationId, e.ownerId);
      locate(s);
      if (s.own && e.kind === 'unit' && e.kills > s.kills) scorers.push({ by: s, count: e.kills - s.kills, target: s.target });
      s.kills = e.kills;
      s.target = e.targetId;
    }
    for (const [id, s] of seen) {
      if (s.tick === tick) continue;
      if (s.hostile) {
        locate(s);
        fallen.push(s);
      }
      seen.delete(id);
    }
    const driven = sim.drivenUnitOf(this.seatId);
    const drivenId = driven?.id;
    if (driven) {
      this.result.drove = true;
      this.drive(driven);
    }
    for (const { by, count, target } of scorers) this.score(by, count, target, by.entity.id === drivenId);
  }

  private drive(unit: Entity): void {
    const at = entityCenter(unit);
    const [x, y] = [at.x / SUBTILES_PER_TILE, at.y / SUBTILES_PER_TILE];
    const road = (this.road ??= { id: unit.id, x, y, tiles: 0 });
    const step = road.id === unit.id ? Math.hypot(x - road.x, y - road.y) : 0;
    if (step < CARRIED) road.tiles += step;
    [road.id, road.x, road.y] = [unit.id, x, y];
    this.result.tally.tiles = Math.floor(road.tiles);
  }

  private score(by: Seen, count: number, target: EntityId | null, driven: boolean): void {
    const { result } = this;
    const { tally } = result;
    const shooter = this.sim.getUnitDef(by.entity);
    if (shooter) {
      const u = (tally.units[by.entity.typeId] ??= { name: shooter.name, category: shooter.category, kills: 0, driven: 0 });
      u.kills += count;
      if (driven) u.driven += count;
    }
    if (driven) result.driven += count;
    let victim: Seen | null = null;
    let least = NEAR;
    for (const f of this.fallen) {
      const d = f.entity.id === target ? -1 : Math.hypot(f.x - by.x, f.y - by.y);
      if (d < least) [victim, least] = [f, d];
    }
    if (!victim) return;
    const def = (e: Entity) => (e.kind === 'structure' ? this.sim.getStructureDef(e) : this.sim.getUnitDef(e));
    const what = def(victim.entity);
    const kill: Kill = {
      unit: def(by.entity)?.name ?? by.entity.typeId,
      victim: what?.name ?? victim.entity.typeId,
      cost: what?.cost ?? 0,
      tiles: Math.round(Math.hypot(victim.x - by.x, victim.y - by.y)),
      driven,
    };
    if (driven) {
      tally.longShot = Math.max(tally.longShot, kill.tiles);
      if (victim.entity.kind === 'unit' && what?.weapon && shooter?.cost) tally.upset = Math.max(tally.upset, Math.floor(kill.cost / shooter.cost));
    }
    if (!result.best || kill.cost > result.best.cost) result.best = kill;
    const duty = shooter?.duty ?? 0;
    if (kill.cost > (result.byDuty.get(duty)?.cost ?? -1)) result.byDuty.set(duty, kill);
    if (!result.longest || kill.tiles > result.longest.tiles) result.longest = kill;
  }
}

export interface HighlightCard {
  label: string;
  value: string;
  detail: string;
}

const doer = (k: Kill): string => (k.driven ? `by you, driving the ${k.unit}` : `by your ${k.unit}`);

/** The best kill of the units these chairs command. */
export const killOf = (h: Highlights, chairs: number): Kill | null => [...h.byDuty].filter(([duty]) => (duty & chairs) !== 0).map(([, k]) => k).sort((a, b) => b.cost - a.cost)[0] ?? null;

/** `crisis`: in a World Crisis the best strike stands where the longest shot of a unit does elsewhere, and only the units of the own chairs are "yours". */
export function highlightCards(h: Highlights, crisis?: { strike: { what: string; target: string; km: number; fate: string } | null; chairs: number }): HighlightCard[] {
  const out: HighlightCard[] = [];
  const strike = crisis?.strike;
  const best = crisis ? killOf(h, crisis.chairs) : h.best;
  if (strike) out.push({ label: 'Best strike', value: strike.target, detail: `${strike.what}${strike.km ? ` from ${strike.km.toLocaleString('en-US')} km away` : ''}: ${strike.fate}` });
  if (best) out.push({ label: 'Best kill', value: best.victim, detail: doer(best) });
  if (!crisis && h.longest && h.longest.tiles > 1) out.push({ label: 'Longest shot', value: `${h.longest.tiles} tiles`, detail: `${h.longest.victim}, ${doer(h.longest)}` });
  if (h.driven) {
    out.push({
      label: 'Your driven kills',
      value: String(h.driven),
      detail: 'from the driver’s seat',
    });
  }
  return out;
}

const DRIVEN_GOALS = [1, 5, 10, 20, 40] as const;

/** The next thing to try, where no harder opponent is on offer. */
export function personalChallenge(h: Highlights): string {
  const goal = DRIVEN_GOALS.find((g) => g > h.driven);
  if (goal === undefined) return `Next challenge: beat ${h.driven} driven kills in one battle.`;
  return goal === 1 ? 'Next challenge: get a kill from the driver’s seat.' : `Next challenge: ${goal} driven kills in one battle.`;
}

/** So much money at the end would have been an army. */
const MONEY_ASLEEP = 2500;

/** The one thing most likely to have changed the result, from how the two sides compare. */
export function defeatTip(mine: MatchStatsRow | undefined, others: readonly MatchStatsRow[], h: Highlights, bank = 0): string {
  const foes = others.filter((r) => !r.isLocal && r.allianceId !== mine?.allianceId);
  const most = (key: 'harvested' | 'unitsBuilt') => Math.max(0, ...foes.map((r) => r[key]));
  if (mine) {
    if (mine.structuresBuilt === 0) return 'Tip: build from the first minute. Field orders names the next building and shows where it fits.';
    if (bank >= MONEY_ASLEEP) return `Tip: $${Math.floor(bank).toLocaleString('en-US')} sat unspent. Keep every factory training: money in the bank does not fight.`;
    if (mine.structuresKilled === 0 && mine.unitsKilled * 2 < mine.unitsBuilt) return 'Tip: their base was never hit. Right after you beat off a wave their army is small: press Attack then.';
    if (mine.harvested * 3 < most('harvested') * 2) return 'Tip: the enemy earned far more. A second refinery early pays for the whole army.';
    if (mine.unitsBuilt * 3 < most('unitsBuilt') * 2) return 'Tip: you were outnumbered. Keep the factories busy: money in the bank does not fight.';
    if (mine.unitsLost > mine.unitsKilled * 2) return 'Tip: units went in a few at a time. Gather them first and attack together.';
  }
  if (!h.drove) return 'Tip: drive your best tank yourself. It aims where you look, and holds a line longer.';
  return 'Tip: scout the enemy base early, and build what beats what you find there.';
}
