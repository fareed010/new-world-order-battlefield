/**
 * Active protection (UnitDefinition.guards, src/engine/protection.ts), on the tank that has it:
 * - two rockets stopped, the third hits; what a warhead of its own calls a missile (missileAt) counts as one;
 * - shells, bullets, splash and support powers get through and use up nothing;
 * - a stopped rocket is an attack: the tank answers it and its quiet starts again;
 * - all charges are back after refillTicks without a hit, on that tick and not before;
 * - it is in the state hash once it was hit, and no unit has it without nativeArms;
 * - one trooper alone beats the tank if he is not shot at.
 */
import assert from 'node:assert/strict';
import { COUNTRY_IDS, NEW_MATCH_RULES, getCountryTechTree } from '@/config/countries';
import { incomingOf } from '@/config/units';
import { chargesLeft, refillLeft } from '../protection';
import type { Entity } from '../types';
import { Field } from './directControl';

const unitsOf = (country: (typeof COUNTRY_IDS)[number], nativeArms: boolean) => Object.values(getCountryTechTree(country, null, { ...NEW_MATCH_RULES, nativeArms }).units);
const guarded = COUNTRY_IDS.flatMap((c) => unitsOf(c, true).filter((u) => u.guards));
assert.deepEqual(guarded.map((u) => u.name), ['M1A2 Abrams'], 'who has active protection');
assert.ok(!COUNTRY_IDS.some((c) => unitsOf(c, false).some((u) => u.guards)), 'active protection without nativeArms');
const P = guarded[0].guards!;
assert.deepEqual([P.charges, P.refillTicks], [2, 400], 'the plan: two charges, back after 20 s');

/** n-0 shoots, n-1 (the USA) has the tank; both nations with weapons of their own. */
function field(): { f: Field; tank: Entity; left: () => number } {
  const f = new Field(undefined, { longGuns: true, bigFights: true, finalRules: true, nativeArms: true });
  f.a.techTree = getCountryTechTree('usa', null, { ...NEW_MATCH_RULES, nativeArms: true });
  f.b.techTree = f.a.techTree;
  const tank = f.unit(f.b, 'heavy_tank', 43, 40);
  tank.holdPosition = true;
  return { f, tank, left: () => chargesLeft(tank, P, f.sim.tick) };
}
/** One shot of `gun` at `t`; what it cost t. */
function shot(f: Field, gun: Entity, t: Entity): number {
  Object.assign(gun, { cooldown: 0, lastFireTick: -1, hp: gun.maxHp });
  const before = t.hp;
  for (let i = 0; i < 40 && gun.lastFireTick < 0; i++) f.step(['n-0', { type: 'ATTACK', unitIds: [gun.id], targetId: t.id }]);
  assert.ok(gun.lastFireTick >= 0, `setup: ${gun.typeId} did not fire`);
  gun.order = 'idle';
  gun.targetId = null;
  gun.cooldown = 10_000;
  return before - t.hp;
}

// Two rockets, then the third; and the same for the missile of a vehicle whose gun is a cannon.
for (const kind of ['rocket_trooper', 'light_tank']) {
  const { f, tank, left } = field();
  tank.cooldown = 10_000;
  const gun = f.unit(f.a, kind, 40, 40);
  assert.equal(incomingOf(f.a.techTree.units[kind].weapon!, 'heavy'), 'rocket', `${kind} fires no missile at tanks`);
  const lost: number[] = [];
  const seen: (boolean | undefined)[] = [];
  const charges = [left()];
  for (let i = 0; i < 3; i++) {
    lost.push(shot(f, gun, tank));
    seen.push(!!gun.lastShotStopped);
    charges.push(left());
  }
  assert.ok(lost[0] === 0 && lost[1] === 0 && lost[2] > 0, `${kind}: three missiles cost the tank ${lost}`);
  assert.deepEqual(seen, [true, true, false], `${kind}: what the picture is told`);
  assert.deepEqual(charges, [2, 1, 0, 0], `${kind}: charges`);
}

// Shells and bullets get through, and take no charge.
for (const kind of ['heavy_tank', 'rifleman', 'artillery', 'attack_helicopter']) {
  const { f, tank, left } = field();
  tank.cooldown = 10_000;
  const w = f.a.techTree.units[kind].weapon!;
  if (incomingOf(w, 'heavy')) continue;
  const gun = f.unit(f.a, kind, kind === 'artillery' ? 34 : 40, 40);
  const spotter = f.unit(f.a, 'engineer', 42, 43);
  spotter.holdPosition = true;
  const before = tank.hp;
  shot(f, gun, tank);
  f.run(40); // a shell of artillery flies
  assert.ok(tank.hp < before && left() === 2, `${kind}: cost ${before - tank.hp}, ${left()} charges left`);
}

// The splash of a rocket that hits its neighbour, and a support power (no source, no `incoming`).
{
  const { f, tank, left } = field();
  type Damage = (t: Entity, dmg: number, by: Entity | null, owner?: string) => boolean;
  const damage = (f.priv as unknown as { damage: Damage }).damage.bind(f.priv);
  const before = tank.hp;
  assert.equal(damage(tank, 100, null, 'n-0'), false);
  assert.ok(tank.hp < before && left() === 2, 'a blast without anything aimed at the tank was stopped');
}

// A stopped rocket is answered, and counts as a hit.
{
  const { f, tank } = field();
  const gun = f.unit(f.a, 'rocket_trooper', 40, 40);
  const hp = gun.hp;
  tank.targetId = null;
  assert.equal(shot(f, gun, tank), 0, 'setup: not stopped');
  assert.equal(tank.lastHitTick, gun.lastFireTick, 'a stopped rocket is no hit for the alarm');
  assert.equal(tank.targetId, gun.id, 'the tank does not answer a stopped rocket');
  f.run(60);
  assert.ok(gun.hp < hp, 'the tank never shot back');
}

// Back after refillTicks of quiet, all at once; any hit starts the quiet again.
{
  const { f, tank, left } = field();
  tank.cooldown = 1_000_000;
  const [trooper, rifle] = [f.unit(f.a, 'rocket_trooper', 40, 40), f.unit(f.a, 'rifleman', 40, 42)];
  trooper.holdPosition = rifle.holdPosition = true;
  rifle.cooldown = 1_000_000;
  shot(f, trooper, tank);
  shot(f, trooper, tank);
  const last = trooper.lastFireTick;
  while (f.sim.tick < last + 300) f.step();
  assert.equal(refillLeft(tank, P, f.sim.tick), 100);
  shot(f, rifle, tank);
  const hit = rifle.lastFireTick;
  while (f.sim.tick < hit + P.refillTicks - 1) f.step();
  assert.equal(left(), 0, 'charges back too soon');
  f.step();
  assert.equal(left(), 2, 'charges not back after the quiet');
  assert.equal(shot(f, trooper, tank), 0, 'a charge that is back stops nothing');
}

// The hash.
{
  const { f, tank } = field();
  const hash = () => f.sim.stateHashParts().join();
  const plain = hash();
  tank.guard = { left: 1, fullAt: 900 };
  const one = hash();
  tank.guard = { left: 0, fullAt: 900 };
  const none = hash();
  tank.guard = { left: 1, fullAt: 901 };
  assert.equal(new Set([plain, one, none, hash()]).size, 4, 'charges are not in the state hash');
}

// Alone against a tank that does not see him: a trooper wins with patience.
{
  const { f, tank } = field();
  tank.cooldown = 1_000_000;
  const gun = f.unit(f.a, 'rocket_trooper', 40, 40);
  f.step(['n-0', { type: 'ATTACK', unitIds: [gun.id], targetId: tank.id }]);
  let ticks = 0;
  for (; ticks < 4000 && tank.hp > 0; ticks++) {
    tank.cooldown = 1_000_000;
    f.step();
  }
  assert.ok(tank.hp <= 0, 'one trooper never beats the tank');
  console.log(`protection: two missiles stopped, the third hits; shells get through; back after ${P.refillTicks} quiet ticks; a lone trooper needs ${Math.round(ticks / 20)} s`);
}
