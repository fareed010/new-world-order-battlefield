/**
 * Aircraft held in one spot by the simulation, watched frame by frame through the real module: they fly instead of
 * hanging still, never through each other, shoot nose on, and stay where a click or a driver's gun finds them.
 */

import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import { commandPitch, type Camera } from '../../../game/iso';
import { unitOnScreen } from '../../../game/renderer';
import type { Frame, ModuleContext, UnitPose } from '../../contract';
import { Units } from '../index';

const DT = 1 / 60;
const S = SUBTILES_PER_TILE;
/** pilot.ts: share of a unit's radius within which a driver's look meets it, and the height it looks for aircraft at. */
const MET = 0.75;
const AIR_UP = 1.6;

const terrain = { heightAt: () => 0, normalAt: (_x: number, _z: number, out: Vector3) => out.set(0, 1, 0), waterLevel: 0 };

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

export function watch(typeId: string, count: number, fights: boolean, foe: boolean): Seen {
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
    dt: DT, alpha: 0, nowMs: 0, drive: null, reducedMotion: false, state: { tick: 0 }, units: list, viewH: 900, dpr: 1, camera, view: { mode: 'command', followId: null },
    fx: { shots: [], deaths: [] }, sees: () => true, relationOf: () => (foe ? 'enemy' : 'self'), colorOf: () => '#ffffff', sim: { getEntity: () => target, findPlayer: () => undefined },
  };
  const [px, zoom] = [60, 1];
  const pitch = commandPitch(zoom);
  const toScreen = (x: number, y: number, up = 0) => ({ x: x * px, y: (y * Math.sin(pitch) - up * Math.cos(pitch)) * px });
  const cam = { x: 0, y: 0, zoom, viewW: 1600, viewH: 900, projection: { toScreen, pxPerTile: () => px, unitSize: (t: string) => units.sizeOf(t) ?? null } } as unknown as Camera;
  const poses = list.map((): UnitPose => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 }));
  const { radius } = units.sizeOf(typeId)!;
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
    const { box } = unitOnScreen(cam, list[0], 10, 10);
    const own = hull(1)!.model.radius * hull(1)!.model.scale;
    poses.forEach((p, k) => {
      n++;
      const at = toScreen(p.x, p.z, p.y + 0.15);
      if (at.x >= box.x && at.x <= box.x + box.w && at.y >= box.y && at.y <= box.y + box.h) out.clicked++;
      if (Math.hypot(p.x - 10, p.y + 0.15 - AIR_UP, p.z - 10) <= radius * MET) out.met++;
      out.pace += Math.hypot(p.x - was[k][0], p.z - was[k][1]) / DT;
      out.far = Math.max(out.far, Math.hypot(p.x - 10, p.z - 10));
      for (let j = 0; j < k; j++) if (Math.hypot(p.x - poses[j].x, p.z - poses[j].z) < own * 1.6) out.apart = Math.min(out.apart, Math.abs(p.y - poses[j].y));
    });
  }
  units.dispose();
  return { ...out, clicked: out.clicked / n, met: out.met / n, pace: out.pace / n };
}

export function checkFlight(): void {
  for (const type of ['attack_helicopter', 'talon_vtol'])
    for (const [count, fights] of [[1, false], [1, true], [4, false], [4, true]] as const)
      for (const foe of [false, true]) {
        const s = watch(type, count, fights, foe);
        const name = `${count} ${foe ? 'enemy' : 'own'} ${type} ${fights ? 'fighting' : 'waiting'}`;
        if (process.env.VERBOSE) console.log(name.padEnd(44), Object.entries(s).map(([k, v]) => `${k} ${v.toFixed(2)}`).join('  '));
        assert.ok(s.clicked > 0.97, `${name}: a click on the drawn body misses it in ${((1 - s.clicked) * 100).toFixed(0)}% of frames: see REACH in flight.ts and sizeOf in index.ts`);
        assert.ok(s.met > 0.97, `${name}: a driver's gun on the drawn body misses it in ${((1 - s.met) * 100).toFixed(0)}% of frames`);
        assert.ok(s.apart > 0.15, `${name}: two fly through each other (${s.apart.toFixed(2)} tiles apart in height): see LAYERS in flight.ts`);
        assert.ok(s.pace > (type === 'talon_vtol' ? 0.6 : 0.03), `${name}: hangs still (${s.pace.toFixed(2)} tiles a second)`);
        assert.ok(s.off < 45, `${name}: fires ${s.off.toFixed(0)} degrees off its nose`);
      }
}
