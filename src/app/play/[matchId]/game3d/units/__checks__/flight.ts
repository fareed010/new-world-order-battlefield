/**
 * Aircraft held in one spot by the simulation, watched frame by frame through the real module: they fly instead of
 * hanging still, never through each other, shoot nose on, and stay where a click or a driver's gun finds them.
 */

import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import { commandPitch, type Camera } from '../../../game/iso';
import { unitOnScreen } from '../../../game/renderer';
import { drawnAt, type DrawsUnits, type OwnedUnit } from '../../drawnAt';
import { Pilot, type Vec3 } from '../../../game/pilot';
import { BattleView } from '../../BattleView';
import type { Frame, ModuleContext, UnitPose } from '../../contract';
import { ARMIES, type Army } from '../armies';
import { BERTH_REACH } from '../landing';
import { Units } from '../index';
import { buildModel } from '../batch';
import { FINISH, PART } from '../kit';
import { modelFor } from '../models';

const DT = 1 / 60;
const S = SUBTILES_PER_TILE;
/** pilot.ts: share of a unit's radius within which a driver's look meets it. */
const MET = 0.75;

const terrain = { heightAt: () => 0, normalAt: (_x: number, _z: number, out: Vector3) => out.set(0, 1, 0), waterLevel: 0 };

/** The match's own answer to where a unit is drawn, over these units. */
function viewOf(units: Units, heightAt: (x: number, z: number) => number): DrawsUnits & { heightAt(x: number, z: number): number } {
  return Object.create(BattleView.prototype, {
    overGlobe: { value: false }, world: { value: { modules: { units }, terrain: { heightAt, waterLevel: -1 } } },
    pose: { value: { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 } },
    size: { value: { radius: 0, height: 0 } },
  }) as BattleView;
}

/** Where a driver's gun aims to hit it. */
function aimedAt(view: ReturnType<typeof viewOf>, e: Entity): Vec3 {
  const out = { x: 0, y: 0, z: 0 };
  Pilot.prototype.middle.call({ eyes: view, drawn: { x: 0, y: 0, up: 0 } } as unknown as Pilot, e, out);
  return out;
}

interface Seen {
  /** Share of frames in which a click on, and a gun at, the drawn body finds the simulated unit. */
  clicked: number;
  met: number;
  /** Least distance in height between two that overlap from above, once settled. */
  apart: number;
  /** Mean tiles per second, farthest from its place, and the worst angle off the target at a shot in degrees. */
  pace: number;
  far: number;
  off: number;
}

export function watch(typeId: string, count: number, fights: boolean, foe: boolean, army: Army = 'usa'): Seen {
  const ctx = { terrain, modules: {}, state: { players: [] }, env: { daylight: 1 }, quality: 'low', camera: new PerspectiveCamera(), veils: [] } as unknown as ModuleContext;
  // The models are built on the spot here; a worker that never answers keeps the module from trying.
  (globalThis as { Worker?: unknown }).Worker ??= class { postMessage(): void {} terminate(): void {} };
  const units = new Units(ctx);
  const target = { id: 99, kind: 'unit', layer: 'ground', hp: 1, x: 15 * S, y: 10 * S, prevX: 15 * S, prevY: 10 * S } as unknown as Entity;
  const list = Array.from({ length: count }, (_, i) => ({
    id: i + 1, kind: 'unit', typeId, ownerId: 'a', category: 'aircraft', layer: 'air', x: 10 * S, y: 10 * S, prevX: 10 * S, prevY: 10 * S, hp: 100, maxHp: 100, heading: 0, facing: 0, drive: null, transportId: null, naval: false,
    lastFireTick: -1, lastFireTargetId: null, targetId: fights ? 99 : null, order: fights ? 'attack' : 'idle', cargo: 0, cargoCapacity: 0,
  }) as unknown as Entity);
  const camera = new PerspectiveCamera();
  camera.position.set(10, 20, 20);
  camera.lookAt(10, 0, 10);
  camera.updateMatrixWorld();
  const frame = {
    dt: DT, alpha: 0, nowMs: 0, drive: null, reducedMotion: false, state: { tick: 0 }, units: list, viewH: 900, dpr: 1, camera, view: { mode: 'command', followId: null, focusX: 0, focusZ: 0 },
    structures: [], fx: { shots: [], deaths: [] }, sees: () => true, relationOf: () => (foe ? 'enemy' : 'self'), colorOf: () => '#ffffff', sim: { getEntity: () => target, findPlayer: () => ({ countryId: army }), getUnitDef: () => undefined },
  };
  const [px, zoom] = [60, 1];
  const pitch = commandPitch(zoom);
  const toScreen = (x: number, y: number, up = 0) => ({ x: x * px, y: (y * Math.sin(pitch) - up * Math.cos(pitch)) * px });
  const view = viewOf(units, terrain.heightAt);
  const cam = { x: 0, y: 0, zoom, viewW: 1600, viewH: 900, projection: { unitAt: view.unitAt!.bind(view), toScreen, pxPerTile: () => px, unitSize: (u: OwnedUnit) => units.sizeOf(u) ?? null } } as unknown as Camera;
  const poses = list.map((): UnitPose => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 }));
  const { radius } = units.sizeOf(list[0])!;
  const hull = units.rig.bind(units);
  const out: Seen = { clicked: 0, met: 0, apart: Infinity, pace: 0, far: 0, off: 0 };
  let n = 0;
  const every = typeId === 'attack_helicopter' ? 16 : 30;
  for (let i = 0; i < 60 * 24; i++) {
    const was = poses.map((p) => [p.x, p.z]);
    let shot: number[] = [];
    if (i % 3 === 0) {
      frame.state.tick++;
      if (fights) for (const e of list) if ((frame.state.tick + e.id * 7) % every === 0) {
        [e.lastFireTick, e.lastFireTargetId] = [frame.state.tick, 99];
        shot.push(e.id - 1);
      }
    }
    frame.alpha = (i % 3) / 3;
    frame.nowMs += DT * 1000;
    units.update(frame as unknown as Frame);
    poses.forEach((p, k) => assert.ok(units.pose(k + 1, p)));
    if (i < 60 * 8) shot = [];
    for (const k of shot) {
      const p = poses[k];
      const d = Math.atan2(10 - p.z, 15 - p.x) - p.yaw;
      out.off = Math.max(out.off, (Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) * 180) / Math.PI);
    }
    if (i < 60 * 8) continue;
    const own = hull(1)!.model.radius * hull(1)!.model.scale;
    poses.forEach((p, k) => {
      n++;
      const { box } = unitOnScreen(cam, list[k], 10, 10);
      const at = toScreen(p.x, p.z, p.y + 0.15);
      const aim = aimedAt(view, list[k]);
      if (at.x >= box.x && at.x <= box.x + box.w && at.y >= box.y && at.y <= box.y + box.h) out.clicked++;
      if (Math.hypot(p.x - aim.x, p.y + 0.15 - aim.y, p.z - aim.z) <= radius * MET) out.met++;
      out.pace += Math.hypot(p.x - was[k][0], p.z - was[k][1]) / DT;
      out.far = Math.max(out.far, Math.hypot(p.x - 10, p.z - 10));
      for (let j = 0; j < k; j++) if (Math.hypot(p.x - poses[j].x, p.z - poses[j].z) < own * 1.6) out.apart = Math.min(out.apart, Math.abs(p.y - poses[j].y));
    });
  }
  units.dispose();
  return { ...out, clicked: out.clicked / n, met: out.met / n, pace: out.pace / n };
}

/** Metres a wheel or a skid may stand above the ground or reach into it. */
const FEET = 0.08;

/**
 * What turns on an army's helicopter, and what it stands on. Each has a rotor of its own beat; the count of turns starts over
 * after sixty (rig.ts), so that a speed that is no sixtieth would make the blades jump. Returns the reach of its blades in tiles.
 */
function checkMachine(army: Army, beats: Map<number, Army>): number {
  const m = modelFor('attack_helicopter', army)!;
  const g = buildModel(m, 1);
  const { position, aInfo, aRig } = g.attributes;
  const speeds = new Set<number>();
  let tail = false;
  let reach = 0;
  const [noseUp, lower] = m.parked ?? [0, 0];
  const lowest = { front: Infinity, back: Infinity };
  for (let i = 0; i < position.count; i++) {
    const part = aInfo.getX(i);
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    if (part === PART.rotorTail) tail = true;
    else if (part === PART.rotorMain) {
      speeds.add(Math.round(aRig.getW(i) * 6000) / 6000);
      if (aInfo.getY(i) !== FINISH.blur) reach = Math.max(reach, Math.hypot(x - aRig.getX(i), z - aRig.getZ(i)));
    } else {
      const end = x > 0.6 ? 'front' : 'back';
      lowest[end] = Math.min(lowest[end], x * Math.sin(noseUp) + y * Math.cos(noseUp) - lower);
    }
  }
  g.dispose();
  for (const [end, y] of Object.entries(lowest)) assert.ok(Math.abs(y) < FEET, `${army}: on the ground the ${end} of its helicopter is ${y.toFixed(2)} m off it: see \`parked\` in models/helicopters.ts`);
  const turns = [...speeds];
  assert.ok(turns.every((s) => Math.abs(s * 60 - Math.round(s * 60)) < 1e-3), `${army}: a rotor that turns ${turns.join(' and ')} times as fast jumps every ten seconds: use whole sixtieths`);
  // Two rotors on one mast hold each other straight; one alone needs another at the tail.
  if (turns.length === 1) assert.ok(tail, `${army}: one rotor and none at the tail`);
  else assert.ok(turns.length === 2 && Math.abs(turns[0] + turns[1]) < 1e-3 && !tail, `${army}: two rotors turn against each other, with none at the tail`);
  const beat = Math.max(...turns);
  assert.ok(!beats.has(beat), `the rotors of ${army} and ${beats.get(beat)} turn alike`);
  beats.set(beat, army);
  return reach * m.scale;
}

/** Idle helicopters by their airfield: down on the ground with still rotors and room between them, up on orders, by the way they are drawn. `reach`: of their blades. */
function checkLanding(army: Army, reach: number): void {
  const width = 40;
  // A gentle slope, water to the south and a building on their station.
  const heightAt = (x: number, z: number) => (z > 14 ? -2 : x * 0.05);
  // A thin fence runs through the station of the third.
  const fenced = (x: number) => Math.abs(x - 10.5) < 0.1;
  const ground = { heightAt, solidAt: (x: number, z: number) => heightAt(x, z) + (fenced(x) ? 0.2 : 0), normalAt: terrain.normalAt, waterLevel: -1 };
  const ctx = { terrain: ground, modules: {}, state: { players: [] }, env: { daylight: 1 }, quality: 'low', camera: new PerspectiveCamera(), veils: [] } as unknown as ModuleContext;
  const units = new Units(ctx);
  const make = (id: number, x: number): Entity => ({
    id, kind: 'unit', typeId: 'attack_helicopter', ownerId: 'a', category: 'aircraft', layer: 'air', x: x * S, y: 10 * S, prevX: x * S, prevY: 10 * S, hp: 100, maxHp: 100, heading: 0, facing: 0, drive: null, transportId: null, naval: false,
    lastFireTick: -1, lastFireTargetId: null, targetId: null, order: 'idle', cargo: 0, cargoCapacity: 0,
  }) as unknown as Entity;
  const near = [make(1, 10), make(2, 10), make(3, 10.5)];
  const away = make(4, 30);
  const all = [...near, away];
  const airfield = { id: 50, kind: 'structure', typeId: 'airfield', ownerId: 'a', complete: true, hp: 1, x: 9 * S, y: 7 * S, tileW: 3, tileH: 2 } as unknown as Entity;
  const structureGrid = new Int32Array(width * width);
  for (let z = 7; z < 9; z++) for (let x = 9; x < 12; x++) structureGrid[z * width + x] = 50;
  const camera = new PerspectiveCamera();
  const frame = {
    dt: DT, alpha: 0, nowMs: 0, drive: null as unknown, reducedMotion: false, state: { tick: 0, width, height: width, tiles: new Uint8Array(width * width), structureGrid }, units: all, structures: [airfield], viewH: 900, dpr: 1, camera, view: { mode: 'command', followId: null, focusX: 0, focusZ: 0 },
    fx: { shots: [], deaths: [] }, sees: () => true, seesPoint: () => true, relationOf: () => 'self', colorOf: () => '#ffffff', sim: { getEntity: (id: number) => all.find((e) => e.id === id), findPlayer: () => ({ countryId: army }), getUnitDef: () => ({ producedBy: 'airfield' }) },
  };
  const view = viewOf(units, heightAt);
  const place = { x: 0, y: 0, up: 0 };
  const at = (e: Entity) => ({ ...drawnAt(view, e, 1, place) });
  const last = new Map<number, { x: number; y: number; up: number }>();
  let fastest = 0;
  const run = (seconds: number, each?: () => void) => {
    for (let i = 0; i < seconds * 60; i++) {
      if (i % 3 === 0) {
        frame.state.tick++;
        for (const e of all) [e.prevX, e.prevY] = [e.x, e.y];
        each?.();
      }
      frame.alpha = (i % 3) / 3;
      frame.nowMs += DT * 1000;
      units.update(frame as unknown as Frame);
      for (const e of all) {
        const [p, was] = [at(e), last.get(e.id)];
        if (was) fastest = Math.max(fastest, Math.hypot(p.x - was.x, p.y - was.y, p.up - was.up) / DT);
        last.set(e.id, p);
      }
    }
  };
  const pitch = commandPitch(1);
  const toScreen = (x: number, y: number, up = 0) => ({ x: x * 60, y: (y * Math.sin(pitch) - (heightAt(x, y) + up) * Math.cos(pitch)) * 60 });
  const cam = { x: 0, y: 0, zoom: 1, viewW: 1600, viewH: 900, projection: { unitAt: view.unitAt!.bind(view), toScreen, pxPerTile: () => 60, unitSize: (u: OwnedUnit) => units.sizeOf(u) ?? null } } as unknown as Camera;
  const rotor = (e: Entity) => units.rig(e.id)!.rotor;

  run(2);
  for (const e of all) assert.ok(at(e).up > 1.2, `helicopter ${e.id} is ${at(e).up.toFixed(2)} tiles up before it had time to settle`);
  run(22);
  for (const e of near) {
    const p = at(e);
    assert.ok(p.up < 0.03, `idle helicopter ${e.id} beside its airfield is still ${p.up.toFixed(2)} tiles up`);
    assert.equal(rotor(e), 0, `the rotor of parked helicopter ${e.id} still turns`);
    assert.ok(Math.hypot(p.x - e.x / S, p.y - e.y / S) < BERTH_REACH + 0.2, `helicopter ${e.id} landed ${Math.hypot(p.x - e.x / S, p.y - e.y / S).toFixed(2)} tiles from its place`);
    assert.equal(structureGrid[Math.floor(p.y) * width + Math.floor(p.x)], 0, `helicopter ${e.id} landed in a building`);
    assert.ok(Math.abs(p.x - 10.5) > 0.35, `helicopter ${e.id} landed on a fence`);
    const { box, ground: ring } = unitOnScreen(cam, e, e.x / S, e.y / S);
    const seen = toScreen(p.x, p.y, 0.15);
    assert.ok(seen.x > box.x && seen.x < box.x + box.w && seen.y > box.y && seen.y < box.y + box.h, `a click on parked helicopter ${e.id} misses it`);
    assert.ok(Math.hypot(ring.x - toScreen(p.x, p.y).x, ring.y - toScreen(p.x, p.y).y) < 1, `the ring of parked helicopter ${e.id} lies beside it`);
    assert.ok(Math.abs(aimedAt(view, e).y - heightAt(p.x, p.y) - 0.15) < 0.03, 'a gun aims over a parked helicopter');
    for (const o of near) if (o.id < e.id) assert.ok(Math.hypot(p.x - at(o).x, p.y - at(o).y) > reach * 2, `${army}: the rotors of parked helicopters ${o.id} and ${e.id} meet: see CLEAR in landing.ts`);
  }
  assert.ok(at(away).up > 1.2, 'a helicopter far from any airfield of its own landed');

  // An order: off the ground before it moves off, then where the simulation has it.
  const [mover, hurt, ridden] = near;
  const from = at(mover);
  fastest = 0;
  mover.order = 'move';
  let slid = 0;
  run(5, () => {
    mover.x += 41;
    const p = at(mover);
    if (p.up < 0.1) slid = Math.max(slid, Math.hypot(p.x - from.x, p.y - from.y));
  });
  assert.ok(slid < 0.15, `it slides ${slid.toFixed(2)} tiles over the ground as it takes off`);
  assert.ok(at(mover).up > 1.2 && Math.hypot(at(mover).x - mover.x / S, at(mover).y - mover.y / S) < 1, 'it does not catch up with its orders');
  assert.ok(fastest < 8, `it jumps: ${fastest.toFixed(1)} tiles a second`);
  assert.ok(at(hurt).up < 0.03, 'an order to one gets another up');

  hurt.hp -= 10;
  run(2.5);
  assert.ok(at(hurt).up > 1, 'a hit does not get it off the ground');

  // Somebody takes the controls: it rises from where it stood.
  fastest = 0;
  frame.drive = { unitId: ridden.id, x: ridden.x / S, z: ridden.y / S, yaw: 0, aim: { x: 20, y: 0, z: 10 } };
  run(4);
  const p = at(ridden);
  assert.ok(p.up > 1.2 && Math.hypot(p.x - ridden.x / S, p.y - ridden.y / S) < 0.05, 'a driver does not get it off the ground');
  assert.ok(fastest < 6, `it jumps to its driver: ${fastest.toFixed(1)} tiles a second`);
  units.dispose();
}

export function checkFlight(): void {
  for (const army of ARMIES)
    for (const type of army === 'usa' ? ['attack_helicopter', 'talon_vtol'] : ['attack_helicopter'])
      for (const [count, fights] of [[1, false], [1, true], [4, false], [4, true]] as const)
        for (const foe of [false, true]) {
          // How a flight behaves is the same for all; what differs is the size of the machine that must be hit and passed.
          if (army !== 'usa' && (count === 1 || foe !== fights)) continue;
          const s = watch(type, count, fights, foe, army);
          const name = `${count} ${foe ? 'enemy' : 'own'} ${type}@${army} ${fights ? 'fighting' : 'waiting'}`;
          if (process.env.VERBOSE) console.log(name.padEnd(44), Object.entries(s).map(([k, v]) => `${k} ${v.toFixed(2)}`).join('  '));
          assert.ok(s.clicked > 0.97, `${name}: a click on the drawn body misses it in ${((1 - s.clicked) * 100).toFixed(0)}% of frames: see unitAt in BattleView.ts and unitOnScreen in renderer.ts`);
          assert.ok(s.met > 0.97, `${name}: a driver's gun on the drawn body misses it in ${((1 - s.met) * 100).toFixed(0)}% of frames`);
          assert.ok(s.apart > 0.15, `${name}: two fly through each other (${s.apart.toFixed(2)} tiles apart in height): see LAYERS in flight.ts`);
          assert.ok(s.pace > (type === 'talon_vtol' ? 0.6 : 0.03), `${name}: hangs still (${s.pace.toFixed(2)} tiles a second)`);
          assert.ok(s.off < 45, `${name}: fires ${s.off.toFixed(0)} degrees off its nose`);
        }
  const beats = new Map<number, Army>();
  for (const army of ARMIES) checkLanding(army, checkMachine(army, beats));
  console.log(`flight: helicopters of ${ARMIES.length} armies fly, land and lift off; rotors turn at ${[...beats].map(([s, a]) => `${a} ${s}`).join(', ')}`);
}
