/**
 * What costs nothing and helps now, while a chair saves or waits: read from what is true at this moment, the most pressing first.
 * An act that was taken is no longer true, so nothing is offered twice for the same reason. Pure.
 */
import { CHAIR_DEFENCE, CHAIR_FINANCE, CHAIR_GROUND, CHAIR_NAVY, FLIGHTS } from '@/config/theatre';
import { mayHit } from '@/config/reach';
import type { Entity } from '@/engine';
import { TICK_RATE_HZ, type TilePos } from '@/shared/types';
import { coverOf, isBare, worthCovering } from './cover';
import type { Act } from './decks';
import { blowComing } from './waits';
import { distance, flightWords, inLane, isDown, middleOf, nameOf, nearWords, secondsOf, share, tileOf, unitCount, unitWords, withThe, type Crisis } from './view';

export interface FreeAct {
  text: string;
  act: Act;
}

/** Whoever looks this near to a place sees it. */
const SEEN_TILES = 9;
/** A strike that lands within so long can be watched, and answered. */
const STRIKE_TICKS = 30 * TICK_RATE_HZ;
/** Shot at within so long. */
const HIT_TICKS = 6 * TICK_RATE_HZ;
/** An enemy this near to a unit is one to fight by hand. */
const FIGHT_TILES = 13;
const FIT = 0.5;
/** Fewer troops than this in one place are gathered with others, who stand no further off. */
const FEW = 3;
const GROUP_TILES = 6;
const GATHER_TILES = 45;

/** A battery with so few interceptors left lets through what comes next. */
const FEW_ROUNDS = 3;
/** Hit within so long, a place is likely to be struck again. */
const STRUCK_TICKS = 45 * TICK_RATE_HZ;
/** An enemy so near to a base is at its gate. */
const GATE_TILES = 12;

/** An own strike this near to its target is worth a look, in seconds. */
const WATCH_S = 30;

const isNew = (c: Crisis, at: TilePos): boolean => distance(c.look, at) > SEEN_TILES;

/** The own place that a strike reaches next. */
function threatened(c: Crisis): FreeAct | null {
  const at = (f: (typeof c.view.flights)[number]) => c.own.find((e) => e.id === f.targetId) ?? c.own.find((e) => e.kind === 'structure' && distance(middleOf(e), f.target) <= 3);
  const list = c.view.flights
    .filter((f) => !f.own && f.phase === 'out' && FLIGHTS[f.kind].damage > 0 && f.legEnd > c.view.tick && f.legEnd - c.view.tick <= STRIKE_TICKS)
    .flatMap((f) => {
      const e = at(f);
      return e ? [{ f, e, to: middleOf(e) }] : [];
    })
    .filter(({ to }) => isNew(c, to))
    .sort((a, b) => a.f.legEnd - b.f.legEnd || a.f.id - b.f.id);
  const next = list[0];
  if (!next) return null;
  const n = list.filter((q) => q.e.id === next.e.id && q.f.kind === next.f.kind).reduce((sum, q) => sum + q.f.count, 0);
  return { text: `See ${withThe(nameOf(c, next.e))}: ${n} ${flightWords(c, next.f.kind, n, next.f.side)} in ${secondsOf(next.f.legEnd - c.view.tick)} s`, act: { do: 'look', at: next.to } };
}

/** A unit of this chair with an enemy before it: by hand it does more than by itself. */
function fight(c: Crisis): FreeAct | null {
  const foes = c.foes.filter((e) => e.kind === 'unit' || !isDown(e as Entity));
  const best = c.own
    .filter((e) => e.kind === 'unit' && !e.drive && !e.flight && e.transportId === null && share(e) >= FIT && c.sim.getUnitDef(e)?.duty === c.chair)
    .flatMap((e) => {
      const def = c.sim.getUnitDef(e)!;
      const foe = def.weapon && foes.find((o) => distance(middleOf(o), tileOf(e)) <= FIGHT_TILES && mayHit(def.weapon!, { layer: 'ground', typeId: o.typeId }));
      return foe ? [{ e, foe, cost: def.cost }] : [];
    })
    .sort((a, b) => b.cost - a.cost || a.e.id - b.e.id)[0];
  return best ? { text: `Ride ${withThe(unitWords(c, best.e))}: ${best.foe.kind === 'structure' ? withThe(nameOf(c, best.foe)) : 'an enemy'} is close`, act: { do: 'ride', id: best.e.id } } : null;
}

/** Troops who stand about alone join the nearest place where others stand. */
function gather(c: Crisis): FreeAct | null {
  if (c.chair !== CHAIR_GROUND) return null;
  const troops = c.own.filter((e) => e.kind === 'unit' && !e.naval && e.layer === 'ground' && e.transportId === null && c.sim.getUnitDef(e)?.duty === CHAIR_GROUND);
  const near = (at: TilePos) => troops.filter((e) => distance(e.moveTarget ?? tileOf(e), at) <= GROUP_TILES);
  for (const e of troops) {
    if (e.order !== 'idle' || e.drive || c.posted?.has(e.id)) continue;
    const from = tileOf(e);
    const few = near(from).filter((o) => o.order === 'idle' && !c.posted?.has(o.id));
    if (few.length >= FEW || near(from).length >= FEW) continue;
    const to = c.own
      .filter((b) => b.kind === 'structure' && !b.battery && b.complete && !isDown(b) && distance(middleOf(b), from) <= GATHER_TILES)
      .map((b) => ({ b, at: { x: middleOf(b).x, y: tileOf(b).y + b.tileH } }))
      .filter(({ at }) => distance(at, from) > GROUP_TILES && near(at).length >= FEW && c.sim.sameGroundRegion(from, at))
      .sort((a, b) => distance(a.at, from) - distance(b.at, from) || a.b.id - b.b.id)[0];
    if (to) return { text: `Gather ${unitCount(few.length)} at ${withThe(nameOf(c, to.b))}`, act: { do: 'command', cmds: [{ type: 'MOVE', unitIds: few.map((o) => o.id), target: to.at, attackMove: true }] } };
  }
  return null;
}

/** Where own things are being shot at. */
function underFire(c: Crisis): FreeAct | null {
  const hit = c.own.filter((e) => !e.flight && e.lastHitTick > 0 && c.view.tick - e.lastHitTick <= HIT_TICKS && isNew(c, middleOf(e))).sort((a, b) => b.lastHitTick - a.lastHitTick || a.id - b.id)[0];
  return hit ? { text: `See ${hit.kind === 'structure' ? withThe(nameOf(c, hit)) : `the ${unitWords(c, hit)} ${nearWords(c, tileOf(hit))}`}: under fire`, act: { do: 'look', at: middleOf(hit), ...(hit.kind === 'unit' && { ids: [hit.id] }) } } : null;
}

/** What the Defence Minister's next battery is for: a place that was just hit with nothing over it, or one whose interceptors run out. */
function unguarded(c: Crisis): FreeAct | null {
  if (c.chair !== CHAIR_DEFENCE) return null;
  const bases = c.own.filter((e) => e.kind === 'structure' && !e.battery && e.complete && !isDown(e) && e.lastHitTick > 0 && c.view.tick - e.lastHitTick <= STRUCK_TICKS && isNew(c, middleOf(e))).sort((a, b) => b.lastHitTick - a.lastHitTick || a.id - b.id);
  const bare = bases.find((e) => isBare(c, e));
  if (bare) return { text: `See ${withThe(nameOf(c, bare))}: hit, and no battery covers it`, act: { do: 'look', at: middleOf(bare) } };
  for (const e of bases) {
    const { rounds } = coverOf(c, e);
    if (rounds > 0 && rounds <= FEW_ROUNDS) return { text: `See ${withThe(nameOf(c, e))}: ${rounds} ${rounds === 1 ? 'interceptor' : 'interceptors'} left there`, act: { do: 'look', at: middleOf(e) } };
  }
  return null;
}

/** An enemy at the gate of an own base. */
function atTheGate(c: Crisis): FreeAct | null {
  const units = c.foes.filter((o) => o.kind === 'unit');
  const near = c.own
    .filter((e) => e.kind === 'structure' && !e.battery && e.complete && isNew(c, middleOf(e)))
    .flatMap((e) => {
      const n = units.filter((o) => distance(middleOf(o), middleOf(e)) <= GATE_TILES).length;
      return n ? [{ e, n }] : [];
    })
    .sort((a, b) => b.n - a.n || a.e.id - b.e.id)[0];
  return near ? { text: `See ${withThe(nameOf(c, near.e))}: ${near.n} ${near.n === 1 ? 'enemy' : 'enemies'} close by`, act: { do: 'look', at: middleOf(near.e) } } : null;
}

/** The money comes by sea: a lane that is closed costs it. */
function shutLane(c: Crisis): FreeAct | null {
  if (c.chair !== CHAIR_FINANCE && c.chair !== CHAIR_NAVY) return null;
  const i = c.view.lanes.findIndex((l, n) => l.closed[c.side] && isNew(c, c.view.def.lanes[n]));
  if (i < 0) return null;
  const lane = c.view.def.lanes[i];
  const ours = c.own.filter((e) => e.kind === 'unit' && e.naval && inLane(e, lane)).length;
  return { text: `See ${withThe(lane.name)}: closed to us, ${ours} of our ships there`, act: { do: 'look', at: { x: lane.x, y: lane.y } } };
}

/** What this person saves for a battery: the base that is worth most of those without cover. */
function nextToCover(c: Crisis): FreeAct | null {
  if (c.chair !== CHAIR_DEFENCE) return null;
  const e = worthCovering(c);
  return e && isNew(c, middleOf(e)) ? { text: `See ${withThe(nameOf(c, e))}: it needs the next battery`, act: { do: 'look', at: middleOf(e) } } : null;
}

/** An own strike is about to fall: the view follows it down, and shows what it did. */
function ownBlow(c: Crisis): FreeAct | null {
  const blow = blowComing(c);
  return blow?.own && blow.at && blow.seconds <= WATCH_S && isNew(c, blow.at) ? { text: `Watch our strike on ${blow.where}: ${blow.seconds} s`, act: { do: 'look', at: blow.at } } : null;
}

export const meanwhile = (c: Crisis): FreeAct | null => threatened(c) ?? fight(c) ?? gather(c) ?? underFire(c) ?? unguarded(c) ?? atTheGate(c) ?? shutLane(c) ?? nextToCover(c) ?? ownBlow(c);
