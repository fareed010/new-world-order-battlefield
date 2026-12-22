/**
 * Every unit type driven over a course at its real speed, frame by frame: hulls go where they point, running gear keeps
 * up with the ground without appearing to run backwards, and the drawn unit stays with the simulated one.
 */

import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { SUBTILES_PER_TILE, type Entity } from '@/engine';
import { headingOf } from '@/engine/drive';
import type { UnitDefinition } from '@/config/units';
import type { Frame, ModuleContext } from '../../contract';
import { pointOnUnit } from '../../unitPoint';
import type { UnitModel } from '../models/model';
import { MAX_ROLL, UnitRig } from '../rig';

/** East, south-east, south, back north, west: a bend, a corner, a turn about. In tiles. */
const COURSE = [[4, 0], [7, 3], [7, 7], [7, 3], [3, 3]] as const;
const DT = 1 / 60;
/** Share of the way a unit may slide sideways. Hulls drift on water, aircraft in the air. */
const MAX_SLIDE: Readonly<Record<UnitDefinition['category'], number>> = { infantry: 0.07, vehicle: 0.075, naval: 0.13, aircraft: 0.18 };

/** Rolling ground, up to about 25 degrees steep. */
const hills = { ...{ normalAt: () => undefined, waterLevel: -9 }, heightAt: (x: number, z: number) => 0.21 * Math.sin(x * 1.5) * Math.cos(z * 1.3) + 0.06 * Math.sin(z * 2.9 + x) };
/** Farthest a wheel or the end of a track may hang above the ground, in tiles. */
const MAX_GAP = 0.03;

const flat = { heightAt: () => 0, normalAt: () => undefined, waterLevel: 0 };

/** On a slope every corner of the running gear stays on the ground, standing and at full speed. */
export function checkFooting(id: string, def: UnitDefinition, model: UnitModel): void {
  if (model.motion !== 'wheeled' && model.motion !== 'tracked') return;
  const rig = new UnitRig(model, 1);
  const e = { id: 1, x: 0, y: 0, prevX: 0, prevY: 0, heading: 0, facing: 0, lastFireTick: -1, lastFireTargetId: null, targetId: null, order: 'move', drive: null, naval: false, layer: 'ground', kind: 'unit' } as unknown as Entity;
  const frame = { dt: DT, alpha: 0, nowMs: 0, drive: null, reducedMotion: true, state: { tick: 0 }, view: { mode: 'command', followId: null }, sim: {}, sees: () => true };
  const ctx = { terrain: hills, modules: {} } as unknown as ModuleContext;
  const [l, w] = [model.stance[0] * model.scale, model.stance[1] * model.scale];
  const [at, out] = [new Vector3(), new Vector3()];
  let worst = 0;
  for (let i = 0; i < 60 * 14; i++) {
    if (i % 3 === 0) {
      frame.state.tick++;
      [e.prevX, e.prevY] = [e.x, e.y];
      // Drives in a wide arc for ten seconds, then stands.
      const turn = (i / 600) * 5;
      if (i < 600) [e.x, e.y] = [e.x + Math.round(def.speed * Math.cos(turn)), e.y + Math.round(def.speed * Math.sin(turn))];
      e.heading = headingOf(Math.cos(turn) * 1000, Math.sin(turn) * 1000);
    }
    frame.alpha = (i % 3) / 3;
    frame.nowMs += DT * 1000;
    rig.update(e, frame as unknown as Frame, ctx);
    for (const a of [-l, l]) for (const b of [-w, w]) {
      pointOnUnit(at.set(a, 0, b), null, 0, 0, rig.pose, out);
      worst = Math.max(worst, out.y - hills.heightAt(out.x, out.z));
    }
  }
  if (process.env.VERBOSE) console.log(id.padEnd(20), `corner off the ground by ${worst.toFixed(3)}`);
  assert.ok(worst < MAX_GAP, `${id}: a wheel hangs ${worst.toFixed(3)} tiles above a slope: see stand() in rig.ts`);
}

export function checkMotion(id: string, def: UnitDefinition, model: UnitModel): void {
  const S = SUBTILES_PER_TILE;
  const e = {
    id: 1, x: 0, y: 0, prevX: 0, prevY: 0, heading: 0, facing: 0, lastFireTick: -1, lastFireTargetId: null, targetId: null, order: 'move', drive: null, naval: def.category === 'naval', layer: def.category === 'aircraft' ? 'air' : 'ground', kind: 'unit',
  } as unknown as Entity;
  const frame = { dt: DT, alpha: 0, nowMs: 0, drive: null, reducedMotion: true, state: { tick: 0 }, view: { mode: 'command', followId: null }, sim: {}, sees: () => true };
  const ctx = { terrain: flat, modules: {} } as unknown as ModuleContext;
  const rig = new UnitRig(model, 1);
  let [leg, along, slid, went, behind, quickest, yaw] = [0, 0, 0, 0, 0, 0, 0];
  let [x, z] = [0, 0];
  for (let i = 0; i < 60 * 30; i++) {
    along += DT * 20;
    while (along >= 1) {
      along--;
      frame.state.tick++;
      [e.prevX, e.prevY] = [e.x, e.y];
      if (leg >= COURSE.length) continue;
      const [dx, dy] = [COURSE[leg][0] * S - e.x, COURSE[leg][1] * S - e.y];
      const d = Math.hypot(dx, dy);
      if (d <= def.speed) {
        [e.x, e.y] = [e.x + dx, e.y + dy];
        leg++;
      } else [e.x, e.y] = [e.x + Math.trunc((dx * def.speed) / d), e.y + Math.trunc((dy * def.speed) / d)];
      if (d > 0) e.heading = headingOf(dx, dy);
    }
    frame.alpha = along;
    frame.nowMs += DT * 1000;
    const [left, right] = [rig.left, rig.right];
    const before = rig.pose.yaw;
    rig.update(e, frame as unknown as Frame, ctx);
    const { pose } = rig;
    const [mx, mz] = [pose.x - x, pose.z - z];
    [x, z] = [pose.x, pose.z];
    slid += Math.abs(mz * Math.cos(before) - mx * Math.sin(before));
    went += Math.hypot(mx, mz);
    behind = Math.max(behind, Math.hypot((e.prevX + (e.x - e.prevX) * along) / S - x, (e.prevY + (e.y - e.prevY) * along) / S - z));
    quickest = Math.max(quickest, Math.hypot(mx, mz) / DT);
    const cap = MAX_ROLL[model.motion];
    if (cap !== undefined) {
      const turned = Math.atan2(Math.sin(pose.yaw - before), Math.cos(pose.yaw - before)) * model.stance[1];
      const rolled = (mx * Math.cos(pose.yaw) + mz * Math.sin(pose.yaw)) / model.scale;
      const clip = (v: number) => Math.max(-cap, Math.min(cap, v));
      assert.ok(Math.abs(rig.left - left - clip(rolled + turned)) < 0.001 && Math.abs(rig.right - right - clip(rolled - turned)) < 0.001, `${id}: running gear and ground part ways at frame ${i}`);
    }
    yaw = pose.yaw;
  }
  const speed = (def.speed / S) * 20;
  if (process.env.VERBOSE) console.log(id.padEnd(20), model.motion.padEnd(10), `slide ${((slid / went) * 100).toFixed(1)}%  behind ${behind.toFixed(2)}  top ${(quickest / speed).toFixed(2)}x`);
  const [ex, ez] = COURSE[COURSE.length - 1];
  assert.ok(Math.hypot(x - ex, z - ez) < 0.03, `${id}: stops ${Math.hypot(x - ex, z - ez).toFixed(2)} tiles from its place`);
  const off = Math.abs(Math.atan2(Math.sin(yaw - Math.PI), Math.cos(yaw - Math.PI)));
  assert.ok(off < 0.05, `${id}: stands ${off.toFixed(2)} rad off its heading`);
  assert.ok(slid / went <= MAX_SLIDE[def.category], `${id}: slides sideways for ${((slid / went) * 100).toFixed(1)}% of its way: see FOLLOW and TURN in rig.ts`);
  assert.ok(behind < 0.95, `${id}: falls ${behind.toFixed(2)} tiles behind the simulation`);
  assert.ok(quickest < speed * 1.8, `${id}: darts at ${(quickest / speed).toFixed(1)} times its speed`);

  // A shot ahead lifts the nose by about the model's `kick`, and the hull comes back to rest.
  if (model.kick === 0 || model.skeleton) return;
  e.lastFireTick = ++frame.state.tick;
  [e.prevX, e.prevY] = [e.x, e.y];
  let peak = 0;
  for (let i = 0; i < 120; i++) {
    rig.update(e, frame as unknown as Frame, ctx);
    peak = Math.max(peak, (rig.swayPitch * 180) / Math.PI);
  }
  assert.ok(peak > model.kick * 0.6 && peak < model.kick * 1.4, `${id}: a shot rocks the hull ${peak.toFixed(1)} degrees, not ${model.kick}`);
  assert.ok(Math.abs(rig.swayPitch) < 0.002, `${id}: the hull is still rocking two seconds after a shot`);
}
