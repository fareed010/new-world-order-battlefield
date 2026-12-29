/** The Navy's program: one group holds the lane that matters, one stays with the carrier; damaged ships go home, and mines help the weaker. */
import { AIM_COUNT_FROM_TICK, CHAIR_NAVY, LANE_WEIGHTS, MINES, SONAR, chairIndex, priceOf } from '@/config/theatre';
import type { EntityId, TilePos } from '@/shared/types';
import type { Entity } from '../../types';
import { loadOf } from '../../theatre/flights';
import { may } from './court';
import { asked, build, idle, isUp, near, nearest, own, seaNear, tileOf } from './field';
import type { ChairContext } from './index';
import { SAVE_TICKS, hasCarrier } from './air';
import { flyingTo, planStrike, sendPart } from './strike';

/** A ship under this goes home while it can still get there. */
const RETREAT_PCT = 60;
const MENDED_PCT = 90;
/** The carrier keeps this far from launchers it knows of. */
const CARRIER_KEEPS_TILES = 40;
const NAVY_REST_TICKS = 700;
const JOIN_TICKS = 200;
/** The fleet is brought back to what the side began with before anything else is bought, and never beyond this. */
const SHIPS_WANTED = 9;
/** Boats every fleet should have, also one that began without. */
const BOATS_LEAST = 2;
const MISSILES_LEAST = 2;
const WORTH_PCT = 30;
/** A group with this much of the strength it knows of in the lane goes in: it brings missiles, and fighters over it. */
const RISK_PCT = 70;
/** No mines in the first minutes: they would lie there before anybody could be in the lane. */
const MINES_FROM_TICK = AIM_COUNT_FROM_TICK;
/** Boats that go for a ship while the missiles keep it busy, and how far. */
const PACK = 5;
const GATHER_TILES = 12;
const PACK_TILES = 70;

export function thinkNavy(ctx: ChairContext): void {
  const ships = own(ctx).filter((e) => e.naval && LANE_WEIGHTS[e.typeId]);
  const yards = own(ctx).filter((e) => e.kind === 'structure' && ctx.sim.getStructureDef(e)?.repairsUnitsTiles).map((e) => ({ ...tileOf(e), e }));
  const away = new Set<EntityId>();
  for (const s of ships) {
    const at = tileOf(s);
    const yard = nearest(at, yards);
    if (!yard) continue;
    const there = near(at, yard, 6);
    if (s.hp * 100 >= s.maxHp * (there ? MENDED_PCT : RETREAT_PCT)) continue;
    away.add(s.id);
    if (!there && idleOrFar(s, yard)) go(ctx, [s], yard, 5, false);
  }
  const fit = ships.filter((s) => !away.has(s.id));
  stations(ctx, fit);
  strikes(ctx, fit);
  mines(ctx, fit);
  listen(ctx, fit);
  spend(ctx, ships);
}

const idleOrFar = (s: Entity, to: Readonly<TilePos>): boolean => !s.drive && (idle(s) || !s.moveTarget || !near(s.moveTarget, to, 8));

function go(ctx: ChairContext, ships: readonly Entity[], place: Readonly<TilePos>, radius: number, attackMove: boolean): void {
  const to = seaNear(ctx, place, radius);
  if (to && ships.length) ctx.issue({ type: 'MOVE', unitIds: ships.map((s) => s.id), target: to, attackMove });
}

function stations(ctx: ChairContext, ships: readonly Entity[]): void {
  const { view, plan } = ctx;
  const carrier = ships.find((s) => s.typeId === 'carrier');
  const escort = carrier && nearest(tileOf(carrier), ships.filter((s) => s.typeId === 'destroyer').map((e) => ({ ...tileOf(e), e })))?.e;
  if (carrier) {
    const at = tileOf(carrier);
    const danger = view.contacts.filter((c) => c.typeId.endsWith('_launcher') && near(c, at, CARRIER_KEEPS_TILES));
    const home = view.def.sides[view.side].home;
    const station = view.def.sides[view.side].units.find((u) => u.typeId === 'carrier') ?? home;
    const place = danger.length ? home : station;
    if (idle(carrier) && !near(at, place, 12)) go(ctx, [carrier], place, 8, false);
    if (escort && idle(escort) && !near(tileOf(escort), at, 8)) go(ctx, [escort], at, 4, true);
  }
  const pack = packOf(ctx, ships);
  // Submarines are no part of a line of battle: they wait until somebody has to be stopped.
  const subs = ships.filter((s) => s.typeId === 'submarine' && !pack.includes(s));
  const group = ships.filter((s) => s !== carrier && s !== escort && !pack.includes(s) && !(carrier && subs.includes(s)));
  const wish = asked(view, CHAIR_NAVY, 'hold') ?? asked(view, CHAIR_NAVY, 'cover');
  // An enemy whose war may be about the strait is met there, whatever the own aim is.
  const wanted = plan.aim === 'strait' || plan.aim === 'blockade' || plan.aim === 'foothold' || view.def.sides[1 - view.side].aims[0] === 'strait';
  const seaAim = view.tick >= plan.sails && wanted;
  const income = view.def.sides[view.side].exports[0]?.laneId;
  // Whose trade goes through another lane guards that one, unless the strait is what the war is about or the enemy is taking it.
  const lane = seaAim || view.foeAim?.id === 'strait' ? view.def.lanes[0] : (view.def.lanes.find((l) => l.id === income) ?? view.def.lanes[0]);
  const place = wish ?? lane;
  // Together or not at all: the group gathers before it enters a lane the enemy may hold.
  const strength = group.reduce((n, s) => n + LANE_WEIGHTS[s.typeId], 0);
  const known = view.contacts.filter((c) => near(c, place, lane.radius + 4)).reduce((n, c) => n + (LANE_WEIGHTS[c.typeId] ?? 0), 0);
  // That a lane is closed says how much is there at least, seen or not.
  const enemy = Math.max(known, view.lanes.find((l) => l.id === lane.id)!.forces[1 - view.side].ships);
  if (!wish && strength * 100 < enemy * RISK_PCT) {
    // A submarine slips in where the group cannot go: while it is there nobody's clock runs. That is worth a boat once his clock is known to run.
    if (view.foeAim?.id === 'strait' && view.lanes[0].closed[view.side]) go(ctx, subs.filter((s) => idle(s) && !near(tileOf(s), place, lane.radius - 1)).slice(0, 1), place, lane.radius - 2, false);
    return;
  }
  const cleared = sweep(ctx, group, place, lane.radius);
  const late = group.filter((s) => s !== cleared && idle(s) && !near(tileOf(s), place, Math.max(3, lane.radius - 2)));
  if (!late.length) return;
  // One by one they would only feed the enemy: those that stand together go when they are strong enough with those who are there.
  const sum = (list: readonly Entity[]) => list.reduce((n, s) => n + LANE_WEIGHTS[s.typeId], 0);
  const there = group.filter((s) => near(tileOf(s), place, lane.radius + 4));
  const squad = late.filter((s) => near(tileOf(s), tileOf(late[0]), GATHER_TILES));
  if (wish || sum([...squad, ...there]) * 100 >= enemy * RISK_PCT) return go(ctx, squad, place, 3, true);
  const port = nearest(place, own(ctx).filter((e) => (e.typeId === 'naval_base' || e.typeId === 'fleet_anchorage') && isUp(e) && !near(tileOf(e), place, lane.radius + 4)).map(tileOf));
  if (port) go(ctx, late.filter((s) => !near(tileOf(s), port, GATHER_TILES)), port, 5, false);
}

/** A destroyer lies beside the nearest enemy minefield in the lane until it is gone. */
function sweep(ctx: ChairContext, group: readonly Entity[], place: Readonly<TilePos>, radius: number): Entity | null {
  const { view } = ctx;
  const sweepers = group.filter((s) => s.typeId === 'destroyer');
  const field = nearest(place, view.minefields.filter((m) => m.side !== view.side && near(m, place, radius)));
  if (!field || !sweepers.length) return null;
  const ship = nearest(field, sweepers.map((e) => ({ ...tileOf(e), e })))!.e;
  if (idle(ship) && !near(tileOf(ship), field, MINES.sweepTiles - 1)) go(ctx, [ship], field, MINES.sweepTiles - 1, false);
  return ship;
}

/** The boats that attack the ship a great strike is flying to. */
function packOf(ctx: ChairContext, ships: readonly Entity[]): readonly Entity[] {
  const { view, plan } = ctx;
  if (!plan.hunting || !hasCarrier(ctx) || plan.targetId === null || !flyingTo(view, plan.targetId).length) return [];
  const prey = view.contacts.find((c) => c.id === plan.targetId && c.typeId === 'carrier');
  if (!prey) return [];
  const boats = ships.filter((s) => (s.typeId === 'missile_boat' || s.typeId === 'submarine') && near(tileOf(s), prey, PACK_TILES)).slice(0, PACK);
  const to = seaNear(ctx, prey, 3);
  if (boats.length < 2 || !to) return [];
  const late = boats.filter((s) => !s.moveTarget || !near(s.moveTarget, to, 5));
  if (late.length) ctx.issue({ type: 'MOVE', unitIds: late.map((s) => s.id), target: to, attackMove: true });
  return boats;
}

function strikes(ctx: ChairContext, ships: readonly Entity[]): void {
  const { view, plan, sharePct } = ctx;
  const sources = ships.filter((s) => s.typeId !== 'carrier' && loadOf(s, 'cruise') > 0);
  if (!sources.length) return;
  // With the Air Forces when they are striking ...
  if (plan.targetId !== null && view.tick - plan.tick <= JOIN_TICKS && plan.navyTick < plan.tick) {
    const going = flyingTo(view, plan.targetId);
    const join = going.length ? planStrike(ctx, sources, plan.hunting ? 100 : sharePct, 1, { id: plan.targetId, all: plan.hunting }) : null;
    if (join) {
      for (const part of join.parts) sendPart(ctx, join, part, going[0].id);
      plan.navyTick = view.tick;
      return;
    }
  }
  // ... or alone, when they are not.
  const at = asked(view, CHAIR_NAVY, 'strike', plan.navyTick);
  // What the ships carry goes with the next great strike.
  if (!at && plan.huntAt >= 0 && view.tick >= plan.huntAt - SAVE_TICKS) return;
  if (!at && plan.navyTick >= 0 && view.tick - plan.navyTick < NAVY_REST_TICKS) return;
  const best = (at && planStrike(ctx, sources, sharePct, 1, { at })) || planStrike(ctx, sources, sharePct, WORTH_PCT);
  if (!best) return;
  for (const part of best.parts) sendPart(ctx, best, part);
  plan.navyTick = view.tick;
}

/** Where a submarine may hide: beside the ships that stand in a lane first, then beside each of the others in turn. */
function listen(ctx: ChairContext, ships: readonly Entity[]): void {
  const { view } = ctx;
  const lane = view.def.lanes[0];
  const last = view.contacts.filter((c) => c.typeId === 'submarine');
  // Before the first tick there is nothing to take turns by.
  const turn = Math.max(0, Math.floor(view.tick / SONAR.ticks));
  const places = [...last, ...(ships.some((s) => near(tileOf(s), lane, SONAR.withinTiles)) ? [lane] : []), ...ships.map((_, i) => tileOf(ships[(turn + i) % ships.length]))];
  for (const { x, y } of places) {
    const order = { type: 'RUN_OP', op: 'sonar', target: { x, y } } as const;
    if (view.watches.some((w) => near(w, order.target, w.radiusTiles - 2)) || !may(ctx, order)) continue;
    return ctx.issue(order);
  }
}

/** Fields in the strait, when it is the aim or the enemy has closed it. */
function mines(ctx: ChairContext, ships: readonly Entity[]): void {
  const { view, plan, rng } = ctx;
  if (view.tick < MINES_FROM_TICK) return;
  if (plan.aim !== 'strait' && plan.aim !== 'blockade' && !view.lanes[0].closed[view.side]) return;
  const boats = ships.filter((s) => s.typeId === MINES.layer && idle(s));
  const lane = view.def.lanes[0];
  const laid = view.minefields.filter((m) => m.side === view.side && near(m, lane, lane.radius)).length;
  if (!boats.length || laid >= 3 || view.purses[chairIndex(CHAIR_NAVY)] < MINES.cost + 100) return;
  if (ships.some((s) => s.typeId === 'carrier')) return;
  const target = seaNear(ctx, { x: lane.x + rng.nextInt(7) - 3, y: lane.y + rng.nextInt(7) - 3 }, 2);
  if (target) ctx.issue({ type: 'LAY_MINES', unitIds: boats.map((b) => b.id), target });
}

/** The kind of warship the side misses most of those it began with, or null while the fleet is whole. */
export function shipWanted({ view, sim, nationId }: ChairContext, ships: readonly Entity[]): string | null {
  if (ships.length >= SHIPS_WANTED) return null;
  const coming = sim.state.entities.flatMap((e) => (e.ownerId === nationId ? e.productionQueue : []));
  const began = new Map<string, number>();
  for (const u of view.def.sides[view.side].units) if (LANE_WEIGHTS[u.typeId] && u.typeId !== 'carrier') began.set(u.typeId, (began.get(u.typeId) ?? 0) + u.count);
  began.set('missile_boat', Math.max(BOATS_LEAST, began.get('missile_boat') ?? 0));
  let best: string | null = null;
  let most = 0;
  for (const [typeId, count] of began) {
    const have = ships.filter((s) => s.typeId === typeId).length + coming.filter((t) => t === typeId).length;
    const missing = Math.floor(((count - have) * 100) / count);
    if (missing > most) [best, most] = [typeId, missing];
  }
  return best;
}

function spend(ctx: ChairContext, ships: readonly Entity[]): void {
  const { view, sim, nationId } = ctx;
  const purse = view.purses[chairIndex(CHAIR_NAVY)];
  const { units } = sim.getPlayer(nationId).techTree;
  const next = shipWanted(ctx, ships);
  if (next && purse >= units[next].cost && build(ctx, next, view.def.sides[view.side].offMap ? null : view.def.lanes[0])) return;
  // What is saved for a ship is not spent on missiles.
  const spare = purse - (next ? units[next].cost : 0);
  const launches = ships.some((s) => s.typeId === 'destroyer' || s.typeId === 'submarine');
  if (launches && view.stock.cruise < 4 && spare >= priceOf(view.def.sides[view.side], 'cruise') * MISSILES_LEAST) ctx.issue({ type: 'BUY', item: 'cruise', count: MISSILES_LEAST });
}
