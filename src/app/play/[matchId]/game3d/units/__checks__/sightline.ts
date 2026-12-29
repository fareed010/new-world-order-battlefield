/**
 * Every unit with a hatch in its turret looked out of through the real units and camera modules: all round, level and a little down, on
 * flat ground and on a slope, driven and driving itself with an enemy before, beside and behind the look. Nothing of the
 * machine itself may lie under the crosshair.
 */

import assert from 'node:assert/strict';
import { PerspectiveCamera, Quaternion, Ray, Sphere, Vector3 } from 'three';
import { SUBTILES_PER_TILE as S, type Entity } from '@/engine';
import { create } from '../../camera';
import type { Frame, ModuleContext } from '../../contract';
import { pointOnUnit } from '../../unitPoint';
import { Units } from '../index';
import { buildModel } from '../batch';
import { PART } from '../kit';
import { MODELS, modelOf } from '../models';
import { kindsOf } from './kinds';

const DT = 1 / 20;
/** Whatever lies farther off than this is the end of a barrel or a bow, not something before the eye. In tiles. */
const NEAR = 0.16;
/** Steepness of the slope, as height over length: about 17 degrees. */
const SLOPE = 0.3;
const LOOKS = 12;
/** Where the enemy stands off the look, in radians; null: there is none. `driven`: the player's own hands. */
const CASES = [
  { name: 'driving itself', foe: null, driven: false },
  { name: 'driving itself, enemy beside', foe: Math.PI / 2, driven: false },
  { name: 'driving itself, enemy behind', foe: Math.PI, driven: false },
  { name: 'driven', foe: null, driven: true },
] as const;
const AT = 16;

export function checkSightline(): void {
  (globalThis as { Worker?: unknown }).Worker ??= class { postMessage(): void {} terminate(): void {} };
  const found: string[] = [];
  let looks = 0;
  for (const typeId of Object.keys(MODELS)) for (const alike of kindsOf(typeId)) {
    const model = modelOf(alike[0]);
    if (!model.turret || model.eyeOn) continue;
    const eye = new Vector3(...model.eye);
    const pivot = new Vector3(...model.turret);
    // The eye may go round the turret, so every face near its circle counts.
    const [ring, height] = [Math.hypot(eye.x - pivot.x, eye.z - pivot.z), eye.y];
    const reach = (NEAR + 0.1) / model.scale;
    /** What is near the eye in each of the shapes. They all move alike, so one look tries every one. */
    const shapes = alike.map((shape) => {
      const faces: { turns: boolean; corners: [Vector3, Vector3, Vector3]; ball: Sphere }[] = [];
      const own = buildModel(modelOf(shape), 0, true);
      const [pos, info, index] = [own.getAttribute('position'), own.getAttribute('aInfo'), own.getIndex()!];
      for (let i = 0; i < index.count; i += 3) {
        const part = info.getX(index.getX(i));
        if (part === PART.rotorMain) continue;
        const turns = part === PART.turret || part === PART.mount || part === PART.barrel;
        const corners = [0, 1, 2].map((k) => new Vector3().fromBufferAttribute(pos, index.getX(i + k))) as [Vector3, Vector3, Vector3];
        const near = corners.some((c) => Math.abs(c.y - height) < reach && Math.min(c.distanceTo(eye), Math.abs(Math.hypot(c.x - pivot.x, c.z - pivot.z) - ring)) < reach);
        if (near) faces.push({ turns, corners, ball: new Sphere().setFromPoints(corners) });
      }
      own.dispose();
      return { shape, faces };
    });
    const air = model.motion === 'helicopter';
    const afloat = model.motion === 'ship';
    for (const slope of air || afloat ? [0] : [0, SLOPE]) {
      const terrain = { heightAt: (x: number) => (x - AT) * slope, normalAt: (_x: number, _z: number, out: Vector3) => out.set(-slope, 1, 0).normalize(), waterLevel: afloat ? 0 : -50 };
      const camera = new PerspectiveCamera();
      const ctx = { terrain, modules: {} as Record<string, unknown>, state: { players: [] }, env: { daylight: 1 }, quality: 'low', camera, veils: [] };
      const units = new Units(ctx as unknown as ModuleContext);
      ctx.modules.units = units;
      const rig = create(ctx as unknown as ModuleContext);
      const unit = (id: number, ownerId: string) =>
        ({ id, kind: 'unit', typeId, ownerId, layer: air ? 'air' : 'ground', x: AT * S, y: AT * S, prevX: AT * S, prevY: AT * S, hp: 100, maxHp: 100, heading: 0, facing: 0, drive: null, transportId: null, naval: afloat, lastFireTick: -1, lastFireTargetId: null, targetId: null, order: 'idle', cargo: 0, cargoCapacity: 0 }) as unknown as Entity;
      const [me, foe] = [unit(1, 'a'), unit(2, 'b')];
      const view = { mode: 'first', followId: 1, lookYaw: 0, lookPitch: 0, sight: 0, focusX: 0, focusZ: 0, altitude: 0, globeBlend: 0 };
      const frame = {
        dt: DT, alpha: 0, nowMs: 0, drive: null as unknown, reducedMotion: true, state: { tick: 0, width: 32, height: 32, tiles: new Uint8Array(1024), structureGrid: new Int32Array(1024) }, units: [me], structures: [], remembered: [], viewH: 900, dpr: 1, camera, view, cam: { x: 0, y: 0, zoom: 1, viewW: 1600, viewH: 900 },
        fx: { shots: [], deaths: [], strikes: [], hits: new Map() }, sees: () => true, relationOf: (o: string) => (o === 'a' ? 'self' : 'enemy'), colorOf: () => '#ffffff', selection: new Set(),
        sim: { getEntity: (id: number) => (id === 1 ? me : foe), findPlayer: (id: string) => (id === 'a' ? { countryId: alike[0].split('@')[1] } : undefined), isHostile: (a: string, b: string) => a !== b, getUnitDef: () => undefined },
      };
      const [ray, hit, inv] = [new Ray(), new Vector3(), new Quaternion()];
      const [o, ex, ey, ez, q] = [new Vector3(), new Vector3(), new Vector3(), new Vector3(), new Vector3()];
      for (const c of CASES) for (let i = 0; i < LOOKS; i++) for (const pitch of [0, -0.12]) {
        const yaw = (i / LOOKS) * Math.PI * 2;
        [view.lookYaw, view.lookPitch] = [yaw, pitch];
        Object.assign(me, c.foe === null ? { order: 'idle', targetId: null } : { order: 'attack', targetId: 2 });
        if (c.foe !== null) {
          foe.x = foe.prevX = Math.round((AT + Math.cos(yaw + c.foe) * 5) * S);
          foe.y = foe.prevY = Math.round((AT + Math.sin(yaw + c.foe) * 5) * S);
        }
        frame.drive = c.driven ? { unitId: 1, x: AT, z: AT, yaw: 0, aim: new Vector3(AT + Math.cos(yaw) * 5, terrain.heightAt(AT + Math.cos(yaw) * 5), AT + Math.sin(yaw) * 5) } : null;
        frame.units = c.foe === null ? [me] : [me, foe];
        for (let n = 0; n < 24; n++) {
          frame.nowMs += DT * 1000;
          units.update(frame as unknown as Frame);
          rig.update(frame as unknown as Frame);
        }
        looks += shapes.length;
        const drawn = units.rig(1)!.pose;
        const zero = new Vector3();
        pointOnUnit(zero, null, 0, 0, drawn, o);
        const axis = (x: number, y: number, z: number, out: Vector3) => pointOnUnit(q.set(x, y, z), null, 0, 0, drawn, out).sub(o);
        axis(1, 0, 0, ex);
        axis(0, 1, 0, ey);
        axis(0, 0, 1, ez);
        const intoHull = (v: Vector3, out: Vector3) => out.set(v.dot(ex), v.dot(ey), v.dot(ez));
        const from = intoHull(camera.position.clone().sub(o), new Vector3()).divideScalar(model.scale);
        const back = inv.setFromAxisAngle(new Vector3(0, 1, 0), drawn.turretYaw);
        const about = (v: Vector3) => v.sub(pivot).applyQuaternion(back).add(pivot);
        const fromTurret = about(from.clone());
        const middle = intoHull(camera.getWorldDirection(new Vector3()), new Vector3());
        const middleTurret = middle.clone().applyQuaternion(back);
        for (const { shape, faces } of shapes) {
          // Only what is within reach and touches the narrow cone round the middle of the picture.
          const ahead = faces.filter(({ turns, ball: { center, radius } }) => {
            const [at, along] = turns ? [fromTurret, middleTurret] : [from, middle];
            q.copy(center).sub(at);
            const [far, forth] = [q.length(), q.dot(along)];
            return (far - radius) * model.scale < NEAR && Math.sqrt(Math.max(0, far * far - forth * forth)) < radius + Math.max(0, forth + radius) * 0.09;
          });
          if (ahead.length === 0) continue;
          let blocked: string | null = null;
          for (const side of [-0.05, 0, 0.05]) for (const up of [-0.05, 0, 0.05]) {
            const to = intoHull(new Vector3(side, up, -1).normalize().applyQuaternion(camera.quaternion), new Vector3());
            const toTurret = to.clone().applyQuaternion(back);
            for (const f of ahead) {
              ray.set(f.turns ? fromTurret : from, f.turns ? toTurret : to);
              if (blocked || !ray.intersectTriangle(...f.corners, true, hit) || hit.distanceTo(ray.origin) * model.scale > NEAR) continue;
              blocked = `${f.turns ? 'turret' : 'hull'} at ${hit.toArray().map((v) => v.toFixed(2)).join(', ')}`;
            }
          }
          if (blocked) found.push(`${shape}, ${c.name}, slope ${slope}, looking ${Math.round((yaw * 180) / Math.PI)} degrees round and ${pitch}: ${blocked}`);
        }
      }
      units.dispose();
    }
  }
  if (process.env.VERBOSE) for (const f of found) console.log(f);
  assert.deepEqual(found.slice(0, 6), [], `the machine itself lies under the crosshair in ${found.length} of ${looks} looks: see turnGun in rig.ts and lookTurn in unitPoint.ts`);
  console.log(`units: ${looks} looks out of turret hatches, the crosshair clear in all`);
}
