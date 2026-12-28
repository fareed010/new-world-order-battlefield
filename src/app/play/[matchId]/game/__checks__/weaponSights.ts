/**
 * What the player is told of a weapon with traits of its own (WeaponDefinition.vs, topAttack, rangeVs; the rules themselves:
 * src/engine/__checks__/weaponTraits.ts): the range on the sight, "out of range" and the falling damage follow the target in the
 * crosshair, the words of the order follow the weapon's own percentages, a hit on the roof is no hit in the rear, and who can
 * reach the seat is counted by his range at it.
 */
import assert from 'node:assert/strict';
import { SUBTILES_PER_TILE as S, type Entity } from '@/engine';
import { NEW_MATCH_RULES, buildTechTree } from '@/config/countries';
import { Field } from '@/engine/__checks__/directControl';
import { attackEffect } from '../matchup';
import { Gunnery } from '../gunnery';
import { Pilot, type PilotEyes } from '../pilot';
import { SeatWatch } from '../seatWatch';

const f = new Field(undefined, { longGuns: true, bigFights: true });
const weapon = { damage: 50, rangeTiles: 4, rangeVs: { air: 8, structure: 3 }, targets: ['ground', 'air'] as const };
f.a.techTree = buildTechTree('usa', null, { ...NEW_MATCH_RULES, nativeArms: true }, { units: { rocket_trooper: { trait: 'Made up', sightTiles: 12, weapon } } });
f.b.techTree = buildTechTree('russia', null, { ...NEW_MATCH_RULES, nativeArms: true }, { units: { rocket_trooper: { trait: 'Made up', weapon: { ...weapon, topAttack: true } } } });
const me = f.unit(f.a, 'rocket_trooper', 40, 40);
const look = { x: 1, y: 0, z: 0 };
const eyes: PilotEyes = {
  eye: { x: 40.5, y: 0.5, z: 40.5 }, look,
  groundAhead: () => null, heightAt: () => 0, unitSize: () => ({ radius: 0.3, height: 1 }), roofOf: () => 1, houseAt: () => false, hasTurret: () => true, cabinOf: () => false, motionOf: () => 'foot',
};
const pilot = new Pilot({ sim: f.sim, seatId: 'n-0', nationId: 'n-0', send: () => true, lag: () => 2, release: () => {}, sees: () => true }, eyes, me, 'first', { x: 0, y: 0, z: 0 });
f.drive(me, 0, 0);

/** What the sight says of a target whose near edge is `tiles` away. */
function sight(make: () => Entity, tiles: number) {
  const t = make();
  t.x = t.prevX = me.x + tiles * S;
  t.y = t.prevY = t.kind === 'structure' ? 40 * S : me.y;
  pilot.middle(t, look);
  const [dx, dy] = [look.x - 40.5, look.y - 0.5];
  Object.assign(look, { x: dx / Math.hypot(dx, dy), y: dy / Math.hypot(dx, dy), z: 0 });
  pilot.frame(0.05, 1);
  const { entity, reach, inRange, hitPct } = pilot.sighted;
  t.hp = 0;
  assert.equal(entity, t, `setup: the ${t.typeId} is not in the crosshair`);
  return [reach, inRange, Math.round(hitPct)];
}
const tank = () => f.unit(f.b, 'heavy_tank', 45, 40);
const helicopter = () => f.unit(f.b, 'attack_helicopter', 45, 40);
const house = () => f.structure(f.b, 'power_plant', 50, 40);
assert.deepEqual([sight(tank, 6), sight(tank, 7.5), sight(tank, 7.75)], [[7, true, 100], [7, true, 50], [7, false, 50]], 'a tank in the sight');
assert.deepEqual([sight(helicopter, 10), sight(helicopter, 11.5), sight(helicopter, 11.75)], [[11, true, 100], [11, true, 50], [11, false, 50]], 'an aircraft in the sight');
assert.deepEqual([sight(house, 5), sight(house, 6.5), sight(house, 6.75)], [[6, true, 100], [6, true, 10], [6, false, 10]], 'a building in the sight');
pilot.frame(0.05, 1);
assert.deepEqual([pilot.sighted.entity, pilot.sighted.reach], [null, 7], 'with nothing in the sight');

assert.equal(attackEffect([{ warhead: 'small_arms' }], 'heavy', 0), 'weak');
assert.equal(attackEffect([{ warhead: 'small_arms', vs: { heavy: 110 } }], 'heavy', 0), 'strong', 'the order does not know the weapon\'s own percentages');

// Hit from behind.
for (const [owner, told] of [[f.a, 'rear'], [f.b, null]] as const) {
  const [gun, target] = [f.unit(owner, 'rocket_trooper', 60, 60), f.unit(owner === f.a ? f.b : f.a, 'heavy_tank', 63, 60)];
  target.heading = 0;
  target.holdPosition = true;
  const guns = new Gunnery({ sim: f.sim, nationId: owner.id, sees: () => true }, gun);
  gun.cooldown = 0;
  f.step([owner.id, { type: 'ATTACK', unitIds: [gun.id], targetId: target.id }]);
  guns.afterStep(gun, 1000);
  assert.deepEqual(guns.hits.map((h) => h.side), [told], `a hit from behind by ${told ? 'a straight shot' : 'one that comes down on the roof'}`);
  gun.hp = target.hp = 0;
  f.step();
}

// Who aims at the seat and reaches it: by his range at what I sit in.
for (const [typeId, tiles, reached] of [['heavy_tank', 8, 0], ['attack_helicopter', 8, 1]] as const) {
  const [mine, foe] = [f.unit(f.a, typeId, 70, 70), f.unit(f.b, 'rocket_trooper', 70 + tiles, 70)];
  foe.order = 'attack';
  foe.targetId = mine.id;
  const watch = new SeatWatch();
  watch.update(f.sim, mine, () => true, () => true);
  assert.deepEqual([watch.aimers.length, watch.ahead], [reached, reached], `a gun ${tiles} tiles from my ${typeId}`);
  mine.hp = foe.hp = 0;
  f.step();
}
console.log('weaponSights: the sight, the order, the hit mark and the warning follow the weapon and its target');
