/** The Ground Forces' program: posts and bases are guarded, lost posts are retaken, and a landing goes to the enemy's coast. */
import { CHAIR_GROUND, SHORE, TROOPS_MEND, chairIndex } from '@/config/theatre';
import type { EntityId, TilePos, UnitTypeId } from '@/shared/types';
import { isTerrainNavigable, type Entity } from '../../types';
import { asked, build, distSq, idle, isOpen, near, nearest, own, seaNear, stateOf, tileOf } from './field';
import { may } from './court';
import { huntCrews, isTeam, thinkDrones } from './drones';
import type { ChairContext } from './index';

const GUARDS = 2;
/** Guards come from no further than this. */
const GUARD_TILES = 45;
const POST_TILES = 3;
/** Troops this near the base of a host count as its garrison. */
const HOST_TILES = 8;
const HOST_FROM_TILES = 80;
/** Troops this near the chosen ground hold the shore of the strait. */
const SHORE_TILES = 3;
const MEND_UNDER_PCT = 85;
/** Who mends a base comes from no further than this. */
const MEND_TILES = 14;
const ARMY_WANTED = 26;
/** What the army is made of, in parts. The scout and the main tank are where the two sides differ (SIDE_NUMBERS): without them nobody would meet those. */
const ARMY_MIX: readonly (readonly [UnitTypeId, number])[] = [['light_tank', 3], ['rocket_trooper', 3], ['rifleman', 3], ['heavy_tank', 2], ['recon_buggy', 1]];
/** So many of these also in an army that is large enough, as the guard of its capital: who begins with a crowd of riflemen would never train one. At the strait they shot the other side's fleet from the shore, and Iran won 84 of 100 wars. */
const ARMOUR_LEAST: readonly (readonly [UnitTypeId, number])[] = [['heavy_tank', 3], ['recon_buggy', 2]];
const LANDINGS_WANTED = 2;
/** Troops a transport takes aboard for a second landing, the fewest worth it, and how far off they may stand. */
const WAVE = 5;
const WAVE_LEAST = 3;
const PICKUP_TILES = 40;
/** A landing goes ashore within this many tiles of what it is for. */
const BEACH_TILES = 6;

export function thinkGround(ctx: ChairContext): void {
  const { sim, view, plan } = ctx;
  const mine = own(ctx);
  const posts = sim.state.entities.filter((e) => e.typeId === 'sea_post').map((e) => ({ ...tileOf(e), mine: e.ownerId === ctx.nationId, id: e.id }));
  const troops = mine.filter((e) => e.kind === 'unit' && !e.naval && e.layer === 'ground' && !e.load && !isTeam(ctx, e));
  const ships = mine.filter((e) => e.typeId === 'hover_transport');
  // Without a base in reach on land, whoever comes over the sea fights by landing.
  const lands = plan.aim === 'foothold' || (view.def.sides[view.side].offMap && !mine.some((e) => e.typeId === 'army_base' || e.typeId === 'forward_base'));

  const hosts = view.states.filter((n) => n.grant[view.side] >= 2).flatMap((n) => view.def.sites.filter((q) => q.stateId === n.id && q.owner === null && (q.typeId === 'air_base' || q.typeId === 'army_base' || q.typeId === 'naval_base')).slice(0, 1));
  const shore = shoreOf(ctx, troops);
  const bare = hosts.filter((h) => troops.filter((e) => near(tileOf(e), h, HOST_TILES)).length < GUARDS);

  const post = plan.aim === 'foothold' && !posts.some((p) => p.mine) ? landingPlace(ctx, posts, ships) : null;
  const goal = asked(view, CHAIR_GROUND, 'land') ?? post ?? (shore && troops.filter((e) => near(tileOf(e), shore, SHORE_TILES)).length < SHORE.units * SHORE.most && seaNear(ctx, shore, 3) ? shore : null) ?? bare.find((h) => seaNear(ctx, h, HOST_TILES)) ?? (lands || view.foeAim?.id === 'foothold' ? landingPlace(ctx, posts, ships) : null);
  for (const ship of ships) if (!(post && embark(ctx, ship, troops))) sail(ctx, ship, goal);

  const busy = new Set<EntityId>();
  // Troops mend a base they stand beside: what is hit hardest and worth most first.
  const need = (e: Entity) => (ctx.sim.getStructureDef(e)?.cost ?? 0) * (1 - e.hp / e.maxHp);
  const broken = mine.filter((e) => e.kind === 'structure' && e.complete && e.hp * 100 < e.maxHp * MEND_UNDER_PCT).sort((a, b) => need(b) - need(a) || a.id - b.id).map((e) => ({ ...tileOf(e), mine: true, within: TROOPS_MEND.withinTiles - 1, from: MEND_TILES }));
  const wish = asked(view, CHAIR_GROUND, 'hold');
  const places: (TilePos & { mine: boolean; within?: number; count?: number; from?: number })[] = [...(wish ? [{ ...wish, mine: true }] : []), ...(shore ? [{ ...shore, mine: true, within: SHORE_TILES, count: SHORE.units * SHORE.most }] : []), ...posts, ...hosts.map(({ x, y }) => ({ x, y, mine: true, within: HOST_TILES, from: HOST_FROM_TILES })), ...broken];
  for (const p of places) {
    // Whoever is on the way there counts as there.
    const there = troops.filter((e) => near(tileOf(e), p, p.within ?? POST_TILES) || (e.moveTarget && !busy.has(e.id) && near(e.moveTarget, p, p.within ?? POST_TILES)));
    there.forEach((e) => busy.add(e.id));
    const count = p.count ?? GUARDS;
    if (there.length >= count) continue;
    const free = troops.filter((e) => !busy.has(e.id) && idle(e) && near(tileOf(e), p, p.from ?? GUARD_TILES) && beside(ctx, tileOf(e), p) && isWelcome(ctx, tileOf(e), p));
    const send = free
      .map((e) => ({ ...tileOf(e), e }))
      .sort((a, b) => (a.x - p.x) ** 2 + (a.y - p.y) ** 2 - (b.x - p.x) ** 2 - (b.y - p.y) ** 2 || a.e.id - b.e.id)
      .slice(0, count - there.length);
    if (!send.length) continue;
    send.forEach((o) => busy.add(o.e.id));
    ctx.issue({ type: 'MOVE', unitIds: send.map((o) => o.e.id), target: { x: p.x, y: p.y }, attackMove: true });
  }

  // Whoever stands where he is not wanted costs goodwill with every neighbour each few seconds.
  for (const e of troops) {
    const at = tileOf(e);
    if (!idle(e) || busy.has(e.id) || !isForbidden(ctx, at)) continue;
    const out = nearest(at, view.def.sites.filter((q) => isOpen(ctx, q) && beside(ctx, at, q)));
    if (out) ctx.issue({ type: 'MOVE', unitIds: [e.id], target: { x: out.x, y: out.y } });
  }

  // They dig in where they mend something, or else beside what is worth most.
  const stand = [...broken, ...hosts, ...mine.filter((e) => e.kind === 'structure').sort((a, b) => (sim.getStructureDef(b)?.cost ?? 0) - (sim.getStructureDef(a)?.cost ?? 0) || a.id - b.id).map(tileOf)].find((p) => may(ctx, { type: 'RUN_OP', op: 'dig_in', target: { x: p.x, y: p.y } }));
  if (stand) ctx.issue({ type: 'RUN_OP', op: 'dig_in', target: { x: stand.x, y: stand.y } });

  // Volunteers go where fewest stand: to a host first, whose bases they keep open.
  const crowd = (p: TilePos) => troops.filter((e) => near(tileOf(e), p, HOST_TILES)).length;
  const thin = [...hosts, ...mine.filter((e) => e.kind === 'structure' && !e.battery).map(tileOf)].map((p) => ({ x: p.x, y: p.y, n: crowd(p) })).sort((a, b) => a.n - b.n).find((p) => may(ctx, { type: 'RUN_OP', op: 'muster', target: { x: p.x, y: p.y } }));
  if (thin) ctx.issue({ type: 'RUN_OP', op: 'muster', target: { x: thin.x, y: thin.y } });

  // Trucks go to the battery with the fewest interceptors.
  const empty = mine.filter((e) => e.battery && may(ctx, { type: 'RUN_OP', op: 'resupply', targetId: e.id })).sort((a, b) => a.battery!.rounds - b.battery!.rounds || a.id - b.id)[0];
  if (empty) ctx.issue({ type: 'RUN_OP', op: 'resupply', targetId: empty.id });

  huntCrews(ctx, troops.filter((e) => !busy.has(e.id)));
  const purse = view.purses[chairIndex(CHAIR_GROUND)] - thinkDrones(ctx, mine, troops);
  const { units } = sim.getPlayer(ctx.nationId).techTree;
  // A transport that has landed its troops brings no second wave: another one does.
  const loaded = ships.filter((s) => sim.passengersOf(s.id).length > 0);
  if (lands && (ships.length < LANDINGS_WANTED || (plan.aim === 'foothold' && !loaded.length && ships.length < 2 * LANDINGS_WANTED))) {
    if (purse >= units.landing_group.cost) build(ctx, 'landing_group', goal);
    return;
  }
  const large = troops.length >= ARMY_WANTED;
  const next = large ? armourWanted(mine) : troopsWanted(mine);
  if (!next) return;
  if (purse >= units[next].cost + (lands ? units.landing_group.cost : 0)) build(ctx, next, large ? view.def.sides[view.side].home : view.def.lanes[0]);
}

/** Those there and those on order. */
const count = (mine: readonly Entity[], id: UnitTypeId): number => mine.reduce((n, e) => n + (e.kind === 'unit' ? (e.typeId === id ? 1 : 0) : e.productionQueue.filter((q) => q === id).length), 0);

const armourWanted = (mine: readonly Entity[]): UnitTypeId | null => ARMOUR_LEAST.find(([id, least]) => count(mine, id) < least)?.[0] ?? null;

/** What the army lacks most for its mix. */
function troopsWanted(mine: readonly Entity[]): UnitTypeId {
  // a/b < c/d as a*d < c*b: whole numbers only. Among equals the first of the list.
  return ARMY_MIX.map(([id, parts]) => ({ id, parts, n: count(mine, id) })).reduce((a, b) => (b.n * a.parts < a.n * b.parts ? b : a)).id;
}

/** Whether troops at `a` can walk to `b`: a post itself stands in the way, so the ground about it is asked. */
function beside({ sim }: ChairContext, a: TilePos, b: TilePos): boolean {
  for (let y = b.y - 1; y <= b.y + 1; y++) for (let x = b.x - 1; x <= b.x + 1; x++) if (sim.sameGroundRegion(a, { x, y })) return true;
  return false;
}

/** The nearest ground to the strait where the side's troops may stand: what they can walk to, or else what a landing reaches. */
function shoreOf(ctx: ChairContext, troops: readonly Entity[]): TilePos | null {
  const lane = ctx.view.def.lanes[0];
  const r = lane.radius + SHORE.beyondTiles - 1;
  const open: TilePos[] = [];
  for (let y = lane.y - r; y <= lane.y + r; y++)
    for (let x = lane.x - r; x <= lane.x + r; x++) if (distSq({ x, y }, lane) <= r * r && isOpen(ctx, { x, y }) && beside(ctx, { x, y }, { x, y })) open.push({ x, y });
  const from = troops.filter((e) => near(tileOf(e), lane, GUARD_TILES)).map(tileOf);
  return nearest(lane, open.filter((at) => from.some((t) => beside(ctx, t, at)))) ?? nearest(lane, open);
}

/** Ground of a neighbour who did not open his bases. */
const isForbidden = (ctx: ChairContext, at: TilePos): boolean => stateOf(ctx.view, at) !== null && !isOpen(ctx, at);

/** Whether the straight way there stays on land and off the ground of neighbours who did not open their bases. */
function isWelcome(ctx: ChairContext, from: TilePos, to: TilePos): boolean {
  const { width, tiles } = ctx.sim.state;
  const steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
  for (let k = 1; k < steps; k++) {
    const at = { x: from.x + Math.trunc(((to.x - from.x) * k) / steps), y: from.y + Math.trunc(((to.y - from.y) * k) / steps) };
    if (isForbidden(ctx, at) || isTerrainNavigable(tiles[at.y * width + at.x])) return false;
  }
  return !isForbidden(ctx, to);
}

/** The enemy post with the fewest known enemies about it, the nearer one among equals. */
function landingPlace(ctx: ChairContext, posts: readonly (TilePos & { mine: boolean })[], ships: readonly Entity[]): TilePos | null {
  const from = ships.length ? tileOf(ships[0]) : ctx.view.def.sides[ctx.view.side].home;
  const danger = (p: TilePos) => ctx.view.contacts.filter((c) => near(c, p, 14)).length * 200 + (p.x - from.x) ** 2 / 20 + (p.y - from.y) ** 2 / 20;
  const open = posts.filter((p) => !p.mine);
  return open.reduce<(TilePos & { mine: boolean }) | null>((a, b) => (!a || danger(b) < danger(a) ? b : a), null);
}

/** For a foothold an empty transport takes the troops who stand idle nearest to it aboard. True while they are on their way to it. */
function embark(ctx: ChairContext, ship: Entity, troops: readonly Entity[]): boolean {
  if (troops.some((e) => e.order === 'board' && e.targetId === ship.id)) return true;
  if (!idle(ship) || ctx.sim.passengersOf(ship.id).length) return false;
  const at = tileOf(ship);
  const free = troops.filter((e) => idle(e) && near(tileOf(e), at, PICKUP_TILES)).sort((a, b) => distSq(tileOf(a), at) - distSq(tileOf(b), at) || a.id - b.id);
  // They board together, so they come from one shore.
  const squad = free.filter((e) => ctx.sim.sameGroundRegion(tileOf(free[0]), tileOf(e))).slice(0, WAVE);
  if (squad.length < WAVE_LEAST) return false;
  ctx.issue({ type: 'LOAD', unitIds: squad.map((e) => e.id), transportId: ship.id });
  return true;
}

/** The open water nearest to a place from which troops can go ashore, where a ship can get from where it is. */
function beachOf({ sim }: ChairContext, goal: Readonly<TilePos>, from: Readonly<TilePos>): TilePos | null {
  const { width, height, tiles, structureGrid } = sim.state;
  const water = sim.waterRegionAt(from.x, from.y);
  const sea: TilePos[] = [];
  for (let y = Math.max(0, goal.y - BEACH_TILES); y <= Math.min(height - 1, goal.y + BEACH_TILES); y++)
    for (let x = Math.max(0, goal.x - BEACH_TILES); x <= Math.min(width - 1, goal.x + BEACH_TILES); x++) if (isTerrainNavigable(tiles[y * width + x]) && !structureGrid[y * width + x] && sim.waterRegionAt(x, y) === water) sea.push({ x, y });
  return sea.sort((a, b) => distSq(a, goal) - distSq(b, goal) || a.y - b.y || a.x - b.x).find((p) => sim.canLandFrom(p)) ?? null;
}

function sail(ctx: ChairContext, ship: Entity, goal: TilePos | null): void {
  const { sim } = ctx;
  const at = tileOf(ship);
  const aboard = ctx.sim.passengersOf(ship.id).length;
  if (aboard && goal) {
    if (isForbidden(ctx, goal)) return;
    const beach = beachOf(ctx, goal, at);
    if (!beach) return;
    if (near(at, beach, 2) && sim.canLandFrom(at)) ctx.issue({ type: 'UNLOAD', transportIds: [ship.id] });
    else if (idle(ship)) ctx.issue({ type: 'MOVE', unitIds: [ship.id], target: beach });
    return;
  }
  if (aboard || !idle(ship)) return;
  const home = nearest(at, own(ctx).filter((e) => e.typeId === 'fleet_anchorage' || e.typeId === 'naval_base').map(tileOf));
  const berth = home && !near(at, home, 8) ? seaNear(ctx, home, 5, at) : null;
  if (berth) ctx.issue({ type: 'MOVE', unitIds: [ship.id], target: berth });
}
