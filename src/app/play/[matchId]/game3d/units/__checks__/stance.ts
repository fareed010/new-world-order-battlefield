/** Soldiers kneel under fire, lie down to hold their ground and get up to move or to be steered; whatever they do, the lowest part of a boot is on the ground. */

import assert from 'node:assert/strict';
import type { Entity } from '@/engine';
import type { Frame, ModuleContext } from '../../contract';
import { Kit, PART } from '../kit';
import type { Clip, UnitModel } from '../models/model';
import { UnitRig } from '../rig';

const DT = 1 / 60;
/** Metres the lowest point of a soldier may hang above the ground or reach into it. */
const FLOATS = 0.05;
const SINKS = 0.13;

/** Height of the lowest vertex in one frame of a clip. */
function lowest(model: UnitModel, clip: Clip, frame: number): number {
  const kit = new Kit(1);
  model.build(kit);
  const g = kit.build();
  const { position, aInfo, aRig } = g.attributes;
  const { data, width } = model.skeleton!.bones.image as unknown as { data: Float32Array; width: number };
  const height = (bone: number, v: number) => {
    const o = ((clip.row + frame) * width + bone * 3 + 1) * 4;
    return data[o] * position.getX(v) + data[o + 1] * position.getY(v) + data[o + 2] * position.getZ(v) + data[o + 3];
  };
  let least = Infinity;
  for (let v = 0; v < position.count; v++) {
    if (aInfo.getX(v) !== PART.bone) continue;
    const w = aRig.getZ(v);
    least = Math.min(least, height(aRig.getX(v), v) * (1 - w) + (w > 0 ? height(aRig.getY(v), v) * w : 0));
  }
  g.dispose();
  return least;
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
