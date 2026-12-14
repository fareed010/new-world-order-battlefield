/**
 * Movement regressions (polish loop 5):
 * - a unit standing inside a new 3x3 footprint is placed outside it (it used to get an empty
 *   push-out path and stay inside the structure for good);
 * - attack-move: armed units engage hostiles met on the way, then walk on to the goal; a plain MOVE
 *   still walks past without firing;
 * - Easy AI launches no attack wave before its firstAttackTick.
 */

import type { GameCommand, MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { AIController } from '../ai/AIController';
import { AI_DIFFICULTIES } from '@/config/ai';
import { isTerrainPassable, type Entity } from '../types';
import { SUBTILES_PER_TILE } from '@/config/units';

const S = SUBTILES_PER_TILE;
const HALF = S >> 1;

function fail(msg: string): never {
  console.error(`FAIL: movement: ${msg}`);
  process.exit(1);
}

function make(): { sim: Simulation; step: (cmds?: Record<string, unknown>[]) => void; ents: Entity[] } {
  const config: MatchConfig = {
    matchId: 'MOVE',
    matchSeed: 7,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: [
      { id: 'A', name: 'A', slot: 0, countryId: 'usa' },
      { id: 'B', name: 'B', slot: 1, countryId: 'russia' },
    ],
  };
  const sim = new Simulation(config);
  let seq = 0;
  const step = (cmds: Record<string, unknown>[] = []) =>
    sim.step(cmds.map((c) => ({ ...c, tick: sim.tick + 1, seq: seq++ }) as unknown as GameCommand));
  step();
  return { sim, step, ents: sim.state.entities as Entity[] };
}

const tileOf = (e: Entity) => ({ x: Math.floor(e.x / S), y: Math.floor(e.y / S) });

function put(e: Entity, x: number, y: number): void {
  e.x = e.prevX = x * S + HALF;
  e.y = e.prevY = y * S + HALF;
}

/** A row of `len` open tiles (passable, no structure, no unit) with 4 open rows below it, near (cx, cy). */
function openStrip(sim: Simulation, cx: number, cy: number, len: number): { x: number; y: number } {
  const st = sim.state;
  const W = st.width;
  const busy = new Set(st.entities.filter((e) => e.kind === 'unit').map((e) => Math.floor(e.y / S) * W + Math.floor(e.x / S)));
  const open = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < W && y < st.height && isTerrainPassable(st.tiles[y * W + x]) && st.structureGrid[y * W + x] === 0 && !busy.has(y * W + x);
  for (let r = 4; r < 40; r++) {
    for (let y = cy - r; y <= cy + r; y++) {
      for (let x = cx - r; x <= cx + r; x++) {
        let ok = true;
        for (let dy = -1; dy <= 4 && ok; dy++) for (let dx = 0; dx < len && ok; dx++) ok = open(x + dx, y + dy);
        if (ok) return { x, y };
      }
    }
  }
  fail('no open strip on the map');
}

function checkFootprintPushOut(): void {
  const { sim, step, ents } = make();
  const a = sim.getPlayer('A');
  const rifle = ents.find((e) => e.ownerId === 'A' && e.typeId === 'rifleman');
  if (!rifle) fail('no rifleman for A');
  const spot = openStrip(sim, a.spawn.x, a.spawn.y, 5);
  put(rifle, spot.x + 2, spot.y + 1);
  rifle.order = 'idle';
  const def = a.techTree.structures['war_factory'];
  if (!def || def.footprint.w !== 3 || def.footprint.h !== 3) fail('war_factory is not 3x3');
  // Centre the 3x3 footprint on the rifleman, as a placement on top of an own unit would.
  const place = (sim as unknown as { placeStructure: (...args: unknown[]) => Entity }).placeStructure.bind(sim);
  place(a, def, spot.x + 1, spot.y, true);
  const W = sim.state.width;
  const inside = () => {
    const t = tileOf(rifle);
    return sim.state.structureGrid[t.y * W + t.x] !== 0;
  };
  for (let i = 0; i < 40; i++) step();
  if (inside()) fail('a unit at the centre of a new 3x3 footprint stayed inside the structure');
  const from = tileOf(rifle);
  const goal = { x: from.x, y: from.y + 3 };
  if (sim.state.structureGrid[goal.y * W + goal.x] !== 0) goal.y = from.y - 3;
  step([{ type: 'MOVE', playerId: 'A', unitIds: [rifle.id], target: goal }]);
  for (let i = 0; i < 200; i++) step();
  const now = tileOf(rifle);
  if (now.x === from.x && now.y === from.y) fail('the pushed-out unit cannot move afterwards');
}

function attackMoveRun(attackMove: boolean): { fired: boolean; arrived: boolean; enemyDead: boolean } {
  const { sim, step, ents } = make();
  const a = sim.getPlayer('A');
  const rifle = ents.find((e) => e.ownerId === 'A' && e.typeId === 'rifleman');
  const foe = ents.find((e) => e.ownerId === 'B' && e.typeId === 'rifleman');
  if (!rifle || !foe) fail('no riflemen');
  const spot = openStrip(sim, a.spawn.x, a.spawn.y, 14);
  put(rifle, spot.x, spot.y);
  rifle.order = 'idle';
  // The enemy stands two tiles off the route, halfway along. It is an unarmed engineer (no return
  // fire), so only the mover decides whether shots happen.
  put(foe, spot.x + 6, spot.y + 2);
  foe.typeId = 'engineer';
  foe.order = 'idle';
  foe.hp = 1;
  if (sim.getUnitDef(foe)?.weapon !== null) fail('engineer is armed');
  const goal = { x: spot.x + 13, y: spot.y };
  step([{ type: 'MOVE', playerId: 'A', unitIds: [rifle.id], target: goal, ...(attackMove ? { attackMove: true } : {}) }]);
  let fired = false;
  for (let i = 0; i < 400; i++) {
    step();
    if (rifle.lastFireTargetId === foe.id) fired = true;
  }
  const t = tileOf(rifle);
  return { fired, arrived: t.x === goal.x && t.y === goal.y && rifle.order === 'idle', enemyDead: !sim.state.entities.includes(foe) || foe.hp <= 0 };
}

function checkAttackMove(): void {
  const plain = attackMoveRun(false);
  if (plain.fired) fail('a plain MOVE fired at an enemy on the way');
  if (!plain.arrived) fail('a plain MOVE did not arrive');
  const am = attackMoveRun(true);
  if (!am.fired || !am.enemyDead) fail('an attack-move walked past an enemy in range without killing it');
  if (!am.arrived) fail('an attack-move did not walk on to its goal after the fight');
}

function checkEasyFirstAttack(): void {
  const config: MatchConfig = {
    matchId: 'EASY',
    matchSeed: 11,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId: 'random',
    players: [
      { id: 'H', name: 'Human', slot: 0, countryId: 'usa' },
      { id: 'E', name: 'Easy', slot: 1, countryId: 'russia' },
    ],
  };
  const sim = new Simulation(config);
  const bot = new AIController(sim, 'E', 'easy');
  const limit = AI_DIFFICULTIES.easy.firstAttackTick;
  let seq = 0;
  let pending: GameCommand[] = [];
  for (let t = 0; t < limit; t++) {
    sim.step(pending);
    pending = [];
    for (const c of bot.update()) {
      if (c.type === 'ATTACK') fail(`Easy AI attacked a passive player at tick ${t}, before firstAttackTick ${limit}`);
      pending.push({ ...c, seq: seq++, playerId: 'E', tick: t + 1 } as GameCommand);
    }
  }
}

export function checkMovement(): void {
  checkFootprintPushOut();
  checkAttackMove();
  checkEasyFirstAttack();
  console.log('movement: footprint push-out, attack-move, Easy AI first-attack timing ok');
}
