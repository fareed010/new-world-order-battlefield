/** What moving units leave behind, run with atmosphere.ts: foam at a ship's own stern and sides, spray at its bow, dust in one band. */

import assert from 'node:assert/strict';
import type { Entity } from '@/engine';
import type { Frame, UnitPose } from '../../contract';
import { Movers } from '../movers';
import { FLAT, PUFF, type Seed } from '../particles';
import type { Stage } from '../stage';

const DT = 1 / 60;
const SPEED = 1.5;

/** Everything one unit gives off on a straight run east, each place measured from the unit's middle at that moment. */
function run(naval: boolean, body: { long: number; wide: number; ahead: number }) {
  let x = 10;
  const born: Seed[] = [];
  const next = {} as Seed;
  const seed = (kind: number, px: number, y: number, z: number, life: number, size: number, grow: number) => Object.assign(next, { kind, x: px, y, z, life, size, grow, alpha: 1, soft: 0 });
  const emit = () => void born.push({ ...next, x: next.x - x, z: next.z - 10 });
  const units = {
    pose: (_id: number, out: UnitPose) => {
      Object.assign(out, { x, y: 0, z: 10, yaw: 0 });
      return true;
    },
    bodyOf: () => body,
  };
  const st = {
    ctx: { env: { wet: 0 }, modules: { units } },
    now: 0,
    calm: false,
    density: 1,
    ground: () => 0,
    isWater: () => naval,
    inView: () => true,
    dustAt: () => ({ r: 0.3, g: 0.2, b: 0.1 }),
    tracks: { add: () => {} },
    seed,
    emit,
    foam: (px: number, y: number, z: number, size: number, grow: number, life: number) => {
      seed(FLAT, px, y, z, life, size, grow);
      emit();
    },
    smoke: (px: number, y: number, z: number, _vx: number, _vy: number, _vz: number, size: number, grow: number, life: number) => {
      seed(PUFF, px, y, z, life, size, grow);
      emit();
    },
  };
  const unit = { id: 1, layer: 'ground', naval, transportId: null, typeId: 'any', hp: 100, maxHp: 100 } as unknown as Entity;
  const frame = { dt: DT, units: [unit], structures: [], view: { mode: 'command' }, camera: { position: { x: 10, y: 9, z: 10 } }, sim: { getUnitDef: () => ({ category: 'vehicle', armorClass: 'heavy' }) } } as unknown as Frame;
  const movers = new Movers(st as unknown as Stage);
  for (; st.now < 6; st.now += DT) {
    x += SPEED * DT;
    movers.update(frame);
  }
  return born;
}

for (const body of [{ long: 1.6, wide: 0.22, ahead: 0.08 }, { long: 1.05, wide: 0.55, ahead: 0 }, { long: 0.5, wide: 0.12, ahead: 0 }]) {
  const born = run(true, body);
  const stern = body.ahead - body.long;
  const bow = body.ahead + body.long;
  const foam = born.filter((p) => p.kind === FLAT);
  const spray = born.filter((p) => p.kind === PUFF);
  assert(foam.length > 40 && spray.length > 20, 'a ship under way has a wake and a bow wave');
  assert(foam.filter((p) => p.x < stern + body.long * 0.3).length > foam.length * 0.45, `most foam comes up at the stern of a hull ${body.long * 2} tiles long`);
  assert(foam.every((p) => p.x > stern - 0.1 && p.x < bow && Math.abs(p.z) < body.wide * 1.2), 'and none away from the hull');
  assert(foam.every((p) => p.x < stern + body.long * 0.3 || Math.abs(p.z) > body.wide * 0.9), 'nor on its deck');
  assert(spray.every((p) => p.x > bow - body.long * 0.2 && p.x < bow), 'spray is thrown up at the bow');
}

{
  const body = { long: 0.45, wide: 0.2, ahead: 0 };
  const dust = run(false, body);
  assert(dust.length > 20 && dust.every((p) => p.soft === 1), 'dust is haze, not billows');
  assert(dust.every((p) => p.x < -body.long * 0.8), 'it rises behind the hull');
  // One puff has to reach the next long before it is full grown, or the trail is a row of balls.
  const apart = (SPEED * 6) / dust.length;
  const least = Math.min(...dust.map((p) => p.size));
  assert(apart < least * 2, `puffs of ${least.toFixed(2)} tiles born ${apart.toFixed(2)} apart leave gaps`);
}

console.log('fx movers: ok');
