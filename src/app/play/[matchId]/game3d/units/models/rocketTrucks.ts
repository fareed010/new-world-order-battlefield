/**
 * The long-range fire of each army, all on wheels: one pod on a short lorry, two pods on a long one, a gun in a trough on a dumper,
 * twelve round tubes beside a half-width cab, four huge ones on a six-wheeler. A launcher has a muzzle for every tube, and as many
 * tubes as its real one fires in a salvo; the gun has one, or it would be drawn as a salvo too (`lookOf` in fx).
 */

import type { Kit, P3 } from '../kit';
import { cannon } from './armour';
import { truckCab } from './cabins';
import type { UnitModel } from './model';
import { aerial, beacon, cable, grille, hatch, headLamp, machineGun, roll, smokeTubes, tailLamp, tyre } from './parts';
import { cab, chassis } from './wheeled';

const LOOK = { blotch: 1.0, panel: 1.3, panelStrength: 0.35, dust: 1.3 };

/** What all five do alike. */
const LAUNCHER = {
  motion: 'wheeled',
  elevation: [0, 58],
  lob: 40,
  recoil: 0,
  kick: 1.5,
  eyeOn: 'hull',
  swayY: 1.2,
  look: LOOK,
} as const satisfies Partial<UnitModel>;

/** Where the tubes of a block stand across and up, from its middle. */
type Places = readonly (readonly [z: number, y: number])[];
const grid = (cols: number, rows: number, across: number, up = across): Places =>
  Array.from({ length: cols * rows }, (_, i) => [((i % cols) - (cols - 1) / 2) * across, ((rows - 1) / 2 - Math.floor(i / cols)) * up] as const);
const muzzles = (x: number, y: number, places: Places): P3[] => places.map(([z, up]) => [x, y + up, z]);

/** A pane of armoured glass in its frame, from an outline on the wall. */
const pane = (k: Kit, outline: readonly P3[]) => k.paint('glass').plate(outline, 0.05);

/** Mudguards over a pair of axles, on brackets from the frame. */
function guards(k: Kit, x0: number, x1: number, y: number, half: number): void {
  k.paint('camo').both((s) => k.box(x1 - x0, 0.06, 0.56, 0.02, [(x0 + x1) / 2, y, s * half]));
  k.mid(() => {
    for (const x of [x0 + 0.25, x1 - 0.25]) k.paint('dark').box(0.12, 0.08, half * 2, 0.01, [x, y - 0.05, 0]);
  });
}

/** Jacks at the corners, on a beam across the frame. */
function jacks(k: Kit, x: number, y: number, half: number): void {
  k.mid(() => {
    k.paint('dark').box(0.18, 0.18, half * 2, 0.02, [x, y, 0]);
    k.both((s) => {
      k.paint('gun').box(0.2, 0.9, 0.2, 0.03, [x, y - 0.12, s * half]);
      k.fine(() => k.paint('steel').cyl(0.07, 0.24, 'y', 12, [x, y - 0.6, s * half]).paint('gun').cyl(0.22, 0.05, 'y', 14, [x, y - 0.7, s * half]));
    });
  });
}

/** Ladder of steps under a cab door. */
function steps(k: Kit, x: number, y: number, half: number): void {
  k.fine(() => k.both((s) => {
    k.paint('gun').box(0.4, 0.04, 0.16, 0.01, [x, y - 0.42, s * half]);
    for (const t of [-0.17, 0.17]) k.box(0.03, 0.46, 0.05, 0.005, [x + t, y - 0.22, s * half]);
  }));
}

/** Mirror on an arm. */
function mirrors(k: Kit, x: number, y: number, half: number): void {
  k.fine(() => k.both((s) => {
    k.paint('gun').bar([[x - 0.06, y, s * (half - 0.03)], [x + 0.12, y + 0.05, s * (half + 0.18)], [x + 0.12, y + 0.4, s * (half + 0.18)]], 0.016);
    k.box(0.06, 0.38, 0.2, 0.03, [x + 0.12, y + 0.22, s * (half + 0.2)]);
  }));
}

/** Fuel tank or air bottle slung from the frame. */
function drum(k: Kit, x: number, y: number, z: number, long: number, r: number): void {
  k.paint('base').cyl(r, long, 'x', 18, [x, y, z]);
  k.mid(() => k.paint('dark').box(long * 0.7, 0.14, Math.abs(z) - 0.38, 0.02, [x, y + 0.06, (Math.sign(z) * (Math.abs(z) + 0.38)) / 2]));
  k.fine(() => {
    for (const t of [-0.3, 0.3]) k.paint('gun').torus(r * 1.01, 0.02, 'x', [x + t * long, y, z], 18);
  });
}

/** An open tube with its rocket in it; `proud`: the nose stands out of the mouth by so much. */
function tube(k: Kit, x0: number, x1: number, [z, y]: readonly [number, number], r: number, proud = 0): void {
  const c: P3 = [(x0 + x1) / 2, y, z];
  k.paint('base').pipe(r, r * 0.88, x1 - x0, 'x', 16, c);
  k.mid(() => {
    k.paint('dark');
    if (k.lod === 1) k.cyl(r * 0.84, 0.03, 'x', 12, [x1, y, z]);
    if (proud > 0) k.paint('sand').lathe([[r * 0.76, -0.9], [r * 0.76, -0.12], [r * 0.6, proud * 0.4], [r * 0.3, proud * 0.8], [0.01, proud]], 'x', 16, [x1, y, z]);
    else k.fine(() => k.paint('rust').lathe([[r * 0.78, -0.3], [r * 0.66, -0.16], [r * 0.36, -0.06], [0.01, -0.02]], 'x', 14, [x1, y, z]));
  });
}

/** A sealed pod: ribbed box with the lids of its tubes in the front face. */
function pod(k: Kit, x0: number, x1: number, y: number, z: number, high: number, wide: number, places: Places, r: number, ribs: number): void {
  k.paint('camo').box(x1 - x0, high, wide, 0.04, [(x0 + x1) / 2, y, z]);
  k.mid(() => {
    for (let i = 0; i < ribs; i++) k.box(0.09, high + 0.07, wide + 0.07, 0.015, [x0 + 0.1 + (i * (x1 - x0 - 0.2)) / (ribs - 1), y, z]);
    for (const [across, up] of places) {
      const c: P3 = [x1 + 0.012, y + up, z + across];
      k.paint('gun').cyl(r * 1.12, 0.03, 'x', 14, c);
      k.paint('white').cyl(r * 0.92, 0.05, 'x', 14, c);
      k.fine(() => k.paint('gun').cyl(r * 0.2, 0.06, 'x', 8, c));
    }
  });
}

// ---------------------------------------------------------------------------
// United States: HIMARS
// ---------------------------------------------------------------------------

const HIMARS_TUBES = grid(3, 2, 0.32, 0.36);
const HIMARS_AT = [0.55, 2.22] as const;
const HIMARS_EYE: P3 = [2.42, 2.44, -0.52];
const HIMARS_SCALE = 0.106;

/** What is in the cage behind the cab: where its lids are, and how wide each is. */
interface Pod {
  readonly places: Places;
  readonly r: number;
}
const SIX: Pod = { places: HIMARS_TUBES, r: 0.138 };
/** Two long missiles in the place of six rockets. */
const TWO: Pod = { places: grid(2, 1, 0.5), r: 0.215 };

/** Short and square: an armoured box of a cab, and one pod held in a cage. */
const onHimars = ({ places, r }: Pod): UnitModel => ({
  ...LAUNCHER,
  scale: HIMARS_SCALE,
  turret: [-1.95, 1.4, 0],
  trunnion: [-3.3, 1.75, 0],
  muzzles: muzzles(...HIMARS_AT, HIMARS_TUBES),
  eye: HIMARS_EYE,
  boom: [2.0, 0.8],
  stance: [2.6, 1.0],
  radius: 4.2,
  hull: [-3.75, 3.78, 1.25],
  build(k) {
    chassis(k, 3.5, -3.6, [2.55, -1.3, -2.65], 0.58, 1.02, 1);
    k.outside(() => {
      const [floor, top, half] = [1.12, 2.98, 1.2];
      k.paint('camo').side([[3.62, floor], [3.66, 1.95], [3.3, 2.82], [3.14, top], [1.72, top], [1.72, floor]], half, 0.06);
      k.box(0.3, 0.42, half * 2 + 0.06, 0.05, [3.6, 0.98, 0]);
      k.mid(() => {
        // Three small panes in thick frames, a louvre folded over them, plates bolted on the doors.
        const at = (y: number) => 3.685 - ((y - 1.95) / 0.87) * 0.36;
        for (const [z0, z1] of [[-1.1, -0.42], [-0.34, 0.34], [0.42, 1.1]]) pane(k, [[at(2.06), 2.06, z0], [at(2.64), 2.64, z0], [at(2.64), 2.64, z1], [at(2.06), 2.06, z1]]);
        k.paint('camo').at([3.2, 2.93, 0], () => k.box(0.55, 0.06, 2.1, 0.02), 0, 0, -0.62);
        k.both((s) => {
          k.box(1.15, 1.6, 0.06, 0.03, [2.5, 2.0, s * (half + 0.02)]);
          pane(k, [[2.95, 2.12, s * (half + 0.05)], [2.86, 2.66, s * (half + 0.05)], [2.1, 2.66, s * (half + 0.05)], [2.1, 2.12, s * (half + 0.05)]]);
          headLamp(k, [3.76, 1.0, s * 0.92], 0.1);
        });
        k.paint('dark').box(0.04, 0.42, 1.3, 0.01, [3.66, 1.5, 0]);
        k.fine(() => {
          for (let i = 0; i < 6; i++) k.paint('base').box(0.04, 0.025, 1.3, 0.005, [3.68, 1.33 + i * 0.068, 0]);
        });
      });
      hatch(k.paint('camo'), 2.35, top, 0.5, 0.32, 0);
      k.paint('team').box(0.62, 0.012, 1.0, 0, [2.45, top + 0.008, -0.55]);
      beacon(k, [1.95, top, 0.98], 1.5);
      mirrors(k, 3.3, 2.1, half);
      steps(k, 2.45, 1.12, half - 0.08);
      aerial(k, [1.9, top, -1.0], 2.4);
    });
    truckCab(k, HIMARS_EYE, HIMARS_SCALE, { left: 0.68, right: 1.6 });
    // The machinery between cab and launcher, tanks under it.
    k.paint('camo').box(0.62, 0.95, 2.1, 0.05, [1.3, 1.6, 0]);
    k.mid(() => {
      grille(k, [1.3, 2.08, 0], 0.46, 1.7, 6);
      k.paint('rust').cyl(0.08, 0.8, 'y', 12, [1.3, 2.4, 0.98]);
      k.paint('dark').box(4.2, 0.26, 1.0, 0.03, [-1.4, 1.3, 0]);
    });
    k.both((s) => drum(k, 0.65, 0.92, s * 0.95, 1.1, 0.26));
    guards(k, -3.4, -0.55, 1.3, 1.02);
    jacks(k, -3.55, 1.1, 0.8);
    k.both((s) => tailLamp(k, [-3.66, 1.18, s * 0.5]));
    k.both((s) => k.paint('team').box(0.5, 0.3, 0.012, 0, [1.3, 1.75, s * 1.057]));
    k.on('turret', [-1.95, 1.4, 0], () => {
      k.paint('dark').cyl(0.78, 0.14, 'y', 26, [-1.95, 1.46, 0]);
      k.paint('camo').box(2.9, 0.16, 1.7, 0.04, [-2.1, 1.58, 0]);
      k.mid(() => k.paint('steel').both((s) => k.bar([[-1.3, 1.66, s * 0.62], [-0.5, 1.9, s * 0.62]], 0.065, 10)));
    });
    k.on('mount', [0, 0, 0], () => {
      const [x1, y] = HIMARS_AT;
      pod(k, -3.62, x1, y, 0, 0.84, 1.08, places, r, 5);
      // The cage: a floor, walls of the boom housing left and right, and two hoist beams that reach out over the pod.
      k.paint('camo').box(4.0, 0.12, 1.9, 0.03, [-1.65, 1.74, 0]);
      k.both((s) => {
        k.at([0, 0, s * 0.83], () => k.side([[-3.66, 1.76], [-3.66, 2.6], [-3.2, 2.82], [-1.1, 2.82], [0.1, 2.2], [0.1, 1.76]], 0.12, 0.03));
        k.box(3.6, 0.13, 0.16, 0.02, [-1.75, 2.8, s * 0.36]);
      });
      for (const x of [-3.2, -1.3]) k.box(0.2, 0.14, 1.72, 0.02, [x, 2.78, 0]);
      k.paint('team').box(0.42, 0.012, 1.5, 0, [-2.25, 2.875, 0]).box(0.42, 0.06, 1.5, 0, [-2.25, 2.84, 0]);
    });
  },
});
export const himars = onHimars(SIX);
/** PrSM: the same lorry with two tubes. It has no gun of its own in World Crisis, so nothing leaves from it as a shot. */
export const prsmLauncher: UnitModel = { ...onHimars(TWO), muzzles: [] };

// ---------------------------------------------------------------------------
// China: PHL-16
// ---------------------------------------------------------------------------

/** Five tubes of a pod: three over two. */
const PHL_POD: Places = [[-0.38, 0.2], [0, 0.2], [0.38, 0.2], [-0.19, -0.2], [0.19, -0.2]];
const PHL_AT = [1.55, 2.5] as const;
const PHL_SIDE = 0.72;

/** Very long and low in front: a wide cab ahead of eight wheels, two pods side by side the whole way back. */
export const phl16: UnitModel = {
  ...LAUNCHER,
  scale: 0.096,
  turret: [-3.0, 1.5, 0],
  trunnion: [-4.7, 1.95, 0],
  muzzles: muzzles(...PHL_AT, [1, -1].flatMap((s) => PHL_POD.map(([z, y]) => [z + s * PHL_SIDE, y] as const))),
  eye: [4.3, 2.18, -0.72],
  boom: [2.35, 0.9],
  stance: [3.65, 1.2],
  radius: 5.8,
  hull: [-5.65, 5.75, 1.5],
  build(k) {
    chassis(k, 5.3, -5.4, [4.15, 2.45, -2.35, -4.0], 0.64, 1.25, 2);
    k.outside(() => {
      const [floor, top, half] = [0.92, 2.74, 1.46];
      // The face leans out over the bumper and back again: one crease across it.
      k.paint('camo').side([[5.38, 0.72], [5.66, 1.5], [5.3, 2.6], [5.12, top], [3.3, top], [3.3, floor + 0.35], [5.0, floor + 0.35], [5.05, 0.72]], half, 0.06);
      k.mid(() => {
        const at = (y: number) => 5.68 - ((y - 1.5) / 1.1) * 0.36;
        k.both((s) => {
          pane(k, [[at(1.72), 1.72, s * 0.05], [at(2.5), 2.5, s * 0.05], [at(2.5), 2.5, s * 1.3], [at(1.72), 1.72, s * 1.34]]);
          pane(k, [[5.26, 1.72, s * half], [5.02, 2.5, s * half], [4.25, 2.5, s * half], [4.25, 1.72, s * half]]);
          pane(k, [[4.12, 1.72, s * half], [4.12, 2.5, s * half], [3.55, 2.5, s * half], [3.55, 1.72, s * half]]);
          headLamp(k, [5.56, 1.12, s * 1.1], 0.11);
          k.paint('camo').arch(4.15, 0.64, 0.76, s * 0.9, s * 1.5, 10, 170, 0.05);
        });
        k.paint('dark').box(0.05, 0.3, 1.5, 0.01, [5.5, 1.18, 0]);
        // Lamps along the roof's edge, a lens and an air horn.
        k.fine(() => {
          for (let i = 0; i < 4; i++) k.paint('stripe').box(0.08, 0.06, 0.16, 0.02, [5.02, top + 0.03, -0.9 + i * 0.6]);
        });
      });
      hatch(k.paint('camo'), 3.95, top, 0.7, 0.34, 0);
      k.paint('team').box(0.8, 0.012, 1.2, 0, [4.2, top + 0.008, -0.6]);
      beacon(k, [3.55, top, 1.2], 1.6);
      mirrors(k, 5.2, 1.75, half);
      steps(k, 3.55, 1.25, half - 0.12);
      aerial(k, [3.45, top, -1.25], 2.6);
    });
    truckCab(k, phl16.eye, phl16.scale, { left: 0.7, right: 2.1 });
    // Engine house, narrower than the cab; the crew's bench behind it; lockers down both sides.
    k.paint('camo').box(1.25, 1.1, 2.3, 0.06, [2.65, 1.85, 0]);
    k.mid(() => {
      grille(k, [2.65, 2.41, 0], 1.0, 1.8, 9);
      k.paint('rust').cyl(0.1, 0.7, 'y', 12, [3.1, 2.5, 1.02]);
      k.paint('dark').box(7.0, 0.3, 1.1, 0.03, [-2.0, 1.4, 0]);
    });
    k.both((s) => {
      k.paint('camo').box(2.6, 0.72, 0.52, 0.05, [0.1, 1.12, s * 1.2]);
      k.fine(() => {
        for (let i = 0; i < 3; i++) k.paint('gun').box(0.03, 0.6, 0.02, 0.004, [-0.75 + i * 0.85, 1.12, s * 1.465]);
      });
      k.mid(() => k.paint('dark').box(2.2, 0.14, 0.56, 0.02, [0.1, 1.1, s * 0.7]));
    });
    guards(k, -5.3, -1.25, 1.42, 1.22);
    jacks(k, -5.45, 1.15, 1.1);
    jacks(k, 1.58, 1.15, 1.1);
    k.both((s) => tailLamp(k, [-5.56, 1.2, s * 0.6]));
    k.both((s) => k.paint('team').box(1.5, 0.3, 0.012, 0, [0.1, 1.16, s * 1.467]));
    k.on('turret', [-3.0, 1.5, 0], () => {
      k.paint('dark').cyl(0.9, 0.16, 'y', 26, [-3.0, 1.54, 0]);
      k.paint('camo').box(4.4, 0.2, 1.9, 0.05, [-3.0, 1.7, 0]);
      k.mid(() => k.paint('steel').both((s) => k.bar([[-2.3, 1.8, s * 0.6], [-1.0, 2.0, s * 0.6]], 0.09, 10)));
    });
    k.on('mount', [0, 0, 0], () => {
      const [x1, y] = PHL_AT;
      k.paint('base').box(6.4, 0.14, 1.9, 0.02, [-2.1, 1.94, 0]);
      k.both((s) => pod(k, -5.4, x1, y, s * PHL_SIDE, 0.98, 1.3, PHL_POD, 0.165, 8));
      k.both((s) => k.paint('team').box(0.55, 0.012, 1.2, 0, [-1.55, y + 0.5, s * PHL_SIDE]));
      k.mid(() => k.paint('base').box(6.6, 0.1, 0.1, 0.02, [-1.9, y + 0.44, 0]));
    });
  },
};

// ---------------------------------------------------------------------------
// United Kingdom: Archer
// ---------------------------------------------------------------------------

const ARCHER_GUN = 2.62;

/** A dumper's chassis with a bonnet and three pairs of tall tyres, a slab of a magazine at the very back, its long gun in an open trough. */
export const archer: UnitModel = {
  ...LAUNCHER,
  scale: 0.097,
  turret: [-3.75, 1.95, 0],
  trunnion: [-3.5, ARCHER_GUN, 0],
  elevation: [0, 66],
  lob: 44,
  recoil: 0.75,
  kick: 2.6,
  muzzles: [[2.25, ARCHER_GUN, 0]],
  eye: [3.12, 2.78, -0.5],
  boom: [2.3, 0.95],
  stance: [3.6, 1.25],
  radius: 5.8,
  hull: [-5.75, 5.65, 1.62],
  build(k) {
    const r = 0.86;
    k.both((s) => {
      [3.7, -2.55, -4.35].forEach((x, i) => {
        tyre(k, x, s * 1.28, r, 0.66, s, i === 0);
        k.mid(() => k.on('chassis', [0, 0, 0], () => k.paint('dark').cyl(0.13, 1.1, 'z', 10, [x, r, s * 0.5])));
      });
      k.paint('dark').box(7.0, 0.36, 0.16, 0.02, [-1.9, 1.32, s * 0.5]);
    });
    k.mid(() => {
      for (const x of [-5.2, -3.4, -1.6, 0.2]) k.paint('dark').box(0.2, 0.26, 1.1, 0.01, [x, 1.32, 0]);
    });
    // Front half: a tractor's sloping bonnet between its wheels.
    k.paint('camo').side([[5.58, 1.1], [5.5, 1.75], [4.3, 2.22], [2.1, 2.22], [2.1, 0.95], [5.3, 0.95]], 0.84, 0.06);
    k.mid(() => {
      k.both((s) => k.paint('camo').arch(3.7, r, r + 0.16, s * 0.8, s * 1.62, 18, 162, 0.07));
      k.paint('dark').box(0.05, 0.5, 1.2, 0.01, [5.55, 1.4, 0]);
      k.fine(() => {
        for (let i = 0; i < 5; i++) k.paint('base').box(0.05, 0.03, 1.2, 0.005, [5.57, 1.22 + i * 0.09, 0]);
      });
      k.at([4.85, 2.02, 0], () => grille(k, [0, 0, 0], 0.7, 1.0, 6), 0, 0, -0.37);
      k.both((s) => headLamp(k, [5.6, 1.1, s * 0.66], 0.11));
      k.paint('rust').cyl(0.09, 1.3, 'y', 12, [2.24, 2.7, 1.12]);
      k.paint('base').box(0.3, 0.2, 0.4, 0.03, [2.24, 2.12, 1.0]);
    });
    k.outside(() => {
      const [floor, top, half] = [1.62, 3.42, 1.3];
      k.paint('camo').side([[4.42, floor], [4.44, 2.3], [4.12, 3.28], [3.98, top], [2.42, top], [2.34, 3.2], [2.34, floor]], half, 0.06);
      k.mid(() => {
        const at = (y: number) => 4.46 - ((y - 2.3) / 0.98) * 0.32;
        k.both((s) => {
          pane(k, [[at(2.42), 2.42, s * 0.05], [at(3.14), 3.14, s * 0.05], [at(3.14), 3.14, s * 1.14], [at(2.42), 2.42, s * 1.18]]);
          pane(k, [[4.15, 2.42, s * half], [3.95, 3.12, s * half], [3.3, 3.12, s * half], [3.3, 2.42, s * half]]);
        });
      });
      // The remote gun on the roof.
      k.paint('base').cyl(0.24, 0.16, 'y', 16, [3.0, top + 0.06, 0.55]);
      k.mid(() => k.box(0.3, 0.32, 0.3, 0.03, [3.0, top + 0.28, 0.55]));
      machineGun(k, [3.05, top + 0.42, 0.55], 1.5);
      k.paint('team').box(0.75, 0.012, 1.2, 0, [3.1, top + 0.008, -0.5]);
      beacon(k, [2.65, top, 1.1], 1.6);
      mirrors(k, 4.1, 2.4, half);
      steps(k, 3.1, 1.7, half - 0.06);
      smokeTubes(k, [3.95, top + 0.06, 1.0], 1, 3);
      smokeTubes(k, [3.95, top + 0.06, -1.0], -1, 3);
      aerial(k, [2.55, top, -1.1], 2.4);
    });
    truckCab(k, archer.eye, archer.scale, { left: 0.76, right: 1.7 });
    // The joint it bends at, and the after frame with its lockers.
    k.mid(() => {
      k.paint('gun').cyl(0.34, 0.9, 'y', 18, [1.75, 1.35, 0]);
      k.paint('steel').both((s) => k.bar([[2.2, 1.35, s * 0.55], [1.2, 1.35, s * 0.55]], 0.08, 10));
    });
    k.paint('camo').both((s) => k.box(2.1, 0.8, 0.6, 0.06, [-0.35, 1.3, s * 0.86]));
    guards(k, -5.5, -1.45, 1.86, 1.26);
    k.both((s) => {
      k.paint('team').box(1.2, 0.34, 0.012, 0, [-0.35, 1.34, s * 1.166]);
      // Legs that hold it still while it fires.
      k.mid(() => k.paint('gun').at([-5.4, 1.15, s * 0.75], () => k.box(0.26, 1.2, 0.4, 0.04), 0, 0, 0.16).box(0.5, 0.2, 0.3, 0.02, [-5.25, 1.36, s * 0.7]));
      tailLamp(k, [-5.52, 1.72, s * 1.2]);
    });
    k.mid(() => k.paint('dark').box(0.14, 0.4, 2.4, 0.02, [-5.42, 1.7, 0]));
    k.on('turret', [-3.75, 1.95, 0], () => {
      k.paint('dark').cyl(1.0, 0.2, 'y', 26, [-3.75, 1.96, 0]);
      // The magazine: a slab as wide as the vehicle.
      k.paint('camo').side([[-3.35, 2.04], [-3.35, 3.0], [-3.6, 3.36], [-5.35, 3.36], [-5.6, 3.1], [-5.6, 2.04]], 1.42, 0.06);
      k.mid(() => {
        k.both((s) => k.paint('camo').box(1.7, 0.9, 0.06, 0.02, [-4.5, 2.66, s * 1.44]));
        k.paint('base').box(0.06, 0.8, 2.0, 0.02, [-5.62, 2.6, 0]);
        k.fine(() => k.paint('gun').both((s) => k.box(0.03, 0.8, 0.02, 0.004, [-4.5, 2.66, s * 1.475])));
      });
      // The trough: a floor, two walls, and the lids of its cover swung out to either side.
      k.paint('dark').box(5.3, 0.1, 0.94, 0.02, [-0.75, 2.12, 0]).paint('camo').box(0.12, 0.5, 0.94, 0.02, [1.88, 2.24, 0]);
      k.both((s) => {
        k.box(5.3, 0.46, 0.07, 0.02, [-0.75, 2.33, s * 0.46]);
        k.at([-0.75, 2.6, s * 0.7], () => k.box(5.2, 0.05, 0.56, 0.015), s * -0.45, 0, 0);
        k.fine(() => {
          for (let i = 0; i < 5; i++) k.box(0.07, 0.4, 0.05, 0.01, [-3.0 + i * 1.12, 2.31, s * 0.51]);
        });
      });
      k.paint('team').box(0.5, 0.012, 2.4, 0, [-4.5, 3.367, 0]);
      aerial(k, [-5.3, 3.36, 1.1], 2.2);
      k.loss(1, () => roll(k, [-5.0, 3.48, 0], 1.8, 0.14));
    });
    k.on('mount', [0, 0, 0], () => {
      k.paint('base').box(1.0, 0.56, 0.62, 0.06, [-3.05, ARCHER_GUN - 0.02, 0]);
      k.mid(() => k.both((s) => k.paint('steel').cyl(0.075, 1.5, 'x', 12, [-2.2, ARCHER_GUN + 0.19, s * 0.14])));
    });
    cannon(k, -2.8, ARCHER_GUN, 0, 5.05, 0.112, { sleeve: 'bare', bulge: 1, brake: true });
  },
};

// ---------------------------------------------------------------------------
// Russia: Tornado-S
// ---------------------------------------------------------------------------

const TORNADO_TUBES = grid(4, 3, 0.43);
const TORNADO_AT = [2.1, 2.72] as const;

/** Eight tall wheels, a cab on the left half only with the engine deck low beside it, and a bundle of twelve bare tubes. */
export const tornadoS: UnitModel = {
  ...LAUNCHER,
  scale: 0.1,
  turret: [-3.2, 1.7, 0],
  trunnion: [-4.6, 2.05, 0],
  muzzles: muzzles(...TORNADO_AT, TORNADO_TUBES),
  eye: [4.35, 2.42, -0.76],
  boom: [2.3, 0.9],
  stance: [3.55, 1.25],
  radius: 5.8,
  hull: [-5.6, 5.72, 1.5],
  build(k) {
    chassis(k, 5.4, -5.4, [4.05, 2.05, -1.75, -3.75], 0.72, 1.25, 2);
    // The nose: a low flat deck over the engine, across the whole width under the cab.
    const deck = (top: number) => k.paint('camo').side([[5.6, 1.25], [5.55, top - 0.14], [5.3, top], [1.55, top], [1.55, 1.3], [5.2, 1.1]], 1.46, 0.05);
    k.outside(() => deck(1.86));
    k.within(() => deck(1.5));
    k.outside(() => {
      const top = 2.98;
      // One narrow cab for one side of it.
      k.at([0, 0, -0.93], () => k.paint('camo').side([[5.6, 1.7], [5.62, 1.95], [5.36, 2.86], [5.2, top], [3.1, top], [3.0, 2.86], [3.0, 1.7]], 0.55, 0.05));
      k.mid(() => {
        const at = (y: number) => 5.64 - ((y - 1.95) / 0.91) * 0.26;
        pane(k, [[at(2.1), 2.1, -1.4], [at(2.74), 2.74, -1.38], [at(2.74), 2.74, -0.48], [at(2.1), 2.1, -0.46]]);
        for (const z of [-1.48, -0.38]) {
          pane(k, [[5.3, 2.1, z], [5.12, 2.72, z], [4.4, 2.72, z], [4.4, 2.1, z]]);
          pane(k, [[4.2, 2.1, z], [4.2, 2.72, z], [3.4, 2.72, z], [3.4, 2.1, z]]);
        }
      });
      hatch(k.paint('camo'), 3.65, top, -0.93, 0.3, 0);
      k.paint('team').box(0.8, 0.012, 0.92, 0, [4.55, top + 0.008, -0.93]);
      beacon(k, [3.25, top, -0.55], 1.6);
      aerial(k, [3.2, top, -1.3], 2.6);
      k.fine(() => {
        k.paint('gun').bar([[5.2, 2.2, -1.46], [5.38, 2.25, -1.62], [5.38, 2.62, -1.62]], 0.016).box(0.06, 0.38, 0.2, 0.03, [5.38, 2.45, -1.62]);
      });
    });
    truckCab(k, tornadoS.eye, tornadoS.scale, { left: 0.72, right: 1.75 });
    k.mid(() => {
      k.outside(() => {
        grille(k, [4.2, 1.87, 0.55], 1.7, 1.4, 14);
        k.paint('camo').box(0.8, 0.16, 1.3, 0.03, [2.5, 1.92, 0.7]);
      });
      k.both((s) => {
        headLamp(k, [5.62, 1.45, s * 1.15], 0.12);
        k.paint('camo').box(4.6, 0.06, 0.5, 0.02, [3.2, 1.55, s * 1.24]);
      });
      k.paint('rubber').cyl(0.62, 0.34, 'y', 22, [2.45, 2.12, 0.72]).paint('base').cyl(0.28, 0.38, 'y', 14, [2.45, 2.12, 0.72]);
      k.paint('dark').box(7.0, 0.34, 1.1, 0.03, [-1.9, 1.5, 0]);
    });
    // The gunner's own cabin between the axles, on the left; fuel on the right.
    k.paint('camo').box(1.5, 1.05, 0.72, 0.06, [0.35, 1.5, -1.08]);
    k.mid(() => pane(k, [[0.85, 1.62, -1.45], [0.85, 1.92, -1.45], [-0.1, 1.92, -1.45], [-0.1, 1.62, -1.45]]));
    drum(k, 0.25, 1.15, 1.08, 1.9, 0.36);
    guards(k, -5.2, -0.6, 1.6, 1.22);
    jacks(k, -5.4, 1.3, 1.05);
    k.both((s) => tailLamp(k, [-5.5, 1.35, s * 0.6]));
    k.paint('team').box(0.9, 0.26, 0.012, 0, [0.35, 1.3, -1.447]);
    k.both((s) => k.paint('team').box(1.6, 0.26, 0.012, 0, [3.1, 1.68, s * 1.467]));
    k.on('turret', [-3.2, 1.7, 0], () => {
      k.paint('dark').cyl(0.9, 0.16, 'y', 26, [-3.2, 1.7, 0]);
      k.paint('camo').box(3.4, 0.2, 1.7, 0.05, [-3.5, 1.84, 0]);
      k.mid(() => k.paint('steel').both((s) => k.bar([[-2.5, 1.92, s * 0.55], [-1.4, 2.12, s * 0.55]], 0.085, 10)));
    });
    k.on('mount', [0, 0, 0], () => {
      const [x1, y] = TORNADO_AT;
      if (k.lod === 2) k.paint('base').box(x1 + 5.5, 0.72, 1.6, 0, [(x1 - 5.5) / 2, y - 0.25, 0]);
      TORNADO_TUBES.forEach(([z, up], i) => {
        if (k.lod === 2 && i > 3) return;
        tube(k, -5.5, x1, [z, y + up], 0.195);
      });
      k.paint('camo');
      k.mid(() => {
        for (const x of [-5.1, -3.2, -1.3, 0.6, 1.75]) {
          k.both((s) => k.box(0.12, 1.36, 0.06, 0.01, [x, y, s * 0.88]));
          k.both((s) => k.box(0.12, 0.06, 1.8, 0.01, [x, y + s * 0.66, 0]));
          k.fine(() => k.both((s) => k.box(0.06, 0.05, 1.76, 0.005, [x, y + s * 0.215, 0])));
        }
        k.both((s) => k.box(5.6, 0.12, 0.2, 0.02, [-2.3, y - 0.72, s * 0.5]));
      });
      k.paint('team').box(0.55, 0.03, 1.78, 0, [-2.25, y + 0.655, 0]);
    });
  },
};

// ---------------------------------------------------------------------------
// Iran: Fajr-5
// ---------------------------------------------------------------------------

const FAJR_TUBES = grid(4, 1, 0.62);
const FAJR_AT = [2.35, 3.46] as const;

/** A tall commercial lorry with a box for its crew, and four tubes as thick as a man in one row on a high frame, their noses over the cab. */
export const fajr5: UnitModel = {
  ...LAUNCHER,
  scale: 0.104,
  turret: [-2.7, 1.6, 0],
  trunnion: [-3.4, 2.8, 0],
  elevation: [0, 60],
  lob: 44,
  kick: 2.2,
  muzzles: muzzles(...FAJR_AT, FAJR_TUBES),
  eye: [3.25, 2.78, -0.55],
  boom: [2.15, 0.85],
  stance: [3.2, 1.1],
  radius: 5.2,
  hull: [-5.1, 4.64, 1.42],
  build(k) {
    chassis(k, 4.0, -4.8, [3.05, -2.05, -3.45], 0.64, 1.18, 1);
    k.outside(() => {
      cab(k, 4.35, 1.22, 1.85, 1.28, 1.8);
      k.mid(() => {
        // Sun visor, roof rack of lamps, a bar before the grille.
        k.paint('dark').at([4.27, 2.98, 0], () => k.box(0.3, 0.03, 2.4, 0.01), 0, 0, -0.35);
        k.paint('gun').bar([[4.42, 0.95, -0.9], [4.62, 1.0, -0.9], [4.6, 1.6, -0.8], [4.6, 1.6, 0.8], [4.62, 1.0, 0.9], [4.42, 0.95, 0.9]], 0.04, 7);
        k.paint('gun').bar([[4.42, 1.6, -0.6], [4.6, 1.6, -0.6]], 0.03, 5).bar([[4.42, 1.6, 0.6], [4.6, 1.6, 0.6]], 0.03, 5);
      });
      k.paint('team').box(0.8, 0.012, 1.9, 0, [3.35, 3.028, 0]);
      beacon(k, [3.7, 3.02, 1.05], 1.6);
      aerial(k, [3.6, 3.02, -1.1], 2.4);
    });
    truckCab(k, fajr5.eye, fajr5.scale, { left: 0.72, right: 1.75 });
    // The crew's box: its own door and window; lower than the tubes over it.
    k.paint('camo').box(0.95, 1.66, 2.5, 0.06, [1.95, 2.08, 0]);
    k.mid(() => {
      k.both((s) => {
        k.paint('camo').box(0.62, 1.5, 0.05, 0.02, [1.95, 2.15, s * 1.26]);
        pane(k, [[2.15, 2.4, s * 1.28], [2.15, 2.8, s * 1.28], [1.75, 2.8, s * 1.28], [1.75, 2.4, s * 1.28]]);
      });
      k.paint('dark').box(6.0, 0.28, 1.0, 0.03, [-1.6, 1.36, 0]);
      k.paint('rust').cyl(0.09, 1.2, 'y', 12, [2.5, 2.4, -1.12]).box(0.2, 0.1, 0.3, 0.02, [2.44, 2.2, -1.12]);
    });
    // Spare wheel and tank between the axles.
    k.paint('camo').both((s) => k.box(1.5, 0.6, 0.52, 0.06, [0.4, 1.0, s * 1.04]));
    k.mid(() => {
      k.both((s) => k.paint('dark').box(1.2, 0.14, 0.4, 0.02, [0.4, 1.06, s * 0.62]));
      k.paint('rubber').cyl(0.6, 0.34, 'y', 22, [0.72, 1.62, 0]).paint('base').cyl(0.26, 0.38, 'y', 14, [0.72, 1.62, 0]);
    });
    guards(k, -4.6, -0.95, 1.42, 1.16);
    jacks(k, -4.85, 1.12, 1.0);
    k.both((s) => tailLamp(k, [-4.96, 1.2, s * 0.6]));
    k.both((s) => k.paint('team').box(1.1, 0.3, 0.012, 0, [0.4, 1.04, s * 1.306]));
    k.on('turret', [-2.7, 1.6, 0], () => {
      k.paint('dark').cyl(0.82, 0.16, 'y', 26, [-2.7, 1.56, 0]);
      k.paint('camo').box(2.6, 0.16, 1.6, 0.04, [-2.8, 1.72, 0]);
      // Two walls that carry the frame, and the rams that raise it.
      k.both((s) => k.at([0, 0, s * 0.7], () => k.side([[-3.9, 1.76], [-3.6, 2.98], [-3.1, 2.98], [-2.1, 1.76]], 0.07, 0.02)));
      k.mid(() => k.paint('steel').both((s) => k.bar([[-1.8, 1.8, s * 0.42], [-0.9, 2.95, s * 0.42]], 0.085, 10)));
    });
    k.on('mount', [0, 0, 0], () => {
      const [x1, y] = FAJR_AT;
      for (const [z] of FAJR_TUBES) {
        tube(k, -4.3, x1, [z, y], 0.27, 0.62);
        k.mid(() => {
          for (const x of [-3.7, -1.2, 1.4]) k.paint('gun').torus(0.275, 0.03, 'x', [x, y, z], 18);
        });
      }
      // An open frame of bars below, a yoke over the tubes at both ends.
      k.paint('yellow');
      k.both((s) => k.box(5.5, 0.12, 0.14, 0.02, [-1.15, 2.96, s * 0.93]).box(5.5, 0.12, 0.14, 0.02, [-1.15, 2.96, s * 0.31]));
      k.mid(() => {
        for (const x of [-3.7, -1.2, 1.4]) k.paint('base').box(0.16, 0.3, 2.2, 0.02, [x, 3.1, 0]).both((s) => k.box(0.16, 0.5, 0.07, 0.01, [x, 3.36, s * 1.22]).box(0.16, 0.08, 0.2, 0.01, [x, 3.11, s * 1.15]));
      });
      cable(k, [[-3.8, 2.96, 0.62], [-2.6, 2.94, 0.62], [-1.2, 2.96, 0.62]], 0.03);
      k.paint('team').box(0.5, 0.03, 2.3, 0, [-2.4, y + 0.275, 0]);
      k.far(() => k.paint('sand').box(0.5, 0.2, 2.1, 0, [x1 + 0.2, y, 0]));
    });
  },
};
