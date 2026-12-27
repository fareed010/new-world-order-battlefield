/** The Air and Missile Forces' program: strikes that are expected to get through, a patrol, eyes, and stores that stay full. */
import { CHAIR_AIR, FLIGHTS, STOCK_IDS, chairIndex, priceOf, type StockId } from '@/config/theatre';
import type { TilePos } from '@/shared/types';
import type { Entity } from '../../types';
import { loadOf } from '../../theatre/flights';
import { asked, build, distSq, idle, isOpen, isUp, near, nearest, own, tileOf } from './field';
import type { ChairContext } from './index';
import { PRIZES, flyingTo, planStrike, sendPart } from './strike';

/** An attack goes when it should take this much of its target; after WAIT_TICKS without one, less will do. */
const WORTH_PCT = 45;
const LAST_PCT = 15;
const WAIT_TICKS = 900;
/** What somebody asked for goes when it takes this much, or at all when the request is this old. */
const ASKED_PCT = 25;
const REQUEST_LATE_TICKS = 700;
/** For this long after the first weapon the others join it. */
const JOIN_TICKS = 100;
const REST_TICKS = 120;
/** For so long before a great strike the launchers stay loaded, and so long it may wait for its target to be found. */
export const SAVE_TICKS = 800;
const ASKED_WHILE_SAVING_PCT = 30;
const HUNT_WAITS_TICKS = 700;
const HUNT_EVERY_TICKS = 4_200;
/** Once a people is this near to giving up both sides save for one last great strike after another. */
const LAST_WILL = 350;
const LAST_EVERY_TICKS = 2_000;
/** Of a base a great strike should take this much. At a carrier everything flies as soon as it is so many munitions, or fewer after a while: boats attack it at the same time. */
const HUNT_PCT = 8;
const HUNT_WAVE = 14;
const HUNT_WAVE_LATE = 6;
const HUNT_LATE_TICKS = 400;
/** Launchers further from the carrier than this drive closer before a great strike. */
const CLOSE_TILES = 115;
const PATROL_SIZE = 3;
const SHIPS_COVERED = 2;
const LAUNCHERS = ['ballistic_launcher', 'drone_launcher', 'cruise_launcher'] as const;
const LAUNCHERS_WANTED = 8;
/** With so many missiles in store, launchers for them come before anything else, up to so many. */
const IDLE_MISSILES = 8;
const BALLISTIC_WANTED = 4;

/** Whether ballistic missiles lie in store because there is not enough to launch them from. */
export function launchersShort({ sim, view, nationId }: Pick<ChairContext, 'sim' | 'view' | 'nationId'>): boolean {
  if (view.stock.ballistic < IDLE_MISSILES || !view.def.sides[view.side].arms.includes('ballistic')) return false;
  const own = sim.state.entities.filter((e) => e.ownerId === nationId && e.hp > 0);
  return own.reduce((n, e) => n + (e.typeId === 'ballistic_launcher' ? 1 : e.productionQueue.filter((t) => t === 'ballistic_launcher').length), 0) < BALLISTIC_WANTED;
}

export function thinkAir(ctx: ChairContext): void {
  if (Math.min(...ctx.view.will) < LAST_WILL && ctx.plan.huntAt > ctx.view.tick + LAST_EVERY_TICKS) ctx.plan.huntAt = ctx.view.tick + LAST_EVERY_TICKS;
  const mine = own(ctx);
  const sources = mine.filter((e) => e.load && isUp(e));
  strikes(ctx, sources.filter((e) => !e.naval || e.typeId === 'carrier'));
  patrol(ctx, sources, mine);
  scout(ctx, sources);
  for (const e of mine) if ((e.exposedUntil ?? 0) > ctx.view.tick && !e.naval && idle(e)) moveAway(ctx, e);
  if (isHunting(ctx) && hasCarrier(ctx)) closeIn(ctx, mine);
  buy(ctx, sources, mine);
}

/** Launchers that cannot reach the carrier drive to the nearest own base from where they can. */
function closeIn(ctx: ChairContext, mine: readonly Entity[]): void {
  const prey = carrierAt(ctx);
  if (!prey) return;
  const bases = mine.filter((e) => e.kind === 'structure' && distSq(tileOf(e), prey) <= CLOSE_TILES ** 2).map(tileOf);
  for (const e of mine) {
    if ((e.typeId !== 'drone_launcher' && e.typeId !== 'cruise_launcher') || !idle(e) || distSq(tileOf(e), prey) <= CLOSE_TILES ** 2) continue;
    const to = nearest(tileOf(e), bases.filter((b) => ctx.sim.sameGroundRegion(tileOf(e), { x: b.x, y: b.y + 3 })));
    if (to) ctx.issue({ type: 'MOVE', unitIds: [e.id], target: { x: to.x, y: to.y + 3 } });
  }
}

function strikes(ctx: ChairContext, sources: readonly Entity[]): void {
  const { view, plan, sharePct } = ctx;
  if (plan.targetId !== null && view.tick - plan.tick <= JOIN_TICKS) {
    const going = flyingTo(view, plan.targetId);
    if (!going.length) return;
    const more = planStrike(ctx, sources, plan.hunting ? 100 : sharePct, 1, { id: plan.targetId, all: plan.hunting, not: going.map((f) => f.kind as StockId) });
    for (const part of more?.parts ?? []) sendPart(ctx, more!, part, going[0].id);
    return;
  }
  const at = asked(view, CHAIR_AIR, 'strike', plan.tick);
  if (plan.huntAt >= 0 && view.tick >= plan.huntAt - SAVE_TICKS) {
    if (view.tick >= plan.huntAt) return hunt(ctx, sources);
    // A request is answered, but with a part of it: the rest stays for the great strike.
    const some = at && planStrike(ctx, sources, ASKED_WHILE_SAVING_PCT, 1, { at });
    if (some) {
      sendPart(ctx, some, some.parts[0]);
      plan.tick = view.tick;
    }
    return;
  }
  if (!at && plan.tick >= 0 && view.tick - plan.tick < REST_TICKS) return;
  const least = view.tick - Math.max(0, plan.tick) > WAIT_TICKS ? LAST_PCT : WORTH_PCT;
  // A request waits until it is worth a salvo, unless it is about to lapse.
  const late = view.requests.some((r) => r.chair === CHAIR_AIR && view.tick - r.tick >= REQUEST_LATE_TICKS);
  const best = (at && planStrike(ctx, sources, sharePct, late ? 1 : ASKED_PCT, { at })) || planStrike(ctx, sources, sharePct, least);
  if (!best) return;
  // The slowest first; the others are sent to arrive with it.
  sendPart(ctx, best, best.parts[0]);
  plan.targetId = best.target.id;
  plan.tick = view.tick;
  plan.hunting = false;
}

/** Everything at once at what decides a war: the carrier when somebody knows where it is, else the next best. */
function hunt(ctx: ChairContext, sources: readonly Entity[]): void {
  const { view, plan } = ctx;
  const waited = view.tick - plan.huntAt;
  const wave = planStrike(ctx, sources, 100, 0, { types: ['carrier'], all: true });
  const size = wave?.parts.reduce((n, p) => n + p.count, 0) ?? 0;
  const best = (size >= (waited >= HUNT_LATE_TICKS ? HUNT_WAVE_LATE : HUNT_WAVE) ? wave : null) ?? (waited >= HUNT_WAITS_TICKS || !hasCarrier(ctx) ? planStrike(ctx, sources, 100, HUNT_PCT, { types: PRIZES }) : null);
  if (best) {
    sendPart(ctx, best, best.parts[0]);
    plan.targetId = best.target.id;
    plan.tick = view.tick;
    plan.hunting = true;
  } else if (waited < HUNT_WAITS_TICKS) return;
  plan.huntAt = view.tick + (Math.min(...view.will) < LAST_WILL ? LAST_EVERY_TICKS : HUNT_EVERY_TICKS);
}

/** Whether the enemy came with one: that is no secret. */
export const hasCarrier = ({ view }: ChairContext): boolean => view.def.sides[1 - view.side].units.some((u) => u.typeId === 'carrier');

/** Where it was last seen, or else where it came from. */
export function carrierAt({ view }: ChairContext): TilePos | null {
  const c = view.contacts.find((o) => o.typeId === 'carrier') ?? view.def.sides[1 - view.side].units.find((u) => u.typeId === 'carrier');
  return c ? { x: c.x, y: c.y } : null;
}

/** A great strike is being prepared, and its target must be found. */
export const isHunting = ({ view, plan }: ChairContext): boolean => plan.huntAt >= 0 && view.tick >= plan.huntAt - 2 * SAVE_TICKS;

function patrol(ctx: ChairContext, sources: readonly Entity[], mine: readonly Entity[]): void {
  const { view } = ctx;
  const wish = asked(view, CHAIR_AIR, 'cover');
  const flying = view.flights.filter((f) => f.own && f.kind === 'fighter' && f.phase !== 'back');
  // Ships that hold a lane against the enemy have fighters over them, besides those at home.
  const lane = view.def.lanes[0];
  const out = mine.filter((e) => e.naval && e.typeId !== 'carrier' && near(tileOf(e), lane, lane.radius)).length >= SHIPS_COVERED;
  if (out && !wish && !flying.some((f) => near(f.target, lane, lane.radius))) return send(ctx, sources, 'fighter', PATROL_SIZE, { x: lane.x, y: lane.y });
  if (flying.some((f) => !out || !near(f.target, lane, lane.radius))) return;
  const guarded = mine.find((e) => e.typeId === 'carrier') ?? mine.find((e) => e.typeId === 'command_centre') ?? mine.find((e) => e.typeId === 'fleet_anchorage');
  const target = wish ?? (guarded && tileOf(guarded));
  if (target) send(ctx, sources, 'fighter', PATROL_SIZE, target);
}

/** Reconnaissance over what the last strike hit, over the strait, or over a garrison whose launchers hide. */
function scout(ctx: ChairContext, sources: readonly Entity[]): void {
  const { view, rng } = ctx;
  if (view.flights.some((f) => f.own && f.kind === 'recon_drone' && f.phase !== 'back')) return;
  const places: TilePos[] = view.contacts.filter((c) => c.typeId === 'missile_garrison' || c.typeId === 'naval_base' || c.typeId === 'fleet_anchorage' || c.typeId === 'carrier' || c.id === ctx.plan.targetId);
  const lane = view.def.lanes[0];
  const prize = isHunting(ctx) ? carrierAt(ctx) : null;
  // Who closes the strait must be seen before he can be driven out of it.
  const list = prize ? [prize] : view.lanes[0].closed[view.side] ? [{ x: lane.x, y: lane.y }] : [...places, { x: lane.x, y: lane.y }];
  send(ctx, sources, 'recon_drone', 1, list[rng.nextInt(list.length)]);
}

function send(ctx: ChairContext, sources: readonly Entity[], weapon: StockId, count: number, target: TilePos): void {
  const able = sources.filter((e) => loadOf(e, weapon) > 0 && distSq(tileOf(e), target) <= FLIGHTS[weapon].rangeTiles ** 2);
  const from = able.sort((a, b) => distSq(tileOf(a), target) - distSq(tileOf(b), target) || a.id - b.id)[0];
  if (from) ctx.issue({ type: 'LAUNCH', sourceIds: [from.id], weapon, count, target: { x: target.x, y: target.y } });
}

/** A launcher that gave itself away drives 6 to 12 tiles off. */
function moveAway(ctx: ChairContext, e: Entity): void {
  const { rng, sim } = ctx;
  const at = tileOf(e);
  const step = () => (6 + rng.nextInt(3)) * (rng.nextInt(2) ? 1 : -1);
  let to = at;
  for (let i = 0; i < 4 && (to === at || !isOpen(ctx, to)); i++) to = { x: Math.max(1, Math.min(sim.state.width - 2, at.x + step())), y: Math.max(1, Math.min(sim.state.height - 2, at.y + step())) };
  if (isOpen(ctx, to)) ctx.issue({ type: 'MOVE', unitIds: [e.id], target: to });
}

/** The store of the kind that is shortest, measured by what the sources can hold; a lost launcher now and then. */
function buy(ctx: ChairContext, sources: readonly Entity[], mine: readonly Entity[]): void {
  const { view, sim, nationId } = ctx;
  const purse = view.purses[chairIndex(CHAIR_AIR)];
  const { techTree } = sim.getPlayer(nationId);
  if (launchersShort(ctx) && mine.some((e) => isUp(e) && e.productionQueue.length === 0 && sim.producedAt(sim.getPlayer(nationId), e).includes('ballistic_launcher'))) {
    if (purse >= techTree.units.ballistic_launcher.cost) build(ctx, 'ballistic_launcher', hasCarrier(ctx) ? carrierAt(ctx) : null);
    return;
  }
  const launchers = mine.filter((e) => (LAUNCHERS as readonly string[]).includes(e.typeId));
  if (launchers.length < LAUNCHERS_WANTED) {
    const next = LAUNCHERS.reduce((a, b) => (launchers.filter((e) => e.typeId === b).length < launchers.filter((e) => e.typeId === a).length ? b : a));
    if (purse >= techTree.units[next].cost + 600 && build(ctx, next, hasCarrier(ctx) ? carrierAt(ctx) : null)) return;
  }
  let want: StockId | null = null;
  let least = 100;
  // For a great strike only what flies into the target.
  const saving = ctx.plan.huntAt >= 0 && view.tick >= ctx.plan.huntAt - SAVE_TICKS;
  const spec = view.def.sides[view.side];
  for (const id of STOCK_IDS) {
    if (!spec.arms.includes(id) || (saving && (FLIGHTS[id].damage === 0 || FLIGHTS[id].crewed))) continue;
    const room = sources.reduce((n, e) => n + (sim.getUnitDef(e)?.launches?.[id] ?? sim.getStructureDef(e)?.launches?.[id] ?? 0), 0);
    if (room === 0) continue;
    const loaded = sources.reduce((n, e) => n + loadOf(e, id), 0);
    const away = view.returning.filter((r) => r.item === id).reduce((n, r) => n + r.count, 0) + view.flights.filter((f) => f.own && f.kind === id && FLIGHTS[id].turnaroundTicks).reduce((n, f) => n + f.count, 0);
    const full = Math.floor(((view.stock[id] + loaded + away) * 100) / Math.min(room, FLIGHTS[id].crewed ? 14 : 48));
    if (full >= least) continue;
    least = full;
    want = id;
  }
  if (!want) return;
  const count = Math.min(6, Math.floor(purse / priceOf(spec, want)));
  if (count > 0) ctx.issue({ type: 'BUY', item: want, count });
}
