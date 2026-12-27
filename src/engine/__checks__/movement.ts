/**
 * Movement regressions (polish loop 5):
 * - a unit standing inside a new 3x3 footprint is placed outside it (it used to get an empty
 *   push-out path and stay inside the structure for good);
 * - attack-move: armed units engage hostiles met on the way, then walk on to the goal; a plain MOVE
 *   still walks past without firing;
 * - Easy AI launches no attack wave before its firstAttackTick.
 * Polish loop 6:
 * - a long naval MOVE across a 128x128 country map reaches its goal (the A* cap used to cut it short);
 * - a ship inside a new Naval Yard footprint is pushed out onto water, never onto land;
 * - shift-queuing a MOVE while an attack-move is engaged keeps the queued route and the leg goal.
 * Polish loop 7:
 * - an attack-move past an unreachable hostile on the water (out of weapon range) reaches its goal
 *   instead of pacing the shoreline;
 * - the AI never sends a wave at (or keeps attackers on) a target its ground army cannot engage;
 * - warheads: damage depends on the target's armour class (rockets beat tanks, rifles beat infantry).
 * Polish loop 8:
 * - a structure placed on units walking a MOVE pushes them out without dropping the leg (they reach
 *   the goal), and pushed units get distinct free tiles;
 * - a harvester skips a nearer refinery whose ring is walled off and unloads at a reachable one.
 * Polish loop 10 (SIM_VERSION 13):
 * - new units leave their producer onto a free tile on its screen-down side (x + y >= the
 *   footprint's front corner), never on or behind the building, with no structure right in front of
 *   them, and each on its own tile (even when the nearest front tile is already taken).
 * Polish loop 16 (SIM_VERSION 19):
 * - idle units shelled by artillery from beyond their sight answer it (the one hit and its idle
 *   neighbours) instead of standing still until they die.
 * Polish loop 21 (SIM_VERSION 28):
 * - idle units beside a structure shelled from beyond their sight answer the gun;
 * - STOP pauses a harvester instead of parking it for good.
 * Polish loop 36 (SIM_VERSION 45):
 * - a tank attack-moving past a Missile Emplacement that outranges its acquire scan answers it,
 *   destroys it and walks on to its goal; a plain MOVE still walks past without firing.
 * Loop 167 (SIM_VERSION 111):
 * - a MOVE queued (Shift) during an explicit attack, a capture or boarding is carried out after it, in place of it before.
 * Loop 168 (SIM_VERSION 111):
 * - a harvester sent onto its refinery with part of a load delivers it (it drove back to dig, and paid 20 s later).
 */

import type { GameCommand, MatchConfig } from '@/shared/types';
import { Simulation } from '../Simulation';
import { AIController } from '../ai/AIController';
import { AI_DIFFICULTIES } from '@/config/ai';
import { refinerySpot, structureSpot } from '../placementHint';
import { Terrain, isTerrainNavigable, isTerrainPassable, type Entity, type PlayerState } from '../types';
import { SUBTILES_PER_TILE } from '@/config/units';
import { spotted } from './spotted';

const S = SUBTILES_PER_TILE;
const HALF = S >> 1;

function fail(msg: string): never {
  console.error(`FAIL: movement: ${msg}`);
  process.exit(1);
}

function make(mapId = 'random'): { sim: Simulation; step: (cmds?: Record<string, unknown>[]) => void; ents: Entity[] } {
  const config: MatchConfig = {
    matchId: 'MOVE',
    matchSeed: 7,
    tickRateHz: 20,
    inputDelayTicks: 3,
    mapId,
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

/** Polish loop 33 (SIM_VERSION 41): STOP during the push-out walk no longer leaves the unit inside. */
function checkStopDuringPushOut(): void {
  const { sim, step, ents } = make();
  const a = sim.getPlayer('A');
  const rifle = ents.find((e) => e.ownerId === 'A' && e.typeId === 'rifleman');
  if (!rifle) fail('no rifleman for A');
  const spot = openStrip(sim, a.spawn.x, a.spawn.y, 5);
  put(rifle, spot.x + 2, spot.y + 1);
  rifle.order = 'idle';
  const def = a.techTree.structures['war_factory'];
  if (!def) fail('no war_factory');
  const place = (sim as unknown as { placeStructure: (...args: unknown[]) => Entity }).placeStructure.bind(sim);
  // The rifleman stands on the footprint's edge: it gets a walk out, not a teleport.
  place(a, def, spot.x, spot.y, true);
  const W = sim.state.width;
  const inside = () => {
    const t = tileOf(rifle);
    return sim.state.structureGrid[t.y * W + t.x] !== 0;
  };
  if (!inside() || (rifle.order as string) !== 'move') fail('setup: the rifleman should be walking out of the new footprint');
  step([{ type: 'STOP', playerId: 'A', unitIds: [rifle.id] }]);
  for (let i = 0; i < 100; i++) step();
  if (inside()) fail('STOP during the push-out walk left the unit inside the structure');
  if (!rifle.holdPosition) fail('STOP during the push-out walk should still hold the unit');
}

function checkPushOutKeepsMove(): void {
  const { sim, step, ents } = make();
  const a = sim.getPlayer('A');
  const riflemen = ents.filter((e) => e.ownerId === 'A' && e.typeId === 'rifleman').slice(0, 2);
  if (riflemen.length < 2) fail('need two riflemen for A');
  const spot = openStrip(sim, a.spawn.x, a.spawn.y, 16);
  const goal = { x: spot.x + 15, y: spot.y + 1 };
  riflemen.forEach((r, i) => {
    put(r, spot.x + 1 + i, spot.y + 1);
    r.order = 'idle';
  });
  step([{ type: 'MOVE', playerId: 'A', unitIds: riflemen.map((r) => r.id), target: goal }]);
  for (let i = 0; i < 3; i++) step();
  const def = a.techTree.structures['war_factory'];
  if (!def) fail('no war_factory');
  // Drop a 3x3 structure on both walkers mid-route.
  const t0 = tileOf(riflemen[0]);
  const place = (sim as unknown as { placeStructure: (...args: unknown[]) => Entity }).placeStructure.bind(sim);
  place(a, def, t0.x - 1, t0.y - 1, true);
  const pushed = riflemen.filter((r) => r.order === 'move').map((r) => r.moveTarget && `${r.moveTarget.x},${r.moveTarget.y}`);
  if (pushed.length === 2 && pushed[0] === pushed[1]) fail(`both pushed units were sent to the same free tile (${pushed[0]})`);
  for (let i = 0; i < 600; i++) step();
  for (const r of riflemen) {
    const t = tileOf(r);
    if (Math.abs(t.x - goal.x) > 2 || Math.abs(t.y - goal.y) > 2) fail(`a pushed-out walker lost its MOVE: at ${t.x},${t.y} (${r.order}), goal ${goal.x},${goal.y}`);
  }
}

function checkHarvesterSkipsBoxedRefinery(): void {
  const { sim, step, ents } = make();
  const a = sim.getPlayer('A');
  const W = sim.state.width;
  const def = a.techTree.structures['refinery'];
  if (!def) fail('no refinery');
  const place = (sim as unknown as { placeStructure: (...args: unknown[]) => Entity }).placeStructure.bind(sim);
  const near = place(a, def, a.spawn.x + 3, a.spawn.y + 3, true);
  place(a, def, a.spawn.x + 3, a.spawn.y + 14, true);
  // Wall the nearer refinery in: every ring tile is structure (adjacent buildings, gap 0).
  const rx = Math.floor(near.x / S);
  const ry = Math.floor(near.y / S);
  for (let y = ry - 1; y <= ry + near.tileH; y++)
    for (let x = rx - 1; x <= rx + near.tileW; x++) if (sim.state.structureGrid[y * W + x] === 0) sim.state.structureGrid[y * W + x] = near.id;
  if (!ents.some((e) => e.ownerId === 'A' && e.kind === 'unit' && e.cargoCapacity > 0)) fail('no harvester for A');
  for (let i = 0; i < 6000; i++) step();
  if (a.creditsHarvested <= 0) fail('harvesters earned nothing with a reachable refinery (locked onto the walled-in one)');
}

function attackMoveRun(attackMove: boolean): { fired: boolean; arrived: boolean; enemyDead: boolean } {
  const { sim, step, ents } = make();
  const a = sim.getPlayer('A');
  const rifle = ents.find((e) => e.ownerId === 'A' && e.typeId === 'rifleman');
  const foe = ents.find((e) => e.ownerId === 'B' && e.typeId === 'rifleman');
  if (!rifle || !foe) fail('no riflemen');
  // Only the mover may shoot: the other starting units (which now wait in front of the yard) would
  // auto-fire at the foe if the strip lands near them.
  for (const e of ents) if (e.ownerId === 'A' && e.kind === 'unit' && e !== rifle) e.hp = 0;
  step();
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
      if (c.type === 'ATTACK' || (c.type === 'MOVE' && c.attackMove)) fail(`Easy AI attacked a passive player at tick ${t}, before firstAttackTick ${limit}`);
      pending.push({ ...c, seq: seq++, playerId: 'E', tick: t + 1 } as GameCommand);
    }
  }
}

type SimPrivate = {
  placeStructure: (...args: unknown[]) => Entity;
  spawnUnitNear: (...args: unknown[]) => Entity;
};

function spawnGunboat(sim: Simulation, x: number, y: number): Entity {
  const a = sim.getPlayer('A');
  const def = a.techTree.units['gunboat'];
  if (!def) fail('no gunboat in the tech tree');
  const yard = sim.state.entities.find((e) => e.ownerId === 'A' && e.kind === 'structure');
  if (!yard) fail('no structure for A');
  const boat = (sim as unknown as SimPrivate).spawnUnitNear(a, def, yard);
  if (!boat.naval) fail('spawned gunboat is not naval');
  put(boat, x, y);
  boat.order = 'idle';
  return boat;
}

function checkLongNavalMove(): void {
  // gbr: (124,83) -> (12,28) is reachable by water but far beyond the old 4000-node A* cap.
  const { sim, step } = make('gbr');
  const W = sim.state.width;
  const water = (x: number, y: number) => isTerrainNavigable(sim.state.tiles[y * W + x]);
  if (!water(124, 83) || !water(12, 28)) fail('gbr naval test tiles are not water');
  const boat = spawnGunboat(sim, 124, 83);
  const goal = { x: 12, y: 28 };
  step([{ type: 'MOVE', playerId: 'A', unitIds: [boat.id], target: goal }]);
  for (let i = 0; i < 3000 && boat.order === 'move'; i++) step();
  const t = tileOf(boat);
  const d = Math.max(Math.abs(t.x - goal.x), Math.abs(t.y - goal.y));
  if (d > 2) fail(`a long naval MOVE on gbr stopped at (${t.x},${t.y}), ${d} tiles from (${goal.x},${goal.y})`);
}

function checkNavalYardPushOut(): void {
  const { sim, step } = make('gbr');
  const a = sim.getPlayer('A');
  const st = sim.state;
  const W = st.width;
  const def = a.techTree.structures['naval_yard'];
  if (!def) fail('no naval_yard in the tech tree');
  const fw = def.footprint.w;
  const fh = def.footprint.h;
  // An open-water spot: the footprint plus a one-tile margin is all navigable and free.
  let spot: { x: number; y: number } | null = null;
  for (let y = 2; y < st.height - fh - 2 && !spot; y++) {
    for (let x = 2; x < W - fw - 2 && !spot; x++) {
      let ok = true;
      for (let dy = -1; dy <= fh && ok; dy++)
        for (let dx = -1; dx <= fw && ok; dx++) ok = isTerrainNavigable(st.tiles[(y + dy) * W + x + dx]) && st.structureGrid[(y + dy) * W + x + dx] === 0;
      if (ok) spot = { x, y };
    }
  }
  if (!spot) fail('no open water for a naval yard on gbr');
  const boat = spawnGunboat(sim, spot.x + (fw >> 1), spot.y + (fh >> 1));
  (sim as unknown as SimPrivate).placeStructure(a, def, spot.x, spot.y, true);
  for (let i = 0; i < 100; i++) step();
  const t = tileOf(boat);
  if (!isTerrainNavigable(st.tiles[t.y * W + t.x])) fail(`a ship pushed out of a new naval yard ended on land at (${t.x},${t.y})`);
  if (st.structureGrid[t.y * W + t.x] !== 0) fail('a ship stayed inside a new naval yard');
}

function checkQueueDuringAttackMove(): void {
  const { sim, step, ents } = make();
  const a = sim.getPlayer('A');
  const rifle = ents.find((e) => e.ownerId === 'A' && e.typeId === 'rifleman');
  const foe = ents.find((e) => e.ownerId === 'B' && e.typeId === 'rifleman');
  if (!rifle || !foe) fail('no riflemen');
  const spot = openStrip(sim, a.spawn.x, a.spawn.y, 14);
  put(rifle, spot.x, spot.y);
  rifle.order = 'idle';
  // A tough unarmed target off the route keeps the mover engaged for a while.
  put(foe, spot.x + 5, spot.y + 2);
  foe.typeId = 'engineer';
  foe.order = 'idle';
  foe.hp = 100000;
  const goal = { x: spot.x + 13, y: spot.y };
  step([{ type: 'MOVE', playerId: 'A', unitIds: [rifle.id], target: goal, attackMove: true }]);
  step([{ type: 'MOVE', playerId: 'A', unitIds: [rifle.id], target: { x: goal.x, y: goal.y + 1 }, queue: true }]);
  const order = () => rifle.order as string;
  for (let i = 0; i < 200 && order() !== 'attack'; i++) step();
  if (order() !== 'attack') fail('the attack-move never engaged');
  step([{ type: 'MOVE', playerId: 'A', unitIds: [rifle.id], target: { x: goal.x, y: goal.y + 2 }, queue: true, attackMove: true }]);
  if (rifle.waypoints.length !== 2) fail(`a queued MOVE during an attack-move engagement dropped the route (${rifle.waypoints.length} waypoints)`);
  if (!rifle.attackMove || !rifle.attackMoveGoal || rifle.attackMoveGoal.x !== goal.x || rifle.attackMoveGoal.y !== goal.y)
    fail('a queued MOVE during an attack-move engagement dropped the attack-move leg goal');
  if (rifle.waypoints[0].attackMove || !rifle.waypoints[1].attackMove) fail('queued legs do not keep their own attack-move flag');
}

/** Shift + a click on the ground while a unit attacks, captures or boards: first that, then the way. */
function checkQueueAfterOrder(): void {
  const { sim, step, ents } = make();
  const priv = sim as unknown as { spawnUnitNear: (p: PlayerState, def: unknown, near: { x: number; y: number; tileW: number; tileH: number }) => Entity };
  const a = sim.getPlayer('A');
  const b = sim.getPlayer('B');
  for (const e of ents) if (e.kind === 'unit') e.hp = 0;
  step();
  const at = openStrip(sim, a.spawn.x, a.spawn.y, 14);
  const spawn = (p: PlayerState, type: string, x: number, y: number) => {
    const e = priv.spawnUnitNear(p, p.techTree.units[type], { x: x * S, y: y * S, tileW: 1, tileH: 1 });
    put(e, x, y);
    return e;
  };
  const queue = (e: Entity, x: number, y: number) => step([{ type: 'MOVE', playerId: 'A', unitIds: [e.id], target: { x, y }, queue: true }]);
  const order = (e: Entity) => e.order as string;
  const queuedWays = (e: Entity): number => e.waypoints.length;

  const tank = spawn(a, 'light_tank', at.x, at.y);
  const foe = spawn(b, 'engineer', at.x + 9, at.y);
  step([{ type: 'ATTACK', playerId: 'A', unitIds: [tank.id], targetId: spotted(sim, 'A', foe.id) }]);
  queue(tank, at.x + 1, at.y);
  queue(tank, at.x, at.y + 1);
  if (order(tank) !== 'attack' || tank.targetId !== foe.id || tank.waypoints.length !== 2) fail(`a queued MOVE ended an explicit attack (order ${tank.order}, ${tank.waypoints.length} waypoints)`);
  for (let i = 0; i < 900 && order(tank) !== 'idle'; i++) step();
  if (foe.hp > 0) fail('with a way queued, the ordered target was never destroyed');
  const end = tileOf(tank);
  if (end.x !== at.x || end.y !== at.y + 1) fail(`after the attack the tank did not follow the queued way (it is at ${end.x},${end.y}, order ${tank.order})`);
  // A plain MOVE still replaces the attack.
  const second = spawn(b, 'engineer', at.x + 9, at.y);
  step([{ type: 'ATTACK', playerId: 'A', unitIds: [tank.id], targetId: spotted(sim, 'A', second.id) }]);
  step([{ type: 'MOVE', playerId: 'A', unitIds: [tank.id], target: { x: at.x + 2, y: at.y } }]);
  if (order(tank) !== 'move' || tank.targetId !== null || queuedWays(tank) !== 0) fail('a MOVE without Shift no longer replaces an attack');
  second.hp = 0;

  const derrick = sim.state.entities.find((e) => e.kind === 'structure' && sim.isEngineerCapturable(e)) ?? fail('no derrick on the map');
  const beside = openStrip(sim, Math.floor(derrick.x / S), Math.floor(derrick.y / S), 3);
  const engineer = spawn(a, 'engineer', beside.x, beside.y);
  const late = spawn(a, 'engineer', beside.x + 1, beside.y);
  step([{ type: 'ATTACK', playerId: 'A', unitIds: [engineer.id], targetId: derrick.id }]);
  queue(engineer, at.x, at.y);
  if (order(engineer) !== 'capture' || engineer.waypoints.length !== 1) fail(`a queued MOVE ended a capture (order ${engineer.order})`);
  for (let i = 0; i < 900 && derrick.ownerId !== 'A'; i++) step();
  if (derrick.ownerId !== 'A') fail('with a way queued, the engineer never captured the derrick');
  // The building is lost to somebody else first: on along the way.
  late.order = 'capture';
  late.targetId = derrick.id;
  late.waypoints = [{ x: beside.x + 2, y: beside.y }];
  for (let i = 0; i < 300 && order(late) !== 'idle'; i++) step();
  if (tileOf(late).x !== beside.x + 2) fail('an engineer whose building was gone did not follow the queued way');

  const boat = spawn(a, 'hover_transport', at.x + 6, at.y);
  const rifle = spawn(a, 'rifleman', at.x, at.y);
  boat.order = 'idle';
  boat.holdPosition = true;
  rifle.order = 'board';
  rifle.targetId = boat.id;
  queue(rifle, at.x, at.y + 1);
  if (order(rifle) !== 'board' || rifle.waypoints.length !== 1) fail(`a queued MOVE ended boarding (order ${rifle.order})`);
  for (let i = 0; i < 400 && rifle.transportId === null; i++) step();
  if (rifle.transportId !== boat.id || queuedWays(rifle) !== 0 || order(rifle) !== 'idle') fail('with a way queued, the rifleman never got aboard, or kept the way there');
}

/** A harvester with part of a load, sent by hand: onto its refinery it delivers, elsewhere it goes on digging. */
function checkPartLoadDelivered(): void {
  for (const home of [true, false]) {
    const { sim, step, ents } = make('usa');
    const a = sim.getPlayer('A');
    const yard = ents.find((e) => e.ownerId === 'A' && e.kind === 'structure')!;
    a.credits = 10_000;
    const place = (sim as unknown as SimPrivate).placeStructure.bind(sim);
    const power = structureSpot(sim, 'A', 'power_plant') ?? fail('no place for a Power Plant');
    place(a, a.techTree.structures.power_plant, power.x, power.y, true);
    const at = refinerySpot(sim, 'A', 'refinery') ?? fail('no place for a refinery');
    const ref = place(a, a.techTree.structures.refinery, at.x, at.y, true);
    const harvester = sim.state.entities.find((e) => e.ownerId === 'A' && e.cargoCapacity > 0) ?? fail('no free harvester');
    for (let i = 0; i < 2000 && harvester.cargo < harvester.cargoCapacity >> 1; i++) step();
    const load = harvester.cargo;
    if (load === 0 || load >= harvester.cargoCapacity) fail(`setup: the harvester carries ${load}`);
    const c = home ? { x: Math.floor(ref.x / S) + 1, y: Math.floor(ref.y / S) + 1 } : { x: Math.floor(yard.x / S) + 1, y: Math.floor(yard.y / S) + 5 };
    const before = a.creditsHarvested;
    step([{ type: 'MOVE', playerId: 'A', unitIds: [harvester.id], target: c }]);
    for (let i = 0; i < 2000 && a.creditsHarvested === before && harvester.cargo <= load; i++) step();
    if (home && a.creditsHarvested === before) fail(`a harvester sent to its refinery with ${load} of ${harvester.cargoCapacity} went back to dig without delivering`);
    if (!home && harvester.cargo <= load) fail('a harvester sent elsewhere with part of a load did not go on digging');
  }
}

/** A water tile whose nearest land is 5-6 tiles away, with a straight 12-tile land line from that bank. */
function shoreSpot(sim: Simulation): { wx: number; wy: number; bx: number; by: number; dx: number; dy: number } {
  const st = sim.state;
  const W = st.width;
  const H = st.height;
  const land = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && isTerrainPassable(st.tiles[y * W + x]) && !st.structureGrid[y * W + x];
  for (let y = 10; y < H - 10; y++)
    for (let x = 10; x < W - 10; x++) {
      if (!isTerrainNavigable(st.tiles[y * W + x])) continue;
      let bd = 1e9;
      let bx = 0;
      let by = 0;
      for (let dy = -7; dy <= 7; dy++)
        for (let dx = -7; dx <= 7; dx++)
          if (land(x + dx, y + dy) && dx * dx + dy * dy < bd) {
            bd = dx * dx + dy * dy;
            bx = x + dx;
            by = y + dy;
          }
      if (bd < 30 || bd > 36) continue;
      const ux = Math.sign(bx - x);
      const uy = Math.sign(by - y);
      let ok = true;
      for (let k = 0; k <= 12; k++) if (!land(bx + ux * k, by + uy * k)) ok = false;
      if (ok) return { wx: x, wy: y, bx, by, dx: bx + ux * 12, dy: by + uy * 12 };
    }
  return fail('no shore spot on the map');
}

function spawnFor(sim: Simulation, owner: string, typeId: string, x: number, y: number): Entity {
  const p = sim.getPlayer(owner);
  const def = p.techTree.units[typeId];
  if (!def) fail(`no ${typeId} in the tech tree`);
  const anchor = sim.state.entities.find((e) => e.ownerId === owner) ?? fail(`no entity for ${owner}`);
  const u = (sim as unknown as SimPrivate).spawnUnitNear(p, def, anchor);
  put(u, x, y);
  u.order = 'idle';
  return u;
}

function checkAttackMovePastShip(): void {
  for (const mapId of ['jpn', 'aus']) {
    const { sim, step } = make(mapId);
    const p = shoreSpot(sim);
    spawnFor(sim, 'B', 'hover_transport', p.wx, p.wy);
    const buggy = spawnFor(sim, 'A', 'recon_buggy', p.bx, p.by);
    step([{ type: 'MOVE', playerId: 'A', unitIds: [buggy.id], target: { x: p.dx, y: p.dy }, attackMove: true }]);
    for (let i = 0; i < 600; i++) step();
    const t = tileOf(buggy);
    if (t.x !== p.dx || t.y !== p.dy || buggy.order !== 'idle')
      fail(`${mapId}: an attack-move past a hostile on the water stalled at (${t.x},${t.y}) ${buggy.order}, goal (${p.dx},${p.dy})`);
  }
}

type AIPrivate = {
  waveTarget: (me: unknown, enemies: Entity[], wave: Entity[]) => Entity | null;
  isStuckAttacking: (u: Entity) => boolean;
};

function checkAIUnreachableTarget(): void {
  const { sim, ents } = make('jpn');
  const st = sim.state;
  const W = st.width;
  const H = st.height;
  const a = sim.getPlayer('A');
  // Open water nearest to A's spawn, at least 12 tiles from any land.
  let pick: { x: number; y: number } | null = null;
  let pd = Infinity;
  for (let y = 2; y < H - 2; y++)
    for (let x = 2; x < W - 2; x++) {
      if (!isTerrainNavigable(st.tiles[y * W + x])) continue;
      let far = true;
      for (let dy = -12; dy <= 12 && far; dy++)
        for (let dx = -12; dx <= 12 && far; dx++) {
          const xx = x + dx;
          const yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < W && yy < H && isTerrainPassable(st.tiles[yy * W + xx])) far = false;
        }
      const d = (x - a.spawn.x) ** 2 + (y - a.spawn.y) ** 2;
      if (far && d < pd) {
        pd = d;
        pick = { x, y };
      }
    }
  if (!pick) fail('no open water on jpn');
  const tr = spawnFor(sim, 'B', 'hover_transport', pick.x, pick.y);
  const rifle = ents.find((e) => e.ownerId === 'A' && e.typeId === 'rifleman') ?? fail('no rifleman');
  const foe = ents.find((e) => e.ownerId === 'B' && e.typeId === 'rifleman') ?? fail('no enemy rifleman');
  if (sim.canEngage(rifle, tr)) fail('a rifleman on land can engage a transport far out at sea');
  if (!sim.canEngage(rifle, foe)) fail('a rifleman cannot engage an enemy rifleman on land');
  const bot = new AIController(sim, 'A', 'normal') as unknown as AIPrivate;
  if (bot.waveTarget(a, [tr], [rifle]) !== null) fail('the AI picked an unreachable transport as its wave target');
  if (bot.waveTarget(a, [tr, foe], [rifle]) !== foe) fail('the AI did not skip the unreachable transport for a reachable target');
  rifle.order = 'attack';
  rifle.targetId = tr.id;
  if (!bot.isStuckAttacking(rifle)) fail('an attacker ordered onto an unreachable target is not retargeted');
}

function checkWarheads(): void {
  const { sim, ents } = make();
  const a = sim.getPlayer('A');
  const anchor = ents.find((e) => e.ownerId === 'A') ?? fail('no A entity');
  const at = (owner: string, typeId: string) => spawnFor(sim, owner, typeId, Math.floor(anchor.x / S), Math.floor(anchor.y / S));
  type Fire = { fire: (e: Entity, t: Entity, w: unknown) => void };
  const hit = (shooterType: string, targetType: string): number => {
    const shooter = at('A', shooterType);
    const target = at('B', targetType);
    const hp = target.hp;
    (sim as unknown as Fire).fire(shooter, target, a.techTree.units[shooterType].weapon);
    return hp - target.hp;
  };
  const rifleVsTank = hit('rifleman', 'heavy_tank');
  const rocketVsTank = hit('rocket_trooper', 'heavy_tank');
  const rifleVsRifle = hit('rifleman', 'rifleman');
  const rocketVsRifle = hit('rocket_trooper', 'rifleman');
  // Per credit (rifleman 100, rocket trooper 300; equal cooldown ratio 1:2) rockets must out-damage rifles on tanks.
  if (rocketVsTank * 100 * 20 <= rifleVsTank * 300 * 40) fail(`rockets do not out-trade rifles vs a heavy tank (${rocketVsTank} vs ${rifleVsTank} per shot)`);
  if (rocketVsRifle >= rifleVsRifle * 3) fail(`rockets out-trade rifles vs infantry (${rocketVsRifle} vs ${rifleVsRifle} per shot)`);
  if (hit('light_tank', 'rifleman') <= a.techTree.units.light_tank.weapon!.damage) fail('a tank cannon is not strong vs infantry');
}

function checkSpawnExit(): void {
  const { sim, step, ents } = make();
  const a = sim.getPlayer('A');
  const W = sim.state.width;
  const place = (sim as unknown as { placeStructure: (...args: unknown[]) => Entity }).placeStructure.bind(sim);
  const spot = openStrip(sim, a.spawn.x + 6, a.spawn.y + 6, 12);
  const factory = place(a, a.techTree.structures['war_factory'], spot.x, spot.y - 1, true);
  const barracks = place(a, a.techTree.structures['barracks'], spot.x + 6, spot.y - 1, true);
  // Something already parked on the factory's front corner: the next new unit must pick another tile.
  const parked = ents.find((e) => e.ownerId === 'A' && e.typeId === 'rifleman');
  if (!parked) fail('no rifleman for A');
  const fcx = Math.floor(factory.x / S) + factory.tileW;
  const fcy = Math.floor(factory.y / S) + factory.tileH;
  put(parked, fcx, fcy);
  parked.order = 'idle';
  a.credits = 100000;
  const before = new Set(ents.map((e) => e.id));
  step([
    { type: 'BUILD_UNIT', playerId: 'A', producerId: factory.id, unitTypeId: 'light_tank', count: 3 },
    { type: 'BUILD_UNIT', playerId: 'A', producerId: barracks.id, unitTypeId: 'rifleman', count: 3 },
  ]);
  const seen = new Map<number, Entity>();
  for (let i = 0; i < 3000 && seen.size < 6; i++) {
    step();
    for (const e of sim.state.entities as Entity[]) {
      if (e.kind !== 'unit' || before.has(e.id) || seen.has(e.id) || e.ownerId !== 'A') continue;
      if (e.typeId !== 'light_tank' && e.typeId !== 'rifleman') continue;
      seen.set(e.id, e);
      const prod = e.typeId === 'light_tank' ? factory : barracks;
      const t = tileOf(e);
      const px = Math.floor(prod.x / S);
      const py = Math.floor(prod.y / S);
      const where = `${e.typeId} #${e.id} at ${t.x},${t.y} (producer ${px},${py} ${prod.tileW}x${prod.tileH})`;
      if (sim.state.structureGrid[t.y * W + t.x] !== 0) fail(`a new unit spawned on a structure: ${where}`);
      if (t.x + t.y < px + prod.tileW + py + prod.tileH) fail(`a new unit spawned beside/behind its producer, not in front: ${where}`);
      for (const [dx, dy] of [[1, 0], [0, 1], [1, 1]]) {
        if (sim.state.structureGrid[(t.y + dy) * W + t.x + dx] !== 0) fail(`a new unit spawned hidden behind a structure: ${where}`);
      }
      const others = (sim.state.entities as Entity[]).filter((o) => o !== e && o.kind === 'unit' && o.hp > 0 && o.transportId === null);
      if (others.some((o) => o.order === 'idle' && tileOf(o).x === t.x && tileOf(o).y === t.y)) fail(`a new unit spawned on an idle unit's tile: ${where}`);
    }
  }
  if (seen.size < 6) fail(`only ${seen.size} of 6 queued units were produced`);
}

function checkRetaliation(): void {
  const { sim, step, ents } = make();
  const a = sim.getPlayer('A');
  for (const e of ents) if (e.kind === 'unit') e.hp = 0; // only the scenario's units fight
  step();
  const spot = openStrip(sim, a.spawn.x, a.spawn.y, 14);
  const hit = spawnFor(sim, 'A', 'light_tank', spot.x, spot.y);
  const buddy = spawnFor(sim, 'A', 'light_tank', spot.x, spot.y + 2);
  // B's longest-range ground gun (artillery, or the nation's replacement for it).
  const guns = Object.values(sim.getPlayer('B').techTree.units).filter((u) => u.category !== 'naval' && u.category !== 'aircraft' && u.weapon?.targets.includes('ground'));
  const gunDef = guns.reduce((best, u) => (u.weapon!.rangeTiles > best.weapon!.rangeTiles ? u : best));
  if (gunDef.weapon!.rangeTiles < 10) fail('setup: B has no gun that reaches 10 tiles');
  const gun = spawnFor(sim, 'B', gunDef.id, spot.x + 10, spot.y);
  const tankDef = sim.getUnitDef(hit)!;
  if (10 <= Math.max(tankDef.sightTiles, tankDef.weapon!.rangeTiles) + 2) fail('setup: the artillery is within the auto-target leash');
  step([{ type: 'ATTACK', playerId: 'B', unitIds: [gun.id], targetId: spotted(sim, 'B', hit.id) }]);
  let hitFired = false;
  let buddyFired = false;
  for (let i = 0; i < 600 && gun.hp > 0; i++) {
    step();
    if (hit.lastFireTargetId === gun.id) hitFired = true;
    if (buddy.lastFireTargetId === gun.id) buddyFired = true;
  }
  if (!hitFired) fail('an idle tank shelled from beyond its sight never fired back');
  if (!buddyFired) fail('an idle tank next to a shelled one did not join the answer');
  if (gun.hp > 0 && sim.state.entities.includes(gun)) fail('two tanks answering an artillery piece did not destroy it in 30 s');
}

/**
 * Polish loop 21 (SIM_VERSION 28): idle units next to a structure shelled from beyond their sight
 * answer the gun (only units being hit alerted their neighbours before).
 */
function checkStructureShelledRetaliation(): void {
  const { sim, step, ents } = make();
  for (const e of ents) if (e.kind === 'unit') e.hp = 0;
  step();
  const st = sim.state;
  const W = st.width;
  const yard = ents.find((e) => e.ownerId === 'A' && e.typeId === 'construction_yard') ?? fail('A has no yard');
  const yx = Math.floor(yard.x / S);
  const yy = Math.floor(yard.y / S);
  const free = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < W && y < st.height && isTerrainPassable(st.tiles[y * W + x]) && st.structureGrid[y * W + x] === 0;
  // Two tank tiles 6 tiles off the yard's left side (beyond the splash and the old 3-tile group radius,
  // within BASE_ALERT_TILES of the footprint: SIM_VERSION 50, playtest 8's army parked a few tiles from
  // the Radar Dome a lone probe destroyed), the gun 8-9 tiles off its right side.
  const spots: { x: number; y: number }[] = [];
  for (let dy = -2; dy < yard.tileH + 2 && spots.length < 2; dy++) if (free(yx - 6, yy + dy)) spots.push({ x: yx - 6, y: yy + dy });
  if (spots.length < 2) fail('setup: no room beside the yard');
  let gunAt: { x: number; y: number } | null = null;
  for (let d = 9; d >= 8 && !gunAt; d--) for (let dy = -2; dy <= yard.tileH + 1 && !gunAt; dy++) if (free(yx + yard.tileW - 1 + d, yy + dy)) gunAt = { x: yx + yard.tileW - 1 + d, y: yy + dy };
  if (!gunAt) fail('setup: no room for the gun');
  const tanks = spots.map((p) => spawnFor(sim, 'A', 'light_tank', p.x, p.y));
  const guns = Object.values(sim.getPlayer('B').techTree.units).filter((u) => u.category !== 'naval' && u.category !== 'aircraft' && u.weapon?.targets.includes('ground'));
  const gunDef = guns.reduce((best, u) => (u.weapon!.rangeTiles > best.weapon!.rangeTiles ? u : best));
  if (gunDef.weapon!.rangeTiles < 10) fail('setup: B has no gun that reaches 10 tiles');
  const gun = spawnFor(sim, 'B', gunDef.id, gunAt.x, gunAt.y);
  step([{ type: 'ATTACK', playerId: 'B', unitIds: [gun.id], targetId: spotted(sim, 'B', yard.id) }]);
  const fired = new Set<number>();
  for (let i = 0; i < 1200 && gun.hp > 0; i++) {
    step();
    for (const t of tanks) if (t.lastFireTargetId === gun.id) fired.add(t.id);
    // The tanks stand outside the splash: only the yard's alert can send them.
    if (!fired.size && tanks.some((t) => t.hp < t.maxHp)) fail('setup: the splash reached the tanks');
  }
  if (yard.hp >= yard.maxHp) fail('setup: the gun never hit the yard');
  if (fired.size < 2) fail(`only ${fired.size} of 2 idle tanks beside a shelled yard answered the gun`);
}

/** Polish loop 21 (SIM_VERSION 28): STOP pauses a harvester; it goes back to harvesting on its own. */
function checkStopHarvester(): void {
  const { sim, step, ents } = make();
  const a = sim.getPlayer('A');
  const place = (sim as unknown as { placeStructure: (...args: unknown[]) => Entity }).placeStructure.bind(sim);
  const ref = a.techTree.structures['refinery'] ?? fail('no refinery');
  place(a, ref, a.spawn.x + 3, a.spawn.y + 3, true);
  step();
  const h = ents.find((e) => e.ownerId === 'A' && e.kind === 'unit' && e.cargoCapacity > 0 && e.hp > 0) ?? fail('no harvester for A');
  for (let i = 0; i < 300; i++) step();
  if (h.order !== 'harvest') fail(`setup: the harvester is not harvesting (${h.order})`);
  step([{ type: 'STOP', playerId: 'A', unitIds: [h.id] }]);
  if (h.path.length !== 0) fail('a stopped harvester kept walking');
  const before = a.creditsHarvested;
  for (let i = 0; i < 3000; i++) step();
  if (h.order !== 'harvest') fail(`a stopped harvester never went back to harvesting (order ${h.order})`);
  if (a.creditsHarvested <= before) fail('a stopped harvester earned nothing in 3000 ticks');
}

/**
 * Polish loop 22 (SIM_VERSION 29): an order a held unit cannot carry out (ATTACK on an aircraft for
 * a tank) leaves its STOP hold in place, so it does not walk off to chase something else.
 */
function checkHoldSurvivesSkippedOrder(): void {
  const { sim, step, ents } = make();
  const a = sim.getPlayer('A');
  for (const e of ents) if (e.kind === 'unit') e.hp = 0;
  step();
  const spot = openStrip(sim, a.spawn.x, a.spawn.y, 8);
  const tank = spawnFor(sim, 'A', 'light_tank', spot.x, spot.y);
  const heliDef = Object.values(sim.getPlayer('B').techTree.units).find((u) => u.category === 'aircraft') ?? fail('setup: B has no aircraft');
  const heli = spawnFor(sim, 'B', heliDef.id, spot.x + 3, spot.y);
  if (heli.layer !== 'air' || sim.getUnitDef(tank)!.weapon!.targets.includes('air')) fail('setup: the tank can hit the aircraft');
  spawnFor(sim, 'B', 'rifleman', spot.x + 6, spot.y);
  step([{ type: 'STOP', playerId: 'A', unitIds: [tank.id] }]);
  if (!tank.holdPosition) fail('STOP did not set the hold');
  step([{ type: 'ATTACK', playerId: 'A', unitIds: [tank.id], targetId: spotted(sim, 'A', heli.id) }]);
  if (!tank.holdPosition) fail('an ATTACK the tank cannot carry out ended its STOP hold');
  for (let i = 0; i < 60; i++) step();
  const t = tileOf(tank);
  if (t.x !== spot.x || t.y !== spot.y) fail(`a held tank left its spot (${t.x},${t.y}) after an ATTACK it could not carry out`);
  step([{ type: 'MOVE', playerId: 'A', unitIds: [tank.id], target: { x: spot.x, y: spot.y + 2 } }]);
  if (tank.holdPosition) fail('a MOVE did not end the hold');
}

/** Polish loop 22 (SIM_VERSION 29): passengers sunk with their transport count as the killer's kills. */
function checkPassengerKills(): void {
  const { sim, step, ents } = make('jpn');
  for (const e of ents) if (e.kind === 'unit') e.hp = 0;
  step();
  const p = shoreSpot(sim);
  const tr = spawnFor(sim, 'A', 'hover_transport', p.wx, p.wy);
  const riders = [spawnFor(sim, 'A', 'rifleman', p.bx, p.by), spawnFor(sim, 'A', 'rifleman', p.bx, p.by)];
  for (const r of riders) {
    r.transportId = tr.id;
    r.x = r.prevX = tr.x;
    r.y = r.prevY = tr.y;
  }
  const ship = spawnFor(sim, 'B', 'destroyer', p.wx, p.wy);
  put(ship, p.wx, p.wy);
  const A = sim.getPlayer('A');
  const B = sim.getPlayer('B');
  const lost0 = A.unitsLost;
  const killed0 = B.unitsKilled;
  (sim as unknown as { damage: (t: Entity, dmg: number, src: Entity) => void }).damage(tr, tr.maxHp * 100, ship);
  step();
  if (sim.state.entities.includes(tr) || riders.some((r) => sim.state.entities.includes(r))) fail('the transport or a rider survived');
  if (A.unitsLost - lost0 !== 3) fail(`a sunk transport with 2 riders cost ${A.unitsLost - lost0} units, not 3`);
  if (B.unitsKilled - killed0 !== 3) fail(`sinking a transport with 2 riders counted ${B.unitsKilled - killed0} kills, not 3`);
  if (ship.kills !== 3) fail(`the ship earned ${ship.kills} veterancy kills, not 3`);
}

/**
 * Polish loop 36 (SIM_VERSION 45): a unit on an attack-move leg answers an attacker beyond its acquire
 * scan (a Missile Emplacement outranges a Light Tank's sight), then resumes the leg.
 */
function attackMoveRetaliationRun(attackMove: boolean): { fired: boolean; empDead: boolean; arrived: boolean; tankHp: number } {
  const config: MatchConfig = {
    matchId: 'AMR',
    matchSeed: 5,
    tickRateHz: 20,
    inputDelayTicks: 1,
    mapId: 'random',
    players: [
      { id: 'A', name: 'A', slot: 0, countryId: 'usa' },
      { id: 'B', name: 'B', slot: 1, countryId: 'russia' },
    ],
  };
  const sim = new Simulation(config);
  const st = sim.state;
  for (let i = 0; i < st.tiles.length; i++) if (st.structureGrid[i] === 0) { st.tiles[i] = Terrain.Grass; st.ore[i] = 0; }
  for (const e of st.entities) if (e.kind === 'unit') e.hp = 0;
  let seq = 0;
  const step = (cmds: Record<string, unknown>[] = []) =>
    sim.step(cmds.map((c) => ({ ...c, tick: sim.tick + 1, seq: seq++ }) as unknown as GameCommand));
  step();
  const b = sim.getPlayer('B');
  const empDef = b.techTree.structures['missile_emplacement'] ?? fail('setup: B has no missile_emplacement');
  const tank = spawnFor(sim, 'A', 'light_tank', 20, 30);
  const tankDef = sim.getUnitDef(tank)!;
  const place = (sim as unknown as { placeStructure: (...args: unknown[]) => Entity }).placeStructure.bind(sim);
  const emp = place(b, empDef, 30, 22, true);
  const empRange = sim.getStructureDef(emp)?.weapon?.rangeTiles ?? fail('setup: the emplacement is unarmed');
  if (empRange <= Math.max(tankDef.sightTiles, tankDef.weapon!.rangeTiles)) fail('setup: the emplacement does not outrange the tank scan');
  emp.hp = 60; // one tank can finish it, so the leg can resume
  const goal = { x: 44, y: 30 };
  step([{ type: 'MOVE', playerId: 'A', unitIds: [tank.id], target: goal, ...(attackMove ? { attackMove: true } : {}) }]);
  let fired = false;
  for (let i = 0; i < 900 && tank.hp > 0; i++) {
    step();
    if (tank.lastFireTargetId === emp.id) fired = true;
  }
  const t = tileOf(tank);
  return { fired, empDead: emp.hp <= 0 || !st.entities.includes(emp), arrived: t.x === goal.x && t.y === goal.y && tank.order === 'idle', tankHp: tank.hp };
}

function checkAttackMoveRetaliation(): void {
  const plain = attackMoveRetaliationRun(false);
  if (plain.fired) fail('a plain MOVE answered an emplacement on the way');
  const am = attackMoveRetaliationRun(true);
  if (!am.fired) fail('an attack-moving tank never fired back at an outranging Missile Emplacement');
  if (!am.empDead) fail('an attack-moving tank answering a Missile Emplacement did not destroy it');
  if (am.tankHp <= 0 || !am.arrived) fail('an attack-moving tank did not walk on to its goal after answering an emplacement');
}

export function checkMovement(): void {
  checkSpawnExit();
  checkFootprintPushOut();
  checkStopDuringPushOut();
  checkPushOutKeepsMove();
  checkHarvesterSkipsBoxedRefinery();
  checkAttackMove();
  checkEasyFirstAttack();
  checkLongNavalMove();
  checkNavalYardPushOut();
  checkQueueDuringAttackMove();
  checkQueueAfterOrder();
  checkPartLoadDelivered();
  checkAttackMovePastShip();
  checkAIUnreachableTarget();
  checkWarheads();
  checkRetaliation();
  checkStructureShelledRetaliation();
  checkStopHarvester();
  checkHoldSurvivesSkippedOrder();
  checkPassengerKills();
  checkAttackMoveRetaliation();
  console.log(
    'movement: spawn exit in front, footprint push-out, STOP during push-out, push-out keeps MOVE, harvester skips walled-in refinery, attack-move, Easy AI first-attack timing, long naval paths, naval yard push-out, queue during attack-move, attack-move past ships, AI skips unreachable targets, warheads, idle units retaliate (for themselves and a shelled structure), STOP only pauses harvesters, a skipped order keeps a STOP hold, sunk passengers count as kills, attack-movers answer outranging fire ok',
  );
}
