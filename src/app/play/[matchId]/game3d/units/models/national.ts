/**
 * What each army makes of a machine that all five share: big fittings that change its outline, so that whose scout car,
 * hauler or gun it is can be told from high above without its colours. Footprint, gun and seat stay the same.
 */

import type { Army } from '../armies';
import type { Kit, P3 } from '../kit';
import { bricks, kitbags, slats } from './armour';
import { builtBy, type ByArmy, type UnitModel } from './model';
import { roll } from './parts';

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

export const BUGGY: Fittings = {
  /** Open, with a spare wheel lying on the bonnet. */
  usa(k) {
    k.paint('rubber').cyl(0.36, 0.2, 'y', 16, [1.35, 1.2, 0]);
    k.paint('base').cyl(0.18, 0.22, 'y', 12, [1.35, 1.2, 0]);
  },
  /** Long-range patrol: stowage along both flanks and over the tail. */
  united_kingdom(k) {
    k.both((s) => {
      k.paint('canvas').box(1.35, 0.42, 0.26, 0.09, [-0.12, 1.2, s * 0.78]);
      k.paint('base').box(1.4, 0.04, 0.3, 0.01, [-0.12, 0.98, s * 0.78]);
    });
    k.paint('sand').box(0.42, 0.42, 1.25, 0.1, [-1.95, 1.33, 0]);
  },
  /** A closed armoured car: plates where the others have air. */
  russia(k) {
    k.paint('camo');
    k.both((s) => k.plate([[0.85, 1.08, s * 0.64], [0.42, 1.78, s * 0.56], [-1.15, 1.8, s * 0.56], [-1.2, 1.0, s * 0.66], [0.8, 0.9, s * 0.66]], 0.05));
    k.plate([[0.88, 1.12, -0.62], [0.44, 1.8, -0.54], [0.44, 1.8, 0.54], [0.88, 1.12, 0.62]], 0.05);
    k.box(0.85, 0.05, 1.08, 0.02, [0.02, 1.83, 0]);
    k.mid(() => k.paint('glass').both((s) => k.plate([[0.8, 1.27, s * 0.08], [0.55, 1.68, s * 0.08], [0.55, 1.68, s * 0.46], [0.8, 1.27, s * 0.5]], 0.09)));
  },
  /** Fast attack: a wedge of a nose and a sloping back over the engine. */
  china(k) {
    k.paint('camo');
    k.side([[2.12, 0.78], [1.98, 0.98], [0.8, 1.3], [0.8, 1.0]], 0.74, 0.03);
    k.both((s) => k.plate([[-1.2, 1.12, s * 0.5], [-1.2, 1.72, s * 0.5], [-2.05, 1.12, s * 0.5]], 0.06));
    k.plate([[-1.6, 1.42, -0.52], [-2.1, 1.1, -0.52], [-2.1, 1.1, 0.52], [-1.6, 1.42, 0.52]], 0.05);
    k.mid(() => k.paint('gun').bar([[0.42, 1.82, -0.5], [0.42, 1.82, 0.5]], 0.06, 6));
  },
  /** Built up from a pickup: an open bed with high boards, bags of sand along the bonnet. */
  iran(k) {
    k.paint('sand');
    k.both((s) => k.box(0.95, 0.24, 0.24, 0.09, [1.3, 1.22, s * 0.36]));
    k.paint('camo').both((s) => k.box(1.05, 0.44, 0.05, 0.01, [-1.62, 1.28, s * 0.68]));
    k.box(0.05, 0.44, 1.36, 0.01, [-2.13, 1.28, 0]);
    k.paint('canvas').box(0.8, 0.05, 1.1, 0.02, [0.02, 1.85, 0]);
  },
};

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

/** Height of the deck and roof, and middle of the turret ring, of the self-propelled gun (tanks.ts). */
const [DECK, ROOF, RING] = [1.62, 3.04, -1.35];
const onTurret = (k: Kit, fn: () => void) => k.on('turret', [RING, DECK, 0], fn);

export const HOWITZER: Fittings = {
  /** Kitbags across the bustle. */
  usa: (k) =>
    onTurret(k, () => {
      kitbags(k, [-2.65, ROOF + 0.02, -0.2], 4, 0.42);
      k.paint('camo').both((s) => k.box(0.9, 0.62, 0.34, 0.05, [-0.75, DECK + 0.75, s * 1.62]));
    }),
  /** A slab-sided house, its roof raised over the breech. */
  united_kingdom: (k) =>
    onTurret(k, () => {
      k.paint('camo');
      k.both((s) => k.box(3.0, 1.15, 0.2, 0.03, [-1.6, DECK + 0.72, s * 1.6]));
      k.side([[-1.55, ROOF - 0.05], [-1.75, ROOF + 0.34], [-3.05, ROOF + 0.34], [-3.12, ROOF - 0.05]], 1.05, 0.04);
    }),
  /** Wading tubes along both sides, and drums at the back. */
  russia(k) {
    onTurret(k, () => {
      k.paint('base').both((s) => k.cyl(0.2, 2.9, 'x', 12, [-1.6, ROOF - 0.1, s * 1.52]));
      k.paint('camo').cyl(0.5, 0.34, 'y', 16, [-2.2, ROOF + 0.15, 0.55], 0.42);
    });
    k.paint('camo').both((s) => k.cyl(0.32, 1.1, 'z', 14, [-3.45, DECK + 0.32, s * 0.75]));
  },
  /** A wedge of armour blocks before the turret. */
  china: (k) =>
    onTurret(k, () => {
      k.paint('camo').both((s) =>
        k.loft([
          [[0.5, DECK + 0.12, s * 0.6], [1.35, DECK + 0.3, s * 0.72], [0.4, DECK + 0.3, s * 1.6], [0.0, DECK + 0.12, s * 1.5]],
          [[0.3, DECK + 1.2, s * 0.6], [0.75, DECK + 0.95, s * 0.72], [0.1, DECK + 0.95, s * 1.55], [-0.1, DECK + 1.2, s * 1.35]],
        ]),
      );
      k.both((s) => bricks(k, [-1.7, DECK + 0.7, s * 1.6], [2.6, 0.7, 0.12], 5, 2));
    }),
  /** Bar armour round the house and an awning on posts over the back of it. */
  iran: (k) =>
    onTurret(k, () => {
      k.both((s) => slats(k, s > 0 ? [[0.1, DECK + 0.65, 1.68], [-3.1, DECK + 0.65, 1.68]] : [[-3.1, DECK + 0.65, -1.68], [0.1, DECK + 0.65, -1.68]], 0.8, 6, 0.14));
      k.paint('canvas').box(1.9, 0.07, 2.7, 0.02, [-2.2, ROOF + 0.85, 0]);
      k.paint('base').both((s) => k.bar([[-3.05, ROOF - 0.05, s * 1.15], [-3.05, ROOF + 0.85, s * 1.25]], 0.05, 5).bar([[-1.35, ROOF - 0.05, s * 1.15], [-1.35, ROOF + 0.85, s * 1.25]], 0.05, 5));
      k.mid(() => roll(k, [-2.9, ROOF + 0.98, 0], 1.8, 0.13));
    }),
};
