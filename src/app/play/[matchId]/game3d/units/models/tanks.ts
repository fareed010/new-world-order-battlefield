/** The twin-gun siege tank and the self-propelled gun. Battle tanks: mainTanks.ts, lightTanks.ts. */

import type { P2 } from '../kit';
import { TANK_LOOK, VEHICLE_SCALE, cannon, hull, roofGun, turretMarks, type HullPlan } from './armour';
import { openHatch, roofWear } from './cabins';
import type { UnitModel } from './model';
import { aerial, backpack, basket, beacon, cable, grille, hatch, machineGun, roll, runningGear, sight, smokeTubes, tools } from './parts';

const BASTION: HullPlan = {
  length: 8.3,
  width: 4.0,
  belly: 0.48,
  fender: 1.1,
  deck: 1.58,
  glacis: 2.1,
  gear: { idler: [3.42, 0.76, 0.34], sprocket: [-3.45, 0.74, 0.36], road: [2.6, -2.62, 7, 0.36], z: 1.55, width: 0.72 },
};

export const bastionTank: UnitModel = {
  scale: 0.106,
  motion: 'tracked',
  elevation: [-9, 20],
  lob: 0,
  look: TANK_LOOK,
  turret: [-0.1, 1.58, 0],
  trunnion: [1.4, 2.16, 0],
  recoil: 0.42,
  kick: 1.9,
  muzzles: [[6.5, 2.16, 0.36], [6.5, 2.16, -0.36]],
  eye: [0.4, 3.2, 0],
  boom: [2.3, 0.85],
  stance: [2.7, 1.55],
  swayY: 0.9,
  radius: 5.6,
  build(k) {
    runningGear(k, BASTION.gear);
    hull(k, BASTION, 0.78);
    const deck = BASTION.deck;
    grille(k, [-2.85, deck + 0.005, 0.8], 1.3, 1.2, 12);
    grille(k, [-2.85, deck + 0.005, -0.8], 1.3, 1.2, 12);
    hatch(k.paint('camo'), 1.95, deck - 0.02, -0.7, 0.3, 3);
    // Blocks of reactive armour over the front and the skirts.
    k.mid(() => {
      const slope = Math.atan2(deck - 1.3, 2.0);
      const [rows, cols] = k.lod === 0 ? [4, 8] : [2, 4];
      for (let r = 0; r < rows; r++)
        for (let c = 0; c < cols; c++) {
          const t = (r + 0.5) / rows;
          const place = () =>
            k.at([4.0 - t * 1.75, 1.36 + t * 0.29, ((c + 0.5) / cols - 0.5) * 3.4], () => k.paint('camo').box(1.6 / rows, 0.11, 3.3 / cols - 0.03, 0.018), 0, 0, -slope);
          if ((r * 5 + c * 3) % 7 === 0) k.loss(r % 2 ? 1 : 2, place);
          else place();
        }
      k.both((s) => {
        const n = k.lod === 0 ? 8 : 3;
        for (let i = 0; i < n; i++) k.box(4.2 / n - 0.04, 0.4, 0.16, 0.02, [3.1 - ((i + 0.5) * 4.2) / n, 0.92, s * 2.07]);
      });
      k.paint('canvas').box(0.55, 0.3, 2.4, 0.09, [-3.65, deck + 0.14, 0]);
    });
    cable(k, [[-1.9, deck + 0.04, 1.6], [-0.4, deck + 0.04, 1.75], [1.4, deck + 0.02, 1.7]]);
    k.on('turret', [-0.1, deck, 0], () => {
      k.paint('dark').cyl(1.3, 0.12, 'y', 28, [-0.1, deck + 0.03, 0]);
      k.paint('camo');
      const low: P2[] = [[1.8, 0.85], [1.8, -0.85], [1.2, -1.55], [-1.4, -1.75], [-3.0, -1.5], [-3.0, 1.5], [-1.4, 1.75], [1.2, 1.55]];
      const mid: P2[] = [[2.45, 0.8], [2.45, -0.8], [1.45, -1.72], [-1.4, -1.88], [-3.1, -1.6], [-3.1, 1.6], [-1.4, 1.88], [1.45, 1.72]];
      const top: P2[] = [[0.9, 0.85], [0.9, -0.85], [0.6, -1.3], [-1.4, -1.5], [-3.0, -1.35], [-3.0, 1.35], [-1.4, 1.5], [0.6, 1.3]];
      k.stack([{ y: deck + 0.08, ring: low }, { y: deck + 0.42, ring: mid }, { y: deck + 1.12, ring: top }], 0.04);
      k.fine(() => {
        k.both((s) => {
          for (let i = 0; i < 5; i++) k.at([0.95 - i * 0.62, deck + 0.78, s * (1.6 + (i ? 0.03 : -0.06))], () => k.paint('camo').box(0.58, 0.46, 0.1, 0.02), -s * 0.5, 0, 0);
          k.at([1.75, deck + 0.8, s * 0.95], () => k.paint('camo').box(0.72, 0.1, 0.6, 0.02), 0, s * -0.35, -0.44);
        });
      });
      k.outside(() => {
        hatch(k.paint('camo'), -0.9, deck + 1.12, 0.7, 0.33, 7);
        hatch(k.paint('camo'), -0.9, deck + 1.12, -0.7, 0.3, 3);
        sight(k, [0.35, deck + 1.1, 0.95], 0.5, 0.34, 0.44);
        sight(k, [-0.2, deck + 1.1, -0.95], 0.44, 0.42, 0.4);
        roofGun(k, [-1.0, deck + 1.12, 0]);
        smokeTubes(k, [0.35, deck + 0.95, 1.55], 1, 4);
        smokeTubes(k, [0.35, deck + 0.95, -1.55], -1, 4);
      });
      openHatch(k, bastionTank.eye, bastionTank.scale, { extra: true });
      roofWear(k, -0.4, 0.85, deck + 1.12, 1.25);
      basket(k, [[-3.05, deck + 0.4, 1.5], [-3.75, deck + 0.4, 1.4], [-3.75, deck + 0.4, -1.4], [-3.05, deck + 0.4, -1.5]], 0.45);
      k.loss(1, () => {
        roll(k, [-3.4, deck + 0.58, 0.7], 1.2, 0.16);
        k.mid(() => k.paint('canvas').box(0.5, 0.38, 1.0, 0.1, [-3.4, deck + 0.6, -0.6]));
        backpack(k, [-3.9, deck + 0.38, -0.2], Math.PI);
        backpack(k, [-3.9, deck + 0.38, 0.45], Math.PI);
      });
      k.loss(2, () => aerial(k, [-2.8, deck + 1.12, 1.15], 2.6));
      aerial(k, [-2.8, deck + 1.12, -1.15], 2.3);
      beacon(k, [-2.4, deck + 1.14, 0], 1.7);
      turretMarks(k, { x: -2.35, y: deck + 0.8, z: 1.6, len: 1.0, tilt: 0.42 }, [-1.75, deck + 1.147, 0], [0.65, 2.5]);
    });
    k.on('mount', [0, 0, 0], () => {
      k.paint('camo').box(0.8, 0.62, 1.5, 0.1, [1.9, 2.16, 0]);
      k.mid(() => k.both((s) => k.cyl(0.21, 0.5, 'x', 18, [2.45, 2.16, s * 0.36], 0.17)));
    });
    k.both((s) => cannon(k, 2.35, 2.16, s * 0.36, 4.15, 0.092));
  },
};

// ---------------------------------------------------------------------------

const GUN: HullPlan = {
  length: 6.9,
  width: 3.3,
  belly: 0.45,
  fender: 1.0,
  deck: 1.62,
  glacis: 1.9,
  gear: { idler: [-2.75, 0.68, 0.26], sprocket: [2.75, 0.74, 0.29], road: [2.05, -2.1, 7, 0.31], z: 1.32, width: 0.46 },
};

export const artillery: UnitModel = {
  scale: VEHICLE_SCALE,
  motion: 'tracked',
  turret: [-1.35, 1.62, 0],
  trunnion: [0.1, 2.25, 0],
  elevation: [-3, 62],
  lob: 42,
  recoil: 0.75,
  kick: 2.6,
  muzzles: [[6.6, 2.25, 0]],
  eye: [-0.45, 3.45, 0.45],
  boom: [2.3, 0.95],
  stance: [2.2, 1.3],
  swayY: 0.8,
  radius: 6.2,
  look: TANK_LOOK,
  build(k) {
    runningGear(k, { ...GUN.gear });
    hull(k, GUN, 0.3);
    const deck = GUN.deck;
    grille(k, [1.15, deck + 0.005, 0.8], 1.1, 0.9, 10);
    hatch(k.paint('camo'), 1.15, deck, -0.8, 0.3, 3);
    k.mid(() => {
      // Travel lock folded on the glacis, recoil spades at the back.
      k.paint('base').bar([[2.6, deck - 0.22, 0.45], [2.05, deck + 0.12, 0.1], [2.05, deck + 0.12, -0.1], [2.6, deck - 0.22, -0.45]], 0.045, 8);
      k.both((s) => k.at([-3.5, 0.95, s * 0.95], () => k.paint('camo').box(0.12, 0.7, 0.75, 0.03), 0, 0, 0.25));
      k.paint('camo').both((s) => k.box(1.6, 0.34, 0.18, 0.03, [0.6, deck - 0.22, s * 1.6]));
    });
    tools(k, [0.6, deck + 0.04, 1.4], 1);
    k.on('turret', [-1.35, deck, 0], () => {
      k.paint('dark').cyl(1.15, 0.1, 'y', 26, [-1.35, deck + 0.02, 0]);
      k.paint('camo');
      const low: P2[] = [[0.55, 1.15], [0.55, -1.15], [0.1, -1.52], [-3.0, -1.52], [-3.15, -1.35], [-3.15, 1.35], [-3.0, 1.52], [0.1, 1.52]];
      const top: P2[] = [[0.02, 0.95], [0.02, -0.95], [-0.25, -1.28], [-3.0, -1.32], [-3.1, -1.2], [-3.1, 1.2], [-3.0, 1.32], [-0.25, 1.28]];
      k.stack([{ y: deck + 0.07, ring: low }, { y: deck + 0.75, ring: low }, { y: deck + 1.42, ring: top }], 0.04);
      k.mid(() => {
        // Side doors, rear ammunition door, ventilator.
        k.both((s) => {
          k.box(0.72, 0.86, 0.05, 0.02, [-1.2, deck + 0.62, s * 1.53]);
          k.at([-2.35, deck + 0.42, s * 1.58], () => k.box(0.95, 0.5, 0.14, 0.03));
          k.fine(() => k.paint('gun').box(0.16, 0.04, 0.05, 0.01, [-1.0, deck + 0.7, s * 1.57]));
          k.paint('camo');
        });
        k.box(0.06, 0.8, 1.5, 0.03, [-3.17, deck + 0.6, 0]);
        k.cyl(0.24, 0.16, 'y', 16, [-2.4, deck + 1.48, -0.7]);
      });
      k.outside(() => {
        hatch(k.paint('camo'), -1.1, deck + 1.42, 0.65, 0.33, 7);
        hatch(k.paint('camo'), -1.1, deck + 1.42, -0.55, 0.3, 0);
        sight(k, [-0.45, deck + 1.38, 0.95], 0.4, 0.3, 0.3);
        machineGun(k, [-0.75, deck + 1.78, 0.65], 1.5);
        smokeTubes(k, [0.2, deck + 1.0, 1.35], 1, 4);
        smokeTubes(k, [0.2, deck + 1.0, -1.35], -1, 4);
      });
      openHatch(k, artillery.eye, artillery.scale, { extra: true });
      roofWear(k, -1.0, -0.05, deck + 1.42, 0.95);
      basket(k, [[-3.15, deck + 1.0, 1.1], [-3.6, deck + 1.0, 1.1], [-3.6, deck + 1.0, -1.1], [-3.15, deck + 1.0, -1.1]], 0.3);
      k.loss(1, () => {
        roll(k, [-3.38, deck + 1.13, 0], 1.7, 0.15);
        k.mid(() => k.paint('canvas').box(0.9, 0.2, 0.6, 0.07, [-2.3, deck + 1.5, 0.75]));
      });
      k.loss(2, () => aerial(k, [-2.9, deck + 1.42, 1.0], 2.6));
      aerial(k, [-2.9, deck + 1.42, -1.0], 2.3);
      beacon(k, [-2.75, deck + 1.44, 0], 1.7);
      turretMarks(k, { x: -2.35, y: deck + 1.02, z: 1.45, len: 0.9, tilt: 0.3 }, [-1.75, deck + 1.427, 0], [0.6, 2.2]);
    });
    k.on('mount', [0, 0, 0], () => {
      k.paint('camo').box(0.95, 0.72, 1.0, 0.12, [0.5, 2.25, 0]);
      k.mid(() => {
        k.cyl(0.27, 0.9, 'x', 18, [1.2, 2.25, 0], 0.22);
        k.paint('base').cyl(0.075, 1.0, 'x', 12, [1.25, 2.53, 0.16]).cyl(0.075, 1.0, 'x', 12, [1.25, 2.53, -0.16]);
      });
    });
    cannon(k, 0.9, 2.25, 0, 5.7, 0.115, { brake: true });
  },
};
