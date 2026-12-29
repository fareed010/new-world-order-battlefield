/** Soldiers kneel under fire, lie down to hold their ground and get up to move or to be steered; whatever they do, the lowest part of a boot is on the ground. */

import assert from 'node:assert/strict';
import { MathUtils } from 'three';
import type { Entity } from '@/engine';
import type { Frame, ModuleContext } from '../../contract';
import { Kit, PART } from '../kit';
import type { Clip, UnitModel } from '../models/model';
import { BONE } from '../models/skeleton';
import { UnitRig } from '../rig';

const DT = 1 / 60;
/** Metres the lowest point of a soldier may hang above the ground or reach into it. */
const FLOATS = 0.05;
const SINKS = 0.13;

/** Every vertex that hangs on bones, where it is in one frame of a clip. */
function posed(model: UnitModel, clip: Clip, frame: number, visit: (x: number, y: number, z: number, bone: number) => void): void {
  const kit = new Kit(1);
  model.build(kit);
  const g = kit.build();
  const { position, aInfo, aRig } = g.attributes;
  const { data, width } = model.skeleton!.bones.image as unknown as { data: Float32Array; width: number };
  const along = (row: number, bone: number, v: number) => {
    const o = ((clip.row + frame) * width + bone * 3 + row) * 4;
    return data[o] * position.getX(v) + data[o + 1] * position.getY(v) + data[o + 2] * position.getZ(v) + data[o + 3];
  };
  for (let v = 0; v < position.count; v++) {
    if (aInfo.getX(v) !== PART.bone) continue;
    const w = aRig.getZ(v);
    const at = (row: number) => along(row, aRig.getX(v), v) * (1 - w) + (w > 0 ? along(row, aRig.getY(v), v) * w : 0);
    visit(at(0), at(1), at(2), aRig.getX(v));
  }
  g.dispose();
}

/** Height of the lowest vertex over ground that rises by `ahead` and `right`, metres a metre; legs are fitted to it as by onSlope() in shader.ts. */
function lowest(model: UnitModel, clip: Clip, frame: number, ahead = 0, right = 0): number {
  let least = Infinity;
  posed(model, clip, frame, (x, y, z) => (least = Math.min(least, y - (ahead * x + right * z) * MathUtils.smoothstep(y, 0.45, 1))));
  return least;
}

/** Half the height of what is seen from the eye, a metre ahead: a lens of 58 degrees (camera/index.ts). */
const HALF_VIEW = Math.tan((29 * Math.PI) / 180);
/** Share of the left hand that its owner has in view while he holds his weapon. */
function handInView(model: UnitModel, clip: Clip): number {
  const [ex, ey] = model.eye;
  let [all, seen] = [0, 0];
  posed(model, clip, 0, (x, y, _z, bone) => {
    if (bone !== BONE.handL) return;
    all++;
    if (x - ex > 0.1 && Math.abs(y - ey) < (x - ex) * HALF_VIEW) seen++;
  });
  return seen / Math.max(1, all);
}

export function checkStance(id: string, model: UnitModel): void {
  const s = model.skeleton;
  if (model.motion !== 'foot' || !s) return;
  for (const name of ['idle', 'walk', 'aim', 'kneel', 'prone', 'down'] as const) {
    const clip = s[name];
    if (!clip) continue;
    for (const at of [0, 0.5, 0.99]) {
      const y = lowest(model, clip, Math.floor(at * clip.frames));
      assert.ok(y < FLOATS && y > -SINKS, `${id}: its lowest point is ${y.toFixed(3)} m from the ground ${Math.round(at * 100)}% through "${name}": see models/infantry.ts`);
    }
  }

  if (s.hold) {
    const share = handInView(model, s.hold);
    assert.ok(share > 0.6, `${id}: looking out of him the player sees ${Math.round(share * 100)}% of the hand that holds the weapon: give his drill a viewL in models/infantry.ts`);
  }

  const e = { id: 1, x: 0, y: 0, prevX: 0, prevY: 0, hp: 100, heading: 0, facing: 0, lastFireTick: -1, lastFireTargetId: null, targetId: null, order: 'idle', holdPosition: false, drive: null, naval: false, layer: 'ground', kind: 'unit' } as unknown as Entity;
  const view = { mode: 'command', followId: null as number | null };
  const frame = { dt: DT, alpha: 0, nowMs: 0, drive: null, reducedMotion: false, state: { tick: 0 }, view, sim: {}, sees: () => true };
  const ctx = { terrain: { heightAt: () => 0, normalAt: () => undefined, waterLevel: -9 }, modules: {} } as unknown as ModuleContext;
  const rig = new UnitRig(model, 1);
  const run = (seconds: number, speed = 0) => {
    for (let i = 0; i < seconds * 60; i++) {
      if (i % 3 === 0) {
        frame.state.tick++;
        e.prevX = e.x;
        e.x += speed;
      }
      frame.nowMs += DT * 1000;
      rig.update(e, frame as unknown as Frame, ctx);
    }
  };
  const lying = s.prone ? 2 : 1;
  run(0.5);
  // On a hillside, whichever way he faces: his place is on the ground, his legs know how it rises, and his lower boot is down.
  const rises = [0.4, -0.25] as const;
  const hill = (x: number, z: number) => 3 + x * rises[0] + z * rises[1];
  const there = { ...ctx, terrain: { ...ctx.terrain, heightAt: hill } } as unknown as ModuleContext;
  for (const heading of [0, 64, 160]) {
    const climber = new UnitRig(model, 1);
    climber.update({ ...e, heading, facing: heading / 32 } as Entity, frame as unknown as Frame, there);
    const { x, y, z, yaw } = climber.pose;
    const [c, k] = [Math.cos(yaw), Math.sin(yaw)];
    const [ahead, right] = [rises[0] * c + rises[1] * k, rises[1] * c - rises[0] * k];
    const off = Math.max(Math.abs(climber.risesAhead - ahead), Math.abs(climber.risesRight - right));
    assert.ok(Math.abs(y - hill(x, z)) < 1e-6 && off < 1e-6, `${id} does not stand on the slope under him: see stand() in rig.ts`);
    const gap = lowest(model, s.idle, 0, climber.risesAhead, climber.risesRight);
    assert.ok(gap < FLOATS && gap > -SINKS, `${id}: at ease on a slope his lowest point is ${gap.toFixed(3)} m from the ground`);
  }
  assert.equal(rig.low, 0, `${id} does not stand at ease`);
  e.hp = 90;
  run(1.5);
  assert.equal(rig.low, 1, `${id} does not kneel under fire: see duck() in rig.ts`);
  run(8);
  assert.equal(rig.low, 0, `${id} stays down long after the last hit`);
  e.holdPosition = true;
  run(3.5);
  assert.equal(rig.low, lying, `${id} does not get down to hold its ground`);
  assert.ok(rig.sunk >= 0 && rig.sunk < 1.3, `${id}: lying lowers the muzzle by ${rig.sunk.toFixed(2)} m`);
  if (s.prone) assert.ok(rig.sunk > 0.4, `${id}: lying lowers the muzzle by only ${rig.sunk.toFixed(2)} m`);
  view.mode = 'first';
  view.followId = 1;
  run(1);
  assert.equal(rig.low, 0, `${id} stays down while the player looks out of it`);
  view.mode = 'command';
  run(3.5);
  e.holdPosition = false;
  run(1, 12);
  assert.equal(rig.low, 0, `${id} runs lying down`);
}
