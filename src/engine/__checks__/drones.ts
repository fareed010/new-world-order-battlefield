/**
 * FPV drones (MatchConfig.drones, src/engine/drones.ts; docs/loops/263-native-weapons-and-fpv.md, sections 2 and 3): the eight
 * rules the engine must keep, by number; the signal, the box, commitment, smoke, guns, warning and limits; what a player is told
 * before a launch against what then happens; orders full of junk; and two simulations fed the same orders in another order.
 * How many arrive: droneArrival.ts.
 */
import assert from 'node:assert/strict';
import { AIR_GUARD, DRONE_ROWS, DRONE_RULES, DRONE_TEAM, FPV_DRONE, againstDrones, dronesOf, hasOwnArms } from '@/config/arsenal';
import { COUNTRY_IDS, NEW_MATCH_RULES, getCountryTechTree, type PlayableCountryId } from '@/config/countries';
import { SUBTILES_PER_TILE as S } from '@/config/units';
import type { MatchConfig } from '@/shared/types';
import { forecast } from '../drones';
import { headingOf } from '../drive';
import { Mulberry32 } from '../prng';
import { Terrain, type Entity, type PlayerState } from '../types';
import { Field } from './directControl';

const RULES: Partial<MatchConfig> = { steadyWar: true, spacing: true, longGuns: true, bigFights: true, finalRules: true, nativeArms: true, drones: true };
const COST = DRONE_TEAM.weapon!.sends!.cost;
const RELOAD = DRONE_TEAM.weapon!.cooldownTicks;
const DAMAGE = FPV_DRONE.weapon!.damage;
type Order = Parameters<Field['step']>[0];
const attack = (team: Entity, t: Entity, who = 'n-0'): Order => [who, { type: 'ATTACK', unitIds: [team.id], targetId: t.id }];
const fireAt = (u: Entity, aim: unknown): Order => ['n-0', { type: 'FIRE_AT', unitId: u.id, aim }];

/** n-0 has the drones, the common ones unless told otherwise; n-1 (Russia unless told otherwise) is their target. Nothing shoots and nothing jams unless a check wants it. */
class Sky extends Field {
  constructor(victim?: PlayableCountryId, rules: Partial<MatchConfig> = RULES, sender: PlayableCountryId = 'japan') {
    super(undefined, rules);
    if (rules.drones) this.a.techTree = getCountryTechTree(sender, null, { ...NEW_MATCH_RULES, drones: true });
    if (victim) this.b.techTree = getCountryTechTree(victim, null, { ...NEW_MATCH_RULES, drones: true });
    this.a.credits = 10_000;
  }
  /** It stands still and is not shot dead. */
  still(p: PlayerState, type: string, tx: number, ty: number): Entity {
    const u = this.unit(p, type, tx, ty);
    u.holdPosition = true;
    u.cooldown = 1_000_000;
    u.maxHp = u.hp = 1_000_000;
    return u;
  }
  get drones(): Entity[] {
    return this.sim.state.entities.filter((e) => e.flight);
  }
  /** A team, a target 20 tiles east of it, and somebody who sees that. */
  scene(type = 'harvester', away = 20): { team: Entity; t: Entity; eyes: Entity } {
    const team = this.still(this.a, 'drone_team', 20, 32);
    team.cooldown = 0;
    const t = this.still(this.b, type, 20 + away, 32);
    Object.assign(t, { order: 'idle', heading: 0, facing: 0 });
    const eyes = this.still(this.a, 'engineer', 23 + away, 32); // a tank turns to look at him: its rear is to the drone
    this.silence(4);
    return { team, t, eyes };
  }
  /** Launches at t; the drone, one tick old. */
  launch(team: Entity, t: Entity): Entity {
    this.step(attack(team, t));
    const [d] = this.drones.filter((e) => e.flight!.teamId === team.id && !e.flight!.end);
    assert.ok(d, 'setup: no launch');
    return d;
  }
  /** Until it is over; `each` before every tick. */
  end(d: Entity, each: () => Order[] = () => []): NonNullable<Entity['flight']>['end'] {
    for (let i = 0; i < 500 && !d.flight!.end; i++) this.step(...each());
    return d.flight!.end;
  }
}
const no = (what: Partial<Record<string, unknown>>, p: PlayerState, id: string): void => {
  p.techTree = { ...p.techTree, units: { ...p.techTree.units, [id]: { ...p.techTree.units[id], ...what } } };
};
const gap = (a: Entity, b: Entity): number => Math.hypot(a.x - b.x, a.y - b.y);

// ---- The data ----
for (const c of COUNTRY_IDS) {
  const off = getCountryTechTree(c, null, { ...NEW_MATCH_RULES, drones: false });
  const on = getCountryTechTree(c, null, { ...NEW_MATCH_RULES, drones: true });
  assert.ok(![...Object.values(off.units), ...Object.values(off.structures)].some((u) => 'flight' in u || 'droneGun' in u || 'jamsTiles' in u || 'mostOwned' in u), `${c}: drones without the setting`);
  assert.deepEqual(Object.keys(on.units).filter((id) => !off.units[id]).sort(), [DRONE_TEAM.id, FPV_DRONE.id].sort(), c);
  const { row, ...own } = dronesOf(c);
  assert.equal(!!row, hasOwnArms(c), `${c}: weapons of its own and the common drone, or the other way round`);
  for (const u of [own.team, own.drone]) for (const [key, value] of Object.entries(u)) assert.deepEqual(on.units[u.id][key as keyof typeof u], value, `${c}: the ${key} of ${u.name} is not as written`);
  for (const id of Object.keys(off.units)) {
    const { says } = againstDrones(row && c, id);
    const plain = { ...on.units[id], description: off.units[id].description };
    delete plain.droneGun;
    delete plain.jamsTiles;
    assert.deepEqual(plain, off.units[id], `${c}: ${id} is another unit with drones`);
    assert.equal(on.units[id].description, says ? `${off.units[id].description} ${says}` : off.units[id].description);
  }
}
{
  const f = new Sky(undefined, { ...RULES, drones: undefined });
  assert.equal(f.a.techTree.units[DRONE_TEAM.id], undefined, 'a team without the setting');
}

// ---- An order, three launches, then it waits; rule 5: the hit is seen, the damage is the team's, and nobody can shoot back ----
{
  const f = new Sky();
  const { team, t } = f.scene('light_tank');
  const [money, before] = [f.a.credits, t.hp];
  const d = f.launch(team, t);
  assert.deepEqual([d.x, d.y, f.a.credits], [team.x, team.y, money - COST], 'one launch, paid for, at the place of its team');
  assert.equal(f.end(d)?.why, 'hit');
  assert.ok(d.hp > 0 && f.drones.includes(d), 'rule 5: nothing is left to look at');
  // It committed by itself, at a target that looks along its course: the rear, 140 of a hundred.
  assert.deepEqual([d.flight!.end!.side, before - t.hp], ['rear', Math.floor((DAMAGE * 2 * 140 * (100 - t.armor)) / 10_000)], 'what the hit does');
  assert.notEqual(t.targetId, team.id, 'rule 5: it knows who sent the drone');
  f.step();
  assert.ok(!f.drones.includes(d), 'rule 5: it stays for ever');
  const at: number[] = [d.flight!.launchedTick];
  for (let i = 0; i < 4 * RELOAD; i++) {
    f.step();
    for (const x of f.drones) if (!at.includes(x.flight!.launchedTick)) at.push(x.flight!.launchedTick);
  }
  assert.deepEqual([at.length, team.order], [3, 'idle'], 'three launches and no more');
  assert.ok(at[1] - at[0] >= RELOAD && at[2] - at[1] >= RELOAD, `launched at ${at}`);
  assert.equal(f.a.unitsLost, 0, 'a drone counts as a unit lost');
  // The end of a target is the team's.
  t.hp = 1;
  f.end(f.launch(team, t));
  assert.deepEqual([f.a.unitsKilled, f.b.unitsLost, team.kills], [1, 1, 1], 'whose kill');
}

// ---- Rule 1: the controls go with the drone and come back, whatever is still on its way ----
for (const lag of [0, 3, 5, 10]) {
  const f = new Sky();
  const { team, t } = f.scene();
  const wire: { at: number; order: Order }[] = [];
  const say = (order: Order): number => wire.push({ at: f.sim.tick + 1 + lag, order });
  const who: string[] = [];
  let ended = 0;
  for (let i = 0; i < 260 && ended < 40; i++) {
    const [d] = f.drones;
    // What he sees of it is as old as the line is long: until then his orders are for the team.
    const knows = d && f.sim.tick - d.flight!.launchedTick >= lag && !d.flight!.end;
    const mine = knows ? d : team;
    if (i % 4 === 0) say(['n-0', { type: 'DRIVE', unitId: mine.id, heading: i % 8 ? 2 : 0, throttle: 0 }]);
    if (i === 12) say(fireAt(team, t.id));
    if (!knows && i > 12 && i < 20) say(fireAt(team, { x: team.x + 9 * S, y: team.y }));
    if (i === 16) say(['n-0', { type: 'USE_ABILITY', unitId: team.id }]);
    f.step(...wire.filter((w) => w.at === f.sim.tick + 1).map((w) => w.order));
    const at = f.sim.state.entities.filter((e) => e.drive).map((e) => e.typeId).join('+') || 'nobody';
    if (at !== who.at(-1)) who.push(at);
    if (d?.flight!.end) team.cooldown = 1_000_000;
    if (f.a.credits < 10_000 && !f.drones.length) ended++;
  }
  assert.deepEqual(who.filter((w) => w !== 'nobody'), ['drone_team', 'fpv_drone', 'drone_team'], `rule 1, ${lag} ticks on the way: at the controls`);
  assert.equal(who.lastIndexOf('nobody') <= 0, true, `rule 1, ${lag}: nobody at the controls in between (${who})`);
  assert.ok(!team.ability, `rule 1, ${lag}: the team ran while he flew`);
}
{
  // Let go, it flies on to what it was sent at, and the team is not taken back. RELEASE of the team, still on its way, means the drone.
  for (const which of ['drone', 'team'] as const) {
    const f = new Sky();
    const { team, t } = f.scene();
    f.step(fireAt(team, t.id));
    const [d] = f.drones;
    f.step(['n-0', { type: 'DRIVE', unitId: d.id, heading: 64, throttle: 0 }]);
    for (let i = 0; i < 12; i++) f.step();
    assert.ok(d.heading > 40, `it does not go where he steers (${d.heading})`);
    f.step(['n-0', { type: 'RELEASE_UNIT', unitId: which === 'drone' ? d.id : team.id }]);
    assert.ok(!d.drive && !team.drive, `released by the ${which}`);
    assert.equal(f.end(d)?.why, 'hit', 'let go, it is lost');
    f.silence(3);
    assert.equal(team.drive ?? null, null, 'the team took him back though he had left');
  }
  // Its crew dies while he flies: a radio has no signal then, and there is nothing to come back to.
  const f = new Sky();
  const { team, t } = f.scene('harvester', 26);
  f.step(fireAt(team, t.id));
  const [d] = f.drones;
  f.run(10);
  team.hp = 0;
  assert.equal(f.end(d)?.why, 'crew');
  assert.equal(d.flight!.end!.tick - f.sim.tick, 0);
}

// ---- Rule 2: no tracking through the fog ----
{
  const f = new Sky();
  const { team, t, eyes } = f.scene();
  const d = f.launch(team, t);
  f.silence(20);
  eyes.hp = 0;
  f.silence(6);
  assert.ok(!f.sim.canSee('n-0', t) && !d.flight!.sees, 'setup: still in sight');
  const [x, y] = [t.x, t.y];
  t.y = t.prevY = t.y + 12 * S;
  let nearest = Infinity;
  const how = f.end(d, () => {
    nearest = Math.min(nearest, Math.hypot(d.x - x, d.y - y));
    return [];
  });
  assert.ok(how?.why === 'battery' && nearest < S && t.hp === t.maxHp, `rule 2: ${how?.why}, ${Math.round(nearest)} subtiles from where it was last seen`);
  // The next launch: not at what nobody sees. The order ends by itself.
  team.cooldown = 0;
  const { credits } = f.a;
  f.step(attack(team, t));
  f.silence(DRONE_RULES.waitTicks + 40);
  assert.deepEqual([f.drones.length, f.a.credits, team.order, team.x], [0, credits, 'idle', 20 * S + S / 2], 'rule 2: launched, or walked, at a target nobody sees');
}
{
  // It stands where it was seen: the drone finds it by its own sight.
  const f = new Sky();
  const { team, t, eyes } = f.scene();
  const d = f.launch(team, t);
  f.silence(20);
  eyes.hp = 0;
  assert.equal(f.end(d)?.why, 'hit', 'its own sight does not count');
}

// ---- Rule 3: nothing is launched without an order ----
{
  // Nor does a drone turn on whoever shoots at a friend it passes.
  const f = new Sky();
  const { team, t } = f.scene();
  const friend = f.still(f.a, 'engineer', 30, 32);
  const shooter = f.still(f.b, 'rifleman', 30, 35);
  const d = f.launch(team, t);
  const aims = new Set<number | null>();
  const how = f.end(d, () => {
    aims.add(d.targetId);
    shooter.cooldown = 0;
    return [];
  });
  assert.ok(friend.lastHitTick > d.flight!.launchedTick, 'setup: nobody shot at the friend');
  assert.deepEqual([how?.why, [...aims]], ['hit', [t.id]], 'rule 3: it turned on whoever shot at a friend');
}
{
  const f = new Sky();
  const { team, t } = f.scene();
  const other = f.still(f.b, 'rifleman', 24, 32);
  other.cooldown = 0;
  f.silence(100);
  assert.ok(team.lastHitTick > 0 && !f.drones.length && team.lastFireTick < 0, 'rule 3: launched while idle or when shot at');
  f.step(['n-0', { type: 'MOVE', unitIds: [team.id], target: { x: 26, y: 32 }, attackMove: true }]);
  f.silence(120);
  assert.ok(team.x > 24 * S, 'setup: it did not go');
  assert.ok(!f.drones.length && team.lastFireTick < 0 && t.hp === t.maxHp, 'rule 3: launched on an attack-move');
}

// ---- Rule 4: no cover for a launch; rule 6: no bonus of the hand ----
for (const byHand of [false, true]) {
  const f = new Sky();
  const { team, t } = f.scene('rifleman');
  f.sim.state.tiles[32 * f.sim.state.width + 21] = Terrain.Rock;
  f.step(byHand ? fireAt(team, { x: t.x, y: t.y }) : attack(team, t));
  if (!f.drones.length) f.step();
  const [d] = f.drones;
  assert.ok(d, `rule 4: no launch from behind a rock (by hand: ${byHand})`);
  const before = t.hp;
  assert.equal(f.end(d)?.why, 'hit', `rule 4: by hand ${byHand}`);
  assert.equal(before - t.hp, Math.floor((DAMAGE * 40) / 100), `rule 6: a soldier, by hand: ${byHand}`);
}

// ---- Rule 7: active protection stops it, and that is an attack ----
{
  const f = new Sky('usa');
  const { team, t } = f.scene('heavy_tank');
  const ends: unknown[] = [];
  for (let i = 0; i < 3; i++) {
    team.cooldown = 0;
    const before = t.hp;
    ends.push(f.end(f.launch(team, t))?.why, before === t.hp);
    assert.equal(t.lastHitTick, f.sim.tick, 'rule 7: a stopped drone is no attack');
    f.silence(2);
  }
  assert.deepEqual(ends, ['stopped', true, 'stopped', true, 'hit', false], 'rule 7');
}

// ---- Rule 8: neither team nor drone keeps a beaten nation alive ----
{
  const f = new Sky();
  const { team, t } = f.scene();
  f.launch(team, t);
  for (const e of f.sim.state.entities) if (e.ownerId === 'n-0' && e.kind === 'structure') e.hp = 0;
  f.silence(45);
  assert.ok(f.a.defeated, 'rule 8: it lives on in its drones');
  assert.ok(!f.drones.length && f.a.unitsLost === 2, `the team and the engineer are lost, the drone is not one (${f.a.unitsLost})`);
}

// ---- The signal: 11 ticks without it. Circles of 7 and 10 tiles; sent from above, or committed by hand ----
const jam = (tiles: number, byHand: boolean, linkTicks: number | null = FPV_DRONE.flight!.linkTicks): string | undefined => {
  const f = new Sky();
  no({ jamsTiles: tiles, droneGun: undefined }, f.b, 'air_guard');
  no({ flight: { ...FPV_DRONE.flight!, linkTicks } }, f.a, FPV_DRONE.id);
  const { team, t } = f.scene('air_guard');
  if (!byHand) return f.end(f.launch(team, t))?.why;
  f.step(fireAt(team, t.id));
  const [d] = f.drones;
  return f.end(d, () => [fireAt(d, t.id), ['n-0', { type: 'DRIVE', unitId: d.id, heading: headingOf(t.x - d.x, t.y - d.y), throttle: 0 }]])?.why;
};
assert.deepEqual([jam(6, false), jam(7, false), jam(7, true), jam(10, true), jam(10, false, null)], ['hit', 'jammed', 'hit', 'jammed', 'hit'], 'circles of 6, 7, 7 by hand and 10, and a cable in one of 10');
{
  // The Radar jams with power only; the drone's own nation and its allies do not.
  const f = new Sky();
  const { team, t } = f.scene();
  const radar = f.structure(f.b, 'radar', 41, 30);
  for (const x of [50, 53, 56]) f.wall(f.b, x, 50);
  f.silence(4);
  assert.equal(f.b.lowPower, false, 'setup: power');
  assert.equal(f.end(f.launch(team, t))?.why, 'jammed', 'a radar');
  for (const e of f.sim.state.entities) if (e.typeId === 'power_plant') e.hp = 0;
  f.silence(4);
  assert.equal(f.b.lowPower, true, 'setup: no power');
  team.cooldown = 0;
  assert.equal(f.end(f.launch(team, t))?.why, 'hit', 'a radar without power');
  radar.ownerId = 'n-0';
  team.cooldown = 0;
  assert.equal(f.end(f.launch(team, t))?.why, 'hit', 'its own radar');
}
{
  // Further from its team than its reach and four tiles.
  const f = new Sky();
  const { team, t } = f.scene('harvester', 26);
  f.step(fireAt(team, t.id));
  const [d] = f.drones;
  assert.equal(f.end(d, () => [['n-0', { type: 'DRIVE', unitId: d.id, heading: 10, throttle: 0 }]])?.why, 'far');
  assert.ok(Math.abs(gap(d, team) / S - 32.5 - (11 * 44) / S) < 0.5, `it fell ${(gap(d, team) / S).toFixed(1)} tiles away`);
}

// ---- The box and the decision ----
{
  const f = new Sky();
  const { team, t } = f.scene('light_tank');
  f.step(fireAt(team, t.id));
  const [d] = f.drones;
  // A press in the first half second, or too early, is no decision.
  let locked = 0;
  let committed = 0;
  const end = f.end(d, () => {
    if (d.flight!.locked && !locked) locked = f.sim.tick;
    if (d.flight!.committed && !committed) committed = f.sim.tick;
    return f.sim.tick - d.flight!.launchedTick < 40 ? [fireAt(d, t.id)] : [['n-0', { type: 'DRIVE', unitId: d.id, heading: 0, throttle: 0 }]];
  });
  assert.deepEqual([end?.why, end?.side, committed], ['hit', 'front', 0], 'not committed: the front, whatever side it meets');
  assert.ok(Math.abs(f.sim.tick - locked - DRONE_RULES.lockTicks) <= 2, `locked ${f.sim.tick - locked} ticks before contact`);
}
for (const early of [6, 12]) {
  const f = new Sky();
  const { team, t } = f.scene('light_tank');
  f.step(fireAt(team, t.id));
  const [d] = f.drones;
  let pressed = false;
  f.end(d, () => {
    const left = (gap(d, t) - DRONE_RULES.contact) / 44;
    if (pressed || left > DRONE_RULES.commitTicks + early) return [['n-0', { type: 'DRIVE', unitId: d.id, heading: 0, throttle: 0 }]];
    pressed = true;
    return [fireAt(d, t.id)];
  });
  assert.equal(d.flight!.committed, early === 6, `a press ${early} ticks too early`);
  assert.equal(d.flight!.end?.side, early === 6 ? 'rear' : 'front');
}
{
  // Boost: 40 ticks at 60, ready again 120 after it began, and none once it is committed.
  const f = new Sky();
  const { team, t } = f.scene();
  f.step(fireAt(team, t.id));
  const [d] = f.drones;
  f.run(2);
  const use: Order = ['n-0', { type: 'USE_ABILITY', unitId: d.id }];
  f.step(use);
  const fast: number[] = [];
  for (let i = 0; i < 60; i++) {
    const { x } = d;
    f.step(use, ['n-0', { type: 'DRIVE', unitId: d.id, heading: 0, throttle: 0 }]);
    fast.push(d.x - x);
  }
  const at60 = fast.filter((v) => v >= 59).length;
  assert.ok(at60 >= 39 && at60 <= 41 && fast.filter((v) => v >= 43 && v <= 45).length === 60 - at60, `boost: ${fast}`);
}
{
  // Committed, it cannot follow what jumps aside; and smoke hides a driven target from one that is not.
  const f = new Sky();
  const { team, t } = f.scene();
  const d = f.launch(team, t);
  const how = f.end(d, () => {
    if (d.flight!.committed && t.y < 34 * S) t.y = t.prevY = t.y + 3 * S;
    return [];
  });
  assert.equal(how?.why, 'slipped');
  for (const late of [false, true]) {
    const g = new Sky();
    const { team: crew, t: tank } = g.scene('heavy_tank');
    g.step(['n-1', { type: 'DRIVE', unitId: tank.id, heading: 0, throttle: 0 }]);
    const e = g.launch(crew, tank);
    let smoked = 0;
    let lost = false;
    g.end(e, () => {
      if (!smoked && (late ? e.flight!.committed : e.flight!.locked)) {
        smoked = g.sim.tick;
        return [['n-1', { type: 'USE_ABILITY', unitId: tank.id }]];
      }
      if (smoked && g.sim.tick > smoked + 1 && !e.flight!.sees) lost = true;
      return [['n-1', { type: 'DRIVE', unitId: tank.id, heading: null, throttle: 0 }]];
    });
    assert.ok(smoked > 0 && tank.ability?.id === 'smoke', 'setup: no smoke');
    assert.equal(lost, !late, `smoke ${late ? 'after' : 'before'} it committed`);
  }
}

// ---- Guns: only drone guns, at what they see, twice as hard by hand; and no weapon of any kind is aimed at a drone ----
{
  const f = new Sky();
  const { team, t } = f.scene();
  const gun = f.still(f.b, 'rifleman', 36, 33);
  // Its rockets hit aircraft: not this one, neither by itself nor when told to.
  const rockets = f.still(f.b, 'rocket_trooper', 35, 33);
  gun.cooldown = rockets.cooldown = 0;
  const d = f.launch(team, t);
  f.step(['n-0', { type: 'STOP', unitIds: [team.id] }]);
  const stay = () => Object.assign(d, { x: gun.x - 3 * S, y: gun.y, hp: d.hp });
  const losses: number[] = [];
  for (let i = 0; i < 160; i++) {
    stay();
    Object.assign(d.flight!, { committed: false, link: 11 });
    const { hp } = d;
    f.step(attack(rockets, d, 'n-1'), ...(i < 80 ? [] : [['n-1', { type: 'FIRE_AT', unitId: gun.id, aim: d.id }] as Order]));
    if (d.hp < hp) losses.push(hp - d.hp);
    if (d.hp < 45) d.hp = 60;
  }
  const { damage } = againstDrones('russia', 'rifleman').gun!;
  assert.ok(losses.length >= 2 && losses[0] === damage && losses.at(-1) === 2 * damage, `a rifleman's shots at a drone: ${losses}`);
  d.hp = 1;
  const how = f.end(d, () => {
    stay();
    return [];
  });
  assert.deepEqual([how?.why, how?.otherId, [gun, rockets].some((e) => e.lastFireTargetId === d.id)], ['shot', gun.id, false], 'a weapon was fired at a drone');
  f.silence(2);
  assert.deepEqual([f.a.unitsLost, f.b.unitsKilled, f.drones.length], [0, 0, 0], 'a drone shot down is a unit lost');
}

// ---- Seen coming: four seconds before contact, and the place of the launch ----
{
  const f = new Sky();
  const { team, t } = f.scene();
  assert.ok(!f.sim.canSee('n-1', team), 'setup');
  const d = f.launch(team, t);
  f.silence(4);
  assert.ok(f.sim.canSee('n-1', team), 'a launch by radio does not light up the crew');
  let from = 0;
  f.end(d, () => {
    if (!from && f.sim.tick - d.flight!.launchedTick > 6 && f.sim.canSee('n-1', d) && d.x > 24 * S) from = f.sim.tick;
    return [];
  });
  assert.ok(f.sim.tick - from >= 80 && f.sim.tick - from < 90, `lit up ${f.sim.tick - from} ticks before contact`);
}

// ---- Limits ----
{
  const f = new Sky();
  const { t } = f.scene();
  const teams = Array.from({ length: 5 }, (_, i) => Object.assign(f.still(f.a, 'drone_team', 20, 24 + 2 * i), { cooldown: 0 }));
  f.step(...teams.map((x) => attack(x, t)));
  assert.equal(f.drones.length, 3, 'in the air at once');
  assert.ok(teams.every((x) => x.order === 'attack'), 'the others wait their turn');
  f.a.credits = COST - 1;
  f.silence(180);
  assert.equal(f.drones.length, 0, 'launched without the money');
  assert.equal(f.a.credits, COST - 1);
}
{
  const f = new Sky();
  f.a.credits = 100_000;
  for (const x of [44, 47, 50, 53]) f.wall(f.a, x, 50);
  const barracks = f.structure(f.a, 'barracks', 40, 44);
  f.structure(f.a, 'radar', 44, 44);
  f.structure(f.a, 'refinery', 48, 44);
  f.structure(f.a, 'war_factory', 52, 44);
  f.silence(2);
  const build = (id: string, count = 1): void => f.step(['n-0', { type: 'BUILD_UNIT', producerId: barracks.id, unitTypeId: id, count }]);
  build('drone_team', 5);
  assert.deepEqual([barracks.productionQueue, f.sim.unitLimit('n-0', 'drone_team')], [['drone_team'], { have: 1, most: 1 }], 'one with the Radar');
  const said = f.sim.getBuildableUnits('n-0').find((b) => b.def.id === 'drone_team');
  assert.match(said?.reason ?? '', /^1 at most without /);
  f.structure(f.a, 'tech_center', 40, 50);
  f.silence(2);
  build('drone_team', 5);
  build('fpv_drone');
  assert.deepEqual(barracks.productionQueue, Array(3).fill('drone_team'), 'three with the Tech Center, and no drone from a barracks');
  assert.ok(!f.sim.getBuildableUnits('n-0').some((b) => b.def.id === 'fpv_drone'), 'a drone on the bar');
}

// ---- What a player is told is what happens ----
{
  const rng = new Mulberry32(23);
  const told = { through: 0, jammed: 0 };
  for (let i = 0; i < 60; i++) {
    const f = new Sky();
    const pick = (from: number, n: number): number => from + (rng.nextU32() % n);
    const team = Object.assign(f.still(f.a, 'drone_team', pick(18, 8), pick(26, 12)), { cooldown: 0 });
    const [tx, ty] = [pick(34, 8), pick(26, 12)];
    const t = i % 3 ? f.still(f.b, 'harvester', tx, ty) : f.wall(f.b, tx, ty);
    if (i % 3) t.order = 'idle';
    f.still(f.a, 'engineer', tx, ty + 3);
    const [jx, jy] = [tx + pick(-9, 19), ty + pick(-9, 19)];
    const jammer = f.still(f.b, 'air_guard', jx, jy);
    no({ droneGun: undefined, jamsTiles: 5 + (i % 4) }, f.b, 'air_guard');
    f.still(f.a, 'engineer', jx, jy);
    f.silence(4);
    const says = f.sim.droneForecast(team.id, t.id);
    assert.ok(says && says.says !== 'far' && f.sim.knownJammers('n-0').length === 1, `setup ${i}: ${JSON.stringify(says)} ${jammer.id}`);
    const how = f.end(f.launch(team, t))?.why;
    assert.equal(how, says.says === 'through' ? 'hit' : 'jammed', `placement ${i}: told ${says.says}`);
    told[says.says]++;
  }
  assert.ok(told.through > 10 && told.jammed > 10, `told: ${JSON.stringify(told)}`);

  // From what the nation knows: a hidden jammer changes nothing, a hidden target gets no answer, and the distance is what it has to walk.
  const f = new Sky();
  const { team, t, eyes } = f.scene();
  const hidden = f.still(f.b, 'air_guard', 40, 42);
  no({ jamsTiles: 12 }, f.b, 'air_guard');
  f.silence(4);
  assert.ok(!f.sim.canSee('n-0', hidden), 'setup');
  assert.deepEqual([f.sim.knownJammers('n-0'), f.sim.droneForecast(team.id, t.id)], [[], { says: 'through', tiles: 0, jammed: false }], 'the forecast gives a hidden jammer away');
  const { weapon, flight, speed } = { ...f.a.techTree.units.fpv_drone, weapon: f.a.techTree.units.drone_team.weapon! };
  const far = forecast(f.sim.state, { x: team.x - 14 * S, y: team.y }, t, weapon, { speed, flight: flight! }, []);
  assert.deepEqual(far, { says: 'far', tiles: 6, jammed: false }, '34 tiles for a reach of 28 and a half');
  eyes.hp = 0;
  f.silence(8);
  assert.equal(f.sim.droneForecast(team.id, t.id), null, 'it tells of a target nobody sees');
}

// ---- A jammer out of sight that is destroyed or sold: nothing tells, until somebody looks at the place again ----
for (const how of ['destroyed', 'sold'] as const) {
  const f = new Sky();
  const { team, t } = f.scene();
  const site = f.wall(f.b, 45, 12);
  f.b.techTree = { ...f.b.techTree, structures: { ...f.b.techTree.structures, [site.typeId]: { ...f.b.techTree.structures[site.typeId], jamsTiles: 60 } } };
  const spy = f.still(f.a, 'engineer', 43, 12);
  f.silence(8);
  const told = (): unknown[] => [f.sim.knownJammers('n-0'), f.sim.droneForecast(team.id, t.id)];
  assert.equal(f.sim.knownJammers('n-0').length, 1, 'setup: he does not see it');
  spy.hp = 0;
  f.silence(8);
  assert.ok(!f.sim.canSee('n-0', site), 'setup: still in sight');
  const before = told();
  assert.equal((before[0] as unknown[]).length, 1, 'a jammer out of sight is forgotten');
  if (how === 'destroyed') site.hp = 0;
  else f.step(['n-1', { type: 'SELL', structureId: site.id }]);
  f.silence(60);
  assert.ok(!(f.sim.getEntity(site.id)?.hp), `setup: not ${how}`);
  assert.deepEqual(told(), before, `${how} out of sight, and the circle says so`);
  f.still(f.a, 'engineer', 43, 12);
  f.silence(8);
  assert.deepEqual(f.sim.knownJammers('n-0'), [], 'the place is in sight again, and empty');
}

// ---- A paid drone whose target is one no more gets another, however the first one ended ----
for (const how of ['destroyed', 'captured'] as const) {
  const f = new Sky();
  const { team, t } = f.scene();
  const next = f.still(f.b, 'harvester', 40, 36);
  next.order = 'idle';
  f.silence(3);
  const d = f.launch(team, t);
  f.silence(30);
  if (how === 'destroyed') t.hp = 0;
  else t.ownerId = 'n-0';
  f.silence(3);
  f.step(attack(team, next));
  assert.deepEqual([f.end(d)?.why, d.flight!.end!.otherId], ['hit', next.id], `its target was ${how}, and it circles until its battery is empty`);
}

// ---- Junk in every field of every order that reaches a drone or its team; and the same orders in another order ----
{
  const junk: unknown[] = [undefined, null, NaN, Infinity, -1, 0.5, 1e12, '1', '', true, [], {}, { x: 1 }, { x: NaN, y: 0 }, { x: 1e9, y: 1e9 }, [[]], () => 0];
  const run = (reverse: boolean): number[] => {
    const f = new Sky();
    const { team, t } = f.scene('light_tank');
    const crews = [team, ...[24, 28].map((y) => f.unit(f.a, 'drone_team', 20, y))];
    for (let i = 0; i < 4; i++) f.unit(f.b, 'rifleman', 38 + i, 30);
    f.still(f.b, 'air_guard', 46, 36);
    const rng = new Mulberry32(99);
    const any = <T>(list: readonly T[]): T => list[rng.nextU32() % list.length];
    const hashes: number[] = [];
    for (let i = 0; i < 900; i++) {
      const id = any([...crews, ...f.drones, t]).id;
      const to = any<unknown>([t.id, null, { x: t.x, y: t.y }, ...junk]);
      const ids = any<unknown>([[id], [id], crews.map((c) => c.id), any(junk), [any(junk)]]);
      const orders: Order[] = [];
      const say = (body: Order[1]): number => orders.push([any(['n-0', 'n-0', 'n-1', 'n-2']), body]);
      if (rng.nextU32() % 3 === 0) say({ type: 'DRIVE', unitId: any([id, id, any(junk)]), heading: any([rng.nextU32() % 256, null, any(junk)]), throttle: any<unknown>([0, 1, any(junk)]) });
      if (rng.nextU32() % 9 === 0) say({ type: 'FIRE_AT', unitId: any([id, id, any(junk)]), aim: to });
      if (rng.nextU32() % 15 === 0) say({ type: 'USE_ABILITY', unitId: any([id, id, any(junk)]) });
      if (rng.nextU32() % 20 === 0) say({ type: 'RELEASE_UNIT', unitId: any([id, any(junk)]) });
      if (rng.nextU32() % 10 === 0) say({ type: 'ATTACK', unitIds: ids, targetId: any<unknown>([t.id, t.id, id, any(junk)]) });
      if (rng.nextU32() % 30 === 0) say({ type: any(['MOVE', 'STOP'] as const), attackMove: any<unknown>([true, false, any(junk)]), unitIds: ids, target: any<unknown>([{ x: 30, y: 30 }, any(junk)]) });
      // Everybody has them in the order of the relay, however they came in.
      const due = orders.map(([playerId, body], k) => ({ ...body, playerId, tick: f.sim.tick + 1, seq: i * 10 + k }));
      f.sim.step((reverse ? [...due].reverse().sort((a, b) => a.seq - b.seq) : due) as never);
      for (const d of f.drones) assert.ok(Number.isInteger(d.x) && Number.isInteger(d.y) && Number.isInteger(d.heading) && d.heading >= 0 && d.heading < 256, `tick ${i}: a drone at ${d.x}, ${d.y}, ${d.heading}`);
      t.hp = t.maxHp;
      hashes.push(f.sim.checksum());
    }
    assert.ok(f.a.credits < 10_000 - 3 * COST, 'setup: hardly a launch among the junk');
    return hashes;
  };
  assert.deepEqual(run(false), run(true), 'two simulations differ');
}
{
  // Everything a flight goes by is in the state hash.
  const f = new Sky();
  const { team, t } = f.scene();
  const d = f.launch(team, t);
  const plain = f.sim.checksum();
  const same = new Set(['trouble', 'locked']); // follow from the rest
  for (const [key, value] of Object.entries(d.flight!)) {
    if (same.has(key)) continue;
    const other = typeof value === 'boolean' ? !value : value === null ? (key === 'end' ? { why: 'hit', tick: 1 } : 7) : (value as number) + 1;
    Object.assign(d.flight!, { [key]: other });
    assert.notEqual(f.sim.checksum(), plain, `${key} is not hashed`);
    Object.assign(d.flight!, { [key]: value });
  }
  team.launches!.sent++;
  assert.notEqual(f.sim.checksum(), plain, 'the launches of a team are not hashed');
}

// ---- Each nation's own: the table of the plan (section 2, "The link"), a target in the middle of the circle ----
type Flown = 'sent' | 'by hand' | 'with boost';
function jamOwn(sender: PlayableCountryId, tiles: number, how: Flown): string | undefined {
  const f = new Sky(undefined, RULES, sender);
  no({ jamsTiles: tiles, droneGun: undefined }, f.b, AIR_GUARD.id);
  const { team, t } = f.scene(AIR_GUARD.id);
  if (how === 'sent') {
    const lead = f.launch(team, t);
    f.end(lead);
    for (const d of f.drones) f.end(d);
    return lead.flight!.end?.why;
  }
  f.step(fireAt(team, t.id));
  const [d] = f.drones;
  return f.end(d, () => {
    const steer: Order[] = [fireAt(d, t.id), ['n-0', { type: 'DRIVE', unitId: d.id, heading: headingOf(t.x - d.x, t.y - d.y), throttle: 0 }]];
    // A pilot keeps it for the circle.
    return how === 'with boost' && gap(d, t) < (tiles + 0.5) * S ? [...steer, ['n-0', { type: 'USE_ABILITY', unitId: d.id }]] : steer;
  })?.why;
}
const [FALLS, THROUGH] = ['jammed', 'hit'];
const JAMMED: Readonly<Record<string, readonly [tiles: number, sent: string, byHand: string, withBoost: string][]>> = {
  usa: [[7, FALLS, THROUGH, THROUGH], [10, FALLS, FALLS, FALLS]],
  united_kingdom: [[7, FALLS, THROUGH, THROUGH], [10, FALLS, FALLS, FALLS]],
  china: [[7, FALLS, FALLS, THROUGH], [10, FALLS, FALLS, FALLS]],
  iran: [[7, FALLS, FALLS, FALLS], [10, FALLS, FALLS, FALLS]],
  russia: [[7, THROUGH, THROUGH, THROUGH], [10, THROUGH, THROUGH, THROUGH]],
};
assert.deepEqual(Object.keys(JAMMED).sort(), Object.keys(DRONE_ROWS).sort());
for (const [nation, rows] of Object.entries(JAMMED) as [PlayableCountryId, (typeof JAMMED)[string]][])
  for (const [tiles, ...want] of rows) assert.deepEqual((['sent', 'by hand', 'with boost'] as const).map((how) => jamOwn(nation, tiles, how)), want, `${nation}, a circle of ${tiles} tiles: sent from above, by hand, by hand with boost`);

// ---- A launch of several ----
{
  const f = new Sky(undefined, RULES, 'china');
  const { team, t } = f.scene('heavy_tank');
  const others = [28, 36].map((y) => Object.assign(f.still(f.a, 'drone_team', 20, y), { cooldown: 0 }));
  const money = f.a.credits;
  f.step(attack(team, t));
  const { sends } = f.a.techTree.units.drone_team.weapon!;
  assert.deepEqual([f.drones.length, money - f.a.credits, team.launches?.sent], [3, sends!.cost, 1], 'three for one price, and one launch');
  assert.equal(new Set(f.drones.map((d) => d.x)).size, 3, 'they start inside each other');
  f.step(attack(others[0], t));
  assert.equal(f.drones.length, 6);
  f.drones.at(-1)!.flight!.end = { why: 'shot', tick: f.sim.tick }; // five are left: no room for three
  f.step(attack(others[1], t));
  assert.equal(f.drones.length, 5, 'more in the air than the nation may have');
  const hits = f.drones.map((d) => f.end(d)?.why);
  assert.deepEqual(hits, Array(5).fill('hit'), 'those behind do not arrive');
}
{
  // A drone never picks its own prey: when the first of a flight destroys the target, the others leave the tank behind it alone.
  const f = new Sky(undefined, RULES, 'china');
  const { team, t } = f.scene('light_tank');
  const next = f.still(f.b, 'light_tank', 44, 32);
  f.silence(2);
  f.step(attack(team, t));
  const flight = f.drones;
  t.hp = 1;
  const ends = flight.map((d) => f.end(d)?.why);
  assert.equal(ends[0], 'hit', 'setup');
  assert.ok(ends.slice(1).every((why) => why !== 'hit'), `the others found prey of their own: ${ends}`);
  assert.equal(next.hp, next.maxHp, 'the next tank was hit by drones sent at another');
}
{
  // Their crew may order it: those without a target go at what it is told to attack next, those that have one stay on theirs.
  const f = new Sky(undefined, RULES, 'china');
  const { team, t } = f.scene('light_tank');
  const next = f.still(f.b, 'light_tank', 44, 32);
  f.silence(2);
  f.step(attack(team, t));
  const [lead, ...rest] = f.drones;
  f.step(attack(team, next));
  assert.ok(f.drones.every((d) => d.targetId === t.id), 'an order takes a drone off its target');
  f.step(['n-0', { type: 'STOP', unitIds: [team.id] }]);
  t.hp = 1;
  assert.equal(f.end(lead)?.why, 'hit', 'setup');
  f.step(attack(team, next));
  assert.deepEqual(rest.map((d) => [f.end(d)?.why, d.targetId]), [['hit', next.id], ['hit', next.id]], 'the others do not hear their crew');
}
{
  // He flies the first, the others go where he sent them; the team is his again when his own is over.
  const f = new Sky(undefined, RULES, 'china');
  const { team, t } = f.scene('heavy_tank');
  f.step(fireAt(team, t.id));
  const [lead, ...rest] = f.drones;
  assert.deepEqual([!!lead.drive, rest.map((d) => !!d.drive), !!team.drive], [true, [false, false], false], 'who is flown');
  for (const d of rest) assert.equal(f.end(d, () => [['n-0', { type: 'DRIVE', unitId: lead.id, heading: 64, throttle: 0 }]])?.why, 'hit', 'they follow him away from the target');
  assert.ok(!lead.flight!.end && gap(lead, t) > 9 * S, 'setup: he did not turn away');
  f.end(lead, () => [['n-0', { type: 'DRIVE', unitId: lead.id, heading: 64, throttle: 0 }]]);
  assert.ok(team.drive, 'the team is not his again');
}

console.log('drones: eight rules, signal, box, commitment, boost, smoke, guns, warning, limits, the jamming of the drones of five nations, flights of three, forecast (60 placements), junk and hashes ok');
