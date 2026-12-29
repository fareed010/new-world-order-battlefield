/**
 * The air defence vehicle (`air_guard`, src/config/arsenal/airGuard.ts):
 * - every nation has one with nativeArms, with just the numbers written for it, and none without;
 * - it is good against aircraft and does nothing (China's: little) to a tank;
 * - helicopters alone lose to a mixed army with two of them, and mostly beat the same money without;
 * - a computer opponent orders none before an enemy aircraft was in its sight, and then one for every ten other units;
 * - what it can not fire at does not leave it behind: it stays with its wave.
 */
import assert from 'node:assert/strict';
import { AI_AIR_GUARD_AGAIN_TICKS, aiProfiles, type AIDifficulty } from '@/config/ai';
import { AIR_GUARD, ARSENALS } from '@/config/arsenal';
import { COUNTRY_IDS, NEW_MATCH_RULES, OLD_MATCH_RULES, PLAYABLE_COUNTRY_IDS, getCountryTechTree, type PlayableCountryId } from '@/config/countries';
import { AIController } from '../ai/AIController';
import { Simulation } from '../Simulation';
import { SUBTILES_PER_TILE as S, type Entity, type PlayerState } from '../types';
import { Field } from './directControl';

const RULES = { ...NEW_MATCH_RULES, nativeArms: true };
const ID = AIR_GUARD.id;
type Advance = { type: 'MOVE'; attackMove: true; unitIds: number[]; target: { x: number; y: number } };

// ---- The trees ----
for (const c of COUNTRY_IDS) {
  assert.ok(!(ID in getCountryTechTree(c, null, { ...NEW_MATCH_RULES, nativeArms: false }).units), `${c} has one without nativeArms`);
  const row = ARSENALS[c]?.units[ID];
  for (const rules of [RULES, { ...OLD_MATCH_RULES, nativeArms: true }]) {
    const u = getCountryTechTree(c, null, rules).units[ID];
    assert.ok(u, `${c} has none`);
    const written = { ...AIR_GUARD, ...row, weapon: { ...AIR_GUARD.weapon, ...row?.weapon } };
    assert.deepEqual([u.cost, u.hp, u.armor, u.speed, u.sightTiles, u.buildTimeTicks, u.weapon], [written.cost, written.hp, written.armor, written.speed, written.sightTiles, written.buildTimeTicks, written.weapon], `${c}: a bonus changed it`);
    assert.equal(!!u.native, !!row, `${c}: whose own`);
  }
}

// ---- Fights ----
function field(a: PlayableCountryId, b: PlayableCountryId): Field {
  const f = new Field(undefined, { longGuns: true, bigFights: true, finalRules: true, nativeArms: true });
  f.a.techTree = getCountryTechTree(a, null, RULES);
  f.b.techTree = getCountryTechTree(b, null, RULES);
  return f;
}

/** Four helicopters of `a` against as much money of `b`: four riflemen, two rocket troopers, so many air defence vehicles, and tanks for the rest. What share of itself each side keeps. */
function raid(a: PlayableCountryId, b: PlayableCountryId, guards: number): [helicopters: number, army: number] {
  const f = field(a, b);
  const { units } = f.b.techTree;
  const mix: [id: string, count: number][] = [['rifleman', 4], ['rocket_trooper', 2], [ID, guards]];
  const rest = f.a.techTree.units.attack_helicopter.cost * 4 - mix.reduce((sum, [id, n]) => sum + units[id].cost * n, 0);
  mix.push(['light_tank', Math.max(0, Math.round(rest / units.light_tank.cost))]);
  const flying = Array.from({ length: 4 }, (_, i) => f.unit(f.a, 'attack_helicopter', 30, 34 + i * 3));
  const army = mix.flatMap(([id, n]) => Array.from({ length: n }, () => id)).map((id, i) => f.unit(f.b, id, 44 + 2 * (i % 3), 35 + 2 * Math.floor(i / 3)));
  const left = (all: Entity[]) => all.reduce((sum, e) => sum + Math.max(0, e.hp) / e.maxHp, 0) / all.length;
  const advance = (seat: string, own: Entity[], foes: Entity[]): [string, Advance][] => {
    const idle = own.filter((e) => e.hp > 0 && e.order === 'idle').map((e) => e.id);
    const foe = foes.find((e) => e.hp > 0);
    return idle.length && foe ? [[seat, { type: 'MOVE', attackMove: true, unitIds: idle, target: { x: Math.floor(foe.x / S), y: Math.floor(foe.y / S) } }]] : [];
  };
  for (let i = 0; i < 20 * 120 && left(flying) > 0 && left(army) > 0; i++) f.step(...(i % 60 === 0 ? [...advance('n-0', flying, army), ...advance('n-1', army, flying)] : []));
  return [left(flying), left(army)];
}
const nations = PLAYABLE_COUNTRY_IDS.filter((c) => ARSENALS[c]);
const lines: string[] = [];
for (const b of nations) {
  // Two, or as many of a cheap one as two of the common ones cost.
  const count = Math.round((2 * AIR_GUARD.cost) / getCountryTechTree(b, null, RULES).units[ID].cost);
  const beaten = (guards: number) => nations.filter((a) => {
    const [flying, army] = raid(a, b, guards);
    return flying === 0 && army > 0;
  }).length;
  const [without, withThem] = [beaten(0), beaten(count)];
  assert.ok(without <= 2 && withThem >= 4, `${b}: of the helicopters of ${nations.length} nations its army beats ${withThem} with ${count} air defence vehicles, ${without} without`);
  lines.push(`${b} ${withThem} with ${count}, ${without} without`);
}

// Against a tank: nothing, and China's little.
for (const c of nations) {
  const f = field(c, 'usa');
  const [guard, tank] = [f.unit(f.a, ID, 40, 40), f.unit(f.b, 'heavy_tank', 44, 40)];
  f.step(['n-0', { type: 'ATTACK', unitIds: [guard.id], targetId: tank.id }]);
  while (f.sim.tick < 2400 && guard.hp > 0) f.step();
  assert.ok(guard.hp <= 0 && tank.hp > tank.maxHp * 0.7, `${c}: one tank keeps ${Math.round((100 * tank.hp) / tank.maxHp)}% against it`);
  if (!f.a.techTree.units[ID].weapon!.targets.includes('ground')) assert.equal(tank.hp, tank.maxHp, `${c}: it fired at a tank`);
}

// ---- Computer opponents ----
interface Priv {
  st: { tick: number };
  spawnUnitNear(p: PlayerState, def: unknown, near: Entity): Entity;
  placeStructure(p: PlayerState, def: unknown, x: number, y: number, complete: boolean): Entity;
  footprintError(owner: string, x: number, y: number, w: number, h: number, ignore: number, unitBlocks: undefined, water: boolean): string | null;
}
const LEVELS: readonly AIDifficulty[] = ['easy', 'medium', 'normal', 'hard'];

/** A computer nation with every building it needs, money, and `army` tanks. */
function base(level: AIDifficulty, army: number, nativeArms = true) {
  const sim = new Simulation({
    matchId: 'GUARDS', matchSeed: 5, tickRateHz: 20, inputDelayTicks: 1, mapId: 'gbr', ...RULES, nativeArms, players: ['usa', 'russia'].map((countryId, slot) => ({ id: `n-${slot}`, name: countryId, slot, countryId: countryId as PlayableCountryId })),
  });
  const priv = sim as unknown as Priv;
  const [me, foe] = [sim.getPlayer('n-0'), sim.getPlayer('n-1')];
  const yard = sim.state.entities.find((e) => e.ownerId === me.id)!;
  const profile = aiProfiles(sim.config)[level];
  for (const id of [...new Set(['construction_yard', ...profile.buildOrder, 'tech_center']), 'war_factory']) {
    const def = me.techTree.structures[id];
    if (def.placement === 'water') continue;
    const spots = Array.from({ length: 81 * 81 }, (_, i) => [(i % 81) - 40, Math.floor(i / 81) - 40]).sort((p, q) => Math.hypot(...p) - Math.hypot(...q));
    const at = spots.find(([dx, dy]) => priv.footprintError(me.id, me.spawn.x + dx, me.spawn.y + dy, def.footprint.w, def.footprint.h, -1, undefined, false) === null);
    assert.ok(at, `setup: no room for ${id}`);
    priv.placeStructure(me, def, me.spawn.x + at[0], me.spawn.y + at[1], true);
  }
  for (let i = 0; i < 8; i++) priv.spawnUnitNear(me, me.techTree.units.harvester, yard);
  const add = (n: number, id: string) => Array.from({ length: n }, () => priv.spawnUnitNear(me, me.techTree.units[id], yard));
  const others = () => sim.state.entities.filter((e) => e.kind === 'unit' && e.ownerId === me.id && sim.getUnitDef(e)?.weapon && e.typeId !== ID).length;
  add(army - others(), 'light_tank');
  assert.equal(others(), army, 'setup: the army');
  priv.st.tick = profile.thinkIntervalTicks * Math.ceil((20 * 60 * 9) / profile.thinkIntervalTicks);
  const ai = new AIController(sim, me.id, level, new Set());
  /** What it keeps back for its next building. */
  const reserve = () => (ai as unknown as { reserve(me: PlayerState, own: Entity[]): { reserve: number } }).reserve(me, sim.state.entities.filter((e) => e.ownerId === me.id)).reserve;
  /** Slot 0 thinks on the multiples of its interval. */
  const next = () => (priv.st.tick = profile.thinkIntervalTicks * (Math.floor(priv.st.tick / profile.thinkIntervalTicks) + 1));
  const thoughts = () => (ai as unknown as { thinks: number }).thinks;
  /** The air defence vehicles ordered in so many thoughts, none of them built. */
  const think = (times = 40, credits = 20_000) => {
    let ordered = 0;
    for (let i = 0; i < times; i++) {
      me.credits = credits;
      next();
      const before = thoughts();
      for (const c of ai.update()) if (c.type === 'BUILD_UNIT' && c.unitTypeId === ID) ordered++;
      assert.equal(thoughts(), before + 1, 'setup: it did not think');
    }
    return ordered;
  };
  /** An enemy helicopter over the yard; `inSight` as the map of this nation says. */
  const fly = (inSight: boolean) => {
    const e = priv.spawnUnitNear(foe, foe.techTree.units.attack_helicopter, inSight ? yard : sim.state.entities.find((x) => x.ownerId === foe.id)!);
    sim.step([]);
    assert.equal(sim.canSee(me.id, e), inSight, 'setup: what is in sight');
    // Seen once is enough: it is gone again when the vehicle is ordered.
    if (!inSight) return;
    think(1, 0);
    e.hp = 0;
  };
  return { sim, ai, me, add, think, fly, next, reserve };
}
for (const level of LEVELS) {
  const b = base(level, 10);
  assert.equal(b.think(), 0, `${level}: orders one and has seen nothing that flies`);
  b.fly(false);
  assert.equal(b.think(), 0, `${level}: knows of a helicopter that it does not see`);
  b.fly(true);
  const seen = b.ai.stateDigest();
  Object.assign(b.ai, { airSeen: false });
  assert.ok(seen !== b.ai.stateDigest(), `${level}: what it has seen is not in its hash`);
  Object.assign(b.ai, { airSeen: true });
  assert.ok(b.think(4) >= 1, `${level}: has seen a helicopter and orders none`);
  b.add(1, ID);
  assert.equal(b.think(), 0, `${level}: orders a second for ten units`);
  b.add(1, 'light_tank');
  assert.equal(b.think(4), 0, `${level}: a second one right after the first`);
  (b.sim.state as { tick: number }).tick += AI_AIR_GUARD_AGAIN_TICKS;
  assert.ok(b.think(4) >= 1, `${level}: eleven units and no second one`);
  (b.sim.state as { tick: number }).tick += AI_AIR_GUARD_AGAIN_TICKS;
  b.sim.state.entities.find((e) => e.ownerId === b.me.id && e.typeId === 'war_factory')!.productionQueue.push(ID);
  assert.equal(b.think(), 0, `${level}: does not count the one being built`);
}
{
  // Short of money it waits for the vehicle and buys nothing else; the same purse buys a tank where nothing has flown.
  const buys = (seen: boolean) => {
    const b = base('hard', 10);
    if (seen) b.fly(true);
    const bought: string[] = [];
    for (let i = 0; i < 20; i++) {
      b.me.credits = b.reserve() + b.me.techTree.units[ID].cost - 1;
      b.next();
      for (const c of b.ai.update()) if (c.type === 'BUILD_UNIT') bought.push(c.unitTypeId);
    }
    return bought.length;
  };
  assert.deepEqual([buys(true), buys(false) > 0], [0, true], 'spends what it saves for the vehicle');
}
{
  const b = base('normal', 10, false);
  b.fly(true);
  assert.equal(b.think(), 0, 'without nativeArms');
}
{
  // A wave that has arrived: the vehicle, idle and far from the others, comes to them.
  const b = base('normal', 10);
  const [guard] = b.add(1, ID);
  const tank = b.sim.state.entities.find((e) => e.ownerId === b.me.id && e.typeId === 'light_tank')!;
  Object.assign(guard, { x: tank.x + 12 * S, y: tank.y });
  const attackers = (b.ai as unknown as { attackers: Set<number> }).attackers;
  const sent = () => {
    for (let i = 0; i < 12; i++) {
      attackers.add(tank.id).add(guard.id);
      b.next();
      for (const c of b.ai.update()) if (c.type === 'MOVE' && c.unitIds.length === 1 && c.unitIds[0] === guard.id) return c.target;
    }
    return null;
  };
  const to = sent();
  assert.ok(to && Math.hypot(to.x - tank.x / S, to.y - tank.y / S) < 2, `the vehicle is left behind by its wave: ${JSON.stringify(to)}`);
}
console.log(`airGuard: ${COUNTRY_IDS.length} nations have it as written; of ${nations.length} nations' helicopters an army beats: ${lines.join('; ')}; it does nothing to a tank; ${LEVELS.length} levels order one for ten units, once one flew in sight`);
