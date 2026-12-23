/** Tracked armour: light, heavy and twin-gun siege tanks, and the self-propelled gun. */

import type { Kit, P2, P3 } from '../kit';
import { openHatch, roofWear } from './cabins';
import type { UnitModel } from './model';
import { aerial, ammoBox, backpack, basket, beacon, cable, grille, hatch, headLamp, jerryCan, machineGun, roll, runningGear, sight, smokeTubes, tailLamp, tools, type RunningGear } from './parts';

/** Tiles per metre of ground vehicles: a main battle tank fills most of a tile. */
const VEHICLE_SCALE = 0.108;

const TANK_LOOK = { blotch: 1.05, panel: 1.35, panelStrength: 0.4, dust: 1.15 };

interface HullPlan {
  length: number;
  width: number;
  /** Underside, sponson floor, deck. */
  belly: number;
  fender: number;
  deck: number;
  /** Length of the sloped front. */
  glacis: number;
  gear: RunningGear;
}

function hull(k: Kit, h: HullPlan, skirts: number): void {
  const [f, r] = [h.length / 2, -h.length / 2];
  const inner = h.gear.z - h.gear.width / 2 - 0.05;
  k.paint('camo');
  // Tub between the tracks: belly, lower front plate, rear plate.
  k.side([[f - 0.95, h.belly], [f - 0.12, h.fender - 0.12], [f, h.fender + 0.06], [f - 0.2, h.fender + 0.16], [r + 0.05, h.fender + 0.16], [r + 0.12, h.fender - 0.05], [r + 0.42, h.belly]], inner, 0.03);
  // Sponsons and deck.
  const nose = h.fender + 0.1;
  k.side([[f - 0.02, nose], [f - 0.1, nose + 0.1], [f - h.glacis, h.deck], [r + 0.1, h.deck], [r, h.deck - 0.12], [r + 0.06, h.fender + 0.02], [f - 0.35, h.fender + 0.02]], h.width / 2 - 0.12, 0.05);
  k.mid(() => {
    // Fenders, front mudguards.
    k.both((s) => {
      k.box(h.length - 0.75, 0.035, h.gear.width + 0.2, 0.01, [-0.1, h.fender + 0.02, s * h.gear.z]);
      k.at([f - 0.38, h.fender - 0.03, s * h.gear.z], () => k.box(0.42, 0.03, h.gear.width + 0.14, 0.01), 0, 0, -0.45);
      k.at([r + 0.12, h.fender - 0.1, s * h.gear.z], () => k.paint('rubber').box(0.02, 0.34, h.gear.width + 0.08, 0), 0, 0, -0.1);
      k.paint('camo');
    });
  });
  if (skirts > 0) {
    // Armoured skirts in sections; some are gone on a mauled tank.
    const n = k.lod === 0 ? 7 : k.lod === 1 ? 4 : 1;
    const [x0, x1] = [f - 0.5, r + 0.55];
    k.both((s) => {
      for (let i = 0; i < n; i++) {
        const len = (x0 - x1) / n;
        const x = x0 - (i + 0.5) * len;
        const thick = i < n * 0.4 ? 0.09 : 0.035;
        const plate = () => k.paint('camo').box(len - 0.025, skirts, thick, 0.015, [x, h.fender + 0.1 - skirts / 2, s * (h.width / 2 - 0.02)]);
        if (n > 1 && i % 3 === 1) k.loss(s > 0 ? 1 : 2, plate);
        else plate();
        k.fine(() => {
          k.paint('gun').both((t) => k.cyl(0.026, 0.03, 'z', 6, [x + t * len * 0.36, h.fender + 0.02, s * (h.width / 2 + thick / 2 - 0.01)]));
        });
      }
    });
  }
  // Engine deck, lamps, hooks, lifting eyes.
  k.fine(() => {
    k.both((s) => {
      headLamp(k, [f - h.glacis * 0.28, h.deck - h.glacis * 0.02 - 0.18 + 0.05, s * (h.width / 2 - 0.42)], 0.085);
      k.paint('base').bar([[f - 0.28, h.deck - 0.4, s * (h.width / 2 - 0.6)], [f - 0.22, h.deck - 0.1, s * (h.width / 2 - 0.6)], [f - 0.22, h.deck - 0.1, s * (h.width / 2 - 0.24)], [f - 0.28, h.deck - 0.4, s * (h.width / 2 - 0.24)]], 0.016);
      tailLamp(k, [r - 0.01, h.deck - 0.28, s * (h.width / 2 - 0.35)]);
      k.paint('gun').torus(0.1, 0.03, 'z', [f - 0.02, h.fender + 0.02, s * inner * 0.7], 12);
      k.torus(0.1, 0.03, 'z', [r + 0.02, h.fender - 0.02, s * inner * 0.7], 12);
      k.box(0.14, 0.18, 0.1, 0.02, [f - 0.12, h.fender - 0.02, s * inner * 0.7]);
    });
  });
}

/** Barrel along +X from `x0`: thermal sleeve bands, bore evacuator, muzzle. */
function cannon(k: Kit, x0: number, y: number, z: number, length: number, r: number, brake: boolean): void {
  const end = x0 + length;
  k.on('barrel', [0, 0, 0], () => {
    k.paint('base');
    k.cyl(r * 1.25, length * 0.45, 'x', 16, [x0 + length * 0.225, y, z], r * 1.15);
    k.cyl(r * 1.05, length * 0.56 - 0.16, 'x', 16, [x0 + length * 0.72 - 0.08, y, z], r * 0.95);
    k.mid(() => {
      k.lathe([[r * 1.1, -0.42], [r * 1.65, -0.3], [r * 1.65, 0.3], [r * 1.1, 0.42]], 'x', 16, [x0 + length * 0.52, y, z]);
      k.paint('gun');
      if (brake) {
        k.pipe(r * 1.75, r * 0.85, 0.24, 'x', 16, [end - 0.12, y, z]);
        k.pipe(r * 1.75, r * 0.85, 0.2, 'x', 16, [end - 0.48, y, z]);
        k.cyl(r * 1.05, 0.7, 'x', 12, [end - 0.36, y, z]);
      } else {
        k.pipe(r * 1.14, r * 0.8, 0.18, 'x', 18, [end - 0.09, y, z]);
        k.fine(() => k.box(0.08, 0.05, 0.05, 0.01, [end - 0.08, y + r * 1.25, z]));
      }
    });
    k.fine(() => {
      k.paint('gun');
      for (const t of [0.12, 0.3, 0.68, 0.82]) k.torus(r * 1.2, 0.012, 'x', [x0 + length * t, y, z], 16);
    });
  });
}

/** Roof weapon station with its own sight. */
function roofGun(k: Kit, p: P3): void {
  k.paint('base').cyl(0.2, 0.12, 'y', 14, [p[0], p[1] + 0.06, p[2]]);
  k.mid(() => {
    k.box(0.24, 0.26, 0.1, 0.02, [p[0], p[1] + 0.24, p[2] - 0.12]);
    k.box(0.24, 0.26, 0.1, 0.02, [p[0], p[1] + 0.24, p[2] + 0.12]);
    sight(k, [p[0] + 0.05, p[1] + 0.14, p[2] - 0.27], 0.26, 0.2, 0.17, 'base');
  });
  machineGun(k, [p[0] + 0.05, p[1] + 0.34, p[2]], 1.5);
}

/** Colour bars on the turret sides and roof, readable from the air and from afar. */
function turretMarks(k: Kit, side: { x: number; y: number; z: number; len: number; tilt: number }, roof: P3, size: readonly [number, number]): void {
  k.paint('team');
  k.both((s) => k.at([side.x, side.y, s * side.z], () => k.box(side.len, 0.3, 0.012, 0), -s * side.tilt, 0, 0));
  // From the command view the roof bar is all there is to read, so the far model's is broader.
  k.box(size[0] * (k.lod === 2 ? 1.6 : 1), 0.012, size[1], 0, roof);
}

// ---------------------------------------------------------------------------

const HEAVY: HullPlan = {
  length: 7.7,
  width: 3.66,
  belly: 0.46,
  fender: 1.02,
  deck: 1.44,
  glacis: 2.0,
  gear: { idler: [3.18, 0.72, 0.31], sprocket: [-3.2, 0.7, 0.33], road: [2.35, -2.4, 7, 0.335], z: 1.42, width: 0.62 },
};

export const heavyTank: UnitModel = {
  scale: VEHICLE_SCALE,
  motion: 'tracked',
  turret: [0.1, 1.44, 0],
  trunnion: [1.35, 1.93, 0],
  elevation: [-9, 20],
  lob: 0,
  recoil: 0.36,
  kick: 1.6,
  muzzles: [[6.35, 1.93, 0]],
  eye: [0.55, 2.8, 0.3],
  boom: [2.1, 0.75],
  stance: [2.5, 1.4],
  swayY: 0.8,
  radius: 5.4,
  look: TANK_LOOK,
  build(k) {
    runningGear(k, HEAVY.gear);
    hull(k, HEAVY, 0.62);
    const deck = HEAVY.deck;
    grille(k, [-2.55, deck + 0.005, 0.72], 1.3, 1.1, 12);
    grille(k, [-2.55, deck + 0.005, -0.72], 1.3, 1.1, 12);
    k.mid(() => {
      k.paint('camo').box(0.5, 0.1, 2.6, 0.03, [-3.4, deck + 0.04, 0]);
      hatch(k, 2.02, deck - 0.02, 0, 0.3, 3);
      k.paint('dark').box(0.04, 0.3, 0.9, 0, [-3.84, deck - 0.26, 0]);
      k.fine(() => {
        k.paint('base');
        for (let i = 0; i < 6; i++) k.box(0.06, 0.02, 0.9, 0, [-3.86, deck - 0.4 + i * 0.055, 0]);
      });
    });
    cable(k, [[2.5, deck - 0.02, 1.3], [1.2, deck + 0.03, 1.55], [-1.2, deck + 0.03, 1.58], [-2.9, deck + 0.03, 1.5]]);
    tools(k, [-1.4, deck + 0.04, -1.52], -1);
    ammoBox(k, [0.7, deck, -1.55]);
    // The crew's own armour on the front plate: spare track links on a bar, a tow rope, a net tied down.
    k.fine(() =>
      k.at([2.98, deck - 0.09, 0], () => {
        k.paint('gun').box(0.05, 0.05, 2.3, 0.01, [0.02, 0.02, 0]);
        for (let i = 0; i < 7; i++) {
          const z = -0.99 + i * 0.33;
          k.paint('gun').box(0.3, 0.07, 0.29, 0.015, [0, 0.07, z]);
          k.paint('rubber').box(0.13, 0.05, 0.22, 0.012, [0, 0.12, z]);
          k.paint('rust').both((s) => k.cyl(0.025, 0.31, 'z', 6, [s * 0.16, 0.07, z]));
        }
      }, 0, 0, -0.115),
    );
    k.fine(() => roll(k, [2.42, deck + 0.09, -1.0], 0.95, 0.13));
    cable(k, [[3.5, deck - 0.12, 1.05], [2.6, deck + 0.01, 1.32], [2.3, deck + 0.02, 0.85], [2.65, deck, 0.62], [2.72, deck, 1.0]], 0.026);

    k.on('turret', [0.1, deck, 0], () => {
      k.paint('dark').cyl(1.12, 0.12, 'y', 28, [0.1, deck + 0.03, 0]);
      k.paint('camo');
      const low: P2[] = [[2.0, 0.5], [2.0, -0.5], [1.25, -1.5], [-1.1, -1.62], [-2.7, -1.42], [-2.7, 1.42], [-1.1, 1.62], [1.25, 1.5]];
      const mid: P2[] = [[2.3, 0.46], [2.3, -0.46], [1.35, -1.58], [-1.1, -1.7], [-2.75, -1.48], [-2.75, 1.48], [-1.1, 1.7], [1.35, 1.58]];
      const top: P2[] = [[0.95, 0.5], [0.95, -0.5], [0.72, -1.28], [-1.1, -1.42], [-2.65, -1.28], [-2.65, 1.28], [-1.1, 1.42], [0.72, 1.28]];
      k.stack([{ y: deck + 0.08, ring: low }, { y: deck + 0.36, ring: mid }, { y: deck + 0.98, ring: top }], 0.035);
      k.fine(() => {
        // Bolted wedge armour and blow-off panels.
        k.both((s) => {
          k.paint('dark').bar([[1.32, deck + 0.4, s * 1.56], [0.75, deck + 0.97, s * 1.29]], 0.012);
          k.bar([[0.1, deck + 0.12, s * 1.6], [0.1, deck + 0.38, s * 1.66], [0.1, deck + 0.97, s * 1.36]], 0.01);
          k.paint('camo').box(0.95, 0.03, 0.95, 0.01, [-2.05, deck + 0.995, s * 0.56]);
        });
        k.paint('gun').both((s) => {
          for (let i = 0; i < 6; i++) k.cyl(0.018, 0.02, 'y', 6, [-2.45 + i * 0.16, deck + 1.02, s * 1.0]);
        });
      });
      k.outside(() => {
        hatch(k.paint('camo'), -0.35, deck + 0.98, 0.62, 0.32, 7);
        hatch(k.paint('camo'), -0.35, deck + 0.98, -0.62, 0.3, 3);
        sight(k, [0.55, deck + 0.95, 0.7], 0.5, 0.3, 0.42);
        k.mid(() => {
          k.paint('camo').cyl(0.17, 0.3, 'y', 16, [0.35, deck + 1.12, -0.35]);
          k.box(0.3, 0.26, 0.34, 0.05, [0.35, deck + 1.38, -0.35]);
          k.paint('glass').box(0.02, 0.15, 0.22, 0, [0.505, deck + 1.38, -0.35]);
        });
        roofGun(k, [-0.55, deck + 1.02, 0.05]);
        smokeTubes(k, [0.7, deck + 0.72, 1.55], 1);
        smokeTubes(k, [0.7, deck + 0.72, -1.55], -1);
      });
      openHatch(k, heavyTank.eye, heavyTank.scale, { gun: true });
      roofWear(k, -0.2, 0.9, deck + 0.98, 1.25);
      // Bustle rack and what the crew keeps in it.
      basket(k, [[-2.7, deck + 0.35, 1.4], [-3.45, deck + 0.35, 1.3], [-3.45, deck + 0.35, -1.3], [-2.7, deck + 0.35, -1.4]], 0.42);
      k.loss(1, () => {
        roll(k, [-3.1, deck + 0.52, -0.55], 1.2, 0.15);
        k.mid(() => k.paint('canvas').box(0.5, 0.36, 0.9, 0.1, [-3.08, deck + 0.55, 0.65]));
        backpack(k, [-3.6, deck + 0.35, 0.3], Math.PI);
        backpack(k, [-3.6, deck + 0.35, -0.3], Math.PI);
      });
      k.paint('base');
      jerryCan(k, [-3.55, deck + 0.34, 1.0]);
      k.paint('base');
      jerryCan(k, [-3.55, deck + 0.34, -1.0]);
      k.loss(2, () => aerial(k, [-2.5, deck + 0.98, 1.1], 2.6));
      aerial(k, [-2.5, deck + 0.98, -1.1], 2.2);
      beacon(k, [-2.2, deck + 1.0, 0], 1.6);
      turretMarks(k, { x: -1.9, y: deck + 0.68, z: 1.5, len: 1.1, tilt: 0.36 }, [-1.45, deck + 1.005, 0], [0.6, 2.3]);
    });
    k.on('mount', [0, 0, 0], () => {
      k.paint('camo').box(0.75, 0.56, 0.86, 0.1, [1.75, 1.93, 0]);
      k.mid(() => {
        k.cyl(0.21, 0.5, 'x', 18, [2.3, 1.93, 0], 0.17);
        k.paint('gun').pipe(0.03, 0.02, 0.3, 'x', 8, [2.2, 2.0, 0.3]);
      });
    });
    cannon(k, 2.2, 1.93, 0, 4.15, 0.092, false);
  },
};

// ---------------------------------------------------------------------------

const LIGHT: HullPlan = {
  length: 6.3,
  width: 3.05,
  belly: 0.44,
  fender: 0.94,
  deck: 1.38,
  glacis: 1.75,
  gear: { idler: [2.55, 0.7, 0.26], sprocket: [-2.6, 0.7, 0.28], road: [1.85, -1.85, 6, 0.3], z: 1.18, width: 0.48 },
};

export const lightTank: UnitModel = {
  scale: VEHICLE_SCALE,
  motion: 'tracked',
  turret: [-0.35, 1.38, 0],
  trunnion: [0.65, 1.78, 0],
  elevation: [-10, 24],
  lob: 0,
  recoil: 0.3,
  kick: 1.8,
  muzzles: [[4.45, 1.78, 0]],
  eye: [0.1, 2.56, 0.25],
  boom: [1.8, 0.65],
  stance: [2.0, 1.2],
  swayY: 0.75,
  radius: 4.2,
  look: TANK_LOOK,
  build(k) {
    runningGear(k, LIGHT.gear);
    hull(k, LIGHT, 0.34);
    const deck = LIGHT.deck;
    grille(k, [1.35, deck + 0.005, 0.72], 0.9, 0.8, 9);
    k.mid(() => {
      hatch(k.paint('camo'), 1.3, deck, -0.65, 0.29, 3);
      // Exhaust on the right, stowage bins along the sponsons, rear door.
      k.paint('rust').box(0.55, 0.16, 0.12, 0.03, [0.55, deck - 0.12, 1.46]);
      k.paint('camo').both((s) => k.box(1.5, 0.3, 0.2, 0.03, [-1.9, deck - 0.12, s * 1.46]));
      k.paint('camo').box(0.08, 0.72, 1.1, 0.03, [-3.15, 1.0, 0]);
      k.paint('gun').box(0.05, 0.05, 0.22, 0.01, [-3.21, 1.05, 0.36]);
    });
    tools(k, [-0.4, deck + 0.04, -1.3], -1);
    cable(k, [[1.7, deck, 1.2], [0.4, deck + 0.03, 1.28], [-1.8, deck + 0.04, 1.28], [-2.7, deck + 0.03, 1.1]]);

    k.on('turret', [-0.35, deck, 0], () => {
      k.paint('dark').cyl(0.95, 0.1, 'y', 26, [-0.35, deck + 0.03, 0]);
      k.paint('camo');
      const low: P2[] = [[1.05, 0.42], [1.05, -0.42], [0.4, -1.12], [-1.0, -1.25], [-2.1, -1.05], [-2.1, 1.05], [-1.0, 1.25], [0.4, 1.12]];
      const mid: P2[] = [[1.2, 0.4], [1.2, -0.4], [0.45, -1.2], [-1.0, -1.34], [-2.15, -1.12], [-2.15, 1.12], [-1.0, 1.34], [0.45, 1.2]];
      const top: P2[] = [[0.6, 0.36], [0.6, -0.36], [0.12, -0.9], [-1.0, -1.02], [-2.05, -0.92], [-2.05, 0.92], [-1.0, 1.02], [0.12, 0.9]];
      k.stack([{ y: deck + 0.07, ring: low }, { y: deck + 0.28, ring: mid }, { y: deck + 0.8, ring: top }], 0.03);
      // Add-on armour tiles.
      k.fine(() => {
        k.both((s) => {
          for (let i = 0; i < 4; i++) k.at([-0.35 - i * 0.44, deck + 0.52, s * (1.2 - i * 0.02)], () => k.paint('camo').box(0.41, 0.34, 0.07, 0.015), -s * 0.52, 0, 0);
        });
      });
      k.outside(() => {
        hatch(k.paint('camo'), -0.7, deck + 0.8, 0.45, 0.3, 7);
        hatch(k.paint('camo'), -0.7, deck + 0.8, -0.45, 0.28, 3);
        sight(k, [0.2, deck + 0.78, 0.48], 0.4, 0.28, 0.34);
        roofGun(k, [-0.55, deck + 0.82, 0]);
        smokeTubes(k, [0.15, deck + 0.62, 1.12], 1, 4);
        smokeTubes(k, [0.15, deck + 0.62, -1.12], -1, 4);
      });
      openHatch(k, lightTank.eye, lightTank.scale, { gun: true });
      roofWear(k, -0.6, 0.55, deck + 0.8, 0.9);
      basket(k, [[-2.12, deck + 0.25, 1.0], [-2.75, deck + 0.25, 0.95], [-2.75, deck + 0.25, -0.95], [-2.12, deck + 0.25, -1.0]], 0.36);
      k.loss(1, () => {
        roll(k, [-2.45, deck + 0.4, 0.4], 0.95, 0.13);
        k.mid(() => k.paint('canvas').box(0.42, 0.3, 0.7, 0.09, [-2.44, deck + 0.42, -0.5]));
        backpack(k, [-2.88, deck + 0.24, 0.35], Math.PI);
      });
      k.loss(2, () => aerial(k, [-1.9, deck + 0.8, 0.8], 2.3));
      aerial(k, [-1.9, deck + 0.8, -0.8], 1.9);
      beacon(k, [-1.7, deck + 0.82, 0], 1.5);
      turretMarks(k, { x: -1.6, y: deck + 0.55, z: 1.215, len: 0.62, tilt: 0.52 }, [-1.25, deck + 0.807, 0], [0.5, 1.7]);
    });
    k.on('mount', [0, 0, 0], () => {
      k.paint('camo').box(0.6, 0.46, 0.7, 0.09, [0.98, 1.78, 0]);
      k.mid(() => k.cyl(0.17, 0.45, 'x', 16, [1.4, 1.78, 0], 0.13));
    });
    cannon(k, 1.3, 1.78, 0, 3.15, 0.076, true);
  },
};

// ---------------------------------------------------------------------------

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
  ...heavyTank,
  scale: 0.106,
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
        roofGun(k, [-1.0, deck + 1.16, 0]);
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
    k.both((s) => cannon(k, 2.35, 2.16, s * 0.36, 4.15, 0.092, false));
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
    cannon(k, 0.9, 2.25, 0, 5.7, 0.115, true);
  },
};
