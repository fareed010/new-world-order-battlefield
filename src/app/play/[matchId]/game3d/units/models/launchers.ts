/** The hidden trucks of World Crisis: what they carry is what tells them apart, from the side and from straight above. */

import type { Kit, P3 } from '../kit';
import { truckCab } from './cabins';
import type { UnitModel } from './model';
import { aerial, beacon, cable, grille, hatch, tailLamp } from './parts';
import { cab, chassis } from './wheeled';

const LOOK = { blotch: 1.0, panel: 1.3, panelStrength: 0.35, dust: 1.3 };

const TRUCK = {
  scale: 0.102,
  motion: 'wheeled',
  turret: null,
  elevation: [0, 0],
  lob: 0,
  recoil: 0,
  kick: 0,
  muzzles: [],
  eyeOn: 'hull',
  boom: [2.2, 0.9],
  swayY: 1.2,
  look: LOOK,
} as const satisfies Partial<UnitModel>;

/** A dart in the style of the drones that fly in fives: a cropped delta wing, a slim body, a pusher propeller. Nose along +X. */
export function deltaDrone(k: Kit, p: P3, span: number): void {
  const [half, l] = [span / 2, span * 1.25];
  k.at(p, () => {
    k.paint('white').loft([
      [[l * 0.5, 0, 0.02], [l * 0.5, 0.05, 0], [l * 0.5, 0, -0.02], [l * 0.5, -0.05, 0]],
      [[l * 0.28, 0, 0.13], [l * 0.28, 0.14, 0], [l * 0.28, 0, -0.13], [l * 0.28, -0.1, 0]],
      [[-l * 0.42, 0, 0.15], [-l * 0.42, 0.17, 0], [-l * 0.42, 0, -0.15], [-l * 0.42, -0.1, 0]],
    ]);
    k.both((s) => {
      k.paint('white').plate([[l * 0.3, 0, s * 0.08], [-l * 0.3, 0, s * half], [-l * 0.45, 0, s * half], [-l * 0.4, 0, s * 0.08]], 0.05);
      k.mid(() => k.paint('navalDark').plate([[-l * 0.24, -0.2, s * half], [-l * 0.45, -0.2, s * half], [-l * 0.45, 0.24, s * half], [-l * 0.34, 0.24, s * half]], 0.03));
    });
    k.fine(() => k.paint('dark').cyl(0.1, 0.18, 'x', 12, [-l * 0.45, 0.03, 0]).box(0.03, 0.05, 0.66, 0.01, [-l * 0.45 - 0.1, 0.03, 0]));
  });
}

/** A missile lying along +X, its tail at `x`. */
function round(k: Kit, x: number, y: number, z: number, length: number, r: number): void {
  k.paint('sand').lathe([[r * 0.8, 0], [r, 0.12], [r, length * 0.68], [r * 0.82, length * 0.79], [r * 0.45, length * 0.92], [0.02, length]], 'x', 24, [x, y, z]);
  k.mid(() => {
    k.paint('dark').cyl(r * 0.62, 0.2, 'x', 18, [x - 0.06, y, z]);
    k.paint('navalDark').torus(r * 1.005, 0.025, 'x', [x + length * 0.67, y, z], 24).torus(r * 1.005, 0.025, 'x', [x + length * 0.3, y, z], 24);
    k.paint('team').lathe([[r * 1.015, length * 0.5], [r * 1.015, length * 0.56]], 'x', 24, [x, y, z], true);
    for (let i = 0; i < 4; i++) k.at([x + 0.55, y, z], () => k.paint('sand').plate([[-0.5, r * 0.9, 0], [0.5, r * 0.9, 0], [0.05, r * 1.75, 0], [-0.5, r * 1.75, 0]], 0.05), (i * Math.PI) / 2 + Math.PI / 4, 0, 0);
  });
}

function skirts(k: Kit, x0: number, x1: number, y: number, z: number): void {
  k.mid(() => k.both((s) => k.paint('camo').box(x1 - x0, 0.06, 0.58, 0.02, [(x0 + x1) / 2, y, s * z])));
}

/** Four jacks that hold it still while it fires, and the beams that carry them. */
function jacks(k: Kit, xs: readonly number[]): void {
  k.mid(() => {
    for (const x of xs) {
      k.paint('dark').box(0.2, 0.2, 2.3, 0.02, [x, 1.12, 0]);
      k.both((s) => {
        k.paint('gun').box(0.22, 0.86, 0.22, 0.03, [x, 0.95, s * 1.16]);
        k.fine(() => k.paint('gun').cyl(0.26, 0.06, 'y', 14, [x, 0.52, s * 1.16]));
      });
    }
  });
}

export const ballisticLauncher: UnitModel = {
  ...TRUCK,
  trunnion: [-4, 2.6, 0],
  eye: [4.35, 2.68, -0.6],
  stance: [3.55, 1.1],
  radius: 6.6,
  build(k) {
    chassis(k, 5.1, -5.9, [4.0, 2.3, -2.7, -4.4], 0.7, 1.24, 2);
    k.outside(() => {
      cab(k, 5.6, 1.18, 1.7, 1.42, 1.6);
      hatch(k.paint('camo'), 4.6, 2.78, 0.85, 0.28, 0);
    });
    truckCab(k, ballisticLauncher.eye, ballisticLauncher.scale, { right: 1.85 });
    // Bed and side lockers under the missile.
    k.paint('camo').box(9.5, 0.36, 1.9, 0.04, [-1.05, 1.5, 0]);
    k.both((s) => k.paint('camo').box(2.6, 0.9, 0.5, 0.05, [0.0, 1.35, s * 1.12]));
    skirts(k, -5.3, -1.7, 1.55, 1.22);
    jacks(k, [-5.75, 1.75]);
    k.mid(() => {
      k.both((s) => {
        k.paint('base').cyl(0.3, 1.2, 'x', 18, [-0.6, 2.02, s * 0.85]);
        for (let i = 0; i < 3; i++) k.fine(() => k.paint('gun').box(0.05, 0.6, 0.02, 0.005, [-0.9 + i * 0.85, 1.35, s * 1.375]));
      });
      grille(k, [2.75, 1.71, 0], 1.0, 1.5, 9);
      // Cradle that lifts it upright: two rails, cross arms, clamps and rams.
      k.both((s) => k.paint('base').box(8.4, 0.2, 0.16, 0.02, [-1.6, 1.94, s * 0.34]));
      for (const x of [-4.9, -2.2, 0.6]) {
        k.paint('base').box(0.22, 0.75, 1.1, 0.03, [x, 2.06, 0]);
        k.paint('gun').torus(0.56, 0.05, 'x', [x, 2.62, 0], 24);
      }
      k.paint('steel').both((s) => k.bar([[0.4, 1.65, s * 0.6], [-2.2, 2.1, s * 0.5]], 0.08, 10));
      // Blast plate at the tail.
      k.paint('gun').box(0.14, 1.3, 1.7, 0.03, [-6.0, 1.9, 0]);
      cable(k, [[1.6, 1.7, 0.8], [0.2, 1.76, 0.72], [-3.6, 1.76, 0.72]], 0.04);
    });
    k.far(() => k.paint('base').box(8.4, 0.5, 0.8, 0, [-1.6, 1.9, 0]));
    round(k, -5.85, 2.62, 0, 9.0, 0.5);
    k.both((s) => tailLamp(k, [-5.95, 1.35, s * 0.8]));
    k.outside(() => k.paint('team').box(0.75, 0.012, 1.5, 0, [4.6, 2.787, -0.3]));
    k.both((s) => k.paint('team').box(0.9, 0.24, 0.012, 0, [0.3, 1.45, s * 1.376]));
    k.outside(() => beacon(k, [5.0, 2.78, 0.95], 1.6));
    aerial(k, [4.1, 2.78, -1.2], 2.4);
  },
};

export const cruiseLauncher: UnitModel = {
  ...TRUCK,
  trunnion: [-4, 2.3, 0],
  eye: [3.9, 2.75, -0.6],
  stance: [3.3, 1.1],
  radius: 5.9,
  build(k) {
    chassis(k, 4.6, -5.1, [3.55, -1.9, -3.6], 0.68, 1.22, 1);
    k.outside(() => {
      cab(k, 5.1, 1.18, 2.1, 1.42, 1.7);
      hatch(k.paint('camo'), 3.7, 2.87, 0.55, 0.3, 0);
    });
    truckCab(k, cruiseLauncher.eye, cruiseLauncher.scale, { right: 1.85 });
    k.paint('camo').box(7.6, 0.34, 1.9, 0.04, [-1.2, 1.48, 0]);
    skirts(k, -4.7, -0.9, 1.55, 1.2);
    jacks(k, [-5.0]);
    k.mid(() => {
      k.paint('camo').box(0.9, 1.1, 2.5, 0.06, [2.35, 1.85, 0]);
      grille(k, [2.35, 2.41, 0], 0.7, 1.8, 7);
      k.both((s) => k.paint('base').box(1.6, 0.6, 0.5, 0.06, [0.6, 1.2, s * 1.1]));
      k.paint('rust').cyl(0.09, 0.7, 'y', 12, [1.88, 2.4, 1.0]);
      k.paint('base').box(1.0, 0.5, 1.2, 0.04, [-3.9, 1.82, 0]);
      k.paint('steel').both((s) => k.bar([[-0.4, 1.6, s * 0.6], [0.9, 2.5, s * 0.6]], 0.08, 10));
    });
    // Four square canisters on a frame that leans up over the cab.
    k.at([-4.1, 2.05, 0], () => {
      k.paint('base').box(6.4, 0.14, 1.7, 0.02, [2.6, 0.0, 0]);
      for (let i = 0; i < 4; i++) {
        const [y, z] = [0.5 + (i >> 1) * 0.86, (i & 1 ? 1 : -1) * 0.52];
        k.paint('camo').box(6.3, 0.8, 0.96, 0.06, [2.55, y, z]);
        k.mid(() => {
          for (let j = 0; j < 6; j++) k.paint('camo').box(0.1, 0.85, 1.01, 0.015, [-0.2 + j * 1.1, y, z]);
          k.paint('white').box(0.05, 0.68, 0.84, 0.02, [5.71, y, z]);
          k.paint('gun').box(0.05, 0.68, 0.84, 0.02, [-0.62, y, z]);
          k.fine(() => k.paint('dark').box(0.02, 0.62, 0.03, 0, [5.735, y, z]).box(0.02, 0.03, 0.78, 0, [5.735, y, z]));
        });
      }
      k.paint('team').box(0.7, 0.014, 1.96, 0, [2.1, 1.765, 0]);
    }, 0, 0, 0.19);
    k.both((s) => tailLamp(k, [-5.02, 1.4, s * 0.8]));
    k.outside(() => k.paint('team').box(0.75, 0.012, 1.9, 0, [3.55, 2.887, 0]));
    k.both((s) => k.paint('team').box(0.7, 0.24, 0.012, 0, [2.35, 1.95, s * 1.257]));
    k.outside(() => beacon(k, [4.35, 2.88, 0.9], 1.6));
    aerial(k, [3.1, 2.88, -1.2], 2.4);
  },
};

export const droneLauncher: UnitModel = {
  ...TRUCK,
  scale: 0.108,
  trunnion: [-3, 2.3, 0],
  eye: [3.1, 2.65, -0.55],
  boom: [2.0, 0.85],
  stance: [2.9, 1.05],
  radius: 5.0,
  look: { blotch: 1.0, panel: 1.4, panelStrength: 0.35, dust: 1.35 },
  build(k) {
    chassis(k, 3.8, -4.3, [2.85, -1.75, -3.2], 0.62, 1.16, 1);
    k.outside(() => {
      cab(k, 4.2, 1.12, 1.75, 1.34, 1.6);
      hatch(k.paint('camo'), 3.1, 2.72, 0.5, 0.29, 0);
    });
    truckCab(k, droneLauncher.eye, droneLauncher.scale);
    k.paint('camo').box(6.7, 0.3, 2.3, 0.04, [-0.95, 1.4, 0]);
    skirts(k, -4.2, -0.9, 1.5, 1.16);
    k.mid(() => {
      k.paint('camo').box(0.7, 0.9, 2.2, 0.06, [1.95, 1.95, 0]);
      k.both((s) => k.paint('base').box(1.5, 0.5, 0.45, 0.06, [0.4, 1.0, s * 1.02]));
    });
    // An open rack, three shelves high, a dart on each end of every shelf, noses up over the cab.
    k.at([-1.45, 1.6, 0], () => {
      const post = (x: number, z: number): P3[] => [[x, -0.1, z], [x, 2.35, z]];
      k.both((s) => {
        for (const x of [-2.75, 0, 2.7]) k.paint('base').bar(post(x, s * 1.3), 0.07, 6);
        k.mid(() => k.paint('base').bar([[-2.75, 2.3, s * 1.3], [2.7, 2.3, s * 1.3]], 0.06, 6));
      });
      for (let shelf = 0; shelf < 3; shelf++) {
        const y = 0.2 + shelf * 0.72;
        k.mid(() => {
          for (const x of [-2.4, -0.6, 0.6, 2.3]) k.paint('base').box(0.1, 0.08, 2.6, 0.01, [x, y, 0]);
          k.both((s) => k.paint('base').box(5.5, 0.08, 0.1, 0.01, [0, y, s * 1.28]));
        });
        for (const x of [-1.4, 1.42]) if (shelf === 2 || k.lod < 2) deltaDrone(k, [x, y + 0.16, 0], 2.2);
      }
      k.mid(() => k.both((s) => k.paint('team').box(1.5, 0.34, 0.02, 0, [0, 1.98, s * 1.355]).box(1.5, 0.05, 0.06, 0, [0, 1.98, s * 1.33])));
    }, 0, 0, 0.09);
    k.both((s) => tailLamp(k, [-4.32, 1.35, s * 0.85]));
    k.outside(() => k.paint('team').box(0.7, 0.012, 1.8, 0, [3.0, 2.727, 0]));
    k.outside(() => beacon(k, [3.65, 2.73, 0.85], 1.6));
    aerial(k, [2.6, 2.73, -1.1], 2.3);
  },
};

/** United States, Typhon: a tractor that pulls a shipping container, and four missiles in it. */
export const typhonLauncher: UnitModel = {
  ...TRUCK,
  scale: 0.092,
  trunnion: [-3, 2.6, 0],
  eye: [5.3, 2.75, -0.6],
  stance: [3.6, 1.1],
  radius: 6.8,
  build(k) {
    chassis(k, 6.0, -5.7, [4.8, 2.7, 1.6, -3.1, -4.15, -5.2], 0.62, 1.2, 1);
    k.outside(() => {
      cab(k, 6.5, 1.18, 2.0, 1.4, 1.7);
      hatch(k.paint('camo'), 5.1, 2.87, 0.55, 0.3, 0);
    });
    truckCab(k, typhonLauncher.eye, typhonLauncher.scale, { right: 1.85 });
    // Behind the cab: tanks, a spare wheel's rack and the plate the trailer hangs on.
    k.mid(() => {
      k.both((s) => k.paint('base').cyl(0.3, 1.3, 'x', 18, [3.9, 1.0, s * 1.0]));
      k.paint('gun').box(1.6, 0.14, 1.5, 0.02, [2.4, 1.42, 0]);
      k.paint('rust').cyl(0.09, 1.3, 'y', 12, [4.42, 2.3, 1.05]);
    });
    jacks(k, [0.1, -2.1]);
    k.paint('base').box(8.6, 0.24, 2.0, 0.03, [-1.4, 1.56, 0]);
    // The container: ribbed walls, posts at its corners, the lids of four cells in its rear.
    const [front, back, floor, top, half] = [2.8, -5.8, 1.68, 3.9, 1.18];
    k.paint('camo').box(front - back, top - floor, half * 2, 0.03, [(front + back) / 2, (top + floor) / 2, 0]);
    k.mid(() => {
      for (const x of [front, back]) k.both((s) => k.paint('camo').box(0.16, top - floor + 0.06, 0.16, 0.02, [x, (top + floor) / 2, s * half]));
      k.both((s) => {
        for (let i = 0; i < 15; i++) k.paint('camo').box(0.24, top - floor - 0.35, 0.07, 0.015, [back + 0.55 + i * 0.52, (top + floor) / 2, s * (half + 0.02)]);
        k.paint('gun').box(front - back, 0.1, 0.05, 0.01, [(front + back) / 2, top - 0.03, s * half]);
      });
      // The roof opens along its middle, on hinges down both sides.
      k.paint('gun').box(front - back - 0.6, 0.02, 0.06, 0, [(front + back) / 2, top + 0.005, 0]);
      for (let i = 0; i < 5; i++) k.both((s) => k.paint('gun').box(0.3, 0.07, 0.14, 0.02, [back + 1.2 + i * 1.55, top + 0.02, s * (half - 0.12)]));
      for (const y of [-0.5, 0.5])
        k.both((s) => {
          k.paint('gun').box(0.05, 0.92, 0.98, 0.02, [back - 0.03, (top + floor) / 2 + y, s * 0.55]);
          k.paint('white').box(0.05, 0.78, 0.84, 0.03, [back - 0.06, (top + floor) / 2 + y, s * 0.55]);
        });
    });
    k.paint('team').box(1.1, 0.014, half * 2 - 0.1, 0, [1.2, top + 0.014, 0]);
    k.both((s) => k.paint('team').box(1.0, 0.4, 0.012, 0, [-1.95, 3.3, s * (half + 0.062)]));
    k.outside(() => k.paint('team').box(0.75, 0.012, 1.7, 0, [5.0, 2.887, 0]));
    k.both((s) => tailLamp(k, [-5.72, 1.5, s * 0.8]));
    k.outside(() => beacon(k, [5.75, 2.88, 0.9], 1.6));
    aerial(k, [4.6, 2.88, -1.15], 2.4);
  },
};

/** United States, LUCAS: two darts on open ramps over a flat bed, and the crates of the next ones. */
export const lucasLauncher: UnitModel = {
  ...TRUCK,
  scale: 0.108,
  trunnion: [-3, 2.3, 0],
  eye: [3.1, 2.65, -0.55],
  boom: [2.0, 0.85],
  stance: [2.9, 1.05],
  radius: 5.0,
  look: { blotch: 1.0, panel: 1.4, panelStrength: 0.35, dust: 1.35 },
  build(k) {
    chassis(k, 3.8, -4.3, [2.85, -1.75, -3.2], 0.62, 1.16, 1);
    k.outside(() => {
      cab(k, 4.2, 1.12, 1.75, 1.34, 1.6);
      hatch(k.paint('camo'), 3.1, 2.72, 0.5, 0.29, 0);
    });
    truckCab(k, lucasLauncher.eye, lucasLauncher.scale);
    k.paint('camo').box(6.7, 0.3, 2.3, 0.04, [-0.95, 1.4, 0]);
    skirts(k, -4.2, -0.9, 1.5, 1.16);
    // Crates of folded ones between cab and ramps.
    for (const [y, z] of [[1.9, -0.58], [1.9, 0.58], [2.58, 0]] as const) {
      k.paint('base').box(1.3, 0.64, 1.08, 0.03, [1.45, y, z]);
      k.mid(() => {
        for (const x of [-0.45, 0.45]) k.paint('gun').box(0.08, 0.68, 1.12, 0.01, [1.45 + x, y, z]);
      });
    }
    // One ramp behind the other, both noses up and forward.
    for (const x of [-0.75, -3.0]) {
      k.at([x, 2.35, 0], () => {
        k.both((s) => k.paint('steel').box(2.5, 0.12, 0.1, 0.02, [0, 0, s * 0.24]));
        k.mid(() => {
          for (const t of [-1.0, 0, 1.0]) k.paint('steel').box(0.08, 0.08, 0.58, 0.01, [t, -0.02, 0]);
        });
        deltaDrone(k, [0.05, 0.24, 0], 2.5);
      }, 0, 0, 0.36);
      k.both((s) => {
        k.paint('base').bar([[x + 0.75, 1.5, s * 0.3], [x + 0.85, 2.64, s * 0.24]], 0.06, 6);
        k.paint('base').bar([[x - 0.8, 1.5, s * 0.3], [x - 0.8, 2.07, s * 0.24]], 0.06, 6);
      });
    }
    k.both((s) => k.paint('team').box(1.6, 0.22, 0.012, 0, [-1.5, 1.42, s * 1.157]));
    k.both((s) => tailLamp(k, [-4.32, 1.35, s * 0.85]));
    k.outside(() => k.paint('team').box(0.7, 0.012, 1.8, 0, [3.0, 2.727, 0]));
    k.outside(() => beacon(k, [3.65, 2.73, 0.85], 1.6));
    aerial(k, [2.6, 2.73, -1.1], 2.3);
  },
};
