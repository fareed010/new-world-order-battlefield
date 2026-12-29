/**
 * Bigger fights (globe loop 109, SIM_VERSION 93; MatchConfig.bigFights, src/config/bigFights.ts):
 * - equal armies fight for about half a minute from near the end of their reach, and a side that shoots at one target at a
 *   time beats one that does not;
 * - a tank driven with care lasts at least three times as long in a lasting 12v12 as the 84 s it did before, one driven
 *   straight in still falls;
 * - a vehicle's front takes less than its flank, its rear more, whoever fires; an enemy who comes close is backed away from;
 * - a heavy shell at a driven unit is announced (SimState.incoming), also one fired by hand at the ground beside it; it misses
 *   one that turns and hits one that stays or just drives on; guns that fire in an arc leave a moving driver for other targets;
 * - a defence that aims at a driven unit is named on every side of its footprint;
 * - a driven unit mends by itself only out of contact, one that nobody drives never;
 * - a Regular's attack forms up first, larger than before, and two sims with their own AIs agree, private state included;
 * - a Regular brings a few guns that fire in an arc, never before their minute and never more than its profile says;
 * - a newcomer lives through Recruit's big attack; without the setting none of it happens.
 * The full numbers: npm run fights
 */

import { FINAL_AI_DIFFICULTIES } from '@/config/ai';
import { COUNTRY_IDS, LONG_GUNS, OLD_MATCH_RULES, getCountryTechTree } from '@/config/countries';
import { arcs } from '@/config/driving';
import { BIG_FIGHTS } from '@/config/bigFights';
import { SUBTILES_PER_TILE as S } from '@/config/units';
import type { AIController } from '../ai/AIController';
import { aimedBy, headingOf, mendsAlone } from '../drive';
import type { Entity } from '../types';
import { Field } from './directControl';
import { AIMatch, driven, fight, match, middle } from './fights';

function assert(cond: unknown, msg: string): asserts cond {
  if (cond) return;
  console.error(`FAIL: bigFights: ${msg}`);
  process.exit(1);
}

const field = (bigFights = true) => new Field(undefined, { longGuns: true, spacing: true, ...(bigFights ? { bigFights } : {}) });

function checkTrees(): void {
  for (const id of COUNTRY_IDS) {
    const [old, big] = [false, true].map((bigFights) => getCountryTechTree(id, null, { ...OLD_MATCH_RULES, navies: true, longGuns: true, bigFights }));
    for (const [type, u] of Object.entries(big.units)) {
      const was = old.units[type];
      const army = u.weapon && u.category !== 'naval';
      assert(army ? u.cost < was.cost && u.hp > was.hp && u.buildTimeTicks < was.buildTimeTicks : u.hp <= was.hp && u.cost * 10 >= was.cost * 9, `${id} ${type}: ${u.cost} credits, ${u.hp} hp`);
      assert(u.weapon?.rangeTiles === was.weapon?.rangeTiles, `${id} ${type}: another range`);
    }
  }
}

function checkFights(): string {
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
  const equal = seeds.map((seed) => fight(seed, 12, true));
  const whole = middle(equal.map((r) => r.whole));
  assert(whole >= 25 && whole <= 50, `12v12 is over in ${whole.toFixed(0)} s`);
  const range = middle(equal.flatMap((r) => r.range));
  assert(range >= 5, `shots from ${range.toFixed(1)} tiles`);
  const won = seeds.filter((seed) => fight(seed, 8, true, true).winner === 0).length;
  assert(won >= 6, `shooting at one target at a time won ${won} of ${seeds.length}`);
  return `12v12 lasts ${whole.toFixed(0)} s, shots from ${range.toFixed(1)} tiles`;
}

/** Median seconds of careful play before this rule, by 48 battles of `npm run fights -- --before --only=driver --seeds=12`. */
const CAREFUL_BEFORE = 84;

function checkDriver(): string {
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
  const careful = middle(seeds.map((seed) => driven(seed, 'careful', true, CAREFUL_BEFORE * 3 + 10).life));
  const careless = seeds.map((seed) => driven(seed, 'careless', true, 120));
  assert(careful >= CAREFUL_BEFORE * 3, `careful play lives ${careful.toFixed(0)} s, ${CAREFUL_BEFORE} s before`);
  assert(careless.every((r) => r.fell) && middle(careless.map((r) => r.life)) <= 30, `careless play lives ${careless.map((r) => r.life.toFixed(0)).join(' ')} s`);
  return `a careful driver lives at least ${careful.toFixed(0)} s (${CAREFUL_BEFORE} before), a careless one ${middle(careless.map((r) => r.life)).toFixed(0)} s`;
}

function checkSides(): void {
  const f = field();
  const lost = (heading: number): number => {
    const foe = f.unit(f.b, 'light_tank', 25, 40);
    const gun = f.unit(f.a, 'light_tank', 30, 40);
    foe.hp = foe.maxHp = 100_000;
    foe.heading = heading;
    gun.lastFireTick = -1;
    f.step(['n-1', { type: 'STOP', unitIds: [foe.id] }], ['n-0', { type: 'ATTACK', unitIds: [gun.id], targetId: foe.id }]);
    // The first shot, before its hull has turned.
    while (foe.hp === foe.maxHp) {
      foe.heading = heading;
      f.run(1);
    }
    const hit = foe.maxHp - foe.hp;
    gun.hp = foe.hp = 0;
    f.run(1);
    return hit;
  };
  const [front, flank, rear] = [0, 64, 128].map(lost);
  const about = (v: number, pct: number) => Math.abs(v - (flank * pct) / BIG_FIGHTS.flankDamagePct) <= 1.5;
  assert(about(front, BIG_FIGHTS.frontDamagePct) && about(rear, BIG_FIGHTS.rearDamagePct), `front ${front}, flank ${flank}, rear ${rear}`);
}

function checkStandOff(): void {
  const gapAfter = (big: boolean): number => {
    const f = field(big);
    const [a, b] = [f.unit(f.a, 'light_tank', 30, 40), f.unit(f.b, 'light_tank', 32, 40)];
    for (const [u, t] of [[a, b], [b, a]] as const) {
      u.hp = u.maxHp = 1_000_000;
      u.heading = headingOf(t.x - u.x, t.y - u.y);
    }
    f.run(200);
    return Math.hypot(a.x - b.x, a.y - b.y) / S;
  };
  const [now, before] = [gapAfter(true), gapAfter(false)];
  assert(now >= 3 && now <= 6 && before < 2.5, `two tanks that met at two tiles stand ${now.toFixed(1)} apart, ${before.toFixed(1)} before`);
}

function checkShells(): void {
  type Course = 'stays' | 'straight' | 'turns';
  /** Tick of the first shell at the driven tank, and of its first hit; -1 = none before that shell and the next have landed. */
  const shelled = (big: boolean, course: Course, byHand = false): { announced: number; hit: number } => {
    const f = field(big);
    const tank = f.unit(f.b, 'light_tank', 20, 40);
    const gun = f.unit(f.a, 'artillery', 28, 40);
    // Somebody unarmed who sees the tank for the gun.
    f.unit(f.a, 'engineer', 22, 42);
    f.drive(tank, 64, course === 'stays' ? 0 : 1, 'n-1');
    if (byHand) f.step(['n-0', { type: 'FIRE_AT', unitId: gun.id, aim: { x: tank.x, y: tank.y + S } }]);
    let announced = -1;
    for (let i = 0; i < 120 && (announced < 0 || f.sim.tick <= announced + BIG_FIGHTS.shellTicks); i++) {
      if (course === 'turns' && announced > 0) f.drive(tank, 192, 1, 'n-1');
      else f.run(1);
      const [shell] = f.sim.state.incoming;
      if (shell && announced < 0) {
        announced = shell.firedTick;
        assert(shell.targetId === tank.id && shell.landTick - shell.firedTick === BIG_FIGHTS.shellTicks && gun.lastFireTick === shell.firedTick, 'a shell with the wrong particulars');
        assert(big, 'a shell in the air in an older match');
      }
      if (tank.hp < tank.maxHp) return { announced, hit: f.sim.tick };
    }
    return { announced, hit: -1 };
  };
  for (const course of ['stays', 'straight'] as const) {
    const r = shelled(true, course);
    assert(r.announced > 0 && r.hit - r.announced === BIG_FIGHTS.shellTicks, `a tank that ${course} was warned at ${r.announced} and hit at ${r.hit}`);
  }
  const turns = shelled(true, 'turns');
  assert(turns.announced > 0 && turns.hit < 0, `a tank that turned round under the shell was hit at ${turns.hit}`);
  const [aimed, old] = [shelled(true, 'stays', true), shelled(false, 'straight')];
  assert(aimed.announced > 0 && aimed.hit - aimed.announced === BIG_FIGHTS.shellTicks, `fired by hand beside a tank: warned at ${aimed.announced}, hit at ${aimed.hit}`);
  assert(old.announced < 0 && old.hit > 0, 'an older match has slow shells');

  // A driver who moves is no bait: with a tank beside him, the guns shoot at that.
  const f = field();
  const bait = f.unit(f.b, 'light_tank', 22, 40);
  const other = f.unit(f.b, 'light_tank', 20, 42);
  const guns = [38, 40, 42].map((y) => f.unit(f.a, 'artillery', 28, y));
  f.unit(f.a, 'engineer', 23, 43);
  f.drive(bait, 0, -1, 'n-1');
  f.run(12);
  assert(guns.every((g) => g.targetId !== bait.id) && guns.some((g) => g.targetId === other.id), 'artillery turns on the driver who moves');
}

/** A defence reaches as far on every side of its footprint, and the mark on whoever aims at the player goes as far as it does. */
function checkDefenceAim(): void {
  const f = field();
  const posts = Object.values(f.a.techTree.structures).filter((d) => d.weapon?.targets.includes('ground'));
  const type = posts.reduce((a, b) => (b.footprint.w * b.footprint.h > a.footprint.w * a.footprint.h ? b : a));
  assert(type.footprint.w >= 2, 'no defence of 2x2 to look at');
  const reach = type.weapon!.rangeTiles;
  const post = f.structure(f.a, type.id, 40, 40);
  const [w, h] = [post.tileW, post.tileH];
  for (const [x, y] of [[40 - reach, 40], [40 + w - 1 + reach, 40], [40, 40 - reach], [40, 40 + h - 1 + reach]]) {
    const tank = f.unit(f.b, 'light_tank', x, y);
    tank.hp = tank.maxHp = 1_000_000;
    f.drive(tank, 0, 0, 'n-1');
    f.run(40);
    assert(post.targetId === tank.id && post.lastFireTick > 0, `a ${type.name} leaves the tank at ${x},${y} alone`);
    const aiming = aimedBy(f.sim.state, tank, (e) => (e.kind === 'structure' ? f.sim.getStructureDef(e) : f.sim.getUnitDef(e))?.weapon?.rangeTiles ?? 0, () => true);
    assert(aiming.includes(post), `a ${type.name} fires at the tank at ${x},${y} without a mark`);
    tank.hp = 0;
    f.run(2);
  }
}

function checkRepair(): void {
  const mended = (big: boolean, hands: boolean, hitAt: number | null): number => {
    const f = field(big);
    const tank = f.unit(f.a, 'light_tank', 30, 30);
    tank.hp = tank.maxHp >> 1;
    tank.lastHitTick = f.sim.tick;
    if (hands) f.drive(tank, 0, 0);
    for (let i = 0; i < BIG_FIGHTS.repair.quietTicks + 200; i++) {
      if (hitAt !== null && i % hitAt === 0) tank.lastHitTick = f.sim.tick;
      f.run(1);
      if (big && hands && hitAt === null && i > BIG_FIGHTS.repair.quietTicks) assert(mendsAlone(tank, f.sim.tick), 'mendsAlone says no while it mends');
    }
    return tank.hp - (tank.maxHp >> 1);
  };
  assert(mended(true, true, null) > 0, 'a driven tank out of contact does not mend');
  assert(mended(true, true, null) <= Math.ceil(200 / BIG_FIGHTS.repair.everyTicks) * 5, 'it mends before its driver has kept his seat for a while');
  assert(mended(true, true, 100) === 0, 'it mends under fire');
  assert(mended(true, false, null) === 0, 'a tank nobody drives mends');
  assert(mended(false, true, null) === 0, 'it mends in an older match');
}

function checkSharedFire(): void {
  const f = field();
  const foes = [36, 38, 40, 42].map((y) => f.unit(f.b, 'light_tank', 34, y));
  const mine = [36, 37, 38, 39, 40, 41, 42, 43].map((y) => f.unit(f.a, 'light_tank', 30, y));
  for (const u of [...foes, ...mine]) u.hp = u.maxHp = 1_000_000;
  f.drive(foes[0], 128, 0, 'n-1');
  f.run(20);
  const at = foes.map((t) => mine.filter((u) => u.targetId === t.id).length);
  assert(Math.max(...at) <= 4 && Math.min(...at) >= 1, `eight tanks aim at four like this: ${at.join()}`);
  const aiming: Entity[] = aimedBy(f.sim.state, foes[0], (e) => f.sim.getUnitDef(e)?.weapon?.rangeTiles ?? 0, () => true);
  assert(aiming.length === at[0] && aiming.every((u) => mine.includes(u)), `aimedBy names ${aiming.length} of ${at[0]}`);
}

function checkMatches(): string {
  // The first line of the first wave, and two sims alike until well after it.
  const [a, b] = [new AIMatch(1, 'usa', 'medium', true), new AIMatch(1, 'usa', 'medium', true)];
  let formed = 0;
  while (a.sim.tick < 20 * 60 * 7) {
    a.step();
    b.step();
    formed = Math.max(formed, ...a.ais.map((ai: AIController) => (ai as unknown as { forming: { places: Map<number, unknown> } | null }).forming?.places.size ?? 0));
    if (a.sim.tick % 200 === 0) assert(a.digest() === b.digest(), `two sims differ at tick ${a.sim.tick}`);
  }
  assert(formed >= 7, `at most ${formed} units formed up`);
  const largest = (big: boolean) => ['usa', 'random'].map((map) => Math.max(...match(1, map, 'medium', big, 10).largest)).reduce((x, y) => x + y) / 2;
  const [now, before] = [largest(true), largest(false)];
  assert(now * 10 >= before * 13, `the largest fight between two Regulars in ten minutes has ${now} units, ${before} before`);
  return `largest fight between two Regulars in ten minutes ${before} -> ${now} units`;
}

function checkSiege(): void {
  const siege = FINAL_AI_DIFFICULTIES.medium.siege;
  assert(siege, 'a Regular has no siege guns');
  const m = new AIMatch(1, 'usa', 'medium', true);
  let most = 0;
  while (m.sim.tick < siege.fromTick + 20 * 60 * 4 && m.sim.state.phase !== 'finished') {
    m.step();
    if (m.sim.tick % 20) continue;
    for (const p of m.sim.state.players) {
      const guns = m.sim.state.entities.filter((e) => {
        const w = e.kind === 'unit' && e.hp > 0 && e.ownerId === p.id ? m.sim.getUnitDef(e)?.weapon : null;
        return w && arcs(w) && w.rangeTiles > FINAL_AI_DIFFICULTIES.medium.maxUnitRangeTiles + LONG_GUNS.rangeTiles;
      }).length;
      assert(m.sim.tick >= siege.fromTick || guns === 0, `a Regular has a siege gun at tick ${m.sim.tick}`);
      most = Math.max(most, guns);
    }
  }
  assert(most >= 1 && most <= siege.most, `a Regular had ${most} siege guns at once, its profile says ${siege.most}`);
}

export function checkBigFights(): void {
  checkSiege();
  checkTrees();
  checkSides();
  checkStandOff();
  checkShells();
  checkDefenceAim();
  checkRepair();
  checkSharedFire();
  console.log(`bigFights: ${checkFights()}; ${checkDriver()}; ${checkMatches()}`);
}
