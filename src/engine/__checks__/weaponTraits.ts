/**
 * What a weapon may have of its own (WeaponDefinition), on made-up weapons:
 * - `vs`: its own percentages, in a direct hit, in the splash, in a shell that is still in the air, and in a player's hands;
 * - `topAttack`: the same damage into the front, the flank and the rear, on the gun's own orders and by hand;
 * - `rangeVs`: another range against aircraft and buildings, to the very edge, for an order, a player's aim, an idle unit that
 *   chooses, one that chases, one that answers and a defence; national bonuses and longer guns lengthen every range alike.
 */
import assert from 'node:assert/strict';
import { ARMY_MODIFIERS, BIG_FIGHTS } from '@/config/bigFights';
import { FLEET_MODIFIERS, NEW_MATCH_RULES, applyPct, buildTechTree, type UnitOverride } from '@/config/countries';
import { DRIVEN_BONUS, drivenWeapon } from '@/config/driving';
import { farthestAimed, farthestReach, plainReach, reachTo, reachToBuildings } from '@/config/reach';
import { SUBTILES_PER_TILE as S, WARHEAD_VS, vsPct, type WeaponDefinition } from '@/config/units';
import type { Entity } from '../types';
import { Field } from './directControl';

const HALF = S / 2;
const AIR = { kind: 'unit', layer: 'air' } as const;
const GROUND = { kind: 'unit', layer: 'ground' } as const;
const BUILDING = { kind: 'structure', layer: 'ground' } as const;
const tree = (country: 'usa' | 'russia', units: Record<string, UnitOverride>) => buildTechTree(country, null, { ...NEW_MATCH_RULES, nativeArms: true }, { units: Object.fromEntries(Object.entries(units).map(([id, u]) => [id, { trait: 'Made up', ...u }])) });
const seed = (weapon: Partial<WeaponDefinition>): UnitOverride => ({ weapon: { damage: 1000, cooldownTicks: 30, splashTiles: 0, ...weapon } });

/** Two nations on a meadow: these weapons against targets that do not shoot back. */
function field(units: Record<string, UnitOverride>): Field {
  const f = new Field(undefined, { longGuns: true, bigFights: true });
  f.a.techTree = tree('usa', units);
  f.b.techTree = tree('russia', Object.fromEntries(['heavy_tank', 'recon_buggy', 'attack_helicopter'].map((id) => [id, { weapon: null }])));
  return f;
}
function place(e: Entity, x: number, y: number): void {
  e.x = e.prevX = x;
  e.y = e.prevY = y;
}
const sturdy = (e: Entity): Entity => Object.assign(e, { hp: 10_000_000, maxHp: 10_000_000 });
const armed = (e: Entity): Entity => Object.assign(e, { cooldown: 0, lastFireTick: -1 });

/** Damage of one shot of `gun` at `t`, by hand or on an order. */
function shot(f: Field, gun: Entity, t: Entity, hand: boolean): number {
  armed(gun);
  const before = t.hp;
  if (hand) {
    f.drive(gun, null, 0);
    armed(gun);
    f.step(['n-0', { type: 'FIRE_AT', unitId: gun.id, aim: t.id }]);
    gun.drive!.aim = null;
  } else f.step(['n-0', { type: 'ATTACK', unitIds: [gun.id], targetId: t.id }]);
  return before - t.hp;
}

// The numbers in the tree.
const RANGES = { rangeTiles: 4, rangeVs: { air: 8, structure: 3 } };
{
  const { units } = tree('usa', { rocket_trooper: { sightTiles: 8, ...seed(RANGES) }, destroyer: { weapon: { rangeTiles: 9, rangeVs: { air: 8 } } } });
  const w = units.rocket_trooper.weapon!;
  assert.deepEqual([reachTo(w, GROUND), reachTo(w, AIR), reachTo(w, BUILDING)], [5, 9, 4], 'longer guns do not lengthen every range');
  assert.deepEqual([plainReach(w), farthestReach(w), reachToBuildings(w), farthestAimed(w)], [5, 9, 4, 11]);
  assert.equal(units.rocket_trooper.sightTiles, 9, 'it no longer sees as far as it shoots at aircraft');
  const hand = drivenWeapon(w);
  assert.deepEqual([GROUND, AIR, BUILDING].map((t) => [reachTo(hand.full, t), reachTo(hand, t)]), [[6, 7], [10, 11], [5, 6]], 'by hand');
  const more = FLEET_MODIFIERS.find((m) => m.stat === 'weapon.rangeTiles')!.flat!;
  const ship = units.destroyer.weapon!;
  assert.deepEqual([reachTo(ship, GROUND), reachTo(ship, AIR)], [9 + more + 1, 8 + more + 1], 'a bonus to the range leaves out aircraft');
  const plain = tree('usa', {}).units.heavy_tank.weapon!;
  for (const t of [GROUND, AIR, BUILDING]) assert.equal(reachTo(plain, t), plain.rangeTiles);
  assert.ok(!ARMY_MODIFIERS.some((m) => m.stat.startsWith('weapon.range')), 'a range bonus after longer guns would shorten the aimed range');
}

// vs.
{
  const own = { heavy: 110, light: 30 };
  assert.deepEqual([vsPct({ warhead: 'cannon', vs: own }, 'heavy'), vsPct({ warhead: 'cannon', vs: own }, 'structure')], [110, WARHEAD_VS.cannon.structure]);
  const results = [undefined, own].map((vs) => {
    const f = field({ light_tank: seed({ warhead: 'cannon', splashTiles: 1, ...(vs && { vs }) }), artillery: seed({ warhead: 'he_shell', splashTiles: 1, ...(vs && { vs }) }) });
    const [gun, tank, buggy] = [f.unit(f.a, 'light_tank', 40, 40), sturdy(f.unit(f.b, 'heavy_tank', 43, 40)), sturdy(f.unit(f.b, 'recon_buggy', 43, 40))];
    buggy.armor = tank.armor = 0;
    tank.heading = buggy.heading = 64; // across the shot: the flank, 100%
    const direct = shot(f, gun, tank, false);
    const splash = buggy.maxHp - buggy.hp;
    const hand = shot(f, gun, tank, true);
    gun.hp = 0;
    // A shell on its way to somebody at the controls; its gun is gone when it lands.
    const howitzer = f.unit(f.a, 'artillery', 34, 40);
    f.unit(f.a, 'engineer', 42, 43).holdPosition = true; // sees the target
    f.drive(tank, null, 0, 'n-1');
    shot(f, howitzer, tank, false);
    assert.equal(f.sim.state.incoming.length, 1, 'setup: no shell in the air');
    howitzer.hp = 0;
    const before = tank.hp;
    f.run(BIG_FIGHTS.shellTicks + 1);
    return { direct, splash, hand, shell: before - tank.hp };
  });
  const [usual, traits] = results;
  assert.deepEqual([usual.direct, usual.splash, usual.shell], [1000, 1000, 500], 'setup: the usual percentages');
  assert.deepEqual([traits.direct, traits.splash, traits.shell], [1100, 300, 1100], 'a weapon with percentages of its own: direct, splash, shell');
  // On the unarmed a hand-aimed hit counts as on a soft target, whatever the weapon does to its class.
  assert.ok(Math.abs(traits.hand - usual.hand) <= usual.hand / 100, `by hand at the unarmed: ${usual.hand} and ${traits.hand}`);
}

// topAttack: a tank whose nose points at the gun, across, and away.
{
  const bySide = (topAttack: boolean, hand: boolean) => {
    const f = field({ rocket_trooper: seed({ warhead: 'ap_rocket', ...(topAttack && { topAttack }) }) });
    f.b.techTree = tree('russia', {});
    const [gun, tank] = [f.unit(f.a, 'rocket_trooper', 40, 40), sturdy(f.unit(f.b, 'heavy_tank', 43, 40))];
    tank.armor = 0;
    f.drive(tank, null, 0, 'n-1');
    tank.drive = null;
    return [128, 64, 0].map((heading) => {
      Object.assign(tank, { heading, order: 'idle', targetId: null, cooldown: 1000 });
      place(tank, 43 * S + HALF, 40 * S + HALF);
      sturdy(gun);
      return shot(f, gun, tank, hand);
    });
  };
  const sides = [BIG_FIGHTS.frontDamagePct, BIG_FIGHTS.flankDamagePct, BIG_FIGHTS.rearDamagePct];
  const full = applyPct(1000, WARHEAD_VS.ap_rocket.heavy);
  assert.deepEqual(bySide(false, false), sides.map((pct) => applyPct(full, pct)), 'setup: front, flank and rear');
  assert.deepEqual(bySide(true, false), [full, full, full], 'top attack on its own orders');
  const byHand = [BIG_FIGHTS.frontDamagePct, DRIVEN_BONUS.flankDamagePct, DRIVEN_BONUS.rearDamagePct];
  assert.deepEqual(bySide(false, true), byHand.map((pct) => applyPct(full, pct)), 'setup: by hand');
  assert.deepEqual(bySide(true, true), [full, full, full], 'top attack by hand');
}

// rangeVs, at the exact edge.
const trooper = { rocket_trooper: { sightTiles: 4, ...seed({ ...RANGES, targets: ['ground', 'air'] }) } };
const [GX, Y] = [40 * S + HALF, 40 * S + HALF];
type Kind = 'heavy_tank' | 'attack_helicopter' | 'power_plant';
/** A trooper and a target exactly `d` subtiles east of it, seen by an engineer nearby. */
function duel(kind: Kind, d: number): { f: Field; gun: Entity; t: Entity } {
  const f = field(trooper);
  const gun = f.unit(f.a, 'rocket_trooper', 40, 40);
  const t = kind === 'power_plant' ? f.structure(f.b, kind, 50, 40) : f.unit(f.b, kind, 50, 40);
  sturdy(t).holdPosition = true;
  if (kind === 'power_plant') place(gun, t.x - d, Y);
  else place(t, GX + d, Y);
  const spotter = f.unit(f.a, 'engineer', 50, 43);
  spotter.holdPosition = true;
  (f.priv as unknown as { updateFog(): void }).updateFog();
  return { f, gun, t };
}
const fired = (gun: Entity) => gun.lastFireTick >= 0;
const REACH: readonly [Kind, number, number][] = [['heavy_tank', 5, 7], ['attack_helicopter', 9, 11], ['power_plant', 4, 6]];
for (const [kind, ordered, aimed] of REACH) {
  for (const [hand, tiles] of [[false, ordered], [true, aimed]] as const) {
    for (const over of [0, 1]) {
      const { f, gun, t } = duel(kind, tiles * S + HALF + over);
      const lost = shot(f, gun, t, hand);
      assert.equal(lost > 0, over === 0, `${kind}, ${hand ? 'aimed by hand' : 'ordered'}: ${lost} damage ${over} subtile beyond ${tiles} tiles`);
    }
  }
  // Falls off from the end of its own full range, not from that of another target.
  const [near, far] = [aimed - 1, aimed].map((tiles) => {
    const { f, gun, t } = duel(kind, tiles * S + HALF);
    return shot(f, gun, t, true);
  });
  const least = kind === 'power_plant' ? DRIVEN_BONUS.longShotStructurePct : DRIVEN_BONUS.longShotPct;
  assert.ok(Math.abs((far * 100) / near - least) <= 1, `${kind} by hand: ${near} at the end of its full range, ${far} at the end of all`);

  // An idle unit takes what it reaches, and nothing beyond.
  const idle = (tiles: number): Entity['targetId'] => {
    const { f, gun } = duel(kind, tiles * S);
    gun.holdPosition = true;
    f.run(20);
    return fired(gun) ? gun.lastFireTargetId : null;
  };
  assert.ok(idle(ordered) !== null, `an idle unit leaves out a ${kind} ${ordered} tiles away`);
  assert.ok(idle(ordered + 1) === null, `an idle unit on hold shoots at a ${kind} ${ordered + 1} tiles away`);
  // One that may move goes no further out of its way than its reach at this target.
  const { f: g, gun: guard } = duel(kind, 8 * S);
  g.run(20);
  assert.equal(guard.targetId !== null, ordered >= 8, `an idle unit and a ${kind} 8 tiles away`);

  // A chase ends where this target comes into reach.
  const { f, gun, t } = duel(kind, 15 * S);
  f.step(['n-0', { type: 'ATTACK', unitIds: [gun.id], targetId: t.id }]);
  for (let i = 0; i < 1500 && !fired(gun); i++) f.run(1);
  const away = Math.hypot(t.x - gun.x, Math.max(0, t.y - gun.y));
  const step = f.sim.getUnitDef(gun)!.speed;
  assert.ok(fired(gun) && away <= ordered * S + HALF && away > ordered * S + HALF - 2 * step - 1, `a chase of a ${kind} ends ${(away / S).toFixed(2)} tiles away, not ${ordered}.5`);
}

// Two targets: the aircraft beyond its reach at tanks, the tank nearer but beyond it too.
{
  const { f, gun, t: helicopter } = duel('attack_helicopter', 9 * S);
  sturdy(f.unit(f.b, 'heavy_tank', 47, 40)).holdPosition = true;
  gun.holdPosition = true;
  f.run(20);
  assert.equal(gun.lastFireTargetId, helicopter.id, 'it does not choose the one it reaches');
}

// It answers what hits it from where it can reach it: on hold, at 8 tiles, an aircraft and not a tank.
for (const [kind, answers] of [['attack_helicopter', true], ['heavy_tank', false]] as const) {
  const { f, gun, t } = duel(kind, 8 * S);
  gun.holdPosition = true;
  (f.priv as unknown as { damage(t: Entity, dmg: number, by: Entity): void }).damage(sturdy(gun), 5, t);
  assert.equal(gun.targetId === t.id, answers, `on hold, hit by a ${kind} 8 tiles away`);
}

// A defence.
{
  const reach = (kind: 'heavy_tank' | 'attack_helicopter', d: number): boolean => {
    const f = field({});
    const id = f.b.techTree.structureIds.find((s) => f.b.techTree.structures[s].weapon?.targets.includes('air'))!;
    const def = f.a.techTree.structures[id];
    f.a.techTree = { ...f.a.techTree, structures: { ...f.a.techTree.structures, [id]: { ...def, weapon: { ...def.weapon!, ...RANGES } } } };
    const tower = f.structure(f.a, id, 40, 40);
    const t = sturdy(f.unit(f.b, kind, 50, 40));
    t.holdPosition = true;
    place(t, tower.x + tower.tileW * S - 1 + d, Y);
    f.run(20);
    return fired(tower);
  };
  const edge = (tiles: number) => tiles * S + HALF;
  assert.deepEqual([reach('heavy_tank', edge(4)), reach('heavy_tank', edge(4) + 1)], [true, false], 'a defence at a tank');
  assert.deepEqual([reach('attack_helicopter', edge(8)), reach('attack_helicopter', edge(8) + 1)], [true, false], 'a defence at an aircraft');
}

console.log('weaponTraits: percentages, top attack and ranges by target hold in the tree, by order, by hand, idle, chasing, answering and from a defence');
