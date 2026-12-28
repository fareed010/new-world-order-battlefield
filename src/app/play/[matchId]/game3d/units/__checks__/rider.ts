/**
 * Seven friends whom the simulation puts on the very spot of the unit the player looks out of, watched through the real
 * module: they clear his view, and an enemy who drives right into his eye is left out of the picture.
 */

import assert from 'node:assert/strict';
import { PerspectiveCamera, type Vector3 } from 'three';
import { SUBTILES_PER_TILE as S, type Entity } from '@/engine';
import type { Frame, ModuleContext, UnitPose } from '../../contract';
import { Units } from '../index';
import { modelFor } from '../models';

const DT = 1 / 30;
const FRIENDS = 7;
const FOE = 99;
/** Aircraft nearer than this and less than half the picture's width off the nose fill the view, in tiles and radians. */
const OPEN_SKY = { far: 1.5, off: 0.7 } as const;

export function checkRider(): void {
  (globalThis as { Worker?: unknown }).Worker ??= class { postMessage(): void {} terminate(): void {} };
  for (const typeId of ['attack_helicopter', 'talon_vtol', 'heavy_tank', 'harvester', 'raijin_walker', 'rifleman']) {
    const motion = modelFor(typeId, 'usa')?.motion;
    const air = motion === 'helicopter' || motion === 'jet';
    const terrain = { heightAt: () => 0, normalAt: (_x: number, _z: number, out: Vector3) => out.set(0, 1, 0), waterLevel: -1 };
    const camera = new PerspectiveCamera();
    camera.position.set(16, 2, 16);
    camera.updateMatrixWorld();
    const units = new Units({ terrain, modules: {}, state: { players: [] }, env: { daylight: 1 }, quality: 'low', camera, veils: [] } as unknown as ModuleContext);
    const unit = (id: number, ownerId: string, x: number) =>
      ({ id, kind: 'unit', typeId, ownerId, layer: air ? 'air' : 'ground', x: x * S, y: 16 * S, prevX: x * S, prevY: 16 * S, hp: 100, maxHp: 100, heading: 0, facing: 0, drive: null, transportId: null, naval: false, lastFireTick: -1, lastFireTargetId: null, targetId: null, order: 'idle', cargo: 0, cargoCapacity: 0 }) as unknown as Entity;
    const friends = Array.from({ length: FRIENDS + 1 }, (_, i) => unit(i + 1, 'a', 16));
    const foe = unit(FOE, 'b', 26);
    const frame = {
      dt: DT, alpha: 0, nowMs: 0, drive: null, reducedMotion: false, state: { tick: 0, width: 32, height: 32, tiles: new Uint8Array(1024), structureGrid: new Int32Array(1024) }, units: [...friends, foe], structures: [], viewH: 900, dpr: 1, camera, view: { mode: 'first', followId: 1, lookYaw: 0, lookPitch: 0, sight: 0 },
      fx: { shots: [], deaths: [] }, sees: () => true, relationOf: (o: string) => (o === 'a' ? 'self' : 'enemy'), colorOf: () => '#ffffff', selection: new Set(),
      sim: { getEntity: () => undefined, findPlayer: () => undefined, isHostile: (a: string, b: string) => a !== b, getUnitDef: () => undefined },
    } as unknown as Frame & { nowMs: number };
    const run = (seconds: number) => {
      for (let t = 0; t < seconds; t += DT) {
        frame.nowMs += DT * 1000;
        units.update(frame);
      }
    };
    const pose = (id: number): UnitPose => {
      const p = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };
      assert.ok(units.pose(id, p));
      return p;
    };
    run(6);
    const me = pose(1);
    const { long, wide } = units.bodyOf(friends[0]);
    for (let id = 2; id <= FRIENDS + 1; id++) {
      const p = pose(id);
      const [dx, dz] = [p.x - me.x, p.z - me.z];
      const [far, off] = [Math.hypot(dx, dz), Math.abs(Math.atan2(dz, dx))];
      assert.ok(!units.tooNear(id), `${typeId}: a friend is left out of the picture because he cannot get away from the rider`);
      if (air) assert.ok(far > OPEN_SKY.far || off > OPEN_SKY.off, `${typeId}: a friend ${far.toFixed(2)} tiles ahead fills the pilot's view: see PILOT in index.ts`);
      else assert.ok(Math.abs(dx) > long || Math.abs(dz) > wide * 2, `${typeId}: a friend stands inside the rider's hull: see RIDER_GAP in room.ts`);
    }
    assert.ok(!units.tooNear(FOE), `${typeId}: an enemy ten tiles off is left out`);
    // Another player steers it, so that it makes no room by itself.
    Object.assign(foe, { x: friends[0].x + 0.2 * S, prevX: friends[0].x + 0.2 * S, drive: {} });
    run(1);
    assert.ok(units.tooNear(FOE), `${typeId}: an enemy is drawn inside the rider's near space: see NEAR_SPACE in index.ts`);
    units.dispose();
  }
}
