/** The twin-gun siege tank. Battle tanks: mainTanks.ts, lightTanks.ts. */

import type { P2 } from '../kit';
import { TANK_LOOK, cannon, hull, roofGun, turretMarks, type HullPlan } from './armour';
import { openHatch, roofWear } from './cabins';
import type { UnitModel } from './model';
import { aerial, backpack, basket, beacon, cable, grille, hatch, roll, runningGear, sight, smokeTubes } from './parts';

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
