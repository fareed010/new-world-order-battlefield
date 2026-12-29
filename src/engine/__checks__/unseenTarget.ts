/**
 * An attack needs a target that the nation can know of (loop 172, SIM_VERSION 111). Entity ids count up, so a changed client
 * could send ATTACK on the enemy's Construction Yard at the start of a match, and its units marched there through the fog.
 * - A building or a unit never seen: the order is ignored, and the units keep what they were doing.
 * - A building seen once may be attacked later, out of sight. A unit may be up to 2 tiles out of sight (an order is on its way
 *   for some ticks), and not farther.
 */
import type { GameCommand, MatchConfig } from '@/shared/types';
import type { ResolvedUnit } from '@/config/countries';
import { Simulation } from '../Simulation';
import { SUBTILES_PER_TILE as S, type Entity, type PlayerState } from '../types';

function assert(cond: unknown, msg: string): asserts cond {
  if (cond) return;
  console.error(`FAIL: unseenTarget: ${msg}`);
  process.exit(1);
}

export function checkUnseenTarget(): void {
  const config: MatchConfig = {
    matchId: 'UNSEEN',
    matchSeed: 1,
    tickRateHz: 20,
    inputDelayTicks: 1,
    mapId: 'usa',
    players: ['usa', 'usa'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
  };
  const sim = new Simulation(config);
  let seq = 0;
  const step = (n = 1, c?: Record<string, unknown>) => {
    for (let k = 0; k < n; k++) sim.step(k === 0 && c ? [{ ...c, playerId: 'n-0', tick: sim.tick + 1, seq: seq++ } as unknown as GameCommand] : []);
  };
  step(8);
  const [me, foe] = ['n-0', 'n-1'].map((id) => sim.getPlayer(id));
  const yardOf = (p: PlayerState): Entity => {
    const e = sim.state.entities.find((x) => x.ownerId === p.id && x.kind === 'structure');
    assert(e, 'no Construction Yard');
    return e;
  };
  const spawn = (p: PlayerState, near: Entity): Entity =>
    (sim as unknown as { spawnUnitNear(p: PlayerState, def: ResolvedUnit, near: Entity): Entity }).spawnUnitNear(p, p.techTree.units.light_tank, near);
  const tank = spawn(me, yardOf(me));
  const target = yardOf(foe);
  const guard = spawn(foe, target);
  const put = (e: Entity, x: number, y: number) => {
    e.x = e.prevX = x;
    e.y = e.prevY = y;
  };
  const taken = (t: Entity): boolean => {
    step(1, { type: 'STOP', unitIds: [tank.id] });
    step(1, { type: 'ATTACK', unitIds: [tank.id], targetId: t.id });
    const yes = tank.order === 'attack' && tank.targetId === t.id;
    step(1, { type: 'STOP', unitIds: [tank.id] });
    return yes;
  };
  step(4);
  assert(!sim.canSee(me.id, target) && !sim.canSee(me.id, guard), 'setup: the enemy base is in sight from the start');
  assert(!taken(target), 'an attack on a Construction Yard never seen is carried out');
  assert(!taken(guard), 'an attack on a unit never seen is carried out');

  // A scout sees both, and goes.
  const home = { x: tank.x, y: tank.y };
  const scout = spawn(me, target);
  step(4);
  assert(sim.canSee(me.id, target) && sim.canSee(me.id, guard), 'setup: the scout sees nothing');
  assert(taken(target) && taken(guard), 'an attack on what is in sight is ignored');
  put(scout, home.x, home.y);
  step(4);
  assert(!sim.canSee(me.id, target), 'setup: the enemy base is still in sight');
  assert(taken(target), 'an attack on a building seen before is ignored');
  assert(!taken(guard), 'an attack on a unit that is long out of sight is carried out');

  // A unit that has just driven over the edge of what is seen.
  const W = sim.state.width;
  const vis = sim.getVisibility(me.id);
  const y = Math.floor(tank.y / S);
  let edge = Math.floor(tank.x / S);
  const dir = edge < W / 2 ? 1 : -1;
  while (vis[y * W + edge] === 2) edge += dir;
  const ordered = (tiles: number): boolean => {
    put(guard, (edge + dir * tiles) * S + S / 2, y * S + S / 2);
    return taken(guard);
  };
  assert(ordered(1), 'an attack on a unit that has just left the sight is ignored');
  assert(!ordered(5), 'an attack on a unit five tiles out of sight is carried out');
  console.log('unseenTarget: only what is seen, and buildings seen before, may be attacked');
}
