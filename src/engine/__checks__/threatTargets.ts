/**
 * Threat-aware targeting and harvester path cost (polish loop 30, SIM_VERSION 39), run by
 * test:determinism:
 * - a unit auto-targeting an enemy power plant drops it for the enemy tank shooting it (it kept
 *   shooting the building and lost 300+ hp while the tank took none);
 * - a gun turret shooting a passing enemy harvester switches to the enemy tank in its range;
 * - a full harvester outside a refinery walled in by turrets runs no A* toward the unreachable ring
 *   (each retry ran up to ~17 whole-region searches, a 30-50 ms tick spike);
 * - AI base defenders attack-move to an intruder (an explicit ATTACK had no leash), and a home unit
 *   chasing a non-intruder out of the base is recalled.
 */

import { compareCommands, type GameCommand, type MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { AIController } from '../ai/AIController';
import { AI_BASE_RADIUS_TILES } from '@/config/ai';
import { applyPct } from '@/config/countries';
import { REPAIR_COST_PCT } from '../constants';
import { SUBTILES_PER_TILE as S, Terrain, type Entity, type PlayerState } from '../types';
import { spotted } from './spotted';

function fail(msg: string): never {
  console.error(`FAIL: threatTargets: ${msg}`);
  process.exit(1);
}

type Priv = {
  placeStructure: (p: PlayerState, def: unknown, x: number, y: number, complete: boolean) => Entity;
  spawnUnitNear: (p: PlayerState, def: unknown, near: Entity) => Entity;
  pathfinder: { findPath: (...args: unknown[]) => number[] };
};

function make(id: string, seed = 3): { sim: Simulation; priv: Priv } {
  const config: MatchConfig = {
    matchId: id,
    matchSeed: seed,
    tickRateHz: 20,
    inputDelayTicks: 1,
    mapId: 'random',
    players: ['usa', 'russia'].map((countryId, i) => ({ id: `n-${i}`, name: `N${i}`, slot: i, countryId })),
  };
  const sim = new Simulation(config);
  for (const e of sim.state.entities) if (e.kind === 'unit') e.hp = 0;
  sim.step([]);
  return { sim, priv: sim as unknown as Priv };
}

/** An open grass block of w x h tiles (plus a margin), scanning from `from` outward. */
function openSpot(sim: Simulation, from: { x: number; y: number }, w: number, h: number, margin: number): { x: number; y: number } {
  const st = sim.state;
  const W = st.width;
  for (let r = 0; r < 60; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const x = from.x + dx;
        const y = from.y + dy;
        let ok = true;
        for (let ty = y - margin; ty < y + h + margin && ok; ty++)
          for (let tx = x - margin; tx < x + w + margin && ok; tx++)
            ok = tx >= 0 && ty >= 0 && tx < W && ty < st.height && st.tiles[ty * W + tx] === Terrain.Grass && st.structureGrid[ty * W + tx] === 0;
        if (ok) return { x, y };
      }
  return fail(`no open ${w}x${h} spot (margin ${margin})`);
}

function put(u: Entity, tx: number, ty: number): void {
  u.x = u.prevX = tx * S + (S >> 1);
  u.y = u.prevY = ty * S + (S >> 1);
  u.order = 'idle';
  u.targetId = null;
}

function checkUnitDropsUnarmedTarget(): void {
  const { sim, priv } = make('THREAT1');
  const a = sim.getPlayer('n-0');
  const b = sim.getPlayer('n-1');
  const ppDef = b.techTree.structures.power_plant ?? fail('no power plant');
  const spot = openSpot(sim, { x: sim.state.width >> 1, y: sim.state.height >> 1 }, ppDef.footprint.w + 2, 16, 1);
  const pp = priv.placeStructure(b, ppDef, spot.x, spot.y, true);
  const heavy = priv.spawnUnitNear(a, a.techTree.units.heavy_tank ?? fail('no heavy tank'), pp);
  put(heavy, spot.x + pp.tileW, spot.y);
  // The enemy tank drives in from out of sight once the heavy tank is on the power plant.
  const light = priv.spawnUnitNear(b, b.techTree.units.light_tank ?? fail('no light tank'), pp);
  put(light, spot.x + pp.tileW, spot.y + 15);
  for (let t = 0; t < 40 && heavy.targetId !== pp.id; t++) sim.step([]);
  if (heavy.targetId !== pp.id) fail('setup: the heavy tank never auto-targeted the power plant');
  light.order = 'attack';
  light.targetId = heavy.id;
  light.autoTarget = false;
  let hitAt = -1;
  for (let t = 0; t < 200 && heavy.targetId !== light.id; t++) {
    sim.step([]);
    if (hitAt < 0 && heavy.hp < heavy.maxHp) hitAt = t;
  }
  if (hitAt < 0) fail('setup: the enemy tank never hit the heavy tank');
  if (heavy.targetId !== light.id || pp.hp <= 0) fail(`the heavy tank kept shooting the power plant (target ${heavy.targetId}) while the enemy tank shot it (hp ${heavy.hp})`);
}

function checkDefencePrefersArmed(): void {
  const { sim, priv } = make('THREAT2');
  const a = sim.getPlayer('n-0');
  const b = sim.getPlayer('n-1');
  const turDef = a.techTree.structures.gun_turret ?? fail('no gun turret');
  const spot = openSpot(sim, { x: sim.state.width >> 1, y: sim.state.height >> 1 }, 2, 2, 5);
  const tur = priv.placeStructure(a, turDef, spot.x, spot.y, true);
  const harv = priv.spawnUnitNear(b, b.techTree.units.harvester ?? fail('no harvester'), tur);
  put(harv, spot.x - 1, spot.y);
  harv.harvestState = 'waiting';
  harv.harvestTimer = 1_000_000;
  for (let t = 0; t < 30 && tur.targetId !== harv.id; t++) sim.step([]);
  if (tur.targetId !== harv.id) fail('setup: the turret never targeted the harvester');
  const tank = priv.spawnUnitNear(b, b.techTree.units.light_tank ?? fail('no light tank'), tur);
  put(tank, spot.x + tur.tileW + 2, spot.y);
  tank.order = 'attack';
  tank.targetId = tur.id;
  tank.autoTarget = false;
  for (let t = 0; t < 40 && tur.targetId !== tank.id; t++) sim.step([]);
  if (tur.targetId !== tank.id) fail(`the turret kept shooting the harvester (target ${tur.targetId}) while a tank shelled it`);
}

function checkWalledRefineryNoSearch(): number {
  const { sim, priv } = make('THREAT3', 5);
  const p = sim.getPlayer('n-0');
  const ref = p.techTree.structures.refinery ?? fail('no refinery');
  const tur = p.techTree.structures.gun_turret ?? fail('no gun turret');
  const fw = ref.footprint.w;
  const fh = ref.footprint.h;
  const spot = openSpot(sim, p.spawn, fw, fh, 4);
  const refinery = priv.placeStructure(p, ref, spot.x, spot.y, true);
  for (const e of sim.state.entities) if (e.kind === 'unit' && e.ownerId === p.id) e.hp = 0; // its free harvester
  sim.step([]);
  for (let y = spot.y - 2; y <= spot.y + fh + 1; y++)
    for (let x = spot.x - 2; x <= spot.x + fw + 1; x++)
      if (y === spot.y - 2 || y === spot.y + fh + 1 || x === spot.x - 2 || x === spot.x + fw + 1) priv.placeStructure(p, tur, x, y, true);
  const h = priv.spawnUnitNear(p, p.techTree.units.harvester ?? fail('no harvester'), refinery);
  put(h, spot.x - 4, spot.y - 4);
  h.cargo = h.cargoCapacity;
  h.order = 'harvest';
  h.harvestState = 'return';
  const pf = priv.pathfinder;
  const orig = pf.findPath.bind(pf);
  let searches = 0;
  pf.findPath = (...args: unknown[]) => {
    searches++;
    return orig(...args);
  };
  const states = new Set<string>();
  for (let t = 0; t < 400; t++) {
    sim.step([]);
    states.add(h.harvestState);
  }
  pf.findPath = orig;
  if (!states.has('to_refinery')) fail(`setup: the harvester never headed for the refinery (${[...states].join(', ')})`);
  if (h.cargo !== h.cargoCapacity) fail('setup: the harvester unloaded at a walled-in refinery');
  // One fallback search per 'return' (every HARVEST_RETRY_TICKS), never one per ring tile.
  if (searches > 20) fail(`a harvester outside a walled-in refinery ran ${searches} A* searches in 400 ticks`);
  return searches;
}

function checkAIDefendersLeashed(): void {
  const { sim, priv } = make('THREAT4', 7);
  const a = sim.getPlayer('n-0');
  const b = sim.getPlayer('n-1');
  const yard = sim.state.entities.find((e) => e.ownerId === 'n-1' && e.typeId === 'construction_yard') ?? fail('no yard');
  const tanks: Entity[] = [];
  for (let k = 0; k < 4; k++) tanks.push(priv.spawnUnitNear(b, b.techTree.units.light_tank ?? fail('no light tank'), yard));
  const intruder = priv.spawnUnitNear(a, a.techTree.units.light_tank ?? fail('no light tank'), yard);
  const ai = new AIController(sim, 'n-1', 'hard');
  const think = (): GameCommand[] => {
    const cmds = ai.update().map((c, i) => ({ ...c, seq: i, playerId: 'n-1', tick: sim.tick + 1 }) as GameCommand);
    sim.step(cmds.sort(compareCommands));
    return cmds;
  };
  const seen: GameCommand[] = [];
  for (let t = 0; t < 40; t++) seen.push(...think());
  if (seen.some((c) => c.type === 'ATTACK' && c.targetId === intruder.id)) fail('AI defenders got an explicit (leash-free) ATTACK on an intruder');
  if (!seen.some((c) => c.type === 'MOVE' && c.attackMove)) fail('AI defenders did not attack-move to the intruder');
  // A home unit outside the base on an explicit attack of a non-intruder far away is called back.
  intruder.hp = 0;
  const cx = yard.x + ((yard.tileW * S) >> 1);
  const dir = cx / S > sim.state.width / 2 ? -1 : 1;
  const far = priv.spawnUnitNear(a, a.techTree.units.light_tank ?? fail('no light tank'), yard);
  const tx = Math.floor(cx / S) + dir * (AI_BASE_RADIUS_TILES + 12);
  const ty = Math.floor((yard.y + ((yard.tileH * S) >> 1)) / S);
  put(far, tx, ty);
  // It holds and does not shoot first: a home unit in a fire fight is not recalled (SIM_VERSION 64).
  far.holdPosition = true;
  const chaser = tanks[0];
  put(chaser, tx - dir * 6, ty);
  chaser.order = 'attack';
  chaser.targetId = far.id;
  chaser.autoTarget = false;
  let recalled = false;
  for (let t = 0; t < 40 && !recalled; t++) recalled = think().some((c) => c.type === 'MOVE' && !c.attackMove && c.unitIds.includes(chaser.id));
  if (!recalled) fail('a home unit chasing a non-intruder out of the base was not recalled');
}

/**
 * SIM_VERSION 64 (polish loop 56): an explicit ATTACK on an enemy yard walked three light tanks past
 * a guard tank that killed one of them unanswered (0 shots at it in 600 ticks). They now answer the
 * armed guard, then go back to the ordered yard.
 */
function checkExplicitAttackAnswersFire(refusedMidFight = false): void {
  const { sim, priv } = make('THREAT5', 5);
  const a = sim.getPlayer('n-0');
  const b = sim.getPlayer('n-1');
  const yard = sim.state.entities.find((e) => e.ownerId === 'n-1' && e.typeId === 'construction_yard') ?? fail('no yard');
  const lt = (p: PlayerState) => p.techTree.units.light_tank ?? fail('no light tank');
  const yx = Math.floor(yard.x / S);
  const yy = Math.floor(yard.y / S);
  const guard = priv.spawnUnitNear(b, lt(b), yard);
  put(guard, yx - 2, yy + 1);
  const ours = [0, 1, 2].map((k) => {
    const u = priv.spawnUnitNear(a, lt(a), yard);
    put(u, yx - 11, yy + k);
    return u;
  });
  let seq = 0;
  sim.step([{ type: 'ATTACK', playerId: 'n-0', seq: seq++, tick: sim.tick + 1, unitIds: ours.map((u) => u.id), targetId: spotted(sim, 'n-0', yard.id) } as GameCommand]);
  let shots = 0;
  let resumed = false;
  // SIM_VERSION 65 (polish loop 57): an ATTACK the sim refuses (no such target) sent while they answer
  // fire gives them no new order, so they must still go back to the yard (it erased the resume target).
  let refused = !refusedMidFight;
  for (let t = 0; t < 900 && !resumed; t++) {
    if (!refused && ours.some((u) => u.hp > 0 && u.targetId === guard.id)) {
      refused = true;
      sim.step([{ type: 'ATTACK', playerId: 'n-0', seq: seq++, tick: sim.tick + 1, unitIds: ours.map((u) => u.id), targetId: 999999 } as GameCommand]);
    } else sim.step([]);
    for (const u of ours) if (u.hp > 0 && u.lastFireTick === sim.tick && u.lastFireTargetId === guard.id) shots++;
    resumed = guard.hp <= 0 && ours.some((u) => u.hp > 0 && u.order === 'attack' && u.targetId === yard.id && !u.autoTarget && u.lastFireTick === sim.tick);
  }
  if (shots === 0) fail('units on an explicit ATTACK on a yard never fired back at the guard tank shooting them');
  if (guard.hp > 0) fail(`the guard tank survived the attackers (${guard.hp} hp)`);
  if (!refused) fail('setup: the attackers never answered the guard before the refused ATTACK');
  if (!resumed)
    fail(
      `after the guard died the attackers did not go back to the ordered yard${refusedMidFight ? ' (a refused ATTACK came mid-fight)' : ''} (${ours.map((u) => `${u.hp}:${u.order}:${u.targetId}:${u.autoTarget}`).join(' ')})`,
    );
  if (refusedMidFight) return;
  // A focus-fire ATTACK on an armed unit stays on it (no switch to another attacker).
  const target = priv.spawnUnitNear(b, lt(b), yard);
  put(target, yx - 3, yy + 3);
  const other = priv.spawnUnitNear(b, lt(b), yard);
  put(other, yx - 3, yy - 2);
  const live = ours.filter((u) => u.hp > 0);
  sim.step([{ type: 'ATTACK', playerId: 'n-0', seq: seq++, tick: sim.tick + 1, unitIds: live.map((u) => u.id), targetId: spotted(sim, 'n-0', target.id) } as GameCommand]);
  for (let t = 0; t < 60; t++) {
    sim.step([]);
    if (target.hp <= 0) break;
    for (const u of live) if (u.hp > 0 && u.targetId !== target.id) fail('a focus-fire ATTACK on an armed tank switched to another attacker');
  }
}

/**
 * SIM_VERSION 64 (polish loop 56): an AI home unit answering a raider just outside the base radius
 * was recalled with a plain MOVE and walked home without firing back (seed 3: the rifleman fired 0
 * shots to the raider's 2 and died). It is not recalled while it answers fire.
 */
function checkRecallAnswersFire(): void {
  const sim = new Simulation({
    matchId: 'RC',
    matchSeed: 3,
    tickRateHz: 20,
    inputDelayTicks: 1,
    mapId: 'random',
    players: ['usa', 'russia'].map((countryId, i) => ({ id: `p${i}`, name: `P${i}`, slot: i, countryId })),
  });
  const bot = new AIController(sim, 'p0', 'normal');
  let seq = 0;
  let hseq = 0;
  let planned: GameCommand[] = [];
  let watch = -1;
  let plainRecall = false;
  const step = (human: Record<string, unknown>[] = []) => {
    sim.step([...planned, ...human.map((c) => ({ playerId: 'p1', seq: hseq++, tick: sim.tick + 1, ...c }) as unknown as GameCommand)].sort(compareCommands));
    planned = [];
    for (const c of bot.update()) {
      planned.push({ ...c, seq: seq++, playerId: 'p0', tick: sim.tick + 1 } as GameCommand);
      if (c.type === 'MOVE' && !c.attackMove && watch >= 0 && c.unitIds.includes(watch)) plainRecall = true;
    }
  };
  for (let t = 0; t < 20 * 60 * 3; t++) step();
  const yard = sim.state.entities.find((e) => e.ownerId === 'p0' && e.typeId === 'construction_yard') ?? fail('no yard');
  const yc = { x: Math.floor(yard.x / S) + 1, y: Math.floor(yard.y / S) + 1 };
  const p1 = sim.getPlayer('p1');
  const dir = { x: Math.sign(sim.state.width / 2 - yc.x) || 1, y: Math.sign(sim.state.height / 2 - yc.y) || 1 };
  const W = sim.state.width;
  const passable = (x: number, y: number) => sim.state.structureGrid[y * W + x] === 0 && sim.sameGroundRegion({ x, y }, { x: yc.x + dir.x * 4, y: yc.y + dir.y * 4 });
  let spot = { x: yc.x + dir.x * 15, y: yc.y + dir.y * 15 };
  for (let k = 15; k > 10 && !passable(spot.x, spot.y); k--) spot = { x: yc.x + dir.x * k, y: yc.y + dir.y * k };
  const raider = (sim as unknown as Priv).spawnUnitNear(p1, p1.techTree.units.light_tank ?? fail('no light tank'), yard);
  raider.x = raider.prevX = spot.x * S + S / 2;
  raider.y = raider.prevY = spot.y * S + S / 2;
  const mine =
    sim.state.entities.find((e) => e.ownerId === 'p0' && e.kind === 'unit' && e.typeId === 'rifleman' && e.hp > 0) ?? fail('setup: the AI has no rifleman');
  mine.x = mine.prevX = raider.x - dir.x * 2 * S;
  mine.y = mine.prevY = raider.y - dir.y * 2 * S;
  mine.order = 'idle';
  watch = mine.id;
  step([{ type: 'ATTACK', unitIds: [raider.id], targetId: spotted(sim, 'p1', mine.id) }]);
  let shots = 0;
  for (let t = 0; t < 20 * 40 && mine.hp > 0 && raider.hp > 0; t++) {
    step();
    if (mine.lastFireTick === sim.tick) shots++;
  }
  if (plainRecall) fail('an AI home unit answering a raider in range was recalled with a plain MOVE');
  if (shots === 0) fail('an AI home unit shot by a raider outside the base never fired back');
}

/**
 * SIM_VERSION 64 (polish loop 56): "Pull back" promised repairs, but nothing repaired units. An idle,
 * damaged unit near its own Construction Yard is repaired and pays for it; one far away is not.
 */
function checkHomeRepair(): string {
  const { sim, priv } = make('REPAIR', 3);
  const a = sim.getPlayer('n-0');
  const yard = sim.state.entities.find((e) => e.ownerId === 'n-0' && e.typeId === 'construction_yard') ?? fail('no yard');
  const tiles = sim.getStructureDef(yard)?.repairsUnitsTiles ?? 0;
  if (tiles <= 0) fail('the Construction Yard repairs no units');
  const lt = a.techTree.units.light_tank ?? fail('no light tank');
  const yx = Math.floor(yard.x / S);
  const yy = Math.floor(yard.y / S);
  const home = priv.spawnUnitNear(a, lt, yard);
  put(home, yx - 2, yy + 1);
  const away = priv.spawnUnitNear(a, lt, yard);
  const dir = yx > sim.state.width / 2 ? -1 : 1;
  put(away, yx + dir * (tiles + 12), yy + 1);
  home.hp = away.hp = home.maxHp >> 1;
  a.credits = 5000;
  let badge = false;
  for (let t = 0; t < 600; t++) {
    sim.step([]);
    if (home.repairing) badge = true;
    away.order = 'idle';
  }
  if (home.hp !== home.maxHp) fail(`an idle tank beside its yard was not repaired (${home.hp}/${home.maxHp})`);
  if (!badge) fail('a unit under home repair never showed as repairing');
  if (home.repairing) fail('a fully repaired unit still shows as repairing');
  if (away.hp !== away.maxHp >> 1) fail(`a tank ${tiles + 12} tiles from the yard was repaired (${away.hp}/${away.maxHp})`);
  const paid = 5000 - a.credits;
  if (paid <= 0) fail('home repair cost nothing');
  return `home repair ${home.maxHp >> 1} hp for $${paid}`;
}

/**
 * SIM_VERSION 67 (polish loop 59): a harvester's order is never 'idle', so home repair never healed one.
 * A half-hp harvester parked in its harvest cycle (unloading at a refinery, or waiting) near the yard
 * is repaired and pays REPAIR_COST_PCT of its cost pro rata.
 */
function checkHomeRepairHarvester(): string {
  const out: string[] = [];
  for (const state of ['unloading', 'waiting'] as const) {
    const { sim, priv } = make(`REPAIRH-${state}`, 3);
    const a = sim.getPlayer('n-0');
    const yard = sim.state.entities.find((e) => e.ownerId === 'n-0' && e.typeId === 'construction_yard') ?? fail('no yard');
    const ref = a.techTree.structures.refinery ?? fail('no refinery');
    let refinery = sim.state.entities.find((e) => e.ownerId === 'n-0' && e.kind === 'structure' && e.typeId === ref.id && e.hp > 0);
    if (!refinery) {
      const spot = openSpot(sim, { x: Math.floor(yard.x / S) + 4, y: Math.floor(yard.y / S) + 4 }, ref.footprint.w, ref.footprint.h, 1);
      refinery = priv.placeStructure(a, ref, spot.x, spot.y, true);
    }
    const hDef = a.techTree.units[ref.freeUnit ?? fail('no free harvester')] ?? fail('no harvester def');
    for (const e of sim.state.entities) if (e.kind === 'unit' && e.ownerId === a.id) e.hp = 0;
    sim.step([]);
    const h = priv.spawnUnitNear(a, hDef, yard);
    put(h, Math.floor(yard.x / S) - 2, Math.floor(yard.y / S) + 1);
    h.order = 'harvest';
    h.harvestState = state;
    h.harvestTimer = 1_000_000; // stays parked in this state for the whole check
    h.targetId = state === 'unloading' ? refinery.id : null;
    h.hp = h.maxHp >> 1;
    a.credits = 5000;
    for (let t = 0; t < 1200; t++) sim.step([]);
    const paid = 5000 - a.credits;
    if (h.hp !== h.maxHp) fail(`a harvester ${state} beside its yard was not repaired (${h.hp}/${h.maxHp})`);
    const total = applyPct(hDef.cost, REPAIR_COST_PCT);
    const want = total - Math.floor((total * (h.maxHp >> 1)) / h.maxHp);
    if (paid !== want) fail(`a harvester repaired ${state} paid $${paid}, expected $${want} (${REPAIR_COST_PCT}% pro rata)`);
    out.push(`${state} $${paid}`);
  }
  return `a parked harvester is home-repaired (${out.join(', ')}); ${checkHarvesterRepairStop()}`;
}

/**
 * SIM_VERSION 69 (polish loop 61): a harvester cycling normally (nothing pinned) with its refinery
 * beside the Construction Yard is parked only UNLOAD_TICKS a trip, about 1% hp; it gained 45 hp of 900
 * in 3 minutes. A damaged one now stops at the depot for service and is whole within 90 s of
 * normal trips (its first load comes before the first stop).
 */
function checkHarvesterRepairStop(): string {
  const out: string[] = [];
  for (const seed of [3, 5]) {
    const { sim, priv } = make(`REPAIRSTOP-${seed}`, seed);
    const a = sim.getPlayer('n-0');
    const yard = sim.state.entities.find((e) => e.ownerId === 'n-0' && e.typeId === 'construction_yard') ?? fail('no yard');
    const ref = a.techTree.structures.refinery ?? fail('no refinery');
    for (const e of sim.state.entities) if (e.ownerId === 'n-0' && e.kind === 'structure' && a.techTree.structures[e.typeId]?.role === 'refinery') e.hp = 0;
    const spot = openSpot(sim, { x: Math.floor(yard.x / S) - 4, y: Math.floor(yard.y / S) - 4 }, ref.footprint.w, ref.footprint.h, 1);
    priv.placeStructure(a, ref, spot.x, spot.y, true);
    sim.step([]);
    const h = sim.state.entities.find((e) => e.ownerId === 'n-0' && e.kind === 'unit' && e.typeId === ref.freeUnit && e.hp > 0) ?? fail('no free harvester');
    h.hp = h.maxHp >> 1;
    a.credits = 5000;
    let ticks = 0;
    for (; ticks < 90 * 20 && h.hp < h.maxHp; ticks++) sim.step([]);
    if (h.hp !== h.maxHp) fail(`seed ${seed}: a cycling harvester beside its yard was not repaired within 90 s (${h.hp}/${h.maxHp})`);
    const harvested = a.creditsHarvested;
    for (let t = 0; t < 60 * 20; t++) sim.step([]);
    if (a.creditsHarvested <= harvested) fail(`seed ${seed}: the repaired harvester did not go back to work`);
    out.push(`seed ${seed} ${Math.round(ticks / 20)} s`);
  }
  return `a cycling harvester stops for repair (${out.join(', ')})`;
}

/**
 * SIM_VERSION 65 (polish loop 57): home repair spent the credits a nation with no harvester needs to
 * buy one (a collapsed AI's sale went on repairs before the harvester). With no live or paid-for
 * harvester it keeps the harvester's price; with one it repairs as before.
 * SIM_VERSION 66 (polish loop 58): a harvester earns nothing without a refinery. A nation with no
 * complete refinery keeps the refinery's price (it comes with a free harvester), harvester or not.
 */
function checkHomeRepairKeepsHarvesterPrice(): void {
  const cases: { harvester: boolean; refinery: boolean }[] = [
    { harvester: false, refinery: true },
    { harvester: true, refinery: true },
    { harvester: true, refinery: false },
    { harvester: false, refinery: false },
  ];
  for (const c of cases) {
    const { sim, priv } = make(`REPAIR${c.harvester ? 'H' : '0'}${c.refinery ? 'R' : 'X'}`, 3);
    const a = sim.getPlayer('n-0');
    const isRefinery = (e: Entity) => e.ownerId === 'n-0' && e.kind === 'structure' && a.techTree.structures[e.typeId]?.role === 'refinery';
    const yard = sim.state.entities.find((e) => e.ownerId === 'n-0' && e.typeId === 'construction_yard') ?? fail('no yard');
    for (const e of sim.state.entities) if (isRefinery(e)) e.hp = 0;
    if (c.refinery) {
      const ref = a.techTree.structures.refinery ?? fail('no refinery');
      const spot = openSpot(sim, { x: Math.floor(yard.x / S) + 6, y: Math.floor(yard.y / S) + 6 }, ref.footprint.w, ref.footprint.h, 2);
      priv.placeStructure(a, ref, spot.x, spot.y, true);
      sim.step([]);
      for (const e of sim.state.entities) if (e.kind === 'unit' && e.ownerId === a.id) e.hp = 0; // its free harvester
    }
    sim.step([]);
    if (sim.state.entities.some((e) => isRefinery(e) && e.hp > 0 && e.complete) !== c.refinery) fail('setup: refinery state');
    const harvesterId = a.techTree.structures.refinery?.freeUnit ?? fail('no harvester');
    const price = c.refinery ? (a.techTree.units[harvesterId]?.cost ?? fail('no harvester def')) : a.techTree.structures.refinery.cost;
    const lt = a.techTree.units.light_tank ?? fail('no light tank');
    const yx = Math.floor(yard.x / S);
    const yy = Math.floor(yard.y / S);
    const tanks = [0, 1, 2, 3, 4, 5].map((k) => {
      const u = priv.spawnUnitNear(a, lt, yard);
      put(u, yx - 3 - (k % 2), yy - 2 + (k >> 1));
      u.hp = u.maxHp >> 2;
      return u;
    });
    if (c.harvester) {
      const h = priv.spawnUnitNear(a, a.techTree.units[harvesterId], yard);
      // Parked: a harvester with no refinery must not count as income (and must not wander off).
      if (!c.refinery) h.order = 'idle';
    }
    const start = c.refinery ? price - 1 : price + 400;
    a.credits = start;
    for (let t = 0; t < 400; t++) sim.step([]);
    const healed = tanks.filter((u) => u.hp > u.maxHp >> 2).length;
    const what = `${c.harvester ? 'a harvester' : 'no harvester'} and ${c.refinery ? 'a refinery' : 'no refinery'}`;
    if (c.harvester && c.refinery) {
      if (!healed) fail(`a nation with ${what} stopped home repair below the harvester price`);
      continue;
    }
    if (a.credits < Math.min(start, price)) fail(`a nation with ${what} and $${start} spent down to $${a.credits} on home repair (it needs $${price} to earn again)`);
    if (!c.refinery && a.credits < price) fail(`a nation with ${what} fell below the $${price} refinery price`);
    if (c.refinery && healed) fail(`${healed} tanks were repaired at home by a nation with ${what} that cannot afford a harvester`);
  }
}

export function checkThreatTargets(): void {
  const t = Date.now();
  checkUnitDropsUnarmedTarget();
  checkExplicitAttackAnswersFire();
  checkExplicitAttackAnswersFire(true);
  checkDefencePrefersArmed();
  const searches = checkWalledRefineryNoSearch();
  checkAIDefendersLeashed();
  checkRecallAnswersFire();
  const repair = checkHomeRepair();
  checkHomeRepairKeepsHarvesterPrice();
  const harvesterRepair = checkHomeRepairHarvester();
  console.log(
    `${harvesterRepair}; threatTargets: an auto target that cannot hit back is dropped for the armed attacker, defences prefer armed units, walled refinery ${searches} searches / 400 ticks, AI defenders attack-move and are recalled, an explicit ATTACK on a building answers an armed attacker then resumes (also after a refused ATTACK), a home unit answering fire is not recalled, ${repair}, no home repair below a missing harvester's or refinery's price (${Date.now() - t} ms)`,
  );
}
