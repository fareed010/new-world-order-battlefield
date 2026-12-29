/**
 * The driving record: medals, driver rank and mastery per unit type, in `rts.career.v1` on this device
 * only. Every figure is counted from the simulation of a battle that was played (game/highlights.ts).
 * Nothing here changes a battle, expires, or can be bought.
 */
import type { HistoryEntry } from './history';
import { isObject, localStore } from './localStore';

export const CAREER_KEY = 'rts.career.v1';

const CATEGORIES = ['infantry', 'vehicle', 'aircraft', 'naval'] as const;
type Category = (typeof CATEGORIES)[number];

export interface UnitRecord {
  name: string;
  category: Category;
  /** Kills by the whole army with this type, the driven ones included. */
  kills: number;
  driven: number;
}

/** What one battle adds to the record. */
export interface BattleTally {
  units: Record<string, UnitRecord>;
  /** Tiles driven, whole ones. */
  tiles: number;
  /** The longest driven kill, in tiles. */
  longShot: number;
  /** The best driven kill of an armed unit, as a whole multiple of the price of what was driven. */
  upset: number;
}

export const emptyTally = (): BattleTally => ({ units: {}, tiles: 0, longShot: 0, upset: 0 });

export interface Career {
  units: Record<string, UnitRecord>;
  tiles: number;
  mapsWon: string[];
  medals: Partial<Record<MedalId, { at: number; match: string }>>;
  /** The latest battles, newest first: one that is counted again adds only what is new. */
  battles: { id: string; tally: BattleTally }[];
}

const BATTLES_KEPT = 10;

const sum = (units: Record<string, UnitRecord>, of: (u: UnitRecord) => number) => Object.values(units).reduce((n, u) => n + of(u), 0);
export const drivenKills = (of: { units: Record<string, UnitRecord> }): number => sum(of.units, (u) => u.driven);

/** This nation's row of the scoreboard. */
interface Base {
  structuresBuilt: number;
  structuresLost: number;
}
interface Battle {
  entry: HistoryEntry;
  tally: BattleTally;
  base: Base;
}
interface Medal {
  id: string;
  name: string;
  how: string;
  goal: number;
  /** Counted over every battle: the profile shows how far it is. */
  career?: (c: Career) => number;
  /** Has to happen in one battle. */
  battle?: (b: Battle) => number;
}

/** A win before anything stood to be lost is not an unbroken base. */
const UNBROKEN_BUILDINGS = 5;

const won = (b: Battle) => b.entry.result === 'win';

export const MASTERY = [
  { name: 'Familiar', kills: 3 },
  { name: 'Skilled', kills: 10 },
  { name: 'Master', kills: 25 },
] as const;

export const MEDALS = [
  { id: 'first_trigger', name: 'First Trigger', how: 'Get a kill from the driver’s seat', goal: 1, career: drivenKills },
  { id: 'hot_seat', name: 'Hot Seat', how: '10 driven kills in one battle', goal: 10, battle: (b) => drivenKills(b.tally) },
  { id: 'long_shot', name: 'Long Shot', how: 'A driven kill from 8 tiles or more', goal: 8, battle: (b) => b.tally.longShot },
  { id: 'against_odds', name: 'Against the Odds', how: 'Destroy an armed unit worth twice the one you drive', goal: 2, battle: (b) => b.tally.upset },
  { id: 'combined_arms', name: 'Combined Arms', how: 'Driven kills as infantry, in a vehicle, an aircraft and a ship', goal: 4, career: (c) => new Set(Object.values(c.units).filter((u) => u.driven > 0).map((u) => u.category)).size },
  { id: 'long_road', name: 'Long Road', how: 'Drive 1,000 tiles', goal: 1000, career: (c) => c.tiles },
  { id: 'unit_master', name: 'Unit Master', how: `${MASTERY[2].kills} driven kills with one type of unit`, goal: MASTERY[2].kills, career: (c) => Math.max(0, ...Object.values(c.units).map((u) => u.driven)) },
  { id: 'victory', name: 'First Win', how: 'Win a battle', goal: 1, battle: (b) => Number(won(b)) },
  { id: 'unbroken', name: 'Unbroken', how: `Raise ${UNBROKEN_BUILDINGS} buildings and win without losing one`, goal: 1, battle: (b) => Number(won(b) && b.base.structuresLost === 0 && b.base.structuresBuilt >= UNBROKEN_BUILDINGS) },
  { id: 'side_by_side', name: 'Side by Side', how: 'Win with an allied nation', goal: 1, battle: (b) => Number(won(b) && !!b.entry.allies?.length) },
  { id: 'ruthless', name: 'Iron Nerve', how: 'Beat a Ruthless AI', goal: 1, battle: (b) => Number(won(b) && b.entry.opponents.some((o) => o.ai && o.difficulty === 'hard')) },
  { id: 'five_fronts', name: 'Five Fronts', how: 'Win on five different maps', goal: 5, career: (c) => c.mapsWon.length },
] as const satisfies readonly Medal[];

export type MedalId = (typeof MEDALS)[number]['id'];
const MEDAL_LIST: readonly (Medal & { id: MedalId })[] = MEDALS;

/** How far a medal counted over every battle is; null for one that has to happen in a single battle. */
export function medalProgress(id: MedalId, c: Career): { have: number; goal: number } | null {
  const m = MEDAL_LIST.find((x) => x.id === id);
  return m?.career && m.goal > 1 ? { have: Math.min(m.goal, m.career(c)), goal: m.goal } : null;
}

export const DRIVER_RANKS = [
  { name: 'Cadet', kills: 0 },
  { name: 'Driver', kills: 1 },
  { name: 'Senior Driver', kills: 10 },
  { name: 'Crew Chief', kills: 25 },
  { name: 'Road Captain', kills: 60 },
  { name: 'Ace', kills: 150 },
] as const;

export interface Standing {
  /** Null below the first step. */
  name: string | null;
  next: { name: string; kills: number } | null;
}

function standing(steps: readonly { name: string; kills: number }[], kills: number): Standing {
  const at = steps.filter((s) => s.kills <= kills).length;
  return { name: at ? steps[at - 1].name : null, next: steps[at] ?? null };
}
export const driverRank = (kills: number): Standing => standing(DRIVER_RANKS, kills);
export const mastery = (kills: number): Standing => standing(MASTERY, kills);

/** `career` with a battle counted. The same battle may come again, longer or with its real result. */
export function withBattle(career: Career, battle: Battle, at: number): Career {
  const { entry, tally } = battle;
  const before = career.battles.find((b) => b.id === entry.id)?.tally ?? emptyTally();
  const units = { ...career.units };
  const counted: BattleTally = {
    units: { ...before.units },
    tiles: Math.max(before.tiles, tally.tiles),
    longShot: Math.max(before.longShot, tally.longShot),
    upset: Math.max(before.upset, tally.upset),
  };
  for (const [id, u] of Object.entries(tally.units)) {
    const old = before.units[id] ?? { kills: 0, driven: 0 };
    const now = { ...u, kills: Math.max(old.kills, u.kills), driven: Math.max(old.driven, u.driven) };
    counted.units[id] = now;
    const total = units[id] ?? { kills: 0, driven: 0 };
    units[id] = { ...u, kills: total.kills + now.kills - old.kills, driven: total.driven + now.driven - old.driven };
  }
  const next: Career = {
    units,
    tiles: career.tiles + counted.tiles - before.tiles,
    mapsWon: won(battle) && !career.mapsWon.includes(entry.mapId) ? [...career.mapsWon, entry.mapId] : career.mapsWon,
    medals: { ...career.medals },
    battles: [{ id: entry.id, tally: counted }, ...career.battles.filter((b) => b.id !== entry.id)].slice(0, BATTLES_KEPT),
  };
  for (const m of MEDAL_LIST) {
    if (next.medals[m.id]) continue;
    const have = m.career ? m.career(next) : (m.battle?.({ ...battle, tally: counted }) ?? 0);
    if (have >= m.goal) next.medals[m.id] = { at, match: entry.id };
  }
  return next;
}

export interface BattleAwards {
  medals: MedalId[];
  driven: number;
  total: number;
  rank: Standing;
  promoted: boolean;
  /** What this seat got kills with, most first. */
  units: { id: string; name: string; driven: number; total: number; level: Standing; raised: boolean }[];
}

/** What a counted battle earned; null when it earned nothing and nobody drove to a kill. */
export function battleAwards(c: Career, match: string): BattleAwards | null {
  const tally = c.battles.find((b) => b.id === match)?.tally;
  if (!tally) return null;
  const medals = MEDALS.map((m) => m.id).filter((id) => c.medals[id]?.match === match);
  const driven = drivenKills(tally);
  if (!medals.length && !driven) return null;
  const total = drivenKills(c);
  const rank = driverRank(total);
  const units = Object.entries(tally.units)
    .filter(([, u]) => u.driven > 0)
    .sort(([, a], [, b]) => b.driven - a.driven)
    .map(([id, u]) => {
      const all = c.units[id]?.driven ?? u.driven;
      const level = mastery(all);
      return { id, name: u.name, driven: u.driven, total: all, level, raised: level.name !== mastery(all - u.driven).name };
    });
  return { medals, driven, total, rank, promoted: rank.name !== driverRank(total - driven).name, units };
}

const count = (v: unknown): number => (Number.isSafeInteger(v) && (v as number) > 0 ? (v as number) : 0);

function validUnits(raw: unknown): Record<string, UnitRecord> {
  if (!isObject(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw)
      .filter(([id]) => id.length <= 64)
      .slice(0, 60)
      .flatMap(([id, u]): [string, UnitRecord][] => {
        const category = isObject(u) ? CATEGORIES.find((c) => c === u.category) : undefined;
        if (!isObject(u) || !category || typeof u.name !== 'string') return [];
        return [[id, { name: u.name.slice(0, 40), category, kills: count(u.kills), driven: count(u.driven) }]];
      }),
  );
}

export function validCareer(raw: unknown): Career | null {
  if (!isObject(raw)) return null;
  const medals: Career['medals'] = {};
  for (const { id } of MEDALS) {
    const m = isObject(raw.medals) ? raw.medals[id] : null;
    if (isObject(m) && typeof m.match === 'string') medals[id] = { at: count(m.at), match: m.match.slice(0, 64) };
  }
  return {
    units: validUnits(raw.units),
    tiles: count(raw.tiles),
    mapsWon: Array.isArray(raw.mapsWon) ? [...new Set(raw.mapsWon.filter((m): m is string => typeof m === 'string' && m.length <= 64))].slice(0, 100) : [],
    medals,
    battles: (Array.isArray(raw.battles) ? raw.battles : [])
      .filter(isObject)
      .filter((b) => typeof b.id === 'string' && b.id.length <= 64 && isObject(b.tally))
      .map((b) => {
        const t = b.tally as Record<string, unknown>;
        return { id: b.id as string, tally: { units: validUnits(t.units), tiles: count(t.tiles), longShot: count(t.longShot), upset: count(t.upset) } };
      })
      .slice(0, BATTLES_KEPT),
  };
}

export const emptyCareer = (): Career => ({ units: {}, tiles: 0, mapsWon: [], medals: {}, battles: [] });

export const career = localStore<Career>(CAREER_KEY, emptyCareer, validCareer);

export function countBattle(entry: HistoryEntry, tally: BattleTally, base: Base): void {
  career.update((c) => withBattle(c, { entry, tally, base }, Date.now()));
}
