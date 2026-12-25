/** Over the shoulder of a tank: a hauler or a wreck between it and the camera leaves the picture and comes back, whatever stands beside or beyond it stays, and so does an enemy. */

import assert from 'node:assert/strict';
import { PerspectiveCamera, type Vector3 } from 'three';
import { SUBTILES_PER_TILE as S, type Entity } from '@/engine';
import type { Frame, ModuleContext } from '../../contract';
import { Units } from '../index';

const DT = 1 / 30;
const TANK = 1;
/** What stands where, in tiles ahead of the tank and to its right, and whether it may be seen. */
const CAST = [
  { id: 2, typeId: 'harvester', owner: 'a', ahead: -0.9, side: 0, seen: false, what: 'a hauler right behind the tank' },
  { id: 3, typeId: 'heavy_tank', owner: 'a', ahead: 0, side: 0.9, seen: true, what: 'a friend beside the tank' },
  { id: 4, typeId: 'heavy_tank', owner: 'a', ahead: 1.2, side: 0, seen: true, what: 'a friend before the tank' },
  { id: 5, typeId: 'light_tank', owner: 'b', ahead: -0.9, side: 0, seen: true, what: 'an enemy behind the tank' },
] as const;

export function checkWayClear(): void {
  (globalThis as { Worker?: unknown }).Worker ??= class { postMessage(): void {} terminate(): void {} };
  for (const cast of CAST) {
    const camera = new PerspectiveCamera(58, 16 / 9, 0.01, 200);
    camera.position.set(16 - 1.9, 0.62, 16);
    camera.lookAt(18, 0.4, 16);
    camera.updateMatrixWorld();
    const terrain = { heightAt: () => 0, normalAt: (_x: number, _z: number, out: Vector3) => out.set(0, 1, 0), waterLevel: -1 };
    const units = new Units({ terrain, modules: {}, state: { players: [] }, env: { daylight: 1 }, quality: 'low', camera, veils: [] } as unknown as ModuleContext);
    const unit = (id: number, typeId: string, ownerId: string, x: number, z: number) =>
      ({ id, kind: 'unit', typeId, ownerId, layer: 'ground', x: x * S, y: z * S, prevX: x * S, prevY: z * S, hp: 100, maxHp: 100, heading: 0, facing: 0, drive: {}, transportId: null, naval: false, lastFireTick: -1, lastFireTargetId: null, targetId: null, order: 'idle', cargo: 0, cargoCapacity: 0 }) as unknown as Entity;
    const other = unit(cast.id, cast.typeId, cast.owner, 16 + cast.ahead, 16 + cast.side);
    const frame = {
      dt: DT, alpha: 0, nowMs: 0, drive: null, reducedMotion: false, state: { tick: 0, width: 32, height: 32, tiles: new Uint8Array(1024), structureGrid: new Int32Array(1024) }, units: [unit(TANK, 'light_tank', 'a', 16, 16), other], structures: [], viewH: 900, dpr: 1, camera, view: { mode: 'third', followId: TANK, lookYaw: 0, lookPitch: 0, sight: 0 },
      fx: { shots: [], deaths: [] as unknown[] }, sees: () => true, seesPoint: () => true, shotSight: () => 3, relationOf: (o: string) => (o === 'a' ? 'self' : 'enemy'), colorOf: () => '#ffffff', selection: new Set(),
      sim: { getEntity: () => undefined, findPlayer: () => undefined, isHostile: (a: string, b: string) => a !== b, getUnitDef: () => undefined },
    };
    const run = (seconds: number) => {
      for (let t = 0; t < seconds; t += DT) {
        frame.nowMs += DT * 1000;
        units.update(frame as unknown as Frame);
      }
    };
    run(1);
    assert.equal(units.shareDrawn(TANK), 1, 'the ridden tank itself fades');
    assert.equal(units.shareDrawn(cast.id), cast.seen ? 1 : 0, `${cast.what} is ${cast.seen ? 'left out of' : 'still in'} the picture: see units/wayClear.ts`);
    if (!cast.seen) {
      const { wrecks } = units as unknown as { wrecks: { list: { drawn: { shown: number } }[] } };
      frame.view.mode = 'command';
      run(1);
      assert.equal(units.shareDrawn(cast.id), 1, `${cast.what} does not come back in the command view`);
      // Shot, it lies there as a wreck, no less in the way.
      frame.view.mode = 'third';
      frame.units.pop();
      frame.fx.deaths.push({ x: other.x, y: other.y, size: 'small', bornMs: frame.nowMs });
      run(1);
      assert.ok(wrecks.list.length === 1 && wrecks.list[0].drawn.shown === 0, `the wreck of ${cast.what} is still in the picture: see showWreck in units/index.ts`);
    }
    units.dispose();
  }
}
