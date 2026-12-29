/** The air over a battle, run by test:relay: it stays thin, stays within its budget, keeps the fog's secrets and never strobes. */

import assert from 'node:assert/strict';
import { PerspectiveCamera, Texture } from 'three';
import { Terrain } from '@/engine';
import type { Frame, ModuleContext } from '../../contract';
import { Atmosphere, MOST_VEILS } from '../atmosphere';
import { CELL, BattleHeat } from '../heat';
import { CLOUDLIT, FLAT, PUFF, type Seed } from '../particles';
import { Shimmer } from '../shimmer';
import type { Stage } from '../stage';
import './firing';
import './movers';
import './flights';
import './scars';

const SIZE = 80;
const DT = 1 / 30;

/** An Atmosphere over a flat field, with every particle it gives off written down. */
function field(over: { calm?: boolean; daylight?: number; riding?: boolean; hidden?: boolean } = {}) {
  const camera = new PerspectiveCamera(45, 1.6, 0.1, 400);
  camera.position.set(4, 1, 4);
  const ctx = { width: SIZE, height: SIZE, camera, env: { daylight: over.daylight ?? 1, rain: 0, wet: 0, snow: 0 } } as unknown as ModuleContext;
  const born: (Seed & { at: number })[] = [];
  const next = {} as Seed;
  const st = {
    ctx,
    now: 0,
    calm: over.calm ?? false,
    density: 1,
    many: (n: number) => Math.max(1, Math.round(n)),
    ground: () => 0,
    isWater: () => false,
    tile: () => Terrain.Grass,
    inView: () => true,
    dustAt: () => ({ r: 0.3, g: 0.2, b: 0.1 }),
    seed: (kind: number, x: number, y: number, z: number, life: number, size: number, grow: number) => Object.assign(next, { kind, x, y, z, life, size, grow, alpha: 1 }),
    emit: () => void born.push({ ...next, at: st.now }),
  };
  const air = new Atmosphere(st as unknown as Stage, ctx);
  const frame = { dt: DT, camera, view: { mode: over.riding ? 'third' : 'command' }, seesPoint: () => !over.hidden } as unknown as Frame;
  const run = (seconds: number, each: () => void) => {
    for (const end = st.now + seconds; st.now < end; st.now += DT) {
      each();
      air.update(frame);
    }
  };
  return { air, born, run };
}

{
  const heat = new BattleHeat(SIZE, SIZE);
  for (let i = 0; i < 200; i++) heat.add(10, 10, 0.4);
  heat.add(-1, 5, 1);
  heat.add(SIZE + 1, 5, 1);
  assert.equal(heat.hot.length, 1, 'one place is one cell, and off the map is nowhere');
  assert(heat.of(heat.hot[0]) <= 1);
  for (let s = 0; s < 90; s++) heat.cool(1);
  assert.equal(heat.hot.length, 0, 'an abandoned battlefield clears');
}

{
  const { air, born, run } = field();
  run(40, () => air.blast(10, 0, 10, 0.5, true));
  const now = 39;
  const veils = born.filter((p) => p.kind === PUFF && p.at + p.life > now);
  // The most each can hide were its whole disc solid; the picture of a cloud is much thinner.
  const cover = veils.reduce((sum, p) => sum + p.alpha * Math.PI * ((p.size + p.grow) / 2) ** 2 * 0.25, 0) / (CELL * CELL);
  assert(veils.length >= 3, 'a fierce fight is veiled');
  assert(cover < 0.75, `the thickest battle hides ${cover.toFixed(2)} of the ground under it`);
}

{
  const { air, born, run } = field();
  run(40, () => {
    for (let z = 2; z < SIZE; z += CELL) for (let x = 2; x < SIZE; x += CELL) air.shot(x, z, true);
  });
  const alive = born.filter((p) => p.kind === PUFF && p.at + p.life > 39).length;
  assert(alive <= MOST_VEILS * 1.35, `${alive} veils with the whole map on fire`);
}

{
  const { air, born, run } = field({ hidden: true, riding: true });
  run(20, () => air.shot(10, 10, true));
  assert.equal(born.length, 0, 'no smoke or ash where the player sees nothing');
}

{
  const night = field({ riding: true, daylight: 0 });
  night.run(6, () => night.air.blast(40, 0, 40, 0.5, false));
  const flashes = new Set(night.born.filter((p) => p.kind === CLOUDLIT).map((p) => p.at));
  assert(flashes.size >= 6 && flashes.size <= 6 * 3, `${flashes.size} flashes on the clouds in six seconds: at most three a second`);
  const day = field({ riding: true, daylight: 1 });
  day.run(6, () => day.air.blast(40, 0, 40, 0.5, false));
  assert(!day.born.some((p) => p.kind === CLOUDLIT), 'no light on the clouds at noon');
  const calm = field({ riding: true, daylight: 0, calm: true });
  calm.run(6, () => calm.air.blast(40, 0, 40, 0.5, false));
  assert(!calm.born.some((p) => p.kind === CLOUDLIT || p.kind === FLAT), 'reduced motion: no flashes, nothing whirling');
}

{
  const camera = new PerspectiveCamera(45, 1.6, 0.1, 400);
  camera.updateMatrixWorld();
  const pass = new Shimmer(camera, new Texture());
  const frame = (offer: () => void) => {
    pass.begin();
    offer();
    pass.end(0);
    return pass.enabled;
  };
  assert(!frame(() => {}), 'costs nothing without a fire');
  assert(!frame(() => pass.offer(0, 0, 8, 0.5, 1)), 'a fire behind the camera');
  assert(!frame(() => pass.offer(0, 0, -200, 0.3, 1)), 'a fire too far to see');
  assert(frame(() => {
    for (let i = 0; i < 40; i++) pass.offer(i * 0.02, 0, -8, 0.5, 1);
  }), 'many fires at once');
  pass.allowed = false;
  assert(!frame(() => pass.offer(0, 0, -8, 0.5, 1)), 'off for a slow machine');
  pass.dispose();
}

console.log('fx atmosphere: ok');
