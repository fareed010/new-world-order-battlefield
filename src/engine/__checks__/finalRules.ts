/**
 * The final rules (globe loop 113, SIM_VERSION 96; MatchConfig.finalRules, src/config/finalRules.ts):
 * - a gunner on his own orders does little to a unit somebody drives until he has its range; a defence and another driver do
 *   all of it at once; the range is lost out of contact, and standing still gives it away sooner;
 * - whoever stands still among enemies, or charges a base alone, still falls;
 * - a driven unit is quick on the road, and an enemy it cannot see does not slow it down: that would tell of him;
 * - buildings break faster in a long war;
 * - a nation left with buildings that cannot bring it back has lost its base, one with a refinery and a harvester has not;
 * - an AI goes all in at a rival it clearly outnumbers, not before AI_PRESS_FROM_TICK;
 * - without the setting none of it happens.
 */

import { AI_PRESS_FROM_TICK, AI_STARVED_TICKS } from '@/config/ai';
import { FINAL_RULES, siegePct } from '@/config/finalRules';
import { REMNANT_SURRENDER_TICKS } from '../constants';
import { rangedPct } from '../drive';
import type { Entity } from '../types';
import { Field } from './directControl';
import { AIMatch } from './fights';

function assert(cond: unknown, msg: string): asserts cond {
  if (cond) return;
  console.error(`FAIL: finalRules: ${msg}`);
  process.exit(1);
}

const field = (finalRules = true) => new Field(undefined, { longGuns: true, spacing: true, bigFights: true, ...(finalRules ? { finalRules } : {}) });
const HUGE = 10_000_000;

/** What the first hit by `by` takes off a driven tank whose range is known to `ranged`. */
function firstHit(final: boolean, by: 'unit' | 'driver' | 'defence', ranged = 0): number {
  const f = field(final);
  const tank = f.unit(f.b, 'light_tank', 30, 40);
  tank.hp = tank.maxHp = HUGE;
  f.drive(tank, 0, 0, 'n-1');
  if (tank.drive?.ranged !== undefined) tank.drive.ranged = ranged;
  const from = by === 'defence' ? f.structure(f.a, 'gun_turret', 27, 40) : f.unit(f.a, 'light_tank', 27, 40);
  if (by === 'driver') f.step(['n-0', { type: 'FIRE_AT', unitId: from.id, aim: tank.id }]);
  for (let i = 0; i < 100 && tank.hp === HUGE; i++) {
    // The gunner's range as it was set, not what a hundred ticks of waiting make of it.
    if (tank.drive?.ranged !== undefined) tank.drive.ranged = ranged;
    tank.lastHitTick = f.sim.tick;
    f.run(1);
  }
  assert(tank.hp < HUGE, `${by} never hit the tank`);
  return HUGE - tank.hp;
}

function checkRanging(): void {
  const { startPct, fullTicks, standingStep, quietTicks } = FINAL_RULES.ranging;
  assert(rangedPct({}) === 100 && rangedPct({ ranged: 0 }) === startPct && rangedPct({ ranged: fullTicks }) === 100, 'rangedPct');
  const [old, fresh, known] = [firstHit(false, 'unit'), firstHit(true, 'unit'), firstHit(true, 'unit', fullTicks)];
  assert(known === old, `a gunner who has the range does ${known}, ${old} without the rule`);
  assert(Math.abs(fresh - (old * startPct) / 100) <= 1, `his first shot does ${fresh} of ${old}`);
  for (const by of ['defence', 'driver'] as const) assert(firstHit(true, by) === firstHit(false, by), `a ${by} needs time to find the range`);

  const after = (throttle: number): Entity => {
    const f = field();
    const tank = f.unit(f.b, 'light_tank', 20, 40);
    f.drive(tank, 0, throttle, 'n-1');
    for (let i = 0; i < 60; i++) {
      tank.lastHitTick = f.sim.tick;
      f.run(1);
    }
    const under = tank.drive!.ranged!;
    f.run(quietTicks + 1);
    assert(tank.drive!.ranged === 0, `out of contact its range is still known: ${tank.drive!.ranged}`);
    tank.drive!.ranged = under;
    return tank;
  };
  // Out of the seat and in again under fire: the gunners have not forgotten.
  const f = field();
  const [tank, other] = [f.unit(f.b, 'light_tank', 20, 40), f.unit(f.b, 'light_tank', 20, 46)];
  f.drive(tank, 0, 1, 'n-1');
  tank.drive!.ranged = 500;
  tank.lastHitTick = f.sim.tick;
  f.drive(other, 0, 0, 'n-1');
  assert(tank.drive === null, 'setup: still at the controls');
  f.drive(tank, 0, 1, 'n-1');
  assert(tank.drive!.ranged! >= 500, `out and in again: ${tank.drive!.ranged} left of 500`);
  const [moving, standing] = [after(1).drive!.ranged!, after(0).drive!.ranged!];
  assert(moving >= 58 && standing >= moving * standingStep - 6, `after 60 ticks under fire ${moving} on the move, ${standing} standing`);
}

/** Seconds a tank lives that stands still among three, and one that drives straight at a guarded base. */
function checkNoShield(): string {
  const life = (base: boolean, final = true): number => {
    const f = field(final);
    const tank = f.unit(f.b, 'light_tank', base ? 14 : 30, 40);
    if (base) {
      for (const y of [38, 42]) f.structure(f.a, 'gun_turret', 34, y);
      f.wall(f.a, 38, 40);
    }
    for (const y of base ? [36, 38, 40, 42, 44] : [38, 40, 42]) f.unit(f.a, 'light_tank', 36, y);
    f.drive(tank, 0, base ? 1 : 0, 'n-1');
    let first = -1;
    while (tank.hp > 0 && f.sim.tick < 20 * 120) {
      f.run(1);
      if (first < 0 && tank.lastHitTick === f.sim.tick) first = f.sim.tick;
    }
    assert(tank.hp <= 0, base ? 'a lone tank drove through a guarded base' : 'a tank that stands still among three lives');
    return (f.sim.tick - first) / 20;
  };
  const [still, charge] = [life(false), life(true)];
  const before = life(false, false);
  assert(still <= before * 1.3 && charge <= 20, `standing still it lives ${still} s (${before} s without the rule), charging a base ${charge} s`);
  return `standing still among three ${still.toFixed(0)} s, charging a base alone ${charge.toFixed(0)} s`;
}

function checkRoad(): void {
  const { quietTicks, speedPct } = FINAL_RULES.road;
  /** Subtiles in twenty ticks after a while on the road, with a hostile tank so many tiles ahead. */
  const pace = (final: boolean, foeAt: number | null): number => {
    const f = field(final);
    const tank = f.unit(f.b, 'light_tank', 8, 40);
    if (foeAt !== null) {
      const foe = f.unit(f.a, 'light_tank', 8 + foeAt, 40);
      foe.hp = foe.maxHp = HUGE;
      // He holds his fire: only his being there counts.
      foe.cooldown = HUGE;
    }
    f.drive(tank, 64, 0, 'n-1');
    f.run(quietTicks + 8);
    const y = tank.y;
    f.drive(tank, 64, 1, 'n-1');
    f.run(19);
    return tank.y - y;
  };
  const base = pace(false, null);
  assert(Math.abs(pace(true, null) - (base * speedPct) / 100) <= 20, `on the road ${pace(true, null)} subtiles a second, ${base} without`);
  assert(pace(true, 6) === base, `with an enemy in sight ${pace(true, 6)}, not ${base}`);
  // Inside clearTiles and out of sight: as quick as with nobody there.
  const f = field();
  const sight = f.sim.getUnitDef(f.unit(f.b, 'light_tank', 8, 40))!.sightTiles;
  const unseen = FINAL_RULES.road.clearTiles;
  if (sight + 3 < unseen) assert(pace(true, unseen) === pace(true, null), 'it slows down for an enemy its driver cannot see');
}

function checkLongWar(): void {
  const { fromTick, stepTicks, stepPct, mostPct } = FINAL_RULES.longWar;
  assert(siegePct(fromTick - 1) === 100 && siegePct(fromTick) === 100 + stepPct && siegePct(fromTick + stepTicks) === 100 + 2 * stepPct && siegePct(HUGE) === 100 + mostPct, 'siegePct');
  const hit = (final: boolean, tick: number): number => {
    const f = field(final);
    const wall = f.wall(f.b, 30, 40);
    wall.hp = wall.maxHp = HUGE;
    const gun = f.unit(f.a, 'light_tank', 26, 40);
    (f.sim.state as { tick: number }).tick = tick;
    f.step(['n-0', { type: 'ATTACK', unitIds: [gun.id], targetId: wall.id }]);
    for (let i = 0; i < 100 && wall.hp === HUGE; i++) f.run(1);
    return HUGE - wall.hp;
  };
  const [early, late, old] = [hit(true, 100), hit(true, fromTick + 100), hit(false, fromTick + 100)];
  assert(early > 0 && early === old && late > early, `a shell takes ${early} off a building early, ${late} in a long war, ${old} without the rule`);
}

function checkNoWayBack(): void {
  const clock = (final: boolean, left: readonly string[]): boolean => {
    const f = field(final);
    for (const [i, id] of left.entries()) {
      if (id === 'harvester') f.unit(f.b, id, 30, 40);
      else f.structure(f.b, id, 30 + i * 5, 46);
    }
    f.unit(f.b, 'light_tank', 40, 40);
    for (const e of f.sim.state.entities) if (e.ownerId === f.b.id && f.sim.getStructureDef(e)?.role === 'construction') e.hp = 0;
    f.run(3);
    const running = f.b.baseLostAtTick >= 0;
    if (running) {
      f.run(REMNANT_SURRENDER_TICKS + 5);
      assert(f.b.defeated, 'its clock ran out and it plays on');
    }
    return running;
  };
  assert(clock(true, ['power_plant', 'barracks']), 'a power plant and a barracks keep a nation in the match');
  assert(!clock(true, ['refinery', 'harvester']), 'a nation that still earns has lost its base');
  assert(!clock(true, ['war_factory']), 'a nation that can build an MCV has lost its base');
  assert(!clock(false, ['power_plant']), 'an older match ends for a nation with a building left');
}

function checkPress(): void {
  const [m, twin] = [new AIMatch(1, 'random', 'medium', true), new AIMatch(1, 'random', 'medium', true)];
  type Mind = { beatenRival(enemies: Entity[], army: Entity[]): string | null; watchStarved(enemies: Entity[]): void; lastWaveTick: number };
  const mind = m.ais[0] as unknown as Mind;
  while (m.sim.tick < 20 * 60 * 5) {
    m.step();
    twin.step();
    if (m.sim.tick % 200 === 0) assert(m.digest() === twin.digest(), `two sims differ at tick ${m.sim.tick}`);
  }
  const { entities } = m.sim.state;
  const theirs = entities.filter((e) => e.ownerId === 'n-1' && e.hp > 0);
  const mine = entities.filter((e) => e.ownerId === 'n-0' && e.kind === 'unit' && !!m.sim.getUnitDef(e)?.weapon);
  const guns = theirs.filter((e) => (e.kind === 'unit' ? m.sim.getUnitDef(e) : m.sim.getStructureDef(e))?.weapon);
  const rest = theirs.filter((e) => !guns.includes(e));
  assert(mine.length >= 12 && guns.length >= 8 && rest.length >= 6, `setup: ${mine.length} against ${guns.length}`);
  const tanks = guns.filter((e) => e.kind === 'unit');
  const says = (few: number, tick: number) => {
    (m.sim.state as { tick: number }).tick = tick;
    mind.lastWaveTick = 0;
    return mind.beatenRival([...rest, ...tanks.slice(0, few)], mine);
  };
  assert(says(2, AI_PRESS_FROM_TICK - 1) === null, 'it goes all in before its time');
  assert(says(2, AI_PRESS_FROM_TICK) === 'n-1', 'it leaves a rival alone that has two units left');
  assert(says(tanks.length, AI_PRESS_FROM_TICK) === null, 'it goes all in at an equal');
  // The same equal without an income: three minutes later as many units as he has are enough.
  const equal = tanks.slice(0, mine.length);
  const poor = [...rest.filter((e) => m.sim.getStructureDef(e)?.role !== 'refinery'), ...equal];
  const later = (gone: number, all: Entity[]) => {
    (m.sim.state as { tick: number }).tick = AI_PRESS_FROM_TICK + gone;
    mind.watchStarved(all);
    return mind.beatenRival(all, mine);
  };
  const before = m.digest();
  assert(later(0, poor) === null, 'it goes all in at an equal the moment his refinery falls');
  assert(m.digest() !== before, 'since when a rival earns nothing is not part of the state that is compared');
  assert(later(AI_STARVED_TICKS - 1, poor) === null && later(AI_STARVED_TICKS, poor) === 'n-1', 'it leaves an equal without an income alone after three minutes');
  assert(later(AI_STARVED_TICKS, [...rest, ...equal]) === null && later(AI_STARVED_TICKS + 1, poor) === null, 'a refinery built again does not start the clock anew');
}

export function checkFinalRules(): void {
  checkRanging();
  checkRoad();
  checkLongWar();
  checkNoWayBack();
  checkPress();
  console.log(`finalRules: ${checkNoShield()}`);
}
