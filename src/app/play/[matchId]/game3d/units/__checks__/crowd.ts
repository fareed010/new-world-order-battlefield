/**
 * Tanks and soldiers whom the simulation sends down one line to one spot, watched through the real module: they come to
 * rest beside each other, no hull is shoved sideways, enemies stay where a shot finds them, and a turret is on its
 * target before it fires.
 */

import assert from 'node:assert/strict';
import { PerspectiveCamera, type Vector3 } from 'three';
import { SUBTILES_PER_TILE as S, type Entity } from '@/engine';
import { AIM_ASSIST, AIM_BODY_RADIUS } from '@/engine/constants';
import type { Frame, ModuleContext, UnitPose } from '../../contract';
import { Units } from '../index';

const DT = 1 / 60;
const TANKS = 4;
const SOLDIERS = 4;
/** A shot at a place finds whoever the simulation has this near to its line, in tiles. */
const FOUND = (AIM_BODY_RADIUS + AIM_ASSIST) / S;

export function checkCrowd(): void {
  for (const foe of [false, true]) {
    const terrain = { heightAt: () => 0, normalAt: (_x: number, _z: number, out: Vector3) => out.set(0, 1, 0), waterLevel: -1 };
    const ctx = { terrain, modules: {}, state: { players: [] }, env: { daylight: 1 }, quality: 'low', camera: new PerspectiveCamera(), veils: [] } as unknown as ModuleContext;
    (globalThis as { Worker?: unknown }).Worker ??= class { postMessage(): void {} terminate(): void {} };
    const units = new Units(ctx);
    const unit = (id: number, typeId: string, ownerId: string, x: number) =>
      ({ id, kind: 'unit', typeId, ownerId, layer: 'ground', x: x * S, y: 10 * S, prevX: x * S, prevY: 10 * S, hp: 100, maxHp: 100, heading: 0, facing: 0, drive: null, transportId: null, naval: false, lastFireTick: -1, lastFireTargetId: null, targetId: null, order: 'move', cargo: 0, cargoCapacity: 0 }) as unknown as Entity;
    const list = Array.from({ length: TANKS + SOLDIERS }, (_, i) => unit(i + 1, i < TANKS ? 'heavy_tank' : 'rifleman', 'a', 4 + (i % 2) * 0.3));
    const target = unit(99, 'heavy_tank', 'b', 13);
    target.y = target.prevY = 14 * S;
    const camera = new PerspectiveCamera();
    camera.position.set(10, 20, 20);
    camera.lookAt(10, 0, 10);
    camera.updateMatrixWorld();
    const frame = {
      dt: DT, alpha: 0, nowMs: 0, drive: null, reducedMotion: false, state: { tick: 0, width: 32, height: 32, tiles: new Uint8Array(1024), structureGrid: new Int32Array(1024) }, units: [...list, target], structures: [], viewH: 900, dpr: 1, camera, view: { mode: 'command', followId: null },
      fx: { shots: [], deaths: [] }, sees: () => true, relationOf: (o: string) => ((o === 'a') === foe ? 'enemy' : 'self'), colorOf: () => '#ffffff',
      sim: { getEntity: (id: number) => (id === 99 ? target : undefined), findPlayer: () => undefined, isHostile: (a: string, b: string) => a !== b, getUnitDef: () => ({ weapon: { rangeTiles: 5, targets: ['ground'] } }) },
    };
    const poses = list.map((): UnitPose => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 }));
    const who = foe ? 'enemy' : 'own';
    let shoved = 0;
    for (let i = 0; i < 60 * 14; i++) {
      if (i % 3 === 0) {
        frame.state.tick++;
        for (const e of list) {
          e.prevX = e.x;
          e.x = Math.min(10 * S, e.x + 20);
        }
      }
      frame.alpha = (i % 3) / 3;
      frame.nowMs += DT * 1000;
      const was = poses.map((p) => ({ ...p }));
      units.update(frame as unknown as Frame);
      poses.forEach((p, k) => {
        assert.ok(units.pose(k + 1, p));
        const { x, z, yaw } = was[k];
        const forward = Math.abs((p.x - x) * Math.cos(yaw) + (p.z - z) * Math.sin(yaw)) / DT;
        if (k < TANKS && i > 60 * 6) shoved = Math.max(shoved, Math.abs((p.z - z) * Math.cos(yaw) - (p.x - x) * Math.sin(yaw)) / DT - forward);
        const e = list[k];
        const off = Math.hypot(units.rig(e.id)!.asideX, units.rig(e.id)!.asideZ);
        if (foe) assert.ok(off < FOUND - 0.05, `${who} ${e.typeId}: drawn ${off.toFixed(2)} tiles from where a shot meets it: see MOST in room.ts`);
      });
    }
    const { long, wide } = units.bodyOf('heavy_tank');
    let inside = 0;
    for (let a = 0; a < TANKS; a++) {
      const p = poses[a];
      const at = (q: UnitPose) => {
        const [dx, dz] = [q.x - p.x, q.z - p.z];
        return [Math.abs(dx * Math.cos(p.yaw) + dz * Math.sin(p.yaw)), Math.abs(dz * Math.cos(p.yaw) - dx * Math.sin(p.yaw))];
      };
      for (let b = 0; b < poses.length; b++) {
        if (b === a) continue;
        const [along, across] = at(poses[b]);
        // Soldiers count once their middle is under the hull; tanks when they share a fifth of their width.
        const [l, w] = b < TANKS ? [long * 1.6, wide * 1.6] : [long, wide];
        if (along < l && across < w) inside++;
      }
      const aim = Math.atan2(14 - p.z, 13 - p.x) - p.yaw - p.turretYaw;
      const off = (Math.abs(Math.atan2(Math.sin(aim), Math.cos(aim))) * 180) / Math.PI;
      assert.ok(off < 3, `${who} heavy_tank: its gun waits ${off.toFixed(0)} degrees off the enemy it is about to shoot at: see nearestFoe in index.ts`);
    }
    if (process.env.VERBOSE) console.log(`crowd, ${who}: ${inside} inside another, shoved at ${shoved.toFixed(2)} tiles a second`);
    // Enemies may not go far enough for eight of them to find room.
    if (!foe) assert.equal(inside, 0, `${who} units stand inside each other: see room.ts`);
    assert.ok(shoved < 0.06, `${who} heavy_tank: a standing hull is shoved sideways at ${shoved.toFixed(2)} tiles a second: see SCRUB in rig.ts`);
    units.dispose();
  }
}
