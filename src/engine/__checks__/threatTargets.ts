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
import { SUBTILES_PER_TILE as S, Terrain, type Entity, type PlayerState } from '../types';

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
  const chaser = tanks[0];
  put(chaser, tx - dir * 6, ty);
  chaser.order = 'attack';
  chaser.targetId = far.id;
  chaser.autoTarget = false;
  let recalled = false;
  for (let t = 0; t < 40 && !recalled; t++) recalled = think().some((c) => c.type === 'MOVE' && !c.attackMove && c.unitIds.includes(chaser.id));
  if (!recalled) fail('a home unit chasing a non-intruder out of the base was not recalled');
}

export function checkThreatTargets(): void {
  const t = Date.now();
  checkUnitDropsUnarmedTarget();
  checkDefencePrefersArmed();
  const searches = checkWalledRefineryNoSearch();
  checkAIDefendersLeashed();
  console.log(
    `threatTargets: an auto target that cannot hit back is dropped for the armed attacker, defences prefer armed units, walled refinery ${searches} searches / 400 ticks, AI defenders attack-move and are recalled (${Date.now() - t} ms)`,
  );
}
