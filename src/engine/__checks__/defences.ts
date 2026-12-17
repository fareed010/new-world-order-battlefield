/**
 * Base defences (backlog F1, SIM_VERSION 20):
 * - the blueprints are data (role 'defense', a weapon, power cost, armour class, sight) and every
 *   nation's tree has them;
 * - a Gun Turret holds fire with only own and allied units in range (it never shoots allies);
 * - a hostile infantry squad attack-moving onto it is destroyed, every shot at a hostile, and the
 *   turret survives; kills are credited to its nation;
 * - a defence is not a build-zone anchor (no tower creep);
 * - the AI builds 1-2 defences (Hard) and at most one (Easy) within the golden horizon, on the side
 *   of its yard that faces the enemy;
 * - an equal-range unit attacking a defence takes fire (range from the footprint edge, SIM_VERSION 21);
 * - two identical runs with a defence fight hash identically.
 */

import type { GameCommand, MatchConfig } from '@/shared/types';
import { compareCommands } from '@/shared/types';
import { BASE_STRUCTURES } from '@/config/structures';
import type { ResolvedStructure, ResolvedUnit } from '@/config/countries';
import { SUBTILES_PER_TILE } from '@/config/units';
import { Simulation } from '../Simulation';
import { AIController } from '../ai/AIController';
import { isTerrainBuildable, isTerrainPassable, type Entity, type PlayerState } from '../types';

const S = SUBTILES_PER_TILE;
const HALF = S >> 1;

function fail(msg: string): never {
  console.error(`FAIL: defences: ${msg}`);
  process.exit(1);
}

interface SimPrivate {
  spawnUnitNear(p: PlayerState, def: ResolvedUnit, near: Entity): Entity;
  placeStructure(p: PlayerState, def: ResolvedStructure, x: number, y: number, complete: boolean): Entity;
}
const internals = (sim: Simulation) => sim as unknown as SimPrivate;

/** 4 nations in 'blocs': n-0 and n-2 allied (east), n-1 and n-3 allied (west). */
function make(): { sim: Simulation; step: (cmds?: Record<string, unknown>[]) => void } {
  const config: MatchConfig = {
    matchId: 'DEFENCES',
    matchSeed: 4242,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    diplomacy: 'blocs',
    players: ['usa', 'china', 'united_kingdom', 'russia'].map((countryId, i) => ({
      id: `n-${i}`,
      name: `N${i}`,
      slot: i,
      countryId,
      blocId: i % 2 === 0 ? 'east' : 'west',
    })),
  };
  const sim = new Simulation(config);
  if (sim.state.players.map((p) => p.allianceId).join(',') !== '0,1,0,1') fail('scenario alliances are not east/west');
  let seq = 0;
  const step = (cmds: Record<string, unknown>[] = []) =>
    sim.step(cmds.map((c) => ({ ...c, tick: sim.tick + 1, seq: seq++ }) as unknown as GameCommand));
  step();
  return { sim, step };
}

/** Removes every unit so only the scenario's own entities act. */
function clearUnits(sim: Simulation, step: () => void): void {
  for (const e of sim.state.entities as Entity[]) if (e.kind === 'unit') e.hp = 0;
  step();
}

/** An open (buildable, empty) square of side `size` around which units can stand, near (cx, cy). */
function openSquare(
  sim: Simulation,
  cx: number,
  cy: number,
  size: number,
  from = 4,
  accept: (x: number, y: number) => boolean = () => true,
): { x: number; y: number } {
  const st = sim.state;
  const W = st.width;
  const open = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < W && y < st.height && isTerrainBuildable(st.tiles[y * W + x]) && isTerrainPassable(st.tiles[y * W + x]) && st.structureGrid[y * W + x] === 0;
  for (let r = from; r < 40; r++) {
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        let ok = true;
        for (let dy = 0; dy < size && ok; dy++) for (let dx = 0; dx < size && ok; dx++) ok = open(x + dx, y + dy);
        if (ok && accept(x, y)) return { x, y };
      }
    }
  }
  fail('no open square on the map');
}

function spawn(sim: Simulation, owner: string, typeId: string, x: number, y: number): Entity {
  const p = sim.getPlayer(owner);
  const def = p.techTree.units[typeId] ?? fail(`no ${typeId} for ${owner}`);
  const anchor = sim.state.entities.find((e) => e.ownerId === owner && e.kind === 'structure') ?? fail(`no structure for ${owner}`);
  const u = internals(sim).spawnUnitNear(p, def, anchor);
  u.x = u.prevX = x * S + HALF;
  u.y = u.prevY = y * S + HALF;
  u.order = 'idle';
  return u;
}

function checkBlueprints(): void {
  const defs = Object.values(BASE_STRUCTURES).filter((d) => d.role === 'defense');
  if (defs.length !== 2) fail(`expected 2 defence blueprints, found ${defs.length}`);
  for (const d of defs) {
    if (!('weapon' in d) || !d.weapon) fail(`${d.id} has no weapon`);
    if (!d.buildable || d.power >= 0 || d.sightTiles < d.weapon.rangeTiles) fail(`${d.id}: needs buildable, a power cost and sight >= range`);
    for (const n of [d.cost, d.hp, d.armor, d.weapon.damage, d.weapon.rangeTiles, d.weapon.cooldownTicks]) {
      if (!Number.isInteger(n) || n <= 0) fail(`${d.id}: non-integer or non-positive stat ${n}`);
    }
  }
  const turret = BASE_STRUCTURES.gun_turret;
  if (!turret.prerequisites.includes('barracks') || turret.weapon!.targets.includes('air')) fail('gun_turret: an early anti-ground turret after the barracks');
  const missile = BASE_STRUCTURES.missile_emplacement;
  if (!missile.weapon!.targets.includes('air') || missile.weapon!.warhead !== 'ap_rocket') fail('missile_emplacement: anti-air / anti-armour');
  const { sim } = make();
  for (const p of sim.state.players) {
    for (const d of defs) if (p.techTree.structures[d.id]?.weapon === undefined) fail(`${p.countryId} tree lacks ${d.id}`);
  }
}

function checkTurretFight(): string {
  const { sim, step } = make();
  clearUnits(sim, step);
  const east = sim.getPlayer('n-0');
  const spot = openSquare(sim, east.spawn.x, east.spawn.y, 9);
  const tx = spot.x + 4;
  const ty = spot.y + 4;
  const turret = internals(sim).placeStructure(east, east.techTree.structures['gun_turret'], tx, ty, true);
  const range = east.techTree.structures['gun_turret'].weapon!.rangeTiles;

  // Phase 1: own and allied (n-2) infantry right next to the turret: no shot, no damage.
  const friends = [
    spawn(sim, 'n-0', 'rifleman', tx - 1, ty),
    spawn(sim, 'n-2', 'rifleman', tx + 1, ty),
    spawn(sim, 'n-2', 'rifleman', tx, ty + 2),
    spawn(sim, 'n-2', 'rocket_trooper', tx + 2, ty + 1),
  ];
  for (let i = 0; i < 200; i++) step();
  if (turret.lastFireTick !== -1 || turret.targetId !== null) fail('the turret fired with only own and allied units in range');
  for (const f of friends) if (f.hp !== f.maxHp) fail(`a friendly ${f.typeId} (${f.ownerId}) took damage next to the turret`);
  for (const f of friends) f.hp = 0;
  step();

  // Phase 2: a hostile (n-1) rifle squad attack-moves onto the turret from beyond its range, while
  // an allied (n-2) engineer stands beside it.
  const ally = spawn(sim, 'n-2', 'engineer', tx + 1, ty + 1);
  const far = range + 6;
  const squad: Entity[] = [];
  for (let k = 0; k < 5; k++) squad.push(spawn(sim, 'n-1', 'rifleman', tx + far, ty - 2 + k));
  const killedBefore = east.unitsKilled;
  step([{ type: 'MOVE', playerId: 'n-1', unitIds: squad.map((u) => u.id), target: { x: tx, y: ty }, attackMove: true }]);
  let shots = 0;
  let lastShot = -1;
  let firstShotDist = -1;
  for (let i = 0; i < 1600 && squad.some((u) => u.hp > 0); i++) {
    step();
    if (turret.lastFireTick === sim.tick) {
      // The target may already be removed (killed this tick): look it up among the scenario's units.
      const t = [...squad, ally].find((u) => u.id === turret.lastFireTargetId);
      if (!t) fail('the turret fired at an entity outside the scenario');
      if (t === ally || !sim.isHostile(turret.ownerId, t.ownerId)) fail(`the turret shot a non-hostile ${t.typeId} (${t.ownerId})`);
      shots++;
      lastShot = sim.tick;
      if (firstShotDist < 0) {
        // Range is measured from the footprint point nearest the target (SIM_VERSION 21).
        const cx = Math.min(Math.max(t.x, turret.x), turret.x + turret.tileW * S - 1);
        const cy = Math.min(Math.max(t.y, turret.y), turret.y + turret.tileH * S - 1);
        firstShotDist = Math.max(Math.abs(t.x - cx), Math.abs(t.y - cy));
      }
    }
  }
  const alive = squad.filter((u) => u.hp > 0).length;
  if (alive > 0) fail(`${alive}/5 hostile riflemen survived the turret`);
  if (turret.hp <= 0) fail('the turret was destroyed by 5 riflemen');
  if (shots === 0) fail('the turret never fired');
  if (firstShotDist > range * S + HALF) fail(`the turret fired beyond its range (${firstShotDist} subtiles)`);
  if (east.unitsKilled - killedBefore !== 5) fail(`turret kills credited ${east.unitsKilled - killedBefore}, expected 5`);

  // Not a build-zone anchor: nothing may be placed next to a lone turret outside the base zone.
  const zone0 = sim.getBuildZone('n-0');
  const W = sim.state.width;
  const lone = openSquare(sim, east.spawn.x, east.spawn.y, 6, 10, (x, y) => {
    for (let dy = -2; dy < 8; dy++) for (let dx = -2; dx < 8; dx++) if (zone0[(y + dy) * W + x + dx] !== 0) return false;
    return true;
  });
  const next = { x: lone.x + 3, y: lone.y + 2 };
  const at = next.y * sim.state.width + next.x;
  if (sim.getBuildZone('n-0')[at] !== 0) fail('setup: the lone turret spot is inside the build zone');
  internals(sim).placeStructure(east, east.techTree.structures['gun_turret'], lone.x + 2, lone.y + 2, true);
  east.credits = 100000;
  for (let i = 0; i < 20; i++) step(); // territory refresh
  if (sim.getBuildZone('n-0')[at] !== 0) fail('a lone turret extended the build zone (tower creep)');
  if (sim.canPlaceStructure('n-0', 'power_plant', next)) fail('a power plant was placeable next to a lone turret');
  return `squad of 5 down in ${lastShot} ticks with ${shots} shots, turret hp ${turret.hp}/${turret.maxHp}`;
}

/**
 * Polish loop 17 (SIM_VERSION 21): a unit with the same range as a defence cannot outrange it. A
 * lone Rocket Trooper (range 6) ordered to ATTACK a Gun Turret (range 6) takes fire before the
 * turret falls; before, it stopped just outside the turret's centre-measured reach and won for free.
 */
function checkEqualRange(): string {
  const { sim, step } = make();
  clearUnits(sim, step);
  const east = sim.getPlayer('n-0');
  east.credits = 0; // no repairs or rebuilds
  const spot = openSquare(sim, east.spawn.x, east.spawn.y, 9);
  const tx = spot.x + 4;
  const ty = spot.y + 4;
  const turret = internals(sim).placeStructure(east, east.techTree.structures['gun_turret'], tx, ty, true);
  const trooperDef = sim.getPlayer('n-1').techTree.units['rocket_trooper'] ?? fail('no rocket_trooper for n-1');
  if (trooperDef.weapon!.rangeTiles !== east.techTree.structures['gun_turret'].weapon!.rangeTiles) fail('setup: rocket_trooper and gun_turret ranges differ');
  const trooper = spawn(sim, 'n-1', 'rocket_trooper', tx + 4, ty);
  step([{ type: 'ATTACK', playerId: 'n-1', unitIds: [trooper.id], targetId: turret.id }]);
  let shots = 0;
  for (let i = 0; i < 4000 && turret.hp > 0 && trooper.hp > 0; i++) {
    step();
    if (turret.lastFireTick === sim.tick && turret.lastFireTargetId === trooper.id) shots++;
  }
  if (shots === 0) fail(`an equal-range rocket_trooper outranged the gun_turret (turret hp ${turret.hp}, trooper hp ${trooper.hp})`);
  if (trooper.hp >= trooper.maxHp) fail('the equal-range rocket_trooper took no damage from the gun_turret');
  return `equal-range trooper took ${shots} turret shots`;
}

/** Two identical runs with defences fighting agree on every hash part. */
function checkDeterministic(): void {
  const run = () => {
    const { sim, step } = make();
    const west = sim.getPlayer('n-1');
    const spot = openSquare(sim, west.spawn.x, west.spawn.y, 4);
    internals(sim).placeStructure(west, west.techTree.structures['missile_emplacement'], spot.x + 1, spot.y + 1, true);
    const tanks = sim.state.entities.filter((e) => e.ownerId === 'n-0' && e.kind === 'unit' && e.category !== null && e.layer === 'ground').map((e) => e.id);
    step([{ type: 'MOVE', playerId: 'n-0', unitIds: tanks, target: { x: spot.x + 1, y: spot.y + 1 }, attackMove: true }]);
    for (let i = 0; i < 1500; i++) step();
    return sim.stateHashParts().join('.');
  };
  if (run() !== run()) fail('two identical defence runs diverged');
}

/** AI: Hard builds 1-2 defences toward the enemy, Easy at most one, within the golden horizon. */
function checkAI(): string {
  const config: MatchConfig = {
    matchId: 'DEF-AI',
    matchSeed: 123456789,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: [
      { id: 'p-hard', name: 'Hard', slot: 0, countryId: 'usa' },
      { id: 'p-easy', name: 'Easy', slot: 1, countryId: 'germany' },
    ],
  };
  const sim = new Simulation(config);
  const bots = [new AIController(sim, 'p-hard', 'hard'), new AIController(sim, 'p-easy', 'easy')];
  const seq = [0, 0];
  let pending: GameCommand[] = [];
  for (let t = 0; t <= 6000; t++) {
    sim.step(pending);
    pending = [];
    bots.forEach((bot, i) => {
      for (const c of bot.update()) pending.push({ ...c, seq: seq[i]++, playerId: bot.playerId, tick: t + 1 } as GameCommand);
    });
    pending.sort(compareCommands);
  }
  const defences = (id: string) =>
    sim.state.entities.filter((e) => e.ownerId === id && e.kind === 'structure' && e.hp > 0 && sim.getStructureDef(e)?.role === 'defense');
  const hard = defences('p-hard');
  const easy = defences('p-easy');
  if (hard.length < 1 || hard.length > 2) fail(`Hard AI built ${hard.length} defences, expected 1-2`);
  if (easy.length > 1) fail(`Easy AI built ${easy.length} defences, expected at most 1`);
  // Toward the enemy: each Hard defence is nearer the enemy spawn than the Hard yard is.
  const foe = sim.getPlayer('p-easy').spawn;
  const yard = sim.state.entities.find((e) => e.ownerId === 'p-hard' && sim.getStructureDef(e)?.role === 'construction');
  if (yard) {
    const d = (e: Entity) => {
      const x = Math.floor(e.x / S) + (e.tileW >> 1) - foe.x;
      const y = Math.floor(e.y / S) + (e.tileH >> 1) - foe.y;
      return x * x + y * y;
    };
    // The first defence (the F1 turret) leads toward the enemy; a later one may sit beside the yard
    // when the approach is full (polish loop 57: Ruthless's bigger home army and extra harvesters
    // crowd it; its missile emplacement landed level with the yard, 0.2 tiles farther), never behind.
    hard.sort((p, q) => p.id - q.id);
    if (hard.length && d(hard[0]) >= d(yard)) fail(`Hard AI ${hard[0].typeId} is not on the enemy side of its yard`);
    for (const e of hard) if (Math.sqrt(d(e)) > Math.sqrt(d(yard)) + 1) fail(`Hard AI ${e.typeId} is behind its yard`);
  }
  return `hard ${hard.map((e) => e.typeId).join('+')}, easy ${easy.length}`;
}

/**
 * Playtest 4 batch 3 (SIM_VERSION 26): a lone hostile MCV parked beside a Gun Turret plus a starting
 * squad (3 riflemen, 1 recon buggy) falls in well under 40 s. With the old heavy armour it soaked
 * them for over a minute and kept a beaten nation alive.
 */
function checkLoneMcv(): string {
  const { sim, step } = make();
  clearUnits(sim, step);
  const east = sim.getPlayer('n-0');
  const spot = openSquare(sim, east.spawn.x, east.spawn.y, 9);
  const tx = spot.x + 4;
  const ty = spot.y + 4;
  internals(sim).placeStructure(east, east.techTree.structures['gun_turret'], tx, ty, true);
  const mcv = spawn(sim, 'n-1', 'mcv', tx + 3, ty);
  for (const [k, typeId] of (['rifleman', 'rifleman', 'rifleman', 'recon_buggy'] as const).entries()) spawn(sim, 'n-0', typeId, tx - 1, ty - 1 + k);
  let ticks = 0;
  const limit = 40 * 20;
  for (; ticks < limit && mcv.hp > 0; ticks++) step();
  if (mcv.hp > 0) fail(`a lone MCV survived a Gun Turret and a starting squad for ${limit / 20} s (hp ${mcv.hp}/${mcv.maxHp})`);
  return `lone MCV down in ${ticks} ticks`;
}

export function checkDefences(): void {
  const started = Date.now();
  checkBlueprints();
  const fight = checkTurretFight();
  const equal = checkEqualRange();
  const mcv = checkLoneMcv();
  checkDeterministic();
  const ai = checkAI();
  console.log(`defences: blueprints, no friendly fire, ${fight}, ${equal}, ${mcv}, no tower creep, deterministic, AI ${ai} (${Date.now() - started} ms)`);
}
