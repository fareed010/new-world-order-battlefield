/**
 * Warships that the simulation lets lie in one heap, with their bows every way, watched through the real module from above: they come to
 * lie clear of each other, the enemy's as well as one's own, and whoever rides finds an enemy where a shot meets him. The ships of
 * every army, each as large as it is.
 */

import assert from 'node:assert/strict';
import { PerspectiveCamera, type Vector3 } from 'three';
import { SUBTILES_PER_TILE as S, type Entity } from '@/engine';
import { AIM_ASSIST, AIM_BODY_RADIUS } from '@/engine/constants';
import type { Frame, ModuleContext, UnitPose } from '../../contract';
import { ARMIES, type Army } from '../armies';
import { buildModel } from '../batch';
import { FINISH } from '../kit';
import { modelFor } from '../models';
import { Units } from '../index';

const DT = 1 / 30;
const SETTLED_S = 14;
/** Two hulls that share less than this, in tiles, only brush. */
const BRUSH = 0.08;
/** The same for whoever rides: an enemy is moved only as far as a shot still meets him. */
const CROWDED = 0.15;
const SHIPS = ['destroyer', 'destroyer', 'missile_boat', 'destroyer'] as const;
/** The same heap with an army's own boat in it. */
const OWN_SHIPS = ['destroyer', 'gunboat', 'destroyer', 'gunboat'] as const;
const HEADINGS = [10, 75, 200, 130] as const;

export function checkFleet(): void {
  (globalThis as { Worker?: unknown }).Worker ??= class { postMessage(): void {} terminate(): void {} };
  const said: string[] = [];
  for (const [army, ships] of [['usa', SHIPS], ...ARMIES.map((a) => [a, OWN_SHIPS] as const)] as const)
    for (const [foe, mode] of [[false, 'command'], [false, 'third'], [true, 'command'], [true, 'third']] as const) {
      const terrain = { heightAt: () => -2, normalAt: (_x: number, _z: number, out: Vector3) => out.set(0, 1, 0), waterLevel: 0 };
      const camera = new PerspectiveCamera();
      camera.position.set(16, mode === 'command' ? 16 : 1.5, 30);
      camera.lookAt(16, 0, 16);
      camera.updateMatrixWorld();
      const units = new Units({ terrain, modules: {}, state: { players: [] }, env: { daylight: 1 }, quality: 'low', camera, veils: [] } as unknown as ModuleContext);
      const list = ships.map((typeId, i) => {
        const [x, y] = [(16 + (i % 2) * 0.95) * S, (16 + (i >> 1) * 0.95) * S];
        return { id: i + 1, kind: 'unit', typeId, ownerId: 'a', layer: 'ground', x, y, prevX: x, prevY: y, hp: 100, maxHp: 100, heading: HEADINGS[i], facing: 0, drive: null, transportId: null, naval: true, lastFireTick: -1, lastFireTargetId: null, targetId: null, order: 'idle', cargo: 0, cargoCapacity: 0 } as unknown as Entity;
      });
      const frame = {
        dt: DT, alpha: 0, nowMs: 0, drive: null, reducedMotion: false, state: { tick: 0, width: 32, height: 32, tiles: new Uint8Array(1024), structureGrid: new Int32Array(1024) }, units: list, structures: [], viewH: 900, dpr: 1, camera, view: { mode, followId: null, focusX: 16, focusZ: 16 },
        fx: { shots: [], deaths: [] }, sees: () => true, relationOf: () => (foe ? 'enemy' : 'self'), colorOf: () => '#ffffff',
        sim: { getEntity: () => undefined, findPlayer: () => ({ countryId: army }), isHostile: () => false, getUnitDef: () => undefined },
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
      for (let a = 1; a < poses.length; a++) for (let b = 0; b < a; b++) deepest = Math.max(deepest, depth(poses[a], units.bodyOf(list[a]), poses[b], units.bodyOf(list[b])));
      said.push(`${army} ${foe ? 'enemy' : 'own'} ${mode} ${deepest.toFixed(2)}`);
      if (mode === 'command') assert.ok(deepest < BRUSH, `${foe ? 'enemy' : 'own'} ships of ${army} lie ${deepest.toFixed(2)} tiles inside each other: see fleetRoom in room.ts`);
      else assert.ok(deepest < CROWDED, `${foe ? 'enemy' : 'own'} ships of ${army} lie ${deepest.toFixed(2)} tiles inside each other for whoever rides: they are too large to be moved apart`);
      if (mode === 'third' && foe)
        for (const e of list) {
          const off = Math.hypot(units.rig(e.id)!.asideX, units.rig(e.id)!.asideZ);
          assert.ok(off < (AIM_BODY_RADIUS + AIM_ASSIST) / S, `an enemy ship of ${army} is drawn ${off.toFixed(2)} tiles from where a shot meets it`);
        }
      units.dispose();
    }
  checkQuay();
  for (const army of ARMIES) for (const typeId of ['destroyer', 'gunboat']) checkSternAndGun(typeId, army);
  console.log(`fleet: deepest two hulls in each other, in tiles: ${said.join(', ')}`);
}

/**
 * Foam starts where the ship ends, so nothing may hang over her stern, not even a flag; and a large ship fires one shell, not the salvo
 * that several muzzles would be drawn as (`lookOf` in fx).
 */
function checkSternAndGun(typeId: string, army: Army): void {
  const m = modelFor(typeId, army)!;
  const name = `${typeId}@${army}`;
  assert.ok(m.hull, `${name}: state its \`hull\`: measured from all its parts it would take in the flag and the aerials`);
  for (const lod of [0, 1, 2] as const) {
    const g = buildModel(m, lod);
    const { position, aInfo } = g.attributes;
    let stern = Infinity;
    for (let i = 0; i < position.count; i++) if (aInfo.getY(i) !== FINISH.blur) stern = Math.min(stern, position.getX(i));
    g.dispose();
    assert.ok(Math.abs(stern - m.hull[0]) * m.scale < 0.02, `${name} LOD${lod}: her last part is at ${stern.toFixed(2)}, her hull and the foam end at ${m.hull[0]}`);
  }
  const [bow, wash] = [m.wake![0][0], m.wake![1][0]];
  assert.ok(Math.abs(bow - m.hull[1]) * m.scale < 0.05 && Math.abs(wash - m.hull[0]) * m.scale < 0.05, `${name}: \`wake\` is not at her bow and stern`);
  if (typeId === 'destroyer') assert.equal(m.muzzles.length, 1, `${name}: more than one muzzle on a gun that fires shells is drawn as a salvo of three`);
}

/** A hovercraft and a destroyer that stop on the water right before a yard, bows to its wall, lie outside it, and go back to their places once they sail away. */
function checkQuay(): void {
  const terrain = { heightAt: () => -2, normalAt: (_x: number, _z: number, out: Vector3) => out.set(0, 1, 0), waterLevel: 0 };
  const yard = { id: 90, kind: 'structure', typeId: 'naval_yard', ownerId: 'a', layer: 'ground', x: 17 * S, y: 15 * S, tileW: 3, tileH: 3 } as unknown as Entity;
  const berths = [['hover_transport', 'usa'], ['missile_boat', 'usa'], ...ARMIES.flatMap((a) => [['destroyer', a], ['gunboat', a]] as const)] as const;
  for (const [typeId, army] of berths)
    for (const heading of [0, 32, 64, 128]) {
      const camera = new PerspectiveCamera();
      camera.position.set(16, 16, 30);
      camera.lookAt(16, 0, 16);
      camera.updateMatrixWorld();
      const units = new Units({ terrain, modules: {}, state: { players: [] }, env: { daylight: 1 }, quality: 'low', camera, veils: [] } as unknown as ModuleContext);
      const ship = { id: 1, kind: 'unit', typeId, ownerId: 'a', layer: 'ground', x: 16.5 * S, y: 16.5 * S, prevX: 16.5 * S, prevY: 16.5 * S, hp: 100, maxHp: 100, heading, facing: 0, drive: null, transportId: null, naval: true, lastFireTick: -1, lastFireTargetId: null, targetId: null, order: 'idle', cargo: 0, cargoCapacity: 0 } as unknown as Entity;
      const frame = {
        dt: DT, alpha: 0, nowMs: 0, drive: null, reducedMotion: false, state: { tick: 0, width: 32, height: 32, tiles: new Uint8Array(1024), structureGrid: new Int32Array(1024) }, units: [ship], structures: [yard], viewH: 900, dpr: 1, camera, view: { mode: 'command', followId: null, focusX: 16, focusZ: 16 },
        fx: { shots: [], deaths: [] }, sees: () => true, relationOf: () => 'self', colorOf: () => '#ffffff',
        sim: { getEntity: () => undefined, findPlayer: () => ({ countryId: army }), isHostile: () => false, getUnitDef: () => undefined },
      };
      const at: UnitPose = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0 };
      const run = (seconds: number, each: () => void) => {
        for (let t = 0; t < seconds; t += DT) {
          frame.nowMs += DT * 1000;
          frame.state.tick++;
          each();
          units.update(frame as unknown as Frame);
        }
        assert.ok(units.pose(1, at));
      };
      run(SETTLED_S, () => {});
      const wall: UnitPose = { ...at, x: 18.5, z: 16.5, yaw: 0, scale: 1 };
      const deep = depth(at, units.bodyOf(ship), wall, { long: 1.5, wide: 1.5, ahead: 0 });
      assert.ok(deep < BRUSH, `a ${typeId}@${army} with heading ${heading} lies ${deep.toFixed(2)} tiles inside the yard it stopped at`);
      assert.ok(Math.abs(at.z - 16.5) < 0.05, `a ${typeId}@${army} is pushed along the wall, by ${(at.z - 16.5).toFixed(2)}`);
      // Away from the yard, at a tile a second.
      const e = ship as unknown as { x: number; prevX: number };
      run(7, () => {
        e.prevX = e.x;
        e.x -= S * DT;
      });
      const off = Math.hypot(units.rig(1)!.asideX, units.rig(1)!.asideZ);
      assert.ok(off < 0.1, `a ${typeId}@${army} that has sailed away is still drawn ${off.toFixed(2)} tiles from its place`);
      units.dispose();
    }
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
