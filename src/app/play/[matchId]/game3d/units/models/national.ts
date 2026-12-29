/**
 * What each army makes of a machine that all five share: big fittings that change its outline, so that whose hauler
 * it is can be told from high above without its colours. Footprint, gun and seat stay the same.
 */

import type { Army } from '../armies';
import type { Kit, P3 } from '../kit';
import { slats } from './armour';
import { builtBy, type ByArmy, type UnitModel } from './model';

type Fittings = Readonly<Record<Army, (k: Kit) => void>>;

/** The machine with every army's own fittings on it. */
export function fitted(base: UnitModel, fittings: Fittings): ByArmy {
  const builds = Object.fromEntries(Object.entries(fittings).map(([army, fit]) => [army, (k: Kit) => (base.build(k), fit(k))]));
  return builtBy(base, builds as Record<Army, UnitModel['build']>);
}

/** Bent tubes over a load, with canvas over the hindmost of them. */
function hoops(k: Kit, xs: readonly number[], half: number, y: number, rise: number, r: number): void {
  const bow = (x: number): P3[] => Array.from({ length: 7 }, (_, i): P3 => [x, y + Math.sin((i / 6) * Math.PI) * rise, -Math.cos((i / 6) * Math.PI) * half]);
  k.paint('base');
  for (const x of xs) k.bar(bow(x), r, 5);
}

export const HAULER: Fittings = {
  /** Two tall exhausts and a spare wheel on the tailboard. */
  usa(k) {
    k.paint('steel').cyl(0.15, 1.7, 'y', 12, [1.75, 3.35, 0.95]).cyl(0.15, 1.7, 'y', 12, [1.75, 3.35, 0.4]);
    k.paint('rubber').cyl(0.72, 0.34, 'x', 20, [-4.68, 2.3, 0]);
    k.paint('base').cyl(0.36, 0.38, 'x', 14, [-4.68, 2.3, 0]);
  },
  /** Hoops over the hopper, with the cover rolled up at the back. */
  united_kingdom(k) {
    hoops(k, [0.7, -0.9, -2.5, -4.1], 1.62, 3.0, 0.95, 0.06);
    k.paint('canvas').cyl(0.3, 3.1, 'z', 12, [-4.2, 3.95, 0]);
  },
  /** Bar armour round the hopper and an iron hat for the cab. */
  russia(k) {
    k.both((s) => slats(k, s > 0 ? [[1.2, 3.1, 1.7], [-4.3, 3.1, 1.7]] : [[-4.3, 3.1, -1.7], [1.2, 3.1, -1.7]], 0.75, 5));
    slats(k, [[-4.55, 3.1, 1.7], [-4.55, 3.1, -1.7]], 0.75, 5);
    k.outside(() => k.paint('camo').box(1.75, 0.1, 1.55, 0.03, [2.95, 3.85, -0.72]).both((s) => k.box(1.2, 0.5, 0.12, 0.02, [2.75, 2.58, -0.72 + s * 0.71])));
  },
  /** A loading belt that rises over the hopper. */
  china(k) {
    k.at([-1.6, 3.75, 0.85], () => {
      k.paint('yellow').both((s) => k.box(5.6, 0.34, 0.08, 0.02, [0, 0, s * 0.36]));
      k.paint('rubber').box(5.5, 0.08, 0.66, 0.01, [0, 0.05, 0]);
    }, 0, 0, -0.16);
    k.paint('base').bar([[-3.6, 3.0, 1.55], [-3.6, 4.0, 0.95]], 0.07, 6).bar([[0.4, 3.0, 1.55], [0.4, 3.4, 0.95]], 0.07, 6);
  },
  /** Boards that let it carry more, and an awning over the back of the load. */
  iran(k) {
    k.paint('sand').both((s) => k.box(5.5, 0.6, 0.07, 0.01, [-1.5, 3.3, s * 1.66]));
    k.paint('canvas').box(2.0, 0.07, 3.36, 0.02, [-3.5, 3.95, 0]);
    k.paint('base').both((s) => k.bar([[-4.42, 3.0, s * 1.6], [-4.42, 3.95, s * 1.6]], 0.06, 5).bar([[-2.6, 3.0, s * 1.6], [-2.6, 3.95, s * 1.6]], 0.06, 5));
  },
};
