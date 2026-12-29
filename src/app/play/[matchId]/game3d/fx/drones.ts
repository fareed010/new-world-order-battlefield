/** How the flight of an FPV drone ends, each way in its own picture. With "Less motion" the burst stays, and nothing flashes or shakes. */

import type { DroneFx } from '../contract';
import { explode } from './blasts';
import { SPARK } from './particles';
import { between, spread } from './random';
import type { Stage } from './stage';

const SUBTILES = 256;
/** Seconds one takes to fall that lost its signal, and pieces of one that was shot. */
const FALL_S = 0.7;
const PIECES = 12;

export function endOfDrone(st: Stage, d: DroneFx): void {
  const [x, z] = [d.x / SUBTILES, d.y / SUBTILES];
  const ground = st.ground(x, z);
  const y = ground + Math.max(0.15, d.up);
  switch (d.why) {
    case 'hit':
      explode(st, x + d.way.x * 0.15, y, z + d.way.y * 0.15, 0.34, { debris: 7, scorch: 14, smoke: 1 });
      st.shake(x, y, z, 0.2);
      return;
    case 'slipped':
      explode(st, x, ground + 0.12, z, 0.26, { debris: 4, scorch: 12, smoke: 0.7, earth: true });
      return;
    case 'stopped':
      explode(st, x, y, z, 0.24, { debris: 3, scorch: 0, smoke: 0.7, air: true });
      pieces(st, x, y, z, d.way, 1);
      return;
    case 'shot':
      explode(st, x, y, z, 0.17, { debris: 2, scorch: 0, smoke: 0.6, air: true });
      pieces(st, x, y, z, d.way, 0.6);
      return;
    default:
      // No signal, or no battery: no burst. It trails a wisp down to the ground and breaks there.
      for (let i = 0; i < (st.calm ? 1 : 5); i++) {
        const k = i / 5;
        st.later(k * FALL_S, () => st.smoke(x + d.way.x * k * 0.8, y + (ground - y) * k * k, z + d.way.y * k * 0.8, 0, 0.1, 0, 0.06, 0.16, 0.8, 0.25, 0.5));
      }
      st.later(FALL_S, () => {
        const [ex, ez] = [x + d.way.x * 0.8, z + d.way.y * 0.8];
        st.dust(ex, ez, st.many(4), 0.2, 0.1, 0.8, 0.4);
        st.sparks(ex, st.ground(ex, ez) + 0.06, ez, st.many(7), 1.6, 0.4);
      });
  }
}

/** What is left of it goes on the way it flew, and falls. */
function pieces(st: Stage, x: number, y: number, z: number, way: DroneFx['way'], speed: number): void {
  for (let i = 0; i < st.many(PIECES); i++) {
    const s = st.seed(SPARK, x, y, z, between(0.4, 0.9), between(0.008, 0.015), 0.003);
    s.vx = way.x * between(1, 4) * speed + spread() * 2;
    s.vy = between(-0.3, 2);
    s.vz = way.y * between(1, 4) * speed + spread() * 2;
    s.drag = 1.2;
    s.lift = -8;
    s.stretch = st.calm ? 0 : 0.03;
    s.r = 10;
    s.g = 5.5;
    s.b = 2;
    s.ground = st.ground(x, z);
    st.emit();
  }
}
