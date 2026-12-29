/**
 * Sizes and room on the move, through the real module: ships are longer than what drives on land, an army sent down one
 * line marches in files with air between the soldiers and never through a building, and no hull lies on the beach.
 */

import assert from 'node:assert/strict';
import { PerspectiveCamera, type Vector3 } from 'three';
import { SUBTILES_PER_TILE as S, isTerrainPassable, type Entity } from '@/engine';
import type { Frame, ModuleContext, UnitPose } from '../../contract';
import { Units } from '../index';

const DT = 1 / 60;
const WIDTH = 32;
const SOLDIERS = 12;
const TANKS = 3;
/** Least length in heavy tanks, hull to hull. */
const LONGER: Readonly<Record<string, number>> = { gunboat: 2, river_monitor: 2, hover_transport: 2, destroyer: 3.5 };
/** Two soldiers nearer than this, in tiles, look like one. */
const ONE = 0.18;

export function checkFormation(): void {
  const shore = 12;
  const terrain = { heightAt: (_x: number, z: number) => (shore - z) * 0.3, normalAt: (_x: number, _z: number, out: Vector3) => out.set(0, 1, 0.3).normalize(), waterLevel: 0 };
  const dry = { heightAt: () => 0, normalAt: (_x: number, _z: number, out: Vector3) => out.set(0, 1, 0), waterLevel: -1 };
  const tiles = new Uint8Array(WIDTH * WIDTH);
  assert.ok(isTerrainPassable(0));
  const structureGrid = new Int32Array(WIDTH * WIDTH);
  for (let x = 9; x < 12; x++) structureGrid[9 * WIDTH + x] = 50;
  const camera = new PerspectiveCamera();
  camera.position.set(10, 20, 20);
  camera.lookAt(10, 0, 10);
  camera.updateMatrixWorld();
  const unit = (id: number, typeId: string, ownerId: string, x: number, y: number, naval = false) =>
    ({ id, kind: 'unit', typeId, ownerId, layer: 'ground', x: x * S, y: y * S, prevX: x * S, prevY: y * S, hp: 100, maxHp: 100, heading: 0, facing: 0, drive: null, transportId: null, naval, lastFireTick: -1, lastFireTargetId: null, targetId: null, order: 'move', cargo: 0, cargoCapacity: 0 }) as unknown as Entity;
  const run = (list: Entity[], ground: Pick<typeof terrain, 'heightAt' | 'normalAt' | 'waterLevel'>, foe: boolean, seconds: number, each: (poses: UnitPose[], t: number) => void): Units => {
    const units = new Units({ terrain: ground, modules: {}, state: { players: [] }, env: { daylight: 1 }, quality: 'low', camera, veils: [] } as unknown as ModuleContext);
    const frame = {
      dt: DT, alpha: 0, nowMs: 0, drive: null, reducedMotion: false, state: { tick: 0, width: WIDTH, height: WIDTH, tiles, structureGrid }, units: list, structures: [], viewH: 900, dpr: 1, camera, view: { mode: 'command', followId: null },
      fx: { shots: [], deaths: [] }, sees: () => true, relationOf: () => (foe ? 'enemy' : 'self'), colorOf: () => '#ffffff',
      sim: { getEntity: () => undefined, findPlayer: () => undefined, isHostile: () => false, getUnitDef: () => undefined },
    };
    for (let i = 0; i < seconds * 60; i++) {
      if (i % 3 === 0) {
        frame.state.tick++;
        for (const e of list) [e.prevX, e.x] = [e.x, e.x + 12];
      }
      frame.alpha = (i % 3) / 3;
      frame.nowMs += DT * 1000;
      units.update(frame as unknown as Frame);
      each(list.map((e) => {
        const p: UnitPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };
        assert.ok(units.pose(e.id, p));
        return p;
      }), i / 60);
    }
    return units;
  };

  for (const foe of [false, true]) {
    const who = foe ? 'enemy' : 'own';
    const list = Array.from({ length: SOLDIERS + TANKS }, (_, i) => unit(i + 1, i < SOLDIERS ? 'rifleman' : 'heavy_tank', 'a', i < SOLDIERS ? 4 + (i % 3) * 0.15 : 7 + (i % 3) * 0.3, 10.2));
    let [close, looks, files, deep, astray] = [0, 0, 0, 0, 0];
    const units = run(list, dry, foe, 7, (poses, t) => {
      for (const p of poses) if (structureGrid[Math.floor(p.z) * WIDTH + Math.floor(p.x)] !== 0) deep = Math.max(deep, 10 - p.z);
      if (t < 2 || t > 4) return;
      looks++;
      const men = poses.slice(0, SOLDIERS);
      for (let a = 0; a < SOLDIERS; a++) for (let b = 0; b < a; b++) if (Math.hypot(men[a].x - men[b].x, men[a].z - men[b].z) < ONE) close++;
      files += new Set(men.map((p) => Math.round((p.z - 10.2) / 0.29))).size;
      for (const p of men) if (Math.abs((p.z - men[0].z) / 0.29 - Math.round((p.z - men[0].z) / 0.29)) > 0.2) astray++;
    });
    if (process.env.VERBOSE) console.log(`march, ${who}: ${(close / looks).toFixed(1)} pairs in one, ${(files / looks).toFixed(1)} files, ${((astray / looks / SOLDIERS) * 100).toFixed(0)}% out of line, ${deep.toFixed(2)} tiles into a wall`);
    assert.ok(close / looks < 1, `${who} soldiers on the march: ${(close / looks).toFixed(1)} pairs stand in one another: see formation.ts`);
    assert.ok(files / looks > 3.5, `${who} soldiers march ${(files / looks).toFixed(1)} abreast: see formation.ts`);
    assert.ok(astray / looks / SOLDIERS < 0.15, `${who} soldiers on the march: ${((astray / looks / SOLDIERS) * 100).toFixed(0)}% walk between the files: see formation.ts`);
    assert.ok(deep < 0.12, `${who} units march ${deep.toFixed(2)} tiles into a wall: see isOpen() in formation.ts`);
    if (!foe) {
      const tank = units.bodyOf({ typeId: 'heavy_tank', ownerId: 'a' }).long;
      for (const [id, least] of Object.entries(LONGER)) {
        const n = units.bodyOf({ typeId: id, ownerId: 'a' }).long / tank;
        assert.ok(n >= least, `${id} is drawn ${n.toFixed(1)} heavy tanks long, at least ${least} are believable: see scale in models/naval.ts`);
      }
    }
    units.dispose();
  }

  const ship = unit(1, 'destroyer', 'a', 6, shore + 0.1, true);
  let ashore = 0;
  const { long, wide, ahead } = new Units({ terrain, modules: {}, state: { players: [] }, env: { daylight: 1 }, quality: 'low', camera, veils: [] } as unknown as ModuleContext).bodyOf(ship);
  run([ship], terrain, false, 6, ([p], t) => {
    if (t > 4) ashore = Math.max(ashore, shore - p.z + Math.abs(Math.sin(p.yaw)) * long + Math.cos(p.yaw) * wide - Math.sin(p.yaw) * ahead);
  }).dispose();
  if (process.env.VERBOSE) console.log(`shore: ${ashore.toFixed(2)} tiles of a destroyer on the beach`);
  assert.ok(ashore < 0.1, `destroyer: ${ashore.toFixed(2)} tiles of it lie on the beach: see shore() in room.ts`);
}
