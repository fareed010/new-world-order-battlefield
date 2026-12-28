/** The air defence vehicle, as each army builds it: what points at the sky tells them apart, from the side and from straight above. */

import type { Kit, P3 } from '../kit';
import { TANK_LOOK, VEHICLE_SCALE, hull, plan, type HullPlan } from './armour';
import { openHatch, truckCab } from './cabins';
import type { ByArmy, UnitModel } from './model';
import { aerial, beacon, grille, hatch, runningGear, sight, smokeTubes, tailLamp, tyre } from './parts';
import { cab, chassis } from './wheeled';

const BASE = {
  scale: VEHICLE_SCALE,
  elevation: [-5, 70],
  lob: 0,
  recoil: 0,
  kick: 0.5,
  boom: [2.1, 0.8],
  swayY: 1,
  look: TANK_LOOK,
} as const satisfies Partial<UnitModel>;

/** Round tubes with their caps, muzzles at `x1`. */
function tubes(k: Kit, x0: number, x1: number, r: number, at: readonly (readonly [y: number, z: number])[]): void {
  for (const [y, z] of at) {
    k.paint('camo').cyl(r, x1 - x0, 'x', k.lod === 0 ? 16 : 8, [(x0 + x1) / 2, y, z]);
    k.mid(() => k.paint('white').cyl(r * 0.84, 0.03, 'x', 12, [x1 + 0.01, y, z]).paint('dark').cyl(r * 1.08, 0.08, 'x', 12, [x0 + (x1 - x0) * 0.75, y, z]));
  }
}

/** A long automatic gun: sleeve, barrel, flash cone. */
function longGun(k: Kit, x0: number, x1: number, y: number, z: number, r: number): void {
  k.paint('gun').cyl(r * 1.7, (x1 - x0) * 0.35, 'x', 12, [x0 + (x1 - x0) * 0.17, y, z]).cyl(r, x1 - x0, 'x', 10, [(x0 + x1) / 2, y, z]);
  k.mid(() => k.cyl(r * 1.9, 0.22, 'x', 12, [x1 - 0.11, y, z]));
}

/** A flat radar face, looking along +X from `p` once turned by `yaw`. */
function radarFace(k: Kit, p: P3, yaw: number, w: number, h: number): void {
  k.at(p, () => {
    k.paint('camo').box(0.12, h, w, 0.02);
    k.paint('navalDark').box(0.02, h * 0.82, w * 0.82, 0.01, [0.065, 0, 0]);
  }, 0, yaw, 0.12);
}

// ---------------------------------------------------------------------------

/** Tall eight-wheeled carrier: a small turret, a box of missiles on its flank, a radar plate on each corner. */
const stout: UnitModel = {
  ...BASE,
  motion: 'wheeled',
  turret: [-0.9, 2.05, 0],
  trunnion: [-0.9, 2.62, 0],
  muzzles: [[0.05, 2.72, -0.92]],
  eye: [-1.2, 3.36, 0.35],
  stance: [2.25, 1.15],
  radius: 4.6,
  build(k) {
    k.both((s) => [2.35, 1.1, -0.85, -2.1].forEach((x, i) => tyre(k, x, s * 1.12, 0.56, 0.4, s, i < 2)));
    k.paint('camo').side([[3.5, 1.12], [3.3, 1.42], [1.9, 2.05], [-3.4, 2.05], [-3.5, 0.95], [-3.1, 0.62], [2.5, 0.62]], 0.9, 0.05);
    k.side([[3.2, 1.3], [1.85, 2.03], [-3.38, 2.03], [-3.46, 1.2]], 1.36, 0.05);
    k.mid(() => {
      k.both((s) => k.paint('camo').box(2.1, 0.42, 0.16, 0.03, [-1.8, 1.62, s * 1.4]).box(1.2, 0.3, 0.14, 0.03, [0.6, 1.6, s * 1.4]));
      grille(k, [1.2, 2.06, -0.7], 0.9, 0.9, 8);
      hatch(k.paint('camo'), 1.25, 2.05, 0.7, 0.29, 3);
      k.paint('camo').box(0.1, 0.95, 1.5, 0.03, [-3.5, 1.35, 0]);
    });
    k.both((s) => tailLamp(k, [-3.42, 1.7, s * 1.1]));
    k.both((s) => k.paint('team').box(0.8, 0.22, 0.012, 0, [-1.6, 1.62, s * 1.487]));
    // The radar's four faces stand on the hull and look every way at once.
    for (const [x, z, yaw] of [[1.0, 1.02, -0.8], [1.0, -1.02, 0.8], [-3.0, 1.02, -2.35], [-3.0, -1.02, 2.35]] as const) radarFace(k, [x, 2.36, z], yaw, 0.62, 0.6);
    k.on('turret', stout.turret!, () => {
      k.paint('dark').cyl(0.75, 0.1, 'y', 22, [-0.9, 2.08, 0]);
      k.paint('camo').stack([
        { y: 2.12, ring: plan([[-0.05, 0.4], [-0.3, 0.68], [-1.6, 0.68], [-1.8, 0.5]]) },
        { y: 2.8, ring: plan([[-0.25, 0.36], [-0.42, 0.58], [-1.55, 0.58], [-1.72, 0.44]]) },
      ], 0.03);
      k.outside(() => {
        hatch(k.paint('camo'), -1.2, 2.8, 0.3, 0.28, 5);
        sight(k, [-0.6, 2.8, -0.3], 0.34, 0.34, 0.34);
        smokeTubes(k, [-0.4, 2.45, 0.68], 1, 4);
      });
      openHatch(k, stout.eye, stout.scale);
      k.paint('team').box(0.4, 0.012, 1.0, 0, [-1.5, 2.812, 0]);
      aerial(k, [-1.7, 2.8, 0.4], 2.2);
      beacon(k, [-1.65, 2.8, -0.35], 1.4);
    });
    k.on('mount', [0, 0, 0], () => {
      longGun(k, -0.2, 1.55, 2.5, 0.12, 0.045);
      k.paint('camo').box(1.25, 0.56, 0.44, 0.03, [-0.6, 2.72, -0.92]);
      k.mid(() => k.paint('gun').box(0.2, 0.2, 0.3, 0.02, [-0.9, 2.6, -0.65]));
      tubes(k, -0.5, 0.04, 0.095, [[2.84, -1.02], [2.84, -0.81], [2.6, -1.02], [2.6, -0.81]]);
    });
  },
};

// ---------------------------------------------------------------------------

const PGZ: HullPlan = {
  length: 6.7, width: 3.2, belly: 0.46, fender: 1.0, deck: 1.6, glacis: 1.8, nose: 0.12,
  gear: { idler: [2.75, 0.72, 0.27], sprocket: [-2.8, 0.7, 0.29], road: [2.0, -2.05, 6, 0.32], z: 1.26, width: 0.48 },
};

/** Wide tracked hull: two very long barrels outside a slab of a turret, a turning radar dish behind and a small one between the guns. */
const pgz09: UnitModel = {
  ...BASE,
  motion: 'tracked',
  turret: [-0.4, 1.6, 0],
  trunnion: [-0.5, 2.15, 0],
  recoil: 0.18,
  muzzles: [[3.35, 2.15, 1.42], [3.35, 2.15, -1.42]],
  eye: [-0.5, 3.18, 0.4],
  stance: [2.3, 1.25],
  radius: 4.8,
  build(k) {
    runningGear(k, PGZ.gear);
    hull(k, PGZ, 0.5);
    grille(k, [-2.4, 1.605, 0], 1.0, 1.7, 9);
    k.mid(() => hatch(k.paint('camo'), 1.35, 1.6, 0.75, 0.29, 3));
    k.on('turret', pgz09.turret!, () => {
      k.paint('dark').cyl(1.05, 0.08, 'y', 26, [-0.4, 1.63, 0]);
      k.paint('camo').stack([
        { y: 1.66, ring: plan([[1.1, 0.7], [0.9, 1.1], [-1.7, 1.12], [-1.95, 0.95]]) },
        { y: 2.62, ring: plan([[0.6, 0.62], [0.45, 0.94], [-1.65, 0.98], [-1.85, 0.84]]) },
      ], 0.035);
      k.outside(() => {
        hatch(k.paint('camo'), -0.5, 2.62, 0.4, 0.29, 5);
        hatch(k.paint('camo'), -0.55, 2.62, -0.4, 0.28, 3);
      });
      openHatch(k, pgz09.eye, pgz09.scale);
      // The tracking dish between the guns, and the wide search dish on its post.
      k.outside(() => k.paint('white').cyl(0.32, 0.14, 'x', 20, [0.62, 2.5, 0]));
      k.paint('gun').cyl(0.1, 0.66, 'y', 10, [-1.55, 2.9, 0]);
      k.at([-1.55, 3.45, 0], () => {
        k.paint('camo').box(0.16, 0.62, 1.9, 0.05);
        k.mid(() => k.paint('navalDark').box(0.03, 0.5, 1.72, 0.01, [0.09, 0, 0]));
      }, 0, 0, 0.15);
      k.paint('team').box(0.5, 0.012, 1.7, 0, [-1.05, 2.632, 0]);
      k.both((s) => k.paint('team').box(0.7, 0.24, 0.012, 0, [-1.0, 2.15, s * 1.07]));
      k.outside(() => k.both((s) => smokeTubes(k, [0.75, 2.05, s * 1.02], s, 4)));
      aerial(k, [-1.75, 2.62, 0.75], 2.3);
      beacon(k, [-1.2, 2.63, 0.75], 1.4);
    });
    k.on('mount', [0, 0, 0], () => {
      k.paint('gun').cyl(0.16, 2.5, 'z', 14, [-0.5, 2.15, 0]);
      k.both((s) => {
        k.paint('camo').box(1.5, 0.5, 0.42, 0.05, [-0.45, 2.15, s * 1.4]);
        longGun(k, 0.25, 3.35, 2.15, s * 1.42, 0.06);
      });
    });
  },
};

// ---------------------------------------------------------------------------

const STORMER: HullPlan = {
  length: 5.3, width: 2.7, belly: 0.42, fender: 0.92, deck: 1.62, glacis: 1.5, nose: 0.1,
  gear: { idler: [-2.25, 0.68, 0.25], sprocket: [2.2, 0.72, 0.26], road: [1.5, -1.75, 6, 0.3], z: 1.08, width: 0.42 },
};

/** A small tracked box with eight darts on its roof, four a side, and an eye between them. No radar. */
const stormer: UnitModel = {
  ...BASE,
  motion: 'tracked',
  turret: [-1.0, 1.95, 0],
  trunnion: [-1.0, 2.55, 0],
  muzzles: [[0.0, 2.6, 0.62], [0.0, 2.6, -0.62]],
  eye: [0.55, 2.4, 0.45],
  eyeOn: 'hull',
  stance: [2.1, 1.05],
  radius: 3.8,
  build(k) {
    runningGear(k, STORMER.gear);
    hull(k, STORMER, 0.35);
    // The body of the carrier stands higher than its bow.
    k.paint('camo').side([[1.05, 1.6], [0.8, 1.95], [-2.5, 1.95], [-2.6, 1.6]], 1.2, 0.04);
    k.mid(() => {
      k.both((s) => k.paint('camo').box(1.6, 0.36, 0.22, 0.03, [-1.4, 1.75, s * 1.27]));
      grille(k, [1.6, 1.5, -0.6], 0.6, 0.7, 7);
      k.paint('camo').box(0.08, 0.9, 1.2, 0.03, [-2.66, 1.3, 0]);
    });
    k.outside(() => {
      hatch(k.paint('camo'), 0.55, 1.96, 0.45, 0.28, 5);
      k.both((s) => smokeTubes(k, [0.85, 1.75, s * 1.1], s, 4));
    });
    openHatch(k, stormer.eye, stormer.scale);
    k.both((s) => k.paint('team').box(0.8, 0.22, 0.012, 0, [-1.4, 1.75, s * 1.387]));
    k.paint('team').box(0.5, 0.012, 1.6, 0, [-2.15, 1.962, 0]);
    aerial(k, [-2.4, 1.95, 0.95], 2.2);
    beacon(k, [-2.3, 1.96, -0.9], 1.4);
    k.on('turret', stormer.turret!, () => {
      k.paint('dark').cyl(0.6, 0.14, 'y', 22, [-1.0, 2.0, 0]);
      k.paint('camo').box(0.8, 0.5, 0.56, 0.05, [-1.0, 2.3, 0]);
      sight(k, [-0.75, 2.55, 0], 0.4, 0.36, 0.42);
    });
    k.on('mount', [0, 0, 0], () => {
      k.both((s) => {
        k.paint('base').box(0.9, 0.12, 0.7, 0.02, [-0.95, 2.5, s * 0.62]);
        for (const x of [-1.35, -0.55]) k.box(0.1, 0.62, 0.7, 0.02, [x, 2.62, s * 0.62]);
        const [a, b] = [s * 0.45, s * 0.79];
        tubes(k, -1.75, 0, 0.145, [[2.78, a], [2.78, b], [2.44, a], [2.44, b]]);
      });
    });
  },
};

// ---------------------------------------------------------------------------

/** A long eight-wheeled lorry: six fat tubes and twin guns on either side of its turret, a round eye in front, a flat radar over all. */
const pantsir: UnitModel = {
  ...BASE,
  // As long as a railway wagon: smaller, like the other long lorries.
  scale: 0.09,
  motion: 'wheeled',
  turret: [-2.5, 1.7, 0],
  trunnion: [-2.7, 2.7, 0],
  muzzles: [[-0.55, 2.95, 1.35], [-0.55, 2.95, -1.35]],
  eye: [3.9, 2.75, -0.6],
  eyeOn: 'hull',
  boom: [2.3, 0.95],
  stance: [3.4, 1.2],
  radius: 5.6,
  build(k) {
    chassis(k, 4.6, -5.1, [3.55, 2.05, -2.4, -3.9], 0.64, 1.22, 2);
    k.outside(() => {
      cab(k, 5.1, 1.18, 2.1, 1.42, 1.7);
      hatch(k.paint('camo'), 3.7, 2.87, 0.55, 0.3, 0);
    });
    truckCab(k, pantsir.eye, pantsir.scale, { right: 1.85 });
    k.paint('camo').box(7.8, 0.34, 2.4, 0.04, [-1.1, 1.42, 0]).box(1.7, 1.15, 2.5, 0.07, [1.85, 2.0, 0]);
    k.mid(() => {
      grille(k, [1.85, 2.59, 0], 1.0, 1.7, 9);
      k.both((s) => k.paint('base').box(1.7, 0.6, 0.5, 0.06, [0.2, 1.0, s * 1.05]).paint('gun').box(0.2, 0.8, 0.2, 0.03, [-5.0, 0.95, s * 1.05]));
    });
    k.both((s) => tailLamp(k, [-5.05, 1.35, s * 0.85]));
    k.outside(() => k.paint('team').box(0.75, 0.012, 1.9, 0, [3.6, 2.887, 0]));
    k.both((s) => k.paint('team').box(0.9, 0.24, 0.012, 0, [1.85, 2.15, s * 1.257]));
    k.outside(() => beacon(k, [4.35, 2.88, 0.9], 1.6));
    aerial(k, [3.1, 2.88, -1.2], 2.4);
    k.on('turret', pantsir.turret!, () => {
      k.paint('dark').cyl(0.95, 0.12, 'y', 26, [-2.5, 1.66, 0]);
      k.paint('camo').stack([
        { y: 1.72, ring: plan([[-1.55, 0.5], [-1.8, 0.8], [-3.5, 0.8], [-3.7, 0.6]]) },
        { y: 3.15, ring: plan([[-1.8, 0.42], [-1.95, 0.62], [-3.45, 0.62], [-3.6, 0.5]]) },
      ], 0.04);
      k.paint('white').cyl(0.42, 0.18, 'x', 22, [-1.58, 2.75, 0]);
      k.at([-3.35, 3.54, 0], () => {
        k.paint('camo').box(0.22, 0.85, 1.9, 0.04);
        k.mid(() => k.paint('navalDark').box(0.03, 0.72, 1.74, 0.01, [0.125, 0, 0]));
      }, 0, 0, 0.18);
      k.paint('team').box(0.5, 0.012, 1.1, 0, [-2.6, 3.162, 0]);
    });
    k.on('mount', [0, 0, 0], () => {
      k.both((s) => {
        k.paint('base').box(1.0, 0.7, 0.5, 0.04, [-2.7, 2.6, s * 0.95]);
        const [a, b, c] = [s * 1.18, s * 1.45, s * 1.72];
        tubes(k, -3.75, -0.6, 0.125, [[3.08, a], [3.08, b], [3.08, c], [2.8, a], [2.8, b], [2.8, c]]);
        for (const y of [2.42, 2.24]) longGun(k, -2.5, 0.25, y, s * 1.02, 0.04);
      });
    });
  },
};

// ---------------------------------------------------------------------------

/** A light four-wheeled truck: a bare rack of four tubes on the bed and a camera ball on a post. */
const majid: UnitModel = {
  ...BASE,
  motion: 'wheeled',
  nimble: 1.2,
  turret: [-1.35, 1.35, 0],
  trunnion: [-1.45, 2.15, 0],
  muzzles: [[-0.2, 2.2, 0.55], [-0.2, 2.2, -0.55]],
  eye: [1.35, 2.08, -0.45],
  eyeOn: 'hull',
  boom: [1.9, 0.75],
  stance: [1.75, 0.95],
  radius: 3.4,
  build(k) {
    chassis(k, 2.5, -2.8, [1.75, -1.75], 0.5, 0.95, 1);
    k.outside(() => cab(k, 2.75, 0.92, 1.95, 1.08, 1.35));
    truckCab(k, majid.eye, majid.scale);
    k.paint('camo').box(3.5, 0.16, 2.1, 0.03, [-1.05, 1.12, 0]);
    k.both((s) => {
      k.paint('camo').box(3.4, 0.34, 0.08, 0.02, [-1.05, 1.34, s * 1.02]);
      k.paint('team').box(0.8, 0.2, 0.012, 0, [-0.3, 1.34, s * 1.067]);
      tailLamp(k, [-2.82, 1.12, s * 0.8]);
    });
    k.mid(() => k.paint('gun').bar([[0.7, 1.2, 0.95], [0.7, 2.35, 0.9], [0.7, 2.35, -0.9], [0.7, 1.2, -0.95]], 0.035, 6));
    k.outside(() => k.paint('team').box(0.6, 0.012, 1.4, 0, [1.5, 2.277, 0]));
    k.outside(() => beacon(k, [2.1, 2.27, 0.7], 1.4));
    aerial(k, [0.95, 2.27, -0.9], 2.2);
    k.on('turret', majid.turret!, () => {
      k.paint('gun').cyl(0.4, 0.16, 'y', 20, [-1.35, 1.28, 0]).cyl(0.12, 1.3, 'y', 12, [-1.35, 1.92, 0]);
      k.paint('dark').cyl(0.17, 0.3, 'y', 16, [-1.35, 2.62, 0]);
      k.mid(() => k.paint('glass').cyl(0.09, 0.03, 'x', 12, [-1.18, 2.64, 0]));
    });
    k.on('mount', [0, 0, 0], () => {
      k.paint('base').box(0.5, 0.12, 1.6, 0.02, [-1.45, 2.05, 0]);
      k.both((s) => {
        tubes(k, -2.45, -0.2, 0.13, [[2.34, s * 0.55], [2.05, s * 0.55]]);
        k.mid(() => k.paint('base').box(0.1, 0.66, 0.34, 0.02, [-0.8, 2.2, s * 0.55]).box(0.1, 0.66, 0.34, 0.02, [-1.95, 2.2, s * 0.55]));
      });
    });
  },
};

export const airGuard: ByArmy = { usa: stout, china: pgz09, united_kingdom: stormer, russia: pantsir, iran: majid };
