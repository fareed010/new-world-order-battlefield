/** The Ground Forces' program: posts and bases are guarded, lost posts are retaken, and a landing goes to the enemy's coast. */
import { CHAIR_GROUND, chairIndex } from '@/config/theatre';
import type { EntityId, TilePos } from '@/shared/types';
import type { Entity } from '../../types';
import { asked, build, idle, near, nearest, own, seaNear, tileOf } from './field';
import type { ChairContext } from './index';

const GUARDS = 2;
/** Guards come from no further than this. */
const GUARD_TILES = 45;
const POST_TILES = 3;
const ARMY_WANTED = 26;
const LANDINGS_WANTED = 2;

export function thinkGround(ctx: ChairContext): void {
  const { sim, view, plan } = ctx;
  const mine = own(ctx);
  const posts = sim.state.entities.filter((e) => e.typeId === 'sea_post').map((e) => ({ ...tileOf(e), mine: e.ownerId === ctx.nationId, id: e.id }));
  const troops = mine.filter((e) => e.kind === 'unit' && !e.naval && e.layer === 'ground' && !e.load);
  const ships = mine.filter((e) => e.typeId === 'hover_transport');
  // Without a base in reach on land, whoever comes over the sea fights by landing.
  const lands = plan.aim === 'foothold' || (view.def.sides[view.side].offMap && !mine.some((e) => e.typeId === 'army_base' || e.typeId === 'forward_base'));

  const goal = asked(view, CHAIR_GROUND, 'land') ?? (lands || view.foeAim?.id === 'foothold' ? landingPlace(ctx, posts, ships) : null);
  for (const ship of ships) sail(ctx, ship, goal);

  const busy = new Set<EntityId>();
  const wish = asked(view, CHAIR_GROUND, 'hold');
  const places: (TilePos & { mine: boolean })[] = [...(wish ? [{ ...wish, mine: true }] : []), ...posts];
  for (const p of places) {
    const there = troops.filter((e) => near(tileOf(e), p, POST_TILES));
    there.forEach((e) => busy.add(e.id));
    if (there.length >= GUARDS) continue;
    const free = troops.filter((e) => !busy.has(e.id) && idle(e) && near(tileOf(e), p, GUARD_TILES) && beside(ctx, tileOf(e), p));
    const send = free
      .map((e) => ({ ...tileOf(e), e }))
      .sort((a, b) => (a.x - p.x) ** 2 + (a.y - p.y) ** 2 - (b.x - p.x) ** 2 - (b.y - p.y) ** 2 || a.e.id - b.e.id)
      .slice(0, GUARDS - there.length);
    if (!send.length) continue;
    send.forEach((o) => busy.add(o.e.id));
    ctx.issue({ type: 'MOVE', unitIds: send.map((o) => o.e.id), target: { x: p.x, y: p.y }, attackMove: true });
  }

  const purse = view.purses[chairIndex(CHAIR_GROUND)];
  const { units } = sim.getPlayer(ctx.nationId).techTree;
  if (lands && ships.length < LANDINGS_WANTED) {
    if (purse >= units.landing_group.cost) build(ctx, 'landing_group', goal);
    return;
  }
  if (troops.length >= ARMY_WANTED) return;
  const next = troops.length % 3 === 0 ? 'light_tank' : troops.length % 3 === 1 ? 'rocket_trooper' : 'rifleman';
  if (purse >= units[next].cost + (lands ? units.landing_group.cost : 0)) build(ctx, next, view.def.lanes[0]);
}

/** Whether troops at `a` can walk to `b`: a post itself stands in the way, so the ground about it is asked. */
function beside({ sim }: ChairContext, a: TilePos, b: TilePos): boolean {
  for (let y = b.y - 1; y <= b.y + 1; y++) for (let x = b.x - 1; x <= b.x + 1; x++) if (sim.sameGroundRegion(a, { x, y })) return true;
  return false;
}

/** The enemy post with the fewest known enemies about it, the nearer one among equals. */
function landingPlace(ctx: ChairContext, posts: readonly (TilePos & { mine: boolean })[], ships: readonly Entity[]): TilePos | null {
  const from = ships.length ? tileOf(ships[0]) : ctx.view.def.sides[ctx.view.side].home;
  const danger = (p: TilePos) => ctx.view.contacts.filter((c) => near(c, p, 14)).length * 200 + (p.x - from.x) ** 2 / 20 + (p.y - from.y) ** 2 / 20;
  const open = posts.filter((p) => !p.mine);
  return open.reduce<(TilePos & { mine: boolean }) | null>((a, b) => (!a || danger(b) < danger(a) ? b : a), null);
}

function sail(ctx: ChairContext, ship: Entity, goal: TilePos | null): void {
  const at = tileOf(ship);
  const aboard = ctx.sim.passengersOf(ship.id).length;
  if (aboard && goal) {
    const beach = seaNear(ctx, goal, 4, goal);
    if (!beach) return;
    if (near(at, beach, 2)) ctx.issue({ type: 'UNLOAD', transportIds: [ship.id] });
    else if (idle(ship)) ctx.issue({ type: 'MOVE', unitIds: [ship.id], target: beach });
    return;
  }
  if (aboard || !idle(ship)) return;
  const home = nearest(at, own(ctx).filter((e) => e.typeId === 'fleet_anchorage' || e.typeId === 'naval_base').map(tileOf));
  const berth = home && !near(at, home, 8) ? seaNear(ctx, home, 5, at) : null;
  if (berth) ctx.issue({ type: 'MOVE', unitIds: [ship.id], target: berth });
}
