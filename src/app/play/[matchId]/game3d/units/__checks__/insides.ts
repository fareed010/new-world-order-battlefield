/**
 * Getting on a unit for the first time: the model he sees from within is built by a worker before he looks out, not on the page,
 * where it stops the picture for 25 ms and on a weak machine for 100; and where there is no worker he still gets it.
 */

import assert from 'node:assert/strict';
import { PerspectiveCamera, type Vector3 } from 'three';
import { SUBTILES_PER_TILE as S, type Entity } from '@/engine';
import type { Frame, ModuleContext } from '../../contract';
import { forgeInsides, type InsideJob } from '../forge';
import { Units } from '../index';
import { modelFor } from '../models';
import type { UnitModel } from '../models/model';

const KINDS = ['heavy_tank', 'rifleman', 'attack_helicopter'];
const g = globalThis as Record<string, unknown>;
const turn = () => new Promise((r) => setTimeout(r, 0));

/** Workers at work now, and the models built on the page from within. */
let away = false;
const here: string[] = [];
for (const typeId of KINDS) {
  const model = modelFor(typeId, 'usa') as { -readonly [K in keyof UnitModel]: UnitModel[K] };
  const { build } = model;
  model.build = (kit) => {
    if (kit.occupant && !away) here.push(typeId);
    build(kit);
  };
}
class Smith {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  postMessage(jobs: readonly InsideJob[]): void {
    setTimeout(() => {
      away = true;
      const result = forgeInsides(jobs);
      away = false;
      this.onmessage?.({ data: { result } });
    });
  }
  terminate(): void {}
}
class Idle {
  postMessage(): void {}
  terminate(): void {}
}

async function ride(typeId: string, worker: unknown): Promise<string[]> {
  g.Worker = worker;
  here.length = 0;
  const terrain = { heightAt: () => 0, normalAt: (_x: number, _z: number, out: Vector3) => out.set(0, 1, 0), waterLevel: -1 };
  const camera = new PerspectiveCamera();
  camera.position.set(16, 9, 22);
  camera.lookAt(16, 0, 16);
  camera.updateMatrixWorld();
  const units = new Units({ terrain, modules: {}, state: { players: [] }, env: { daylight: 1 }, quality: 'low', camera, veils: [] } as unknown as ModuleContext);
  const unit = { id: 1, kind: 'unit', typeId, ownerId: 'a', layer: 'ground', x: 16 * S, y: 16 * S, prevX: 16 * S, prevY: 16 * S, hp: 100, maxHp: 100, heading: 0, facing: 0, drive: null, transportId: null, naval: false, lastFireTick: -1, lastFireTargetId: null, targetId: null, order: 'idle', cargo: 0, cargoCapacity: 0 } as unknown as Entity;
  const view = { mode: 'command', followId: null as number | null, lookYaw: 0, lookPitch: 0, sight: 0, focusX: 16, focusZ: 16 };
  const frame = {
    dt: 1 / 60, alpha: 0, nowMs: 0, drive: null, reducedMotion: false, localNationId: 'a', theatre: null, state: { tick: 0, width: 32, height: 32, tiles: new Uint8Array(1024), structureGrid: new Int32Array(1024) }, units: [unit], structures: [], viewH: 900, dpr: 1, camera, view,
    fx: { shots: [], deaths: [] }, sees: () => true, relationOf: () => 'self', colorOf: () => '#ffffff', selection: new Set(),
    sim: { getEntity: () => undefined, findPlayer: () => undefined, isHostile: () => false, getUnitDef: () => undefined },
  } as unknown as Frame & { nowMs: number };
  const run = async (frames: number) => {
    for (let i = 0; i < frames; i++) {
      frame.nowMs += 1000 / 60;
      units.update(frame);
      await turn();
    }
  };
  await run(60);
  Object.assign(view, { mode: 'first', followId: 1 });
  await run(3);
  // Halfway in he may still see it from outside; once his eye is there he may not.
  const at = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };
  assert.ok(units.pose(1, at));
  camera.position.copy(units.anchors(unit)!.eye).add(at);
  camera.updateMatrixWorld();
  await run(2);
  units.dispose();
  return [...here];
}

async function main(): Promise<void> {
  g.requestAnimationFrame = (go: () => void) => setTimeout(go, 0);
  g.cancelAnimationFrame = (id: ReturnType<typeof setTimeout>) => clearTimeout(id);
  for (const typeId of KINDS) {
    assert.deepEqual(await ride(typeId, Smith), [], `${typeId}: its model from within is built on the page, and the picture stops as the player gets on (units/insides.ts)`);
    assert.deepEqual(await ride(typeId, Idle), [typeId], `${typeId}: without a worker its rider sees no cab`);
  }
  console.log('insides: ok');
}

void main().catch((e) => {
  console.error(e);
  process.exit(1);
});
