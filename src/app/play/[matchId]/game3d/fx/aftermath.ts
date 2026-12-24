/** Fire, smoke and blasts of dying units, as the units module reports them. */

import type { Aftermath } from '../contract';
import { explode } from './blasts';
import { burn } from './movers';
import { PUFF } from './particles';
import { between, rand, spread } from './random';
import type { Stage } from './stage';

/** A fire this large (tiles) stands out by its smoke. */
const COLUMN_FROM = 0.14;

export function playAftermath(st: Stage, a: Readonly<Aftermath>, dt: number): void {
  const { x, y, z, size: s } = a;
  switch (a.kind) {
    case 'fire':
      if (st.inView(x, y, z, 4)) burn(st, x, y, z, s, dt, true);
      if (s > COLUMN_FROM) st.column(x, y, z, s, dt);
      return;
    case 'jet':
      return jet(st, x, y, z, s, dt);
    case 'trail':
      if (rand() < dt * 45 * st.density) st.smoke(x + spread() * s * 0.4, y, z + spread() * s * 0.4, spread() * 0.2, between(0.1, 0.5), spread() * 0.2, s * 0.5, s * between(1.4, 2.4), between(1.6, 3.2), between(0.05, 0.12), 0.6, rand() < 0.4 ? 0.8 : 0.1);
      return;
    case 'founder':
      if (rand() < dt * 16 * st.density) st.foam(x + spread() * s, y, z + spread() * s, 0.07, between(0.2, 0.5), between(1.2, 2.8), 0.6);
      if (rand() < dt * 5 * st.density) st.smoke(x + spread() * s * 0.6, y + 0.03, z + spread() * s * 0.6, spread() * 0.2, between(0.5, 1.1), spread() * 0.2, 0.05, between(0.15, 0.35), between(0.5, 0.9), 0.9, 0.45);
      return;
    case 'blast':
      return explode(st, x, y, z, s, { debris: 0, scorch: s > 0.4 ? 26 : 0, smoke: s > 0.4 ? 1.2 : 0.4, air: y - st.ground(x, z) > 0.8 });
    case 'crash':
      explode(st, x, y, z, s, { debris: 0, scorch: 26, smoke: 1.5, earth: true });
      st.dust(x, z, 24, s * 1.3, 0.5, 2.6, 0.5);
      return;
    case 'thud':
      if (st.isWater(x, z)) return st.splash(x, z, s);
      st.dust(x, z, 7, s, s * 0.6, 1.2, 0.42);
      st.shake(x, y, z, s * 0.25);
      return;
    case 'rocket': {
      const way = rand() * Math.PI * 2;
      const reach = between(1.5, 4.5);
      const [ex, ez] = [x + Math.cos(way) * reach, z + Math.sin(way) * reach];
      const b = st.bodies.launch('missile', st.now, between(0.7, 1.2), 1, x, y, z, ex, st.ground(ex, ez), ez);
      b.arc = between(0.6, 1.8);
      b.sway = spread() * 2.4;
      b.trail = 'rocket';
      b.onEnd = (bx, by, bz) => explode(st, bx, by, bz, 0.2, { debris: 0, scorch: 8, smoke: 0.3, fireball: false });
    }
  }
}

/** Propellant burning off through the hatch: a roaring white-hot torch. */
function jet(st: Stage, x: number, y: number, z: number, s: number, dt: number): void {
  if (rand() < dt * 12) st.light(x, y + s, z, 4, 10 * s * between(0.6, 1.2), 0.12, 1, 0.6, 0.25);
  if (rand() < dt * 6) st.sparks(x, y + 0.05, z, 4, 2.6, 0.7, 1);
  let n = dt * 110 * st.density + rand();
  for (; n >= 1; n--) {
    const p = st.seed(PUFF, x + spread() * s * 0.12, y + rand() * s * 0.3, z + spread() * s * 0.12, between(0.22, 0.5), s * 0.2, s * between(0.35, 0.7));
    p.vy = s * between(5, 9.5);
    p.vx = spread() * s * 0.7;
    p.vz = spread() * s * 0.7;
    p.drag = 2.4;
    p.lift = 0.6;
    p.wind = 0.4;
    p.r = p.g = p.b = 0.06;
    p.alpha = 0.9;
    p.heat = between(0.95, 1.25);
    p.fadeIn = 0.05;
    p.spin = spread() * 2;
    st.emit();
  }
  if (rand() < dt * 14 * st.density) st.smoke(x + spread() * s * 0.3, y + s * 1.6, z + spread() * s * 0.3, spread() * 0.2, between(1.2, 2.2), spread() * 0.2, s * 0.5, s * between(1.6, 2.6), between(2.5, 4.5), between(0.05, 0.13), 0.6, 0.3, 1.1);
}
