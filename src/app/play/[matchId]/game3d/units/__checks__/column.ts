/**
 * Thirty vehicles on the march, sent by the real simulation and drawn by the real module: round a corner, through a gap
 * one tile wide and to rest, hulls are hardly ever drawn inside each other: life size close by, and larger as from above.
 */

import assert from 'node:assert/strict';
import { PerspectiveCamera, type Vector3 } from 'three';
import { SUBTILES_PER_TILE as S, type Entity } from '@/engine';
import { Terrain } from '@/engine/types';
import { Field } from '@/engine/__checks__/directControl';
import { TICK_RATE_HZ } from '@/shared/types';
import type { Frame, ModuleContext, UnitPose } from '../../contract';
import { Units } from '../index';

const VEHICLES = 30;
const FRAMES_PER_TICK = 2;
const DT = 1 / (TICK_RATE_HZ * FRAMES_PER_TICK);
const MIX = ['light_tank', 'heavy_tank', 'light_tank', 'recon_buggy'];
/** Boxes that share less than this, in tiles, only brush: corners and track guards are cut away inside them. */
const BRUSH = 0.04;
/**
 * Camera height over the ground, and pairs in each other at a time, on average: a few still brush where thirty squeeze into one gap.
 * Close by without braking, in ranks: 0.8 and 1.4. From above with room for life-size hulls only: 3.5 and 5.9.
 * The last digit of Math.sin differs between computers and changes who squeezes in first: from above that alone gives 1.3 to 1.7.
 */
const VIEWS = { close: { height: 2, most: 0.2 }, above: { height: 11, most: 2.2 } } as const;
/** Average speed, in tiles per second, at which hulls slip sideways instead of rolling. */
const SLIDE = 0.03;

interface Box extends UnitPose {
  long: number;
  wide: number;
  ahead: number;
}

/** How deep two hulls lie in each other, in tiles; 0 or less when they are clear. */
function depth(a: Box, b: Box): number {
  const [ac, as, bc, bs] = [Math.cos(a.yaw), Math.sin(a.yaw), Math.cos(b.yaw), Math.sin(b.yaw)];
  const dx = b.x + bc * b.ahead - a.x - ac * a.ahead;
  const dz = b.z + bs * b.ahead - a.z - as * a.ahead;
  let least = Infinity;
  for (const [x, z] of [[ac, as], [-as, ac], [bc, bs], [-bs, bc]]) {
    const half = (o: Box, c: number, s: number) => o.long * Math.abs(c * x + s * z) + o.wide * Math.abs(c * z - s * x);
    least = Math.min(least, half(a, ac, as) + half(b, bc, bs) - Math.abs(dx * x + dz * z));
  }
  return least;
}

const ROUTES = {
  open: { wall: false, target: { x: 60, y: 40 } },
  gap: { wall: true, target: { x: 56, y: 30 } },
} as const;

function march(route: keyof typeof ROUTES, height: number): { share: number; deepest: number; worst: string; slide: number; seconds: number } {
  const { wall, target } = ROUTES[route];
  const f = new Field(undefined, { spacing: true });
  const { state } = f.sim;
  if (wall) for (let y = 0; y < state.height; y++) if (y !== 30) state.tiles[y * state.width + 40] = Terrain.Rock;
  const list = Array.from({ length: VEHICLES }, (_, i) => f.unit(f.a, MIX[i % 4], 14 + (i % 6), 22 + Math.floor(i / 6)));
  f.step(['n-0', { type: 'MOVE', unitIds: list.map((u) => u.id), target }]);
  const ground = { heightAt: () => 0, normalAt: (_x: number, _z: number, out: Vector3) => out.set(0, 1, 0), waterLevel: -1 };
  const camera = new PerspectiveCamera();
  camera.position.set(40, height, 40);
  camera.lookAt(40, 0, 30);
  camera.updateMatrixWorld();
  const units = new Units({ terrain: ground, modules: {}, state, env: { daylight: 1 }, quality: 'low', camera, veils: [] } as unknown as ModuleContext);
  const frame = {
    dt: DT, alpha: 0, nowMs: 0, drive: null, reducedMotion: false, state, units: list, structures: [], viewH: 900, dpr: 1, camera, view: { mode: 'command', followId: null },
    fx: { shots: [], deaths: [] }, sees: () => true, relationOf: () => 'self', colorOf: () => '#ffffff', sim: f.sim,
  };
  const boxes = list.map((e: Entity): Box => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, turretYaw: 0, barrelPitch: 0, ...units.bodyOf(e.typeId) }));
  /** As it is drawn. */
  const large = (i: number): Box => {
    const k = units.growOf(list[i].typeId);
    const b = boxes[i];
    return { ...b, long: b.long * k, wide: b.wide * k, ahead: b.ahead * k };
  };
  let [pairs, looks, deepest, worst, slide, slid, ticks] = [0, 0, 0, '', 0, 0, 0];
  for (let rest = 0; rest < 3 * TICK_RATE_HZ && ticks < 4000; ticks++) {
    f.run(1);
    if (!list.some((u) => u.order === 'move')) rest++;
    for (let k = 0; k < FRAMES_PER_TICK; k++) {
      frame.alpha = k / FRAMES_PER_TICK;
      frame.nowMs += DT * 1000;
      units.update(frame as unknown as Frame);
      const was = boxes.map((b) => [b.x, b.z]);
      list.forEach((e, i) => assert.ok(units.pose(e.id, boxes[i])));
      if (ticks < 2 * TICK_RATE_HZ) continue;
      looks++;
      boxes.forEach((b, i) => (slide += Math.abs((b.z - was[i][1]) * Math.cos(b.yaw) - (b.x - was[i][0]) * Math.sin(b.yaw)), slid++));
      for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) {
        const d = depth(large(i), large(j));
        if (d <= BRUSH) continue;
        pairs++;
        if (d > deepest) [deepest, worst] = [d, `${list[i].typeId} ${list[i].order} at ${(list[i].x / S).toFixed(1)}, ${(list[i].y / S).toFixed(1)} and ${list[j].typeId} ${list[j].order}, ${(ticks / TICK_RATE_HZ).toFixed(1)} s`];
      }
    }
  }
  units.dispose();
  return { share: pairs / looks, deepest, worst, slide: slide / slid / DT, seconds: ticks / TICK_RATE_HZ };
}

export function checkColumn(): void {
  for (const route of Object.keys(ROUTES) as (keyof typeof ROUTES)[]) for (const [view, { height, most }] of Object.entries(VIEWS)) {
    const m = march(route, height);
    const say = `column, ${route}, ${view}: ${m.share.toFixed(2)} pairs of hulls in each other at a time, ${m.deepest.toFixed(2)} tiles at most (${m.worst}), sliding ${m.slide.toFixed(3)} tiles a second, ${m.seconds.toFixed(0)} s`;
    if (process.env.VERBOSE) console.log(say);
    assert.ok(m.share < most, `${say}: see brake() in room.ts`);
    assert.ok(m.slide < SLIDE, `${say}: see brake() in room.ts`);
  }
}
