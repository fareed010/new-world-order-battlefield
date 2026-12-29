/**
 * What somebody tries who wants more from FPV drones than they are for (docs/loops/263-native-weapons-and-fpv.md, "A good hand"): a queue of launches,
 * a drone kept in the air to look around, a crew that hides in a hovercraft or behind an ally, a launch by the dead, another player's team
 * or drone, and the prices of harvesters and buildings. Whole battles flown by hand: droneHand.ts.
 */
import assert from 'node:assert/strict';
import { DRONE_TEAM, FPV_DRONE } from '@/config/arsenal';
import { NEW_MATCH_RULES, getCountryTechTree, type PlayableCountryId } from '@/config/countries';
import { SUBTILES_PER_TILE as S } from '@/config/units';
import type { MatchConfig, MatchSeat } from '@/shared/types';
import { ROLE_MILITARY, ROLE_MINING, ROLE_PREMIER, ROLE_PRESIDENT } from '@/shared/roles';
import { headingOf } from '../drive';
import type { Entity, PlayerState } from '../types';
import { Field } from './directControl';

const RULES: Partial<MatchConfig> = { steadyWar: true, spacing: true, longGuns: true, bigFights: true, finalRules: true, nativeArms: true, drones: true };
const { cost: COST } = DRONE_TEAM.weapon!.sends!;
const RELOAD = DRONE_TEAM.weapon!.cooldownTicks;
type Order = Parameters<Field['step']>[0];
const attack = (team: Entity, t: Entity, who = 'n-0'): Order => [who, { type: 'ATTACK', unitIds: [team.id], targetId: t.id }];
const fireAt = (u: Entity, aim: unknown, who = 'n-0'): Order => [who, { type: 'FIRE_AT', unitId: u.id, aim }];
const steer = (d: Entity, heading: number | null, who = 'n-0'): Order => [who, { type: 'DRIVE', unitId: d.id, heading, throttle: 1 }];

class Sky extends Field {
  constructor(sender: PlayableCountryId = 'japan', seats?: MatchSeat[], rules: Partial<MatchConfig> = {}) {
    super(seats, { ...RULES, ...rules });
    this.a.techTree = getCountryTechTree(sender, null, { ...NEW_MATCH_RULES, drones: true });
    this.a.credits = 100_000;
  }
  still(p: PlayerState, type: string, tx: number, ty: number, hp = 1_000_000): Entity {
    const u = this.unit(p, type, tx, ty);
    return Object.assign(u, { holdPosition: true, cooldown: 1_000_000, maxHp: hp, hp });
  }
  crew(tx = 20, ty = 32): Entity {
    return Object.assign(this.still(this.a, 'drone_team', tx, ty), { cooldown: 0 });
  }
  /** What the crew sees 20 tiles east of it. */
  mark(type = 'harvester', tx = 40, ty = 32): Entity {
    const t = Object.assign(this.still(this.b, type, tx, ty), { order: 'idle', heading: 0, facing: 0 });
    this.still(this.a, 'engineer', tx + 3, ty);
    this.silence(4);
    return t;
  }
  get drones(): Entity[] {
    return this.sim.state.entities.filter((e) => e.flight && !e.flight.end);
  }
}
const told: string[] = [];

// ---- 200 launches in a queue: one a load, each paid for ----
for (const [name, order] of [['ATTACK', attack], ['FIRE_AT', (e: Entity, t: Entity) => fireAt(e, t.id)]] as const) {
  const f = new Sky();
  const team = f.crew();
  const t = f.mark();
  const money = f.a.credits;
  const seen = new Set<number>();
  f.step(...Array.from({ length: 200 }, () => order(team, t)));
  for (let i = 0; i < RELOAD * 5; i++) {
    for (const d of f.drones) seen.add(d.id);
    f.step(...(i % 2 ? [] : [order(team, t)]));
    assert.ok(f.drones.length <= 1, `${name}: ${f.drones.length} drones of one crew in the air`);
  }
  for (const d of f.drones) seen.add(d.id);
  const launches = seen.size;
  assert.ok(launches >= 1 && launches <= 6, `${name}: ${launches} launches in five reloads`);
  assert.equal(money - f.a.credits, launches * COST, `${name}: not every launch is paid for`);
  told.push(`200 launches at once by ${name}: ${launches} in ${(RELOAD * 5) / 20} s, $${money - f.a.credits}`);
}

// ---- A drone kept in the air to look around ----
{
  const looks = (circles: boolean): { s: number; tiles: number; why: string } => {
    const f = new Sky();
    const team = f.crew();
    const t = f.mark();
    const before = f.sim.getVisibility('n-0').slice();
    const news = new Set<number>();
    f.step(fireAt(team, t.id));
    const [d] = f.drones;
    let i = 0;
    for (; i < 600 && !d.flight!.end; i++) {
      // Out to the target, and round it without ever pressing.
      const far = Math.hypot(t.x - d.x, t.y - d.y) > 6 * S;
      const to = headingOf(t.x - d.x, t.y - d.y);
      if (!circles && i === 30) t.hp = 0;
      f.step(...(circles && i % 5 === 0 ? [steer(d, far ? to : (to + 64) % 256)] : []));
      f.sim.getVisibility('n-0').forEach((v, k) => v === 2 && before[k] !== 2 && news.add(k));
    }
    return { s: i / 20, tiles: news.size, why: d.flight!.end!.why };
  };
  for (const circles of [true, false]) {
    const { s, tiles, why } = looks(circles);
    assert.ok(s * 20 <= FPV_DRONE.flight!.ticks + 1, `a drone looks around for ${s} s`);
    told.push(`${circles ? 'flown round by hand' : 'without a target'}: ${s.toFixed(1)} s until "${why}", ${tiles} new tiles seen for $${COST}`);
  }
}

// ---- The crew dies in the tick of its launch; or an order comes for a crew that is dead ----
{
  const f = new Sky();
  const team = f.crew();
  const t = f.mark();
  team.hp = 0;
  const money = f.a.credits;
  f.step(attack(team, t), fireAt(team, t.id));
  assert.deepEqual([f.drones.length, f.a.credits], [0, money], 'a dead crew launches');
  const g = new Sky();
  const crew = g.crew();
  const u = g.mark();
  const had = g.a.credits;
  g.step(fireAt(crew, u.id));
  const [d] = g.drones;
  crew.hp = 0;
  let i = 0;
  for (; i < 400 && !d.flight!.end; i++) g.step();
  assert.equal(d.flight!.end!.why, 'crew');
  assert.equal(had - g.a.credits, COST);
  assert.ok(i <= FPV_DRONE.flight!.linkTicks! + 2, `without a crew it flies on for ${i} ticks`);
  told.push(`a crew that dies as it launches: the drone falls after ${i} ticks, the money is gone`);
}

// ---- A crew in a hovercraft ----
{
  const f = new Sky();
  const team = f.crew();
  const boat = f.still(f.a, 'hover_transport', 21, 32);
  const t = f.mark();
  team.holdPosition = false;
  f.step(['n-0', { type: 'LOAD', unitIds: [team.id], transportId: boat.id }]);
  f.silence(5);
  assert.equal(team.transportId, boat.id, 'setup: not aboard');
  const money = f.a.credits;
  f.step(attack(team, t), fireAt(team, t.id));
  f.silence(5);
  assert.deepEqual([f.drones.length, f.a.credits], [0, money], 'launched from inside a hovercraft');

  const g = new Sky();
  const crew = g.crew();
  const ship = g.still(g.a, 'hover_transport', 21, 32);
  const u = g.mark();
  g.step(fireAt(crew, u.id));
  const [d] = g.drones;
  g.step(['n-0', { type: 'LOAD', unitIds: [crew.id], transportId: ship.id }]);
  let aboard = 0;
  for (let i = 0; i < 400 && !d.flight!.end; i++) {
    g.step(...(i % 10 ? [] : [steer(d, headingOf(u.x - d.x, u.y - d.y))]));
    if (crew.transportId !== null && !d.flight!.end) aboard++;
  }
  told.push(`a crew that boards a hovercraft with its drone in the air: aboard for ${aboard} ticks of the flight, then "${d.flight!.end!.why}"`);
  g.silence(3);
  assert.equal(crew.drive ?? null, null, 'at the controls of a crew that is aboard');
}

// ---- Another player: the enemy, the other seat of the nation ----
{
  const seat = (id: string, nationId: string, roles: number, order: number): MatchSeat => ({ id, name: id, nationId, roles, order, kind: 'human' });
  const f = new Sky('japan', [seat('a-mil', 'n-0', ROLE_PRESIDENT | ROLE_MILITARY, 0), seat('a-mine', 'n-0', ROLE_PREMIER | ROLE_MINING, 1), seat('b-all', 'n-1', 15, 0)]);
  const team = f.crew();
  const t = f.mark();
  const money = f.a.credits;
  for (const who of ['b-all', 'a-mine', 'nobody']) {
    f.step(attack(team, t, who), fireAt(team, t.id, who));
    f.silence(2);
    assert.deepEqual([f.drones.length, f.a.credits, team.drive ?? null, team.order], [0, money, null, 'idle'], `${who} launches from a crew that is not his`);
  }
  f.step(fireAt(team, t.id, 'a-mil'));
  const [d] = f.drones;
  f.silence(2);
  for (const who of ['b-all', 'a-mine']) {
    const want = d.flight!.want;
    f.step(steer(d, 99, who), fireAt(d, t.id, who), [who, { type: 'RELEASE_UNIT', unitId: d.id }], [who, { type: 'USE_ABILITY', unitId: d.id }]);
    assert.deepEqual([d.drive?.seatIndex, d.flight!.want, d.flight!.pressedTick, d.ability ?? null], [0, want, -1, null], `${who} gets at a drone that is not his`);
  }
  told.push('the enemy and a seat without the army: no launch, no steering, no press, no release');
}

// ---- A crew in the base of an ally: the enemy sees where the launch came from, and the ally has no say over it ----
{
  const f = new Sky('japan', undefined, { diplomacy: 'open' });
  const c = f.sim.getPlayer('n-2');
  f.step(['n-0', { type: 'PROPOSE_ALLIANCE', to: 'n-2' }]);
  f.step(['n-2', { type: 'RESPOND_ALLIANCE', from: 'n-0', accept: true }]);
  for (let i = 0; i < 1200 && !f.sim.isAllied('n-0', 'n-2'); i++) f.step();
  assert.ok(f.sim.isAllied('n-0', 'n-2'), 'setup: no alliance');
  const team = f.crew(20, 32);
  for (const y of [28, 36]) f.structure(c, 'power_plant', 18, y);
  const t = f.mark();
  assert.ok(!f.sim.canSee('n-1', team), 'setup: seen before the launch');
  f.step(attack(team, t, 'n-2'), fireAt(team, t.id, 'n-2'));
  f.silence(2);
  assert.equal(f.drones.length, 0, 'an ally launches');
  f.step(attack(team, t));
  f.silence(3);
  assert.equal(f.drones.length, 1, 'no launch from the base of an ally');
  assert.ok(f.sim.canSee('n-1', team), 'the base of an ally hides a launch');
  told.push('a crew in the base of an ally: it launches, and the enemy sees it as anywhere else; the ally cannot launch');
}

// ---- What the best hand gets: every hit in the rear, nobody shoots. The hit points are the enemy's own ----
{
  /** Hits it takes at least, and what one credit may take at most. */
  const LEAST: Record<string, [hits: number, back: number]> = {
    light_tank: [1, 6], heavy_tank: [2, 5], harvester: [2, 8.5],
    power_plant: [8, 1], refinery: [12, 1.5], radar: [10, 1], tech_center: [12, 2], gun_turret: [8, 1], construction_yard: [20, 1.5],
  };
  const lines = Object.entries(LEAST).map(([type, [least, back]]) => {
    const f = new Sky('usa');
    const building = f.b.techTree.structures[type];
    const def = building ?? f.b.techTree.units[type];
    const t = building ? f.structure(f.b, type, 40, 32) : Object.assign(f.mark(type), { hp: def.hp, maxHp: def.hp });
    if (building) f.still(f.a, 'engineer', 40, 36);
    f.silence(4);
    let hits = 0;
    for (; t.hp > 0 && hits < 40; hits++) {
      const team = f.crew();
      f.step(fireAt(team, t.id));
      const [d] = f.drones;
      assert.ok(d, `${type}: no launch`);
      for (let i = 0; i < 400 && !d.flight!.end; i++) f.step(...(i % 2 ? [] : [fireAt(d, t.id)]));
      assert.equal(d.flight!.end!.why, 'hit', type);
      team.hp = 0;
      f.step();
    }
    const spent = f.a.techTree.units.drone_team.weapon!.sends!.cost * hits;
    assert.ok(hits >= least && def.cost / spent <= back, `${type}: ${hits} hits, $${def.cost} for $${spent}`);
    return `${type} $${def.cost}: ${hits} hits, $${spent} (${(def.cost / spent).toFixed(1)} for 1)`;
  });
  told.push(...lines);
}
console.log(`${told.join('\n')}\ndroneAbuse: ok`);
