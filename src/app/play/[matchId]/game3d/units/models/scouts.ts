/**
 * The scout car of each army: a tall one with a bed behind its cab, one long body from a flat nose to a sloping tail, an open one
 * with its gun on a frame, a square van behind a bonnet, and a little open jeep with a missile tube. Each has a gunner in a ring; the
 * player who rides along looks out from there.
 */

import type { Kit, P3 } from '../kit';
import { ringGun } from './cabins';
import type { UnitModel } from './model';
import { aerial, ammoBox, backpack, beacon, grille, hatch, headLamp, jerryCan, machineGun, roll, sight, smokeTubes, tailLamp, tyre } from './parts';
import { crewman, seat, strut } from './wheeled';

const LOOK = { blotch: 0.6, panel: 1.1, panelStrength: 0.22, dust: 1.0 };

/** What all five do alike. */
const SCOUT = {
  motion: 'wheeled',
  elevation: [-12, 45],
  lob: 0,
  recoil: 0.05,
  kick: 0.25,
  boom: [1.55, 0.6],
  swayY: 0.6,
  look: LOOK,
} as const satisfies Partial<UnitModel>;

/** Where everything about a gun ring stands, from the middle of the ring on the roof. */
const ring = (x: number, y: number) =>
  ({
    turret: [x, y, 0],
    trunnion: [x + 0.2, y + 0.32, 0],
    muzzles: [[x + 1.6, y + 0.34, 0]],
    eye: [x - 0.45, y + 0.7, 0],
  }) as const satisfies Partial<UnitModel>;

type Shield = 'none' | 'plate' | 'tub';

/** The ring with its gunner and machine gun. `shield`: none, a plate before the gun, or walls all round as high as his chin. */
function gunRing(k: Kit, m: UnitModel, shield: Shield, length = 1.7): void {
  const [x, y] = m.turret!;
  k.on('turret', [x, y, 0], () => {
    k.paint('gun').torus(0.4, 0.035, 'y', [x, y + 0.03, 0], 22);
    k.mid(() => k.bar([[x + 0.33, y + 0.06, 0], [x + 0.2, y + 0.24, 0]], 0.035, 8));
    k.outside(() => crewman(k, [x - 0.2, y - 0.34, 0], 0.34));
    if (shield === 'tub') {
      // Seen from within, the front wall is out of the way of the gun and lower than the eye.
      const walls = (top: number) => {
        k.both((s) => k.plate([[x + 0.5, y, s * 0.52], [x + 0.5, y + top, s * 0.5], [x - 0.6, y + top, s * 0.5], [x - 0.6, y, s * 0.52]], 0.05));
        k.both((s) => k.plate([[x + 0.5, y, s * 0.52], [x + 0.66, y, s * 0.16], [x + 0.66, y + top * 0.92, s * 0.16], [x + 0.5, y + top, s * 0.5]], 0.05));
      };
      k.outside(() => {
        k.paint('camo');
        walls(0.62);
        k.mid(() => k.paint('glass').both((s) => k.plate([[x + 0.3, y + 0.3, s * 0.54], [x + 0.3, y + 0.54, s * 0.53], [x - 0.35, y + 0.54, s * 0.53], [x - 0.35, y + 0.3, s * 0.54]], 0.03)));
      });
      k.within(() => {
        k.paint('camo');
        walls(0.28);
      });
    }
  });
  k.on('mount', [0, 0, 0], () => {
    if (shield === 'plate') {
      const plate = (top: number) => k.both((s) => k.plate([[x + 0.46, y + 0.08, s * 0.08], [x + 0.36, y + 0.08, s * 0.5], [x + 0.32, y + top, s * 0.44], [x + 0.42, y + top, s * 0.08]], 0.03));
      k.paint('camo');
      k.outside(() => plate(0.72));
      k.within(() => plate(0.36));
    }
    ringGun(k, m.eye, m.scale);
  });
  k.on('barrel', [0, 0, 0], () => machineGun(k, [x + 0.25, y + 0.32, 0], length));
}

/** Four wheels with their arms. */
function wheels(k: Kit, front: number, rear: number, r: number, z: number, width: number, top: number): void {
  k.both((s) => {
    for (const [x, steers] of [[front, true], [rear, false]] as const) {
      tyre(k, x, s * z, r, width, s, steers);
      strut(k, x, r, s * 0.38, s * (z - width * 0.4), top);
    }
  });
}

/** Lamps, painted marks and lines that every one has somewhere. */
function lamps(k: Kit, front: P3, r: number, back: P3): void {
  k.both((s) => headLamp(k, [front[0], front[1], s * front[2]], r));
  k.both((s) => tailLamp(k, [back[0], back[1], s * back[2]]));
}

// ---------------------------------------------------------------------------
// United States: JLTV
// ---------------------------------------------------------------------------

/** High on its wheels over a keel, a square cab in the middle, a flat bed behind it and a walled gunner on top. */
export const jltv: UnitModel = {
  ...SCOUT,
  ...ring(-0.05, 2.7),
  scale: 0.109,
  stance: [1.65, 0.98],
  radius: 3.1,
  hull: [-2.72, 2.8, 1.2],
  build(k) {
    const [wf, wr, r] = [1.72, -1.75, 0.55];
    wheels(k, wf, wr, r, 0.99, 0.38, 1.2);
    k.paint('camo');
    // The keel that throws a blast aside.
    k.loft([
      [[2.2, 0.72, -0.14], [2.2, 0.72, 0.14], [2.2, 1.05, 0.62], [2.2, 1.05, -0.62]],
      [[-2.55, 0.72, -0.14], [-2.55, 0.72, 0.14], [-2.55, 1.05, 0.62], [-2.55, 1.05, -0.62]],
    ]);
    // Bonnet, falling to a square snout.
    k.side([[2.66, 0.86], [2.68, 1.28], [2.5, 1.42], [1.0, 1.62], [1.0, 0.9]], 0.66, 0.05);
    k.outside(() => {
      k.stack([
        { y: 0.92, ring: [[1.08, 0.9], [1.08, -0.9], [-0.92, -0.94], [-0.92, 0.94]] },
        { y: 1.66, ring: [[1.12, 1.04], [1.12, -1.04], [-0.96, -1.06], [-0.96, 1.06]] },
        { y: 2.7, ring: [[0.72, 0.86], [0.72, -0.86], [-0.9, -0.88], [-0.9, 0.88]] },
      ], 0.05);
    });
    k.within(() => k.box(1.55, 0.06, 1.7, 0.02, [-0.1, 2.67, 0]));
    // The bed and its boards.
    k.box(1.72, 0.34, 2.1, 0.04, [-1.79, 1.16, 0]);
    k.mid(() => {
      k.both((s) => k.box(1.7, 0.16, 0.06, 0.02, [-1.79, 1.4, s * 1.02]));
      k.box(0.06, 0.16, 2.06, 0.02, [-2.64, 1.4, 0]);
      k.outside(() => {
        k.both((s) => {
          k.paint('glass').plate([[1.09, 1.8, s * 0.06], [0.8, 2.54, s * 0.06], [0.8, 2.54, s * 0.74], [1.09, 1.8, s * 0.88]], 0.05);
          k.plate([[0.8, 1.84, s * 1.025], [0.6, 2.46, s * 0.92], [0.12, 2.46, s * 0.92], [0.12, 1.84, s * 1.025]], 0.04);
          k.plate([[-0.1, 1.84, s * 1.03], [-0.1, 2.46, s * 0.925], [-0.72, 2.46, s * 0.925], [-0.72, 1.84, s * 1.035]], 0.04);
          k.paint('camo').box(0.05, 0.7, 0.04, 0.01, [0.01, 1.3, s * 1.0]);
        });
      });
      k.paint('camo').both((s) => {
        k.arch(wf, r, r + 0.17, s * 0.62, s * 1.19, 12, 168, 0.06);
        k.arch(wr, r, r + 0.17, s * 0.62, s * 1.19, 12, 168, 0.06);
        k.box(1.7, 0.08, 0.26, 0.02, [-0.02, 0.92, s * 1.02]);
      });
      k.paint('dark').box(0.04, 0.3, 0.9, 0.01, [2.67, 1.08, 0]);
      k.paint('base').box(0.18, 0.24, 1.9, 0.04, [2.7, 0.78, 0]);
      k.at([1.75, 1.53, 0], () => grille(k, [0, 0.01, 0], 0.8, 0.8, 7), 0, 0, -0.13);
      k.fine(() => {
        k.paint('base');
        for (let i = 0; i < 6; i++) k.box(0.04, 0.28, 0.03, 0.005, [2.69, 1.08, -0.4 + i * 0.16]);
        k.paint('gun').both((s) => {
          k.bar([[0.95, 1.7, s * 1.02], [1.05, 1.82, s * 1.18]], 0.014).box(0.05, 0.3, 0.16, 0.02, [1.05, 1.92, s * 1.12]);
          k.box(0.16, 0.03, 0.03, 0.005, [0.22, 1.6, s * 1.06]).box(0.16, 0.03, 0.03, 0.005, [-0.65, 1.6, s * 1.07]);
          k.torus(0.07, 0.02, 'x', [2.8, 0.74, s * 0.55], 12);
        });
      });
    });
    k.paint('rubber').cyl(0.5, 0.3, 'y', 20, [-1.55, 1.46, 0.38]).paint('base').cyl(0.24, 0.33, 'y', 14, [-1.55, 1.46, 0.38]);
    k.loss(1, () => {
      ammoBox(k, [-1.35, 1.32, -0.6]);
      ammoBox(k, [-1.65, 1.32, -0.6]);
      roll(k, [-2.35, 1.45, -0.4], 1.0, 0.13);
    });
    lamps(k, [2.68, 1.12, 0.58], 0.1, [-2.66, 1.2, 0.85]);
    k.paint('team').box(0.62, 0.012, 1.0, 0, [1.2, 1.605, 0]);
    k.both((s) => k.paint('team').box(0.9, 0.2, 0.012, 0, [-1.79, 1.17, s * 1.056]));
    beacon(k, [-0.78, 2.7, -0.68], 1.2);
    aerial(k, [-0.8, 2.7, 0.7], 2.2);
    gunRing(k, jltv, 'tub');
  },
};

// ---------------------------------------------------------------------------
// China: Mengshi CSK-181
// ---------------------------------------------------------------------------

/** One long body with hardly a bonnet: a flat nose, a roof as long as the car, a tail that slopes to a spare wheel. */
export const mengshi: UnitModel = {
  ...SCOUT,
  ...ring(-0.15, 2.06),
  scale: 0.104,
  stance: [1.75, 1.0],
  radius: 3.2,
  hull: [-2.98, 2.72, 1.24],
  build(k) {
    const [wf, wr, r] = [1.75, -1.7, 0.53];
    wheels(k, wf, wr, r, 1.02, 0.4, 1.1);
    k.paint('camo');
    k.side([[2.6, 0.74], [2.5, 0.56], [-2.35, 0.56], [-2.6, 0.8], [-2.6, 1.1], [2.6, 1.1]], 0.7, 0.04);
    // Shoulders as wide as the wheels, nose to tail.
    k.stack([
      { y: 1.02, ring: [[2.62, 0.98], [2.62, -0.98], [-2.66, -1.02], [-2.66, 1.02]] },
      { y: 1.3, ring: [[2.66, 1.06], [2.66, -1.06], [-2.68, -1.08], [-2.68, 1.08]] },
      { y: 1.44, ring: [[2.44, 1.0], [2.44, -1.0], [-2.6, -1.06], [-2.6, 1.06]] },
    ], 0.04);
    k.outside(() => {
      k.stack([
        { y: 1.42, ring: [[1.62, 1.0], [1.62, -1.0], [-2.6, -1.04], [-2.6, 1.04]] },
        { y: 2.06, ring: [[0.86, 0.84], [0.86, -0.84], [-1.55, -0.86], [-1.55, 0.86]] },
      ], 0.05);
    });
    k.within(() => k.box(2.3, 0.06, 1.7, 0.02, [-0.35, 2.03, 0]));
    k.mid(() => {
      k.outside(() => {
        k.both((s) => {
          k.paint('glass').plate([[1.55, 1.5, s * 0.05], [0.98, 1.97, s * 0.05], [0.98, 1.97, s * 0.76], [1.55, 1.5, s * 0.88]], 0.04);
          k.plate([[1.18, 1.52, s * 1.0], [0.72, 1.95, s * 0.885], [0.1, 1.95, s * 0.885], [0.1, 1.52, s * 1.0]], 0.035);
          k.plate([[-0.08, 1.52, s * 1.0], [-0.08, 1.95, s * 0.885], [-0.9, 1.95, s * 0.89], [-0.9, 1.52, s * 1.01]], 0.035);
          k.plate([[-1.15, 1.52, s * 1.015], [-1.15, 1.92, s * 0.9], [-1.5, 1.92, s * 0.9], [-1.95, 1.52, s * 1.02]], 0.035);
        });
        // Slats across the sloping tail.
        k.paint('base');
        for (let i = 0; i < 5; i++) k.box(0.06, 0.05, 1.5, 0.01, [-1.75 - i * 0.16, 1.965 - i * 0.098, 0]);
      });
      k.paint('camo').both((s) => {
        for (const x of [wf, wr]) k.arch(x, r, r + 0.16, s * 0.66, s * 1.23, 14, 166, 0.05);
        k.box(1.75, 0.1, 0.26, 0.02, [0.02, 0.66, s * 1.04]);
        for (const x of [-0.5, 0.6]) k.box(0.1, 0.08, 0.4, 0.01, [x, 0.67, s * 0.84]);
      });
      // The face: one dark band with the lamps at its ends, a bumper as deep as a step.
      k.paint('dark').box(0.05, 0.2, 1.5, 0.02, [2.66, 1.22, 0]);
      k.paint('base').box(0.24, 0.3, 2.2, 0.05, [2.58, 0.78, 0]);
      k.at([2.02, 1.44, 0], () => grille(k, [0, 0, 0], 0.5, 1.1, 6));
      k.fine(() => {
        k.paint('gun').both((s) => {
          k.bar([[1.3, 1.6, s * 0.98], [1.42, 1.7, s * 1.16]], 0.014).box(0.05, 0.28, 0.16, 0.02, [1.42, 1.8, s * 1.14]);
          for (const x of [0.02, -1.0]) k.box(0.16, 0.03, 0.03, 0.005, [x, 1.35, s * 1.085]);
          k.box(0.05, 0.18, 0.16, 0.02, [2.72, 0.76, s * 0.6]);
        });
      });
    });
    k.paint('rubber').cyl(0.44, 0.3, 'x', 20, [-2.83, 1.22, 0]).paint('base').cyl(0.2, 0.32, 'x', 14, [-2.83, 1.22, 0]);
    lamps(k, [2.68, 1.22, 0.86], 0.09, [-2.7, 1.2, 0.9]);
    k.outside(() => smokeTubes(k, [0.62, 2.12, 0.7], 1, 3));
    k.outside(() => smokeTubes(k, [0.62, 2.12, -0.7], -1, 3));
    k.paint('team').box(0.5, 0.012, 1.3, 0, [-1.12, 2.068, 0]);
    k.both((s) => k.paint('team').box(1.2, 0.2, 0.012, 0, [0.0, 1.22, s * 1.052]));
    beacon(k, [-1.42, 2.06, -0.6], 1.2);
    aerial(k, [-1.42, 2.06, 0.66], 2.2);
    aerial(k, [-1.42, 2.06, -0.72], 1.6);
    gunRing(k, mengshi, 'plate');
  },
};

// ---------------------------------------------------------------------------
// United Kingdom: Jackal 2
// ---------------------------------------------------------------------------

/** No roof at all: a long low nose, two seats in the open, the gun on a frame behind them, bags hung on every side. */
export const jackal2: UnitModel = {
  ...SCOUT,
  ...ring(-0.85, 2.02),
  scale: 0.107,
  stance: [1.75, 0.95],
  radius: 3.1,
  hull: [-2.7, 2.85, 1.12],
  build(k) {
    const [wf, wr, r] = [1.7, -1.7, 0.52];
    wheels(k, wf, wr, r, 0.93, 0.36, 1.1);
    k.paint('camo');
    k.side([[2.7, 0.8], [2.5, 0.6], [-2.5, 0.6], [-2.62, 0.8], [-2.62, 1.02], [2.7, 1.02]], 0.6, 0.04);
    // The nose is a tray with a sloping lid; the engine lies at the back.
    k.side([[2.76, 0.92], [2.72, 1.12], [2.4, 1.24], [0.78, 1.4], [0.78, 0.96]], 0.74, 0.05);
    k.side([[-1.2, 0.98], [-1.2, 1.4], [-2.55, 1.34], [-2.62, 1.0]], 0.78, 0.05);
    k.both((s) => k.box(2.0, 0.5, 0.1, 0.03, [-0.2, 1.12, s * 0.8]));
    k.box(2.0, 0.08, 1.5, 0.01, [-0.2, 0.96, 0]);
    k.mid(() => {
      k.both((s) => {
        k.paint('camo');
        for (const x of [wf, wr]) k.arch(x, r, r + 0.14, s * 0.6, s * 1.11, 18, 162, 0.05);
        // Low doors of plate, a pane before each seat.
        k.box(0.95, 0.36, 0.05, 0.02, [0.12, 1.42, s * 0.84]);
        k.outside(() => k.paint('glass').plate([[0.82, 1.42, s * 0.08], [0.66, 1.78, s * 0.08], [0.66, 1.78, s * 0.66], [0.82, 1.42, s * 0.7]], 0.04));
      });
      k.paint('dark').box(0.16, 0.2, 1.3, 0.04, [0.66, 1.34, 0]).box(0.04, 0.16, 1.0, 0.01, [2.74, 1.02, 0]);
      grille(k, [-1.95, 1.39, 0], 0.9, 1.1, 8);
      k.paint('gun').bar([[2.66, 0.66, -0.7], [2.82, 0.7, -0.7], [2.8, 1.18, -0.62], [2.8, 1.18, 0.62], [2.82, 0.7, 0.7], [2.66, 0.66, 0.7]], 0.035, 7);
      k.fine(() => {
        k.paint('dark').torus(0.18, 0.018, 'x', [0.44, 1.46, 0.36], 16);
        k.paint('gun').cyl(0.08, 0.5, 'z', 12, [2.74, 0.7, 0]);
      });
    });
    // The frame that carries the ring, over the gunner's stand.
    k.paint('gun').both((s) => {
      k.bar([[-0.35, 1.36, s * 0.78], [-0.42, 1.98, s * 0.5], [-1.3, 1.98, s * 0.5], [-1.42, 1.36, s * 0.76]], 0.045, 8);
      k.mid(() => k.bar([[-0.42, 1.98, 0.5], [-0.42, 1.98, -0.5]], 0.04, 7).bar([[-1.3, 1.98, 0.5], [-1.3, 1.98, -0.5]], 0.04, 7));
    });
    seat(k, [0.05, 0.98, -0.38]);
    seat(k, [0.05, 0.98, 0.38]);
    k.outside(() => {
      crewman(k, [0.05, 1.08, 0.38], 0.36);
      crewman(k, [0.05, 1.08, -0.38], 0.4);
    });
    // The other gun, before the commander's seat.
    k.outside(() => machineGun(k, [0.86, 1.7, -0.62], 1.1));
    k.mid(() => k.outside(() => k.paint('gun').bar([[0.76, 1.4, -0.62], [0.86, 1.66, -0.62]], 0.03, 6)));
    k.loss(1, () => {
      k.both((s) => {
        k.paint('canvas').box(0.95, 0.42, 0.24, 0.1, [-1.72, 1.6, s * 0.62]);
        k.paint('sand').box(0.62, 0.34, 0.2, 0.08, [-0.62, 1.34, s * 0.95]);
      });
      roll(k, [-2.45, 1.48, 0], 1.3, 0.15);
      backpack(k, [-2.05, 1.42, 0], Math.PI);
      k.paint('canvas');
      jerryCan(k, [2.05, 1.27, 0.5], Math.PI / 2);
      k.paint('canvas');
      jerryCan(k, [2.05, 1.27, 0.24], Math.PI / 2);
    });
    lamps(k, [2.76, 1.06, 0.58], 0.09, [-2.62, 1.14, 0.62]);
    k.paint('team').at([1.45, 1.338, -0.1], () => k.box(0.72, 0.014, 0.9, 0), 0, 0, -0.1);
    k.both((s) => k.paint('team').box(0.62, 0.2, 0.012, 0, [0.12, 1.12, s * 0.856]));
    beacon(k, [-1.3, 2.02, 0.5], 1.1);
    aerial(k, [-2.5, 1.36, -0.66], 2.2);
    aerial(k, [-2.5, 1.36, 0.66], 2.2);
    gunRing(k, jackal2, 'none', 1.75);
  },
};

// ---------------------------------------------------------------------------
// Russia: Tigr-M
// ---------------------------------------------------------------------------

/** A tall square van with upright walls, a narrow bonnet between square wings before it, two lids on its roof. */
export const tigrM: UnitModel = {
  ...SCOUT,
  ...ring(-0.3, 2.42),
  scale: 0.106,
  stance: [1.6, 0.92],
  radius: 3.1,
  hull: [-2.62, 2.86, 1.13],
  build(k) {
    const [wf, wr, r] = [1.72, -1.62, 0.53];
    wheels(k, wf, wr, r, 0.93, 0.36, 1.1);
    k.paint('camo');
    k.side([[2.6, 0.8], [2.4, 0.62], [-2.4, 0.62], [-2.55, 0.8], [-2.55, 1.1], [2.6, 1.1]], 0.62, 0.04);
    // Bonnet, and the wings lower beside it.
    k.side([[2.72, 0.9], [2.72, 1.4], [2.55, 1.5], [0.98, 1.6], [0.98, 0.9]], 0.56, 0.04);
    k.both((s) => k.box(1.62, 0.16, 0.48, 0.04, [1.86, 1.2, s * 0.84]));
    const [x0, x1] = [-2.56, 1.02];
    k.outside(() => k.side([[x1, 0.9], [x1 + 0.02, 1.56], [x1 - 0.32, 2.34], [x1 - 0.42, 2.42], [x0 + 0.08, 2.42], [x0, 2.34], [x0, 0.9]], 1.06, 0.05));
    k.within(() => {
      k.side([[x1, 0.9], [x1, 1.5], [x0, 1.5], [x0, 0.9]], 1.06, 0.05);
      k.box(3.0, 0.06, 2.0, 0.02, [-1.0, 2.39, 0]);
    });
    k.mid(() => {
      k.outside(() => {
        k.both((s) => {
          k.paint('glass').plate([[1.05, 1.64, s * 0.06], [0.77, 2.26, s * 0.06], [0.77, 2.26, s * 0.92], [1.05, 1.64, s * 0.96]], 0.05);
          k.plate([[0.78, 1.64, s * 1.065], [0.54, 2.18, s * 1.065], [-0.05, 2.18, s * 1.065], [-0.05, 1.64, s * 1.065]], 0.04);
          for (const x of [-0.75, -1.62]) k.plate([[x + 0.34, 1.7, s * 1.065], [x + 0.34, 2.14, s * 1.065], [x - 0.34, 2.14, s * 1.065], [x - 0.34, 1.7, s * 1.065]], 0.04);
        });
        hatch(k.paint('camo'), -1.75, 2.42, 0, 0.42, 0);
      });
      k.paint('camo').both((s) => {
        k.arch(wr, r, r + 0.15, s * 0.7, s * 1.12, 12, 168, 0.05);
        k.box(1.7, 0.08, 0.26, 0.02, [0.1, 0.89, s * 1.0]);
      });
      k.paint('dark').box(0.04, 0.34, 0.8, 0.01, [2.72, 1.16, 0]);
      k.paint('base').box(0.24, 0.26, 2.0, 0.04, [2.72, 0.76, 0]);
      k.at([1.8, 1.55, 0], () => grille(k, [0, 0.01, 0], 0.9, 0.7, 8), 0, 0, -0.065);
      k.fine(() => {
        k.paint('base');
        for (let i = 0; i < 7; i++) k.box(0.04, 0.32, 0.03, 0.005, [2.745, 1.16, -0.36 + i * 0.12]);
        k.paint('gun').both((s) => {
          k.bar([[0.9, 1.6, s * 1.05], [1.02, 1.7, s * 1.12]], 0.014);
          for (const x of [0.02, -1.3]) k.box(0.16, 0.03, 0.03, 0.005, [x, 1.46, s * 1.075]);
        });
        k.outside(() => {
          for (let i = 0; i < 4; i++) headLamp(k, [0.68, 2.47, -0.6 + i * 0.4], 0.07);
        });
      });
    });
    lamps(k, [2.74, 1.24, 0.84], 0.1, [-2.58, 1.2, 0.85]);
    k.paint('team').box(0.55, 0.012, 1.7, 0, [-1.02, 2.427, 0]);
    k.both((s) => k.paint('team').box(1.2, 0.2, 0.012, 0, [-0.35, 1.24, s * 1.066]));
    beacon(k, [-2.35, 2.42, -0.8], 1.2);
    aerial(k, [-2.4, 2.42, 0.85], 2.2);
    gunRing(k, tigrM, 'none');
  },
};

// ---------------------------------------------------------------------------
// Iran: Safir
// ---------------------------------------------------------------------------

const SAFIR_TUBE = 0.44;

/** Hardly more than two seats and a bonnet; behind them stands the tube, nearly as long as the jeep. */
export const safir: UnitModel = {
  ...SCOUT,
  ...ring(-0.85, 1.72),
  scale: 0.12,
  // A little above the tube, which lies to his right.
  eye: [-1.3, 2.5, -0.06],
  muzzles: [[0.7, 1.97, SAFIR_TUBE]],
  recoil: 0,
  kick: 0.6,
  boom: [1.45, 0.55],
  stance: [1.15, 0.7],
  radius: 2.3,
  hull: [-2.02, 1.98, 0.88],
  build(k) {
    const [wf, wr, r] = [1.22, -1.2, 0.4];
    wheels(k, wf, wr, r, 0.72, 0.24, 0.85);
    k.paint('camo');
    k.side([[1.8, 0.56], [1.7, 0.46], [-1.8, 0.46], [-1.88, 0.56], [-1.88, 0.72], [1.8, 0.72]], 0.5, 0.03);
    // Flat bonnet between flat wings, a tub with a dip for the doors.
    k.side([[1.84, 0.6], [1.84, 1.02], [0.62, 1.1], [0.62, 0.6]], 0.42, 0.04);
    k.both((s) => {
      k.box(0.95, 0.06, 0.36, 0.02, [1.36, 0.88, s * 0.66]);
      k.plate([[0.62, 0.6, s * 0.72], [0.62, 1.1, s * 0.72], [0.42, 1.1, s * 0.72], [0.28, 0.8, s * 0.72], [-0.45, 0.8, s * 0.72], [-0.6, 1.08, s * 0.72], [-1.88, 1.08, s * 0.72], [-1.88, 0.6, s * 0.72]], 0.05);
    });
    k.box(0.05, 0.46, 1.44, 0.01, [-1.88, 0.86, 0]).box(0.06, 0.46, 1.44, 0.02, [0.62, 0.86, 0]);
    k.box(2.5, 0.05, 1.42, 0, [-0.63, 0.7, 0]);
    k.mid(() => {
      k.both((s) => k.box(0.66, 0.05, 0.26, 0.02, [-1.2, 1.08, s * 0.74]));
      // The windscreen lies folded on the bonnet.
      k.paint('gun').bar([[0.62, 1.13, -0.55], [1.1, 1.13, -0.55], [1.1, 1.13, 0.55], [0.62, 1.13, 0.55]], 0.025, 6);
      k.paint('glass').box(0.42, 0.015, 1.02, 0, [0.86, 1.125, 0]);
      k.paint('dark').box(0.03, 0.3, 0.56, 0.01, [1.84, 0.82, 0]);
      k.paint('gun').box(0.1, 0.12, 1.5, 0.02, [1.92, 0.56, 0]).box(0.1, 0.12, 1.4, 0.02, [-1.96, 0.56, 0]);
      k.fine(() => {
        k.paint('camo');
        for (let i = 0; i < 7; i++) k.box(0.03, 0.3, 0.03, 0.005, [1.86, 0.82, -0.24 + i * 0.08]);
        k.paint('dark').torus(0.17, 0.016, 'x', [0.36, 1.12, -0.34], 16);
      });
    });
    seat(k, [0.0, 0.72, -0.34]);
    seat(k, [0.0, 0.72, 0.34]);
    k.outside(() => crewman(k, [0.0, 0.82, -0.34], 0.36));
    // Two more missiles on the tail, a can beside the spare wheel.
    k.both((s) => k.paint('olive').cyl(0.09, 1.1, 'x', 12, [-1.3, 1.2, s * 0.52]));
    k.mid(() => k.both((s) => k.paint('dark').cyl(0.1, 0.06, 'x', 12, [-0.76, 1.2, s * 0.52]).cyl(0.1, 0.06, 'x', 12, [-1.84, 1.2, s * 0.52])));
    k.loss(1, () => {
      roll(k, [-1.72, 1.2, 0], 0.7, 0.11);
      k.paint('canvas');
      jerryCan(k, [0.2, 0.74, 0.62], 0);
    });
    k.both((s) => headLamp(k, [1.85, 0.86, s * 0.36], 0.075));
    k.both((s) => tailLamp(k, [-1.91, 0.92, s * 0.6]));
    k.paint('team').box(0.42, 0.012, 0.72, 0, [1.42, 1.062, 0]);
    k.both((s) => k.paint('team').box(0.8, 0.18, 0.012, 0, [-1.2, 0.92, s * 0.752]));
    aerial(k, [-1.8, 1.08, -0.66], 2.0);
    beacon(k, [-1.8, 1.08, 0.62], 1);
    // The post, the gunner beside it, the tube over his right shoulder.
    const [x, y] = safir.turret!;
    k.paint('gun').cyl(0.06, y - 0.72, 'y', 12, [x + 0.2, (y + 0.72) / 2, 0]);
    k.mid(() => k.both((s) => k.bar([[x + 0.2, 1.35, 0], [x + 0.2, 0.74, s * 0.4]], 0.03, 6)));
    k.on('turret', [x, y, 0], () => {
      k.paint('gun').cyl(0.11, 0.14, 'y', 14, [x + 0.2, y + 0.02, 0]);
      k.outside(() => crewman(k, [x - 0.24, y - 0.42, -0.04], 0.36));
    });
    k.on('mount', [0, 0, 0], () => {
      k.paint('gun').box(0.3, 0.16, 0.2, 0.02, [x + 0.2, y + 0.16, 0]).bar([[x + 0.2, y + 0.2, 0], [x + 0.2, y + 0.22, SAFIR_TUBE]], 0.05, 8);
      ringGun(k, safir.eye, safir.scale);
      k.outside(() => {
        sight(k, [x + 0.3, y + 0.33, -0.02], 0.3, 0.22, 0.2, 'base');
        k.paint('gun').cyl(0.05, 0.14, 'y', 10, [x + 0.25, y + 0.28, -0.02]);
      });
      const [ty, z] = [y + 0.25, SAFIR_TUBE];
      k.paint('olive').pipe(0.105, 0.086, 2.2, 'x', 18, [-0.4, ty, z]);
      k.mid(() => {
        k.paint('dark');
        for (const t of [0.72, 0.1, -0.9, -1.46]) k.torus(0.108, 0.022, 'x', [t, ty, z], 18);
        k.cyl(0.08, 0.02, 'x', 14, [0.62, ty, z]);
      });
    });
  },
};
