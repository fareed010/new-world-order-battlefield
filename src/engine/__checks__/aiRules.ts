/**
 * Skirmish AI regressions (polish loop 13):
 * - an enemy unit inside the AI's base that no AI unit can engage (an attack helicopter over a
 *   light-tank army) does not freeze the AI's attack waves;
 * - an AI that lost its construction yard and MCV keeps producing from its factories and queues an
 *   MCV at its war factory to rebuild;
 * - the AI never fires a damaging superweapon onto its own siege army.
 */

import { compareCommands, type GameCommand, type MatchConfig } from '@/shared/types';
import { SUBTILES_PER_TILE as S } from '@/config/units';
import { Simulation } from '../Simulation';
import { AIController } from '../ai/AIController';
import type { Entity, PlayerState } from '../types';

function fail(msg: string): never {
  console.error(`FAIL: aiRules: ${msg}`);
  process.exit(1);
}

/** Private Simulation helpers the scenarios use to set up a position directly. */
type SimPrivate = {
  footprintError: (p: PlayerState, x: number, y: number, w: number, h: number, ignoreId: number) => string | null;
  placeStructure: (p: PlayerState, def: unknown, x: number, y: number, complete: boolean) => Entity;
  spawnUnitNear: (p: PlayerState, def: unknown, near: Entity) => Entity;
  st: { tick: number };
};

function make(countryB = 'russia'): { sim: Simulation; priv: SimPrivate } {
  const cfg: MatchConfig = {
    matchId: 'AIRULES',
    matchSeed: 7,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: [
      { id: 'a', name: 'A', slot: 0, countryId: 'usa' },
      { id: 'b', name: 'B', slot: 1, countryId: countryB },
    ],
  };
  const sim = new Simulation(cfg);
  return { sim, priv: sim as unknown as SimPrivate };
}

function yardOf(sim: Simulation, owner: string): Entity {
  return sim.state.entities.find((e) => e.ownerId === owner && e.typeId === 'construction_yard') ?? fail(`${owner} has no yard`);
}

function placeNear(sim: Simulation, priv: SimPrivate, p: PlayerState, id: string, near: Entity): Entity {
  const def = p.techTree.structures[id] ?? fail(`${p.id} cannot build ${id}`);
  const x0 = Math.floor(near.x / S);
  const y0 = Math.floor(near.y / S);
  for (let r = 1; r <= 9; r++)
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (priv.footprintError(p, x0 + dx, y0 + dy, def.footprint.w, def.footprint.h, -1) === null) {
          return priv.placeStructure(p, def, x0 + dx, y0 + dy, true);
        }
      }
  return fail(`no room for ${id}`);
}

/** Steps `ticks` ticks with B driven by `ai`; returns every command it issued. */
function drive(sim: Simulation, ai: AIController, ticks: number): GameCommand[] {
  const all: GameCommand[] = [];
  for (let t = 0; t < ticks; t++) {
    const cmds = ai.update().map((c, i) => ({ ...c, seq: i, playerId: 'b', tick: sim.tick + 1 }) as GameCommand);
    all.push(...cmds);
    sim.step(cmds.sort(compareCommands));
  }
  return all;
}

function checkUnengageableIntruder(): void {
  const { sim, priv } = make();
  const a = sim.getPlayer('a');
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  for (let k = 0; k < 12; k++) priv.spawnUnitNear(b, b.techTree.units.light_tank, yard);
  const heli = priv.spawnUnitNear(a, a.techTree.units.attack_helicopter, yard);
  heli.x = yard.x + 10 * S;
  heli.y = yard.y + 2 * S;
  heli.prevX = heli.x;
  heli.prevY = heli.y;
  const tank = sim.state.entities.find((e) => e.ownerId === 'b' && e.typeId === 'light_tank')!;
  if (sim.canEngage(tank, heli)) fail('setup: a light tank can engage a helicopter');
  priv.st.tick = 6000; // past every first-attack tick
  const cmds = drive(sim, new AIController(sim, 'b', 'normal'), 600);
  if (!cmds.some((c) => c.type === 'ATTACK')) fail('a helicopter the army cannot hit, parked in the base, froze the AI waves');
}

function checkNoYard(): void {
  const { sim, priv } = make();
  const b = sim.getPlayer('b');
  const yard = yardOf(sim, 'b');
  for (const id of ['power_plant', 'power_plant', 'barracks', 'war_factory', 'tech_center']) placeNear(sim, priv, b, id, yard);
  b.credits = 20000;
  yard.hp = 0;
  for (const e of sim.state.entities) if (e.ownerId === 'b' && e.typeId === 'mcv') e.hp = 0;
  sim.step([]); // remove the dead
  const cmds = drive(sim, new AIController(sim, 'b', 'normal'), 400);
  const builds = cmds.filter((c) => c.type === 'BUILD_UNIT');
  if (!builds.some((c) => c.type === 'BUILD_UNIT' && c.unitTypeId !== 'mcv')) fail('an AI without a yard stopped producing units');
  const mcvs = builds.filter((c) => c.type === 'BUILD_UNIT' && c.unitTypeId === 'mcv').length;
  if (mcvs !== 1) fail(`an AI without a yard queued ${mcvs} MCVs (expected exactly 1)`);
}

function checkNoSelfStrike(): void {
  const { sim, priv } = make('russia');
  const b = sim.getPlayer('b');
  const yardB = yardOf(sim, 'b');
  const yardA = yardOf(sim, 'a');
  placeNear(sim, priv, b, b.techTree.superweapon.requiresStructure, yardB);
  const tankDef = b.techTree.units.heavy_tank ?? b.techTree.units.light_tank;
  const tanks: Entity[] = [];
  for (let k = 0; k < 6; k++) tanks.push(priv.spawnUnitNear(b, tankDef, yardA));
  b.superweaponCharge = b.superweaponChargeTicks - 1;
  const lostBefore = b.unitsLost;
  drive(sim, new AIController(sim, 'b', 'hard'), 200);
  if (b.unitsLost !== lostBefore) fail(`the AI's own power killed ${b.unitsLost - lostBefore} of its siege tanks`);
  if (tanks.some((u) => u.hp * 2 < u.maxHp)) fail('the AI fired a damaging power onto its own siege army');
}

export function checkAIRules(): void {
  const t = Date.now();
  checkUnengageableIntruder();
  checkNoYard();
  checkNoSelfStrike();
  console.log(`aiRules: unengageable intruder does not freeze waves, no-yard AI produces + rebuilds an MCV, no self-strike (${Date.now() - t} ms)`);
}
