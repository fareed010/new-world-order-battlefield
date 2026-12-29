/**
 * What the screens of World Crisis know of the match (docs/theatre-design.md, section 17), worked out once a tick for one seat.
 * Pure: reads the simulation and its view of the own side, never what the side may not know.
 */
import {
  BATTERIES,
  BATTERY_IDS,
  CHAIR_NAVY,
  CHAIR_ORDER,
  CHAIR_TITLES,
  FLIGHTS,
  FLIGHT_KINDS,
  getTheatre,
  OPS,
  chairIndex,
  type AskId,
  type BatteryId,
  type FlightKind,
  type LaneSpec,
  type SiteSpec,
  type StateSpec,
  type TheatreStructureId,
} from '@/config/theatre';
import { THEATRE_ARMS, isLent } from '@/config/theatre/arms';
import { THEATRE_STRUCTURES } from '@/config/theatre/forces';
import type { ResolvedUnit } from '@/config/countries';
import { ZONE_HOME, ZONE_NONE, zonesOf } from '@/config/theatre/zones';
import type { Entity, Simulation } from '@/engine';
import { isDown } from '@/engine/theatre/field';
import { pathLength } from '@/engine/theatre/flights';
import { entityCenter } from '@/engine/types';
import type { TheatreOrder } from '@/engine/theatre/Theatre';
import type { TheatreView } from '@/engine/theatre/view';
import { CHAIR_SHORT } from '@/lib/crisis';
import { TICK_RATE_HZ, type PlayerId, type TilePos } from '@/shared/types';
import { SUBTILES_PER_TILE } from '@/config/units';
import type { DroneTally } from '../droneDesk';
import { pluralUnit } from '../plural';

/** What is known of an enemy's base, ship or launcher: itself while it is in sight, else what was last seen of it (or what he wants seen). */
export type Foe = Pick<Entity, 'id' | 'kind' | 'typeId' | 'ownerId' | 'x' | 'y' | 'tileW' | 'tileH' | 'hp' | 'maxHp' | 'downUntil'>;

/** By chair, the tick of the last gift and of the last larger share. */
export interface Funds {
  readonly given: ReadonlyMap<number, number>;
  readonly raised: ReadonlyMap<number, number>;
}
export interface Post {
  at: TilePos;
  /** A place of the own side; else one of the enemy's that is to be taken. */
  guard: boolean;
  until: number;
}
/** Everything a card, a panel or the next step may ask about. */
export interface Crisis {
  readonly sim: Simulation;
  readonly view: TheatreView;
  readonly side: 0 | 1;
  readonly seatId: PlayerId;
  readonly nationId: PlayerId;
  readonly foeId: PlayerId;
  /** The seat's chairs. */
  readonly roles: number;
  /** The chair on the screen. */
  readonly chair: number;
  readonly own: readonly Entity[];
  /** Bases of the enemy (public ground), and the ships and launchers he is known to have. */
  readonly foes: readonly Foe[];
  /** Where the player looks: bases near it are taken first. */
  readonly look: TilePos;
  /** Ground troops this person has posted, and until which tick they stay there: the lit step leaves them alone. */
  readonly posted?: ReadonlyMap<number, Post>;
  /** What this person gave which service. */
  readonly funds?: Funds;
  /** New ships are paid before damaged ones are mended. */
  readonly shipsFirst?: boolean;
  /** What became of this nation's FPV drones; not without a screen. */
  readonly drones?: DroneTally;
  /** The weapon that waits for its target. */
  readonly weapon?: FlightKind;
}

export function crisisFor(sim: Simulation, seatId: PlayerId, chair: number, look: TilePos): Crisis | null {
  const seat = sim.findSeat(seatId);
  const nation = seat && sim.state.players[seat.nationIndex];
  const view = nation && sim.theatreView(nation.id);
  if (!seat || !nation || !view) return null;
  const foe = sim.state.players[1 - view.side];
  const siteTiles = new Set(view.def.sites.map((s) => tileKey(s)));
  const own: Entity[] = [];
  const foes: Foe[] = [];
  const seen = sim.getVisibility(nation.id);
  for (const e of sim.state.entities) {
    if (e.hp <= 0) continue;
    if (e.ownerId === nation.id) own.push(e);
    else if (e.ownerId === foe.id) {
      const t = tileOf(e);
      const lit = e.kind === 'structure' && seen ? seen[t.y * sim.state.width + t.x] === 2 : false;
      if (e.kind === 'structure' && (siteTiles.has(tileKey(t)) || lit)) foes.push(e);
    }
  }
  const { structures } = foe.techTree;
  for (const { id, typeId, x, y, hpPct } of view.contacts)
    if (!foes.some((e) => e.id === id)) foes.push({ id, typeId, kind: structures[typeId] ? 'structure' : 'unit', ownerId: foe.id, x: (x + 0.5) * SUBTILES_PER_TILE, y: (y + 0.5) * SUBTILES_PER_TILE, tileW: 1, tileH: 1, hp: hpPct, maxHp: 100 });
  return { sim, view, side: view.side, seatId, nationId: nation.id, foeId: foe.id, roles: seat.roles, chair, own, foes, look };
}

const tileKey = (t: TilePos) => t.y * 1024 + t.x;
export const tileOf = (e: Readonly<Pick<Entity, 'x' | 'y' | 'kind' | 'tileW' | 'tileH'>>): TilePos => ({ x: Math.floor(e.x / SUBTILES_PER_TILE), y: Math.floor(e.y / SUBTILES_PER_TILE) });
/** The middle of what stands or lies there. */
export const middleOf = (e: Readonly<Pick<Entity, 'x' | 'y' | 'kind' | 'tileW' | 'tileH'>>): TilePos => {
  const t = tileOf(e);
  return e.kind === 'structure' ? { x: t.x + (e.tileW >> 1), y: t.y + (e.tileH >> 1) } : t;
};
/** Troops, tanks and guns together: "3 units". */
export const unitCount = (n: number): string => `${n} ${n === 1 ? 'unit' : 'units'}`;
export const distance = (a: TilePos, b: TilePos) => Math.hypot(a.x - b.x, a.y - b.y);
export const secondsOf = (ticks: number) => Math.max(0, Math.ceil(ticks / TICK_RATE_HZ));
/** Out of action: by damage, or because a team was there. */
export { isDown };
/** What a chair lacks for something, or null: "$73 short". A phone's card has room for no more words. */
export const missing = (c: Pick<Crisis, 'view'>, chair: number, cost: number): string | null => (cost > purseOf(c, chair) ? `${money(cost - purseOf(c, chair))} short` : null);
/** Whether a card is off for want of money alone: the words of `missing`. */
export const lacksMoney = (off: string | null): boolean => off !== null && / short$/.test(off);
/** Why the match would refuse this order of the seat now, or null: its own rules, asked before a press; for want of money, how much. */
export function refusal(c: Pick<Crisis, 'sim' | 'seatId' | 'view' | 'roles'>, order: TheatreOrder): string | null {
  const no = c.sim.theatreRefusal(c.seatId, order);
  const { chair, cost } = order.type === 'RUN_OP' ? OPS[order.op] : { chair: 0, cost: 0 };
  return no !== null && (c.roles & chair) !== 0 ? (missing(c, chair, cost) ?? no) : no;
}
export const share = (e: Readonly<Entity>) => e.hp / Math.max(1, e.maxHp);
export const money = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;

export const purseOf = (c: Pick<Crisis, 'view'>, chair: number) => c.view.purses[chairIndex(chair)] ?? 0;
/** The chairs the seat holds, in their order. */
export const heldChairs = (roles: number) => CHAIR_ORDER.filter((b) => (roles & b) !== 0);
export const chairOf = (v: TheatreView, chair: number) => v.chairs.find((q) => q.chair === chair);
/** "Navy (bot)" or "Ana, Navy". */
export function whoHolds(v: TheatreView, chair: number): string {
  const q = chairOf(v, chair);
  return !q || q.bot ? `${CHAIR_SHORT[chair]} (bot)` : `${q.name}, ${CHAIR_SHORT[chair]}`;
}
/** How many people are in the cabinet, however many chairs each of them has, and how many chairs bots hold. */
export const cabinetOf = (v: TheatreView): { people: number; bots: number } => {
  const held = v.chairs.filter((q) => !q.bot);
  return { people: new Set(held.map((q) => q.seatId)).size, bots: CHAIR_ORDER.length - held.length };
};
export const chairTitle = (chair: number) => CHAIR_TITLES[chair] ?? '';

// --- places ------------------------------------------------------------------------------------

/** The theatre itself is enough to name a base. */
type Named = { readonly view: Pick<TheatreView, 'def'> };
export const siteAt = (c: Named, e: Readonly<Foe>): SiteSpec | undefined => {
  const t = tileOf(e);
  return c.view.def.sites.find((s) => s.x === t.x && s.y === t.y);
};

/** What a structure is, in the words of whoever has it: a battery lent by a neighbour is not called as the side calls its own. */
export function structureName(sim: Pick<Simulation, 'config' | 'getStructureDef'>, e: Readonly<Foe>): string | undefined {
  const { theatre } = sim.config;
  if (theatre && isLent(getTheatre(theatre).sites, tileOf(e))) return THEATRE_STRUCTURES[e.typeId as TheatreStructureId]?.name;
  return sim.getStructureDef(e as Entity)?.name;
}
/** A structure's own name: "Bandar Abbas air base", or what it is. */
export function nameOf(c: Named & Pick<Crisis, 'sim'>, e: Readonly<Foe>): string {
  const site = e.kind === 'structure' ? siteAt(c, e) : undefined;
  return site?.name ?? (e.kind === 'structure' ? c.sim.getStructureDef(e as Entity)?.name : c.sim.getUnitDef(e as Entity)?.name) ?? e.typeId;
}
/** A name inside a sentence: a type keeps its capitals ("Moudge Frigate"), a plain word loses them ("submarine"). */
export const inSentence = ({ name, native }: Pick<ResolvedUnit, 'name' | 'native'>, n = 1): string => (native ? pluralUnit(name, n) : pluralUnit(name, n).toLowerCase());
/** The same of a unit that is there. */
export function unitWords(c: Pick<Crisis, 'sim'>, e: Readonly<Foe>, n = 1): string {
  const def = c.sim.getUnitDef(e as Entity);
  return def ? inSentence(def, n) : e.typeId;
}

export type Ground = { kind: 'home' | 'foe' } | { kind: 'state'; state: StateSpec; index: number } | { kind: 'sea' };
export function groundAt(c: Pick<Crisis, 'view' | 'side'>, t: TilePos): Ground {
  const ch = zonesOf(c.view.def.id)[t.y]?.[t.x] ?? ZONE_NONE;
  if (ch === ZONE_HOME[c.side]) return { kind: 'home' };
  if (ch === ZONE_HOME[1 - c.side]) return { kind: 'foe' };
  const index = c.view.def.states.findIndex((s) => s.mapChar === ch);
  return index < 0 ? { kind: 'sea' } : { kind: 'state', state: c.view.def.states[index], index };
}

const NEAR_SITE = 8;
/** The base or sea lane that is there. */
function landmark(c: Pick<Crisis, 'view'>, t: TilePos): { name: string; lane: boolean } | null {
  const near = [...c.view.def.sites.map((s) => ({ name: s.name, lane: false, d: distance(s, t), reach: NEAR_SITE })), ...c.view.def.lanes.map((l) => ({ name: l.name, lane: true, d: distance(l, t), reach: l.radius }))].filter((p) => p.d <= p.reach);
  return near.sort((a, b) => a.d - b.d)[0] ?? null;
}

/** Where that is, in words a person knows from the map. */
export function placeName(c: Pick<Crisis, 'view' | 'side'>, t: TilePos): string {
  const found = landmark(c, t);
  if (found) return found.name;
  const g = groundAt(c, t);
  return g.kind === 'state' ? g.state.name : g.kind === 'sea' ? 'the open sea' : 'open country';
}

/** What a card shows of the side's own weapon: its picture, its name in the small line, and the whole name where the card is of one type. */
export interface OwnFace {
  icon: string;
  short: string;
  name?: string;
  /** What it does otherwise than the other side's, where it does. */
  trait?: string;
}

/** Names that are no name of a town or a country want an article in a sentence. */
const COMMON = /^(?:Fleet|Supply|North|South|Home) /;
/** A type is one of many: "the Patriot Battery". */
const OWN_BATTERIES: ReadonlySet<string> = new Set(Object.values(THEATRE_ARMS).flatMap((arms) => Object.values(arms?.structures ?? {}).map((s) => s.name)));
export const withThe = (name: string): string => (OWN_BATTERIES.has(name) ? `the ${name}` : COMMON.test(name) ? `the ${name[0].toLowerCase()}${name.slice(1)}` : /^The /.test(name) ? `the ${name.slice(4)}` : /^(?:Strait|Gulf|Sea) of |^United /.test(name) ? `the ${name}` : name);

export interface PlaceWords {
  /** "at Kharg terminal", "in the Strait of Hormuz", "at sea": always fits behind a sentence. */
  where: string;
  /** "Kharg terminal", or null where there is nothing with a name. */
  name: string | null;
}
/** The same for a whole sentence. */
export function placeWords(c: Pick<Crisis, 'view' | 'side'>, t: TilePos): PlaceWords {
  const found = landmark(c, t);
  if (found) return { where: `${found.lane ? 'in' : 'at'} ${withThe(found.name)}`, name: withThe(found.name) };
  const g = groundAt(c, t);
  if (g.kind === 'state') return { where: `in ${withThe(g.state.name)}`, name: withThe(g.state.name) };
  return { where: g.kind === 'sea' ? 'at sea' : g.kind === 'home' ? 'on our own ground' : 'on their ground', name: null };
}

const TOWN_TILES = 45;
const BASE_WORDS = / (?:(?:naval|air|army) base|garrison|terminal)$/;
/** "off Chabahar", "near Shiraz": for what has no name of its own. Behind a sentence, like PlaceWords.where. */
export function nearWords(c: Pick<Crisis, 'view' | 'side'>, t: TilePos): string {
  const near = c.view.def.sites.map((s) => ({ s, d: distance(s, t) })).sort((a, b) => a.d - b.d)[0];
  const sea = groundAt(c, t).kind === 'sea';
  if (!near || near.d > TOWN_TILES) return placeWords(c, t).where;
  return `${sea ? 'off' : 'near'} ${withThe(near.s.name.replace(BASE_WORDS, ''))}`;
}
/** The town a tile is nearest to, or null where there is none. */
function townOf(c: Pick<Crisis, 'view'>, t: TilePos): string | null {
  const near = c.view.def.sites.map((s) => ({ s, d: distance(s, t) })).sort((a, b) => a.d - b.d)[0];
  return near && near.d <= TOWN_TILES ? near.s.name.replace(BASE_WORDS, '') : null;
}
/** The launchers of a match that were named so far, by their town: the second at Shiraz stays the second. */
const launcherNumbers = new WeakMap<Simulation, Map<string, number[]>>();
function launcherName(c: Pick<Crisis, 'view' | 'sim' | 'side'>, e: Readonly<Foe>): { town: string | null; no: string } {
  const town = townOf(c, middleOf(e));
  let all = launcherNumbers.get(c.sim);
  if (!all) launcherNumbers.set(c.sim, (all = new Map()));
  const key = `${c.side}/${town}`;
  const ids = all.get(key) ?? [];
  if (!all.has(key)) all.set(key, ids);
  if (!ids.includes(e.id)) ids.push(e.id);
  const i = ids.indexOf(e.id);
  return { town, no: i ? ` ${i + 1}` : '' };
}
const isLauncher = (e: Readonly<Foe>): boolean => e.typeId.endsWith('_launcher');
/** What stands in a list: "Launcher, Shiraz 2", "Submarine, Chabahar", or the name of a base. */
export function listName(c: Pick<Crisis, 'view' | 'sim' | 'side'>, e: Readonly<Foe>): string {
  if (e.kind === 'structure') return nameOf(c, e);
  const { town, no } = isLauncher(e) ? launcherName(c, e) : { town: townOf(c, middleOf(e)), no: '' };
  return `${isLauncher(e) ? 'Launcher' : nameOf(c, e)}${town ? `, ${withThe(town)}` : ''}${no}`;
}
/** A base by its name, a ship or launcher by what it is and where: "their submarine off Chabahar", "launcher 2 near Shiraz". Fits behind "to". */
export const foeWords = (c: Pick<Crisis, 'view' | 'sim' | 'side'>, e: Readonly<Foe>): string =>
  e.kind === 'structure' ? withThe(nameOf(c, e)) : isLauncher(e) ? `${launcherName(c, e).no ? `launcher${launcherName(c, e).no}` : 'the launcher'} ${nearWords(c, middleOf(e))}` : `their ${unitWords(c, e)} ${nearWords(c, middleOf(e))}`;

/** The ship or launcher a request goes for, "launcher 2 near Shiraz", or null where it means the place itself. */
export function hunted(c: Pick<Crisis, 'view' | 'sim' | 'side' | 'foes'>, at: TilePos): string | null {
  const foe = c.foes.find((e) => e.kind === 'unit' && distance(middleOf(e), at) === 0);
  return foe ? foeWords(c, foe) : null;
}

/** The neighbour a place belongs to, its harbours on the water too, or -1. */
export function stateAt(c: Pick<Crisis, 'view' | 'side'>, at: TilePos): number {
  const site = c.view.def.sites.find((s) => distance(s, at) === 0);
  const g = groundAt(c, at);
  return site?.stateId ? c.view.def.states.findIndex((s) => s.id === site.stateId) : g.kind === 'state' ? g.index : -1;
}

/** What a request is about: the country that is to be won over, the ship or launcher that is hunted, or the place; null where nothing has a name. */
export function requestName(c: Pick<Crisis, 'view' | 'sim' | 'side' | 'foes'>, ask: AskId, at: TilePos): string | null {
  const state = ask === 'court' ? c.view.def.states[stateAt(c, at)] : undefined;
  return state ? withThe(state.name) : (hunted(c, at) ?? placeWords(c, at).name);
}

/** Own ships and enemy ships in sight around a lane. */
export const inLane = (e: Readonly<Entity>, l: LaneSpec) => distance(tileOf(e), l) <= l.radius;

// --- what flies --------------------------------------------------------------------------------

/** Missiles that climb out of the air: no leave from a state is needed. */
export const FLIES_ABOVE: readonly FlightKind[] = ['ballistic', 'hypersonic'];
/** How they are counted in a sentence, where a side has no name of its own for them. */
const FLIGHT_WORDS: Readonly<Record<FlightKind, readonly [one: string, many: string]>> = {
  drone: ['drone', 'drones'],
  cruise: ['cruise missile', 'cruise missiles'],
  ballistic: ['ballistic missile', 'ballistic missiles'],
  hypersonic: ['hypersonic missile', 'hypersonic missiles'],
  recon_drone: ['scout drone', 'scout drones'],
  strike_jet: ['strike jet', 'strike jets'],
  fighter: ['fighter', 'fighters'],
  raid_helo: ['raid helicopter', 'raid helicopters'],
};
type Sided = { readonly view: Pick<TheatreView, 'def'>; readonly side: number };
/** "Shahed drones": one or several of what a side flies; the own side unless said. */
export function flightWords(c: Sided, kind: FlightKind, n = 2, side = c.side): string {
  const own = THEATRE_ARMS[c.view.def.sides[side].countryId]?.flights[kind];
  return own ? (n === 1 ? own.one : own.many) : FLIGHT_WORDS[kind][n === 1 ? 0 : 1];
}
export const countOf = (c: Sided, n: number, kind: FlightKind, side = c.side) => `${n} ${flightWords(c, kind, n, side)}`;

export const flightTicks = (kind: FlightKind, tiles: number) => FLIGHTS[kind].prepareTicks + Math.ceil((tiles * SUBTILES_PER_TILE) / FLIGHTS[kind].speed);

const defOf = (c: Crisis, e: Entity) => (e.kind === 'unit' ? c.sim.getUnitDef(e) : c.sim.getStructureDef(e));
/** What stands ready on a base, ship or launcher. Entity.load is of loop 126. */
export const readyOn = (e: Readonly<Entity>, kind: FlightKind): number => (e as Entity & { load?: readonly number[] }).load?.[FLIGHT_KINDS.indexOf(kind)] ?? 0;

/** Own places this chair may launch that kind from: the Navy from ships, everybody else from the ground and the carrier. */
export function launchers(c: Crisis, kind: FlightKind, chair = c.chair): Entity[] {
  return c.own.filter((e) => {
    const holds = defOf(c, e)?.launches?.[kind] ?? 0;
    if (!holds || (e.kind === 'structure' && (!e.complete || isDown(e)))) return false;
    const ship = e.naval && e.kind === 'unit' && e.typeId !== 'carrier';
    return chair === CHAIR_NAVY ? ship : !ship;
  });
}
export const ready = (c: Crisis, kind: FlightKind, chair = c.chair) => launchers(c, kind, chair).reduce((n, e) => n + readyOn(e, kind), 0);

/** Measured as the match does it, from the very middle: at the edge of its range a tile decides. */
export const inReach = (e: Readonly<Entity>, kind: FlightKind, to: TilePos): boolean => FLIGHTS[kind].rangeTiles === 0 || pathLength(entityCenter(e), null, to) <= FLIGHTS[kind].rangeTiles * SUBTILES_PER_TILE;

/** The sources for an attack: those in reach with something ready, the nearest first. */
export function sourcesFor(c: Crisis, kind: FlightKind, to: TilePos, chair = c.chair): { e: Entity; ready: number; tiles: number }[] {
  return launchers(c, kind, chair)
    .map((e) => ({ e, ready: readyOn(e, kind), tiles: distance(middleOf(e), to) }))
    .filter((s) => s.ready > 0 && inReach(s.e, kind, to))
    .sort((a, b) => a.tiles - b.tiles || a.e.id - b.e.id)
    .slice(0, 12);
}

/** Enemy batteries known to this side. */
export function batteriesOf(c: Crisis): { e: Foe; id: BatteryId; reach: number }[] {
  return c.foes.flatMap((e) => {
    const id = c.sim.getStructureDef(e as Entity)?.airDefence;
    return id && BATTERY_IDS.includes(id) ? [{ e, id, reach: BATTERIES[id].rangeTiles }] : [];
  });
}
export const defendersAt = (c: Crisis, t: TilePos) => batteriesOf(c).filter((b) => distance(middleOf(b.e), t) <= b.reach).length;
