/**
 * Where a request to another chair goes: always a known place with a name, never a spot of empty land or sea. The lists beside the
 * cabinet and the talk board both take their places from here. Pure.
 */
import { ALERT, ASK_CHAIRS, CHAIR_AIR, CHAIR_DEFENCE, CHAIR_FINANCE, CHAIR_GROUND, CHAIR_INTEL, CHAIR_NAVY, CHAIR_PRESIDENT, CHAIR_SPECIAL, type AskId } from '@/config/theatre';
import type { Entity } from '@/engine';
import { CHAIR_SHORT } from '@/lib/crisis';
import type { MapMark, TilePos } from '@/shared/types';
import { cannot } from './advice';
import { targetsOf } from './nextStep';
import { raidOdds } from './preview';
import { chairOf, defendersAt, distance, groundAt, isDown, listName, middleOf, nameOf, nearWords, share, siteAt, tileOf, type Crisis, type Foe } from './view';

export interface AskPlace {
  at: TilePos;
  /** "Shiraz air base". */
  name: string;
  /** What fits on a button: "Shiraz". */
  short: string;
  note: string;
  /** Why the chair could do nothing about it now, or null. */
  no: string | null;
}

/** What each chair can be asked for, what it does best first. Money has no place. */
export const CHAIR_ASKS: Readonly<Record<number, readonly AskId[]>> = {
  [CHAIR_PRESIDENT]: ['court'],
  [CHAIR_DEFENCE]: ['cover'],
  [CHAIR_FINANCE]: ['money', 'court'],
  [CHAIR_GROUND]: ['land', 'hold'],
  [CHAIR_NAVY]: ['strike', 'hold', 'cover'],
  [CHAIR_AIR]: ['strike', 'cover'],
  [CHAIR_SPECIAL]: ['raid'],
  [CHAIR_INTEL]: ['scout', 'court'],
};

const PLACES = 10;
/** Bases that are worth cover and troops, the first one first. */
const WORTH_COVER: readonly string[] = ['carrier', 'air_base', 'missile_garrison', 'fleet_anchorage', 'naval_base', 'command_centre', 'army_base', 'oil_terminal', 'sea_post', 'early_radar'];
/** What Intelligence looks at: where the strikes start. */
const NESTS: readonly string[] = ['carrier', 'missile_garrison', 'air_base', 'naval_base', 'fleet_anchorage', 'command_centre'];
/** A landing goes ashore no further from its goal (engine/ai/cabinet/ground.ts). */
const BEACH_TILES = 6;
const PLAIN = / (?:(?:naval|air|army) base|garrison|command centre|air defence|port defence|terminal)$/;
const LONG_NAME = 16;

/** "Shiraz", "Strait of Hormuz", "Emirates": the name without what stands there. */
function shortOf(name: string): string {
  const s = name.replace(PLAIN, '');
  return s.length > LONG_NAME ? (s.split(' ').at(-1) ?? s) : s;
}

type Found = Omit<AskPlace, 'no'>;
const placeOfFoe = (c: Crisis, e: Foe, note: string): Found => ({ at: middleOf(e), name: listName(c, e), short: e.kind === 'structure' ? shortOf(nameOf(c, e)) : listName(c, e).startsWith('Launcher') ? 'launcher' : nameOf(c, e).toLowerCase(), note });
const placeOfOwn = (c: Crisis, e: Entity, note: string): Found => ({ at: middleOf(e), name: nameOf(c, e), short: shortOf(nameOf(c, e)), note });
const guardWords = (n: number): string => (n === 0 ? 'no known air defence' : `${n} ${n === 1 ? 'battery guards' : 'batteries guard'} it`);
const standWords = (e: Entity): string => (isDown(e) ? 'out of action' : share(e) < 0.99 ? `damaged, ${Math.ceil(share(e) * 100)}% left` : 'stands');

/** Own places with a name, those under attack first, then the most useful. */
function ownPlaces(c: Crisis): Found[] {
  const struck = c.view.flights.filter((f) => !f.own && f.side !== c.side && f.phase === 'out').map((f) => f.target);
  const hit = (e: Entity) => struck.some((t) => distance(t, middleOf(e)) <= 3);
  return c.own
    .filter((e) => WORTH_COVER.includes(e.typeId) && (e.kind === 'unit' || e.complete))
    .sort((a, b) => Number(hit(b)) - Number(hit(a)) || Number(isDown(a)) - Number(isDown(b)) || WORTH_COVER.indexOf(a.typeId) - WORTH_COVER.indexOf(b.typeId) || a.id - b.id)
    .map((e) => placeOfOwn(c, e, hit(e) ? 'under attack' : standWords(e)));
}

const lanePlaces = (c: Crisis): Found[] =>
  c.view.def.lanes
    .map((l, i) => ({ l, shut: c.view.lanes[i].closed[c.side] }))
    .sort((a, b) => Number(b.shut) - Number(a.shut))
    .map(({ l, shut }) => ({ at: { x: l.x, y: l.y }, name: l.name, short: l.name, note: shut ? 'closed to us' : 'open to us' }));

/** Whether a landing finds water beside it and is welcome ashore. */
function landable(c: Crisis, at: TilePos): boolean {
  const g = groundAt(c, at);
  if (g.kind === 'state' && c.view.states[g.index].grant[c.side] < 2) return false;
  for (let y = at.y - BEACH_TILES; y <= at.y + BEACH_TILES; y++) for (let x = at.x - BEACH_TILES; x <= at.x + BEACH_TILES; x++) if (c.sim.waterRegionAt(x, y) >= 0) return true;
  return false;
}

const FIND: Readonly<Record<AskId, (c: Crisis, chair: number) => Found[]>> = {
  strike: (c) => targetsOf(c).map(({ e, guards }) => placeOfFoe(c, e, guardWords(guards))),
  raid: (c) =>
    targetsOf(c)
      .filter(({ e }) => e.kind === 'structure' && e.typeId !== 'sam_point' && e.typeId !== 'sea_post' && !isDown(e))
      .map(({ e }) => ({ e, odds: raidOdds(c, 'sabotage', middleOf(e)) }))
      .sort((a, b) => b.odds - a.odds)
      .map(({ e, odds }) => placeOfFoe(c, e, `works about ${odds} times in 100`)),
  scout: (c) => {
    const seen = new Map(c.view.contacts.map((q) => [q.id, q.tick]));
    const age = (e: Foe) => c.view.tick - (seen.get(e.id) ?? 0);
    return c.foes
      .filter((e) => NESTS.includes(e.typeId))
      .sort((a, b) => age(b) - age(a) || NESTS.indexOf(a.typeId) - NESTS.indexOf(b.typeId) || a.id - b.id)
      .map((e) => placeOfFoe(c, e, age(e) > 200 ? `last seen ${Math.round(age(e) / 20)} s ago` : 'in sight'));
  },
  cover: (c) => ownPlaces(c),
  hold: (c, chair) => (chair === CHAIR_NAVY ? [...lanePlaces(c), ...ownPlaces(c).filter((p) => landable(c, p.at))] : ownPlaces(c).filter((p) => groundAt(c, p.at).kind !== 'sea')),
  land: (c) => {
    const posts = c.foes.filter((e) => e.kind === 'structure' && landable(c, middleOf(e)));
    const rank = (e: Foe) => (e.typeId === 'sea_post' ? 0 : 40) + defendersAt(c, middleOf(e)) * 10;
    return posts.sort((a, b) => rank(a) - rank(b) || a.id - b.id).map((e) => placeOfFoe(c, e, e.typeId === 'sea_post' ? 'a post on the strait' : 'on their coast'));
  },
  court: (c, chair) =>
    c.view.states
      .flatMap((s) => {
        const site = c.view.def.sites.find((q) => q.stateId === s.id && q.owner === null);
        const [ours, theirs] = [s.grant[c.side], s.grant[1 - c.side]];
        if (!site || (ours >= 2 && s.endsAt[c.side] < 0)) return [];
        // A host that leaves us first; Intelligence turns their hosts, the others win over the friendly ones.
        const rank = (s.endsAt[c.side] >= 0 ? -1_000 : 0) + (theirs >= 2 ? (chair === CHAIR_INTEL ? -500 : 500) : 0) - s.standing[c.side];
        return [{ rank, p: { at: { x: site.x, y: site.y }, name: s.name, short: shortOf(s.name), note: s.endsAt[c.side] >= 0 ? 'about to close its bases to us' : theirs >= 2 ? 'hosts the enemy' : `goodwill ${s.standing[c.side] > 0 ? '+' : ''}${s.standing[c.side]}` } }];
      })
      .sort((a, b) => a.rank - b.rank)
      .map(({ p }) => p),
  money: () => [],
};

/** Why that chair could do nothing about it now: also batteries that are too far from the place. */
export function askNo(c: Crisis, chair: number, ask: AskId, at: TilePos): string | null {
  const no = cannot(c, { chair, ask, target: at }) ?? (chair === CHAIR_DEFENCE && !c.own.some((e) => e.battery && e.battery.rounds > 0 && distance(tileOf(e), at) <= ALERT.withinTiles) ? 'has no loaded battery beside it' : null);
  const q = chairOf(c.view, chair);
  return no && `${q && !q.bot ? q.name : CHAIR_SHORT[chair]} ${no}`;
}

/** The places a chair can be asked about, those it can do something about first, then the best first. */
export function askPlaces(c: Crisis, chair: number, ask: AskId): AskPlace[] {
  if ((ASK_CHAIRS[ask] & chair) === 0) return [];
  const all = FIND[ask](c, chair).map((p) => ({ ...p, no: askNo(c, chair, ask, p.at) }));
  return [...all.filter((p) => !p.no), ...all.filter((p) => p.no)].slice(0, PLACES);
}

/** What the cabinet's button asks a chair for: the first thing it could do now. */
export function bestAsk(c: Crisis, chair: number): { ask: AskId; place: AskPlace | null } {
  const asks = CHAIR_ASKS[chair];
  let first: { ask: AskId; place: AskPlace | null } | null = null;
  for (const ask of asks) {
    if (ask === 'money') {
      if (c.sim.askRefusal(c.seatId, { chair, ask }) === null) return { ask, place: null };
      continue;
    }
    const place = askPlaces(c, chair, ask)[0] ?? null;
    if (place && !place.no) return { ask, place };
    if (place) first ??= { ask, place };
  }
  return first ?? { ask: asks[0], place: null };
}

// --- the talk board --------------------------------------------------------------------------------

/** The place a word or a mark goes to. */
export interface Marked {
  at: TilePos;
  name: string;
  /** Whose place it is; null for a sea lane or ground without a base. */
  of: 'own' | 'foe' | null;
}

const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

/** Everything with a name on the map of the own side: its bases, what is known of the enemy, the sea lanes. */
export function markable(c: Crisis): Marked[] {
  const own = c.own.filter((e) => e.typeId === 'carrier' || (e.kind === 'structure' && e.complete && !!siteAt(c, e))).map((e): Marked => ({ at: middleOf(e), name: nameOf(c, e), of: 'own' }));
  const foe = c.foes.map((e): Marked => ({ at: middleOf(e), name: listName(c, e), of: 'foe' }));
  const lanes = c.view.def.lanes.map((l): Marked => ({ at: { x: l.x, y: l.y }, name: l.name, of: null }));
  return [...own, ...foe, ...lanes];
}
/** Ground or water without a base: "Off Chabahar". */
export const plainMark = (c: Crisis, at: TilePos): Marked => ({ at: { x: at.x, y: at.y }, name: capital(nearWords(c, at)), of: null });

/** Why a mark says nothing at that place, or null. */
export function markNo(mark: MapMark, m: Marked): string | null {
  if (mark === 'attack' && m.of !== 'foe') return m.of === 'own' ? 'That is ours: tap a place of theirs' : 'Nothing of theirs is known there: tap one of their bases';
  if (mark === 'defend' && m.of === 'foe') return 'That is theirs: tap a place of ours';
  return null;
}
