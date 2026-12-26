/** The Air and Missile Forces' program: strikes that are expected to get through, a patrol, eyes, and stores that stay full. */
import { CHAIR_AIR, FLIGHTS, STOCK, STOCK_IDS, chairIndex, type StockId } from '@/config/theatre';
import type { TilePos } from '@/shared/types';
import type { Entity } from '../../types';
import { loadOf } from '../../theatre/flights';
import { asked, build, distSq, idle, isOpen, isUp, own, tileOf } from './field';
import type { ChairContext } from './index';
import { flyingTo, planStrike, sendPart } from './strike';

/** An attack goes when it should take this much of its target; after WAIT_TICKS without one, less will do. */
const WORTH_PCT = 45;
const LAST_PCT = 15;
const WAIT_TICKS = 900;
/** For this long after the first weapon the others join it. */
const JOIN_TICKS = 100;
const REST_TICKS = 120;
const PATROL_SIZE = 3;
const LAUNCHERS = ['ballistic_launcher', 'drone_launcher', 'cruise_launcher'] as const;
const LAUNCHERS_WANTED = 8;

export function thinkAir(ctx: ChairContext): void {
  const mine = own(ctx);
  const sources = mine.filter((e) => e.load && isUp(e));
  strikes(ctx, sources.filter((e) => !e.naval || e.typeId === 'carrier'));
  patrol(ctx, sources, mine);
  scout(ctx, sources);
  for (const e of mine) if ((e.exposedUntil ?? 0) > ctx.view.tick && !e.naval && idle(e)) moveAway(ctx, e);
  buy(ctx, sources, mine);
}

function strikes(ctx: ChairContext, sources: readonly Entity[]): void {
  const { view, plan, sharePct } = ctx;
  if (plan.targetId !== null && view.tick - plan.tick <= JOIN_TICKS) {
    const going = flyingTo(view, plan.targetId);
    if (!going.length) return;
    const more = planStrike(ctx, sources, sharePct, 1, { id: plan.targetId, not: going.map((f) => f.kind as StockId) });
    for (const part of more?.parts ?? []) sendPart(ctx, more!, part, going[0].id);
    return;
  }
  const at = asked(view, CHAIR_AIR, 'strike');
  if (!at && plan.tick >= 0 && view.tick - plan.tick < REST_TICKS) return;
  const least = view.tick - Math.max(0, plan.tick) > WAIT_TICKS ? LAST_PCT : WORTH_PCT;
  const best = (at && planStrike(ctx, sources, sharePct, 1, { at })) || planStrike(ctx, sources, sharePct, least);
  if (!best) return;
  // The slowest first; the others are sent to arrive with it.
  sendPart(ctx, best, best.parts[0]);
  plan.targetId = best.target.id;
  plan.tick = view.tick;
}

function patrol(ctx: ChairContext, sources: readonly Entity[], mine: readonly Entity[]): void {
  const { view } = ctx;
  const wish = asked(view, CHAIR_AIR, 'cover');
  if (view.flights.some((f) => f.own && f.kind === 'fighter' && f.phase !== 'back')) return;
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
  const list = [...places, { x: lane.x, y: lane.y }];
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
  const launchers = mine.filter((e) => (LAUNCHERS as readonly string[]).includes(e.typeId));
  if (launchers.length < LAUNCHERS_WANTED) {
    const next = LAUNCHERS.reduce((a, b) => (launchers.filter((e) => e.typeId === b).length < launchers.filter((e) => e.typeId === a).length ? b : a));
    if (purse >= techTree.units[next].cost + 600 && build(ctx, next)) return;
  }
  let want: StockId | null = null;
  let least = 100;
  for (const id of STOCK_IDS) {
    if (!FLIGHTS[id]) continue;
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
  const count = Math.min(6, Math.floor(purse / STOCK[want].cost));
  if (count > 0) ctx.issue({ type: 'BUY', item: want, count });
}
