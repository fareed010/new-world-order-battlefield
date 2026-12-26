/**
 * Warships that the simulation lets lie in one heap, with their bows every way, watched through the real module from above: they come to
 * lie clear of each other, the enemy's as well as one's own, and whoever rides finds an enemy where a shot meets him.
 */

import assert from 'node:assert/strict';
import { PerspectiveCamera, type Vector3 } from 'three';
import { SUBTILES_PER_TILE as S, type Entity } from '@/engine';
import { AIM_ASSIST, AIM_BODY_RADIUS } from '@/engine/constants';
import type { Frame, ModuleContext, UnitPose } from '../../contract';
import { Units } from '../index';

const DT = 1 / 30;
const SETTLED_S = 14;
/** Two hulls that share less than this, in tiles, only brush. */
const BRUSH = 0.08;
const SHIPS = ['destroyer', 'destroyer', 'missile_boat', 'destroyer'] as const;
const HEADINGS = [10, 75, 200, 130] as const;

export function checkFleet(): void {
  (globalThis as { Worker?: unknown }).Worker ??= class { postMessage(): void {} terminate(): void {} };
  const said: string[] = [];
  for (const foe of [false, true])
    for (const mode of ['command', 'third'] as const) {
      const terrain = { heightAt: () => -2, normalAt: (_x: number, _z: number, out: Vector3) => out.set(0, 1, 0), waterLevel: 0 };
      const camera = new PerspectiveCamera();
      camera.position.set(16, mode === 'command' ? 16 : 1.5, 30);
      camera.lookAt(16, 0, 16);
      camera.updateMatrixWorld();
      const units = new Units({ terrain, modules: {}, state: { players: [] }, env: { daylight: 1 }, quality: 'low', camera, veils: [] } as unknown as ModuleContext);
      const list = SHIPS.map((typeId, i) => {
        const [x, y] = [(16 + (i % 2) * 0.95) * S, (16 + (i >> 1) * 0.95) * S];
        return { id: i + 1, kind: 'unit', typeId, ownerId: 'a', layer: 'ground', x, y, prevX: x, prevY: y, hp: 100, maxHp: 100, heading: HEADINGS[i], facing: 0, drive: null, transportId: null, naval: true, lastFireTick: -1, lastFireTargetId: null, targetId: null, order: 'idle', cargo: 0, cargoCapacity: 0 } as unknown as Entity;
      });
      const frame = {
        dt: DT, alpha: 0, nowMs: 0, drive: null, reducedMotion: false, state: { tick: 0, width: 32, height: 32, tiles: new Uint8Array(1024), structureGrid: new Int32Array(1024) }, units: list, structures: [], viewH: 900, dpr: 1, camera, view: { mode, followId: null, focusX: 16, focusZ: 16 },
        fx: { shots: [], deaths: [] }, sees: () => true, relationOf: () => (foe ? 'enemy' : 'self'), colorOf: () => '#ffffff',
        sim: { getEntity: () => undefined, findPlayer: () => undefined, isHostile: () => false, getUnitDef: () => undefined },
      };
      const pose = (): UnitPose => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 });
      const poses = list.map(pose);
      for (let t = 0; t < SETTLED_S; t += DT) {
        frame.nowMs += DT * 1000;
        frame.state.tick++;
        units.update(frame as unknown as Frame);
      }
      poses.forEach((p, i) => assert.ok(units.pose(i + 1, p)));
      let deepest = -Infinity;
      for (let a = 1; a < poses.length; a++) for (let b = 0; b < a; b++) deepest = Math.max(deepest, depth(poses[a], units.bodyOf(SHIPS[a]), poses[b], units.bodyOf(SHIPS[b])));
      said.push(`${foe ? 'enemy' : 'own'} ${mode} ${deepest.toFixed(2)}`);
      if (mode === 'command') assert.ok(deepest < BRUSH, `${foe ? 'enemy' : 'own'} ships lie ${deepest.toFixed(2)} tiles inside each other: see fleetRoom in room.ts`);
      else if (foe)
        for (const e of list) {
          const off = Math.hypot(units.rig(e.id)!.asideX, units.rig(e.id)!.asideZ);
          assert.ok(off < (AIM_BODY_RADIUS + AIM_ASSIST) / S, `an enemy ship is drawn ${off.toFixed(2)} tiles from where a shot meets it`);
        }
      units.dispose();
    }
  console.log(`fleet: deepest two hulls in each other, in tiles: ${said.join(', ')}`);
}

/** How deep two hulls lie in each other the shortest way out, in tiles, as large as they are drawn. */
function depth(a: UnitPose, bodyA: { long: number; wide: number; ahead: number }, b: UnitPose, bodyB: { long: number; wide: number; ahead: number }): number {
  const [ka, kb] = [a.scale ?? 1, b.scale ?? 1];
  const [ac, as, bc, bs] = [Math.cos(a.yaw), Math.sin(a.yaw), Math.cos(b.yaw), Math.sin(b.yaw)];
  const dx = b.x + bc * bodyB.ahead * kb - a.x - ac * bodyA.ahead * ka;
  const dz = b.z + bs * bodyB.ahead * kb - a.z - as * bodyA.ahead * ka;
  let least = Infinity;
  for (const [x, z] of [[ac, as], [-as, ac], [bc, bs], [-bs, bc]]) {
    const half = (o: { long: number; wide: number }, k: number, c: number, s: number) => k * (o.long * Math.abs(c * x + s * z) + o.wide * Math.abs(c * z - s * x));
    least = Math.min(least, half(bodyA, ka, ac, as) + half(bodyB, kb, bc, bs) - Math.abs(dx * x + dz * z));
  }
  return least;
}
