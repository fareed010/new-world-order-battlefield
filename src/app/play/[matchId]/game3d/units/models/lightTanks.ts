/** The light tank, as each army builds it. All five share footprint, gun position and hatch (`lightTank`). */

import type { Army } from '../armies';
import type { Kit, P3 } from '../kit';
import { TANK_LOOK, VEHICLE_SCALE, bricks, cannon, collar, dome, kitbags, plan, plates, slats, tub, turretMarks, type HullPlan } from './armour';
import { openHatch, roofWear } from './cabins';
import type { UnitModel } from './model';
import { aerial, ammoBox, backpack, basket, beacon, cable, grille, hatch, jerryCan, machineGun, roll, runningGear, sight, smokeTubes, tools } from './parts';

const EYE: P3 = [0.1, 2.56, 0.25];
/** Middle of the turret ring, and the height of the gun. */
const [RING, GUN] = [-0.35, 1.78];

const crew = (k: Kit) => openHatch(k, EYE, VEHICLE_SCALE, { gun: true });

// ---------------------------------------------------------------------------

const USA: HullPlan = {
  length: 6.3,
  width: 2.96,
  belly: 0.46,
  fender: 1.0,
  deck: 1.56,
  glacis: 1.9,
  nose: 0.12,
  gear: { idler: [2.55, 0.72, 0.26], sprocket: [-2.6, 0.7, 0.28], road: [1.85, -1.85, 6, 0.3], z: 1.18, width: 0.46 },
};

/** Tall and boxy: high flat sides over deep skirts, a small square turret with a missile box on its flank. */
function usa(k: Kit): void {
  const { deck } = USA;
  runningGear(k, USA.gear);
  tub(k, USA);
  plates(k, USA, 0.6);
  k.both((s) => {
    k.paint('camo');
    bricks(k, [-0.45, 1.27, s * 1.5], [4.4, 0.5, 0.06], 8, 1);
    k.fine(() => k.paint('gun').box(4.2, 0.02, 0.02, 0.004, [-0.45, 1.53, s * 1.5]));
  });
  grille(k, [1.15, deck + 0.005, -0.72], 0.8, 0.9, 9);
  k.mid(() => {
    hatch(k.paint('camo'), 0.95, deck, 0.8, 0.29, 3);
    // Ramp at the back with a door in it.
    k.paint('camo').box(0.1, 0.86, 1.6, 0.03, [-3.1, 1.05, 0]);
    k.fine(() => k.paint('dark').box(0.02, 0.7, 0.02, 0, [-3.155, 1.05, 0.42]).box(0.02, 0.7, 0.02, 0, [-3.155, 1.05, -0.3]).paint('gun').box(0.05, 0.05, 0.2, 0.01, [-3.17, 1.05, 0.25]));
  });
  // Water cans and bags along the deck behind.
  k.paint('sand');
  jerryCan(k, [-2.7, deck, 1.05]);
  k.paint('sand');
  jerryCan(k, [-2.7, deck, -1.05]);
  tools(k, [1.55, deck - 0.06, 0], -1);
  cable(k, [[0.3, deck + 0.02, 1.32], [-0.8, deck + 0.03, 1.36], [-2.4, deck + 0.03, 1.3]]);

  k.on('turret', [RING, deck, 0], () => {
    k.paint('dark').cyl(0.95, 0.08, 'y', 26, [RING, deck + 0.03, 0]);
    k.paint('camo');
    k.stack([
      { y: deck + 0.07, ring: plan([[0.95, 0.5], [0.55, 1.0], [-1.45, 1.05], [-1.7, 0.85]]) },
      { y: deck + 0.62, ring: plan([[0.62, 0.48], [0.4, 0.86], [-1.45, 0.94], [-1.65, 0.78]]) },
    ], 0.03);
    k.fine(() => k.both((s) => bricks(k, [-0.35, deck + 0.35, s * 1.02], [1.3, 0.36, 0.07], 3, 1, [s * -0.2, 0, 0])));
    // The missile box: two tubes in armour, raised to fire.
    k.at([-0.35, deck + 0.52, -1.24], () => {
      k.paint('camo').box(1.35, 0.42, 0.34, 0.03);
      k.fine(() => k.both((t) => k.paint('dark').cyl(0.1, 0.02, 'x', 16, [0.685, t * 0.105, 0])));
      k.mid(() => k.paint('gun').box(0.2, 0.16, 0.2, 0.02, [-0.1, -0.1, 0.2]));
    }, 0, 0, 0.09);
    k.outside(() => {
      hatch(k.paint('camo'), -0.75, deck + 0.62, 0.42, 0.3, 7);
      hatch(k.paint('camo'), -0.8, deck + 0.62, -0.42, 0.28, 3);
      sight(k, [0.2, deck + 0.6, 0.6], 0.45, 0.32, 0.36);
      k.mid(() => {
        k.paint('camo').cyl(0.13, 0.26, 'y', 14, [-0.3, deck + 0.74, -0.02]);
        k.box(0.28, 0.26, 0.3, 0.04, [-0.3, deck + 0.98, -0.02]).paint('glass').box(0.02, 0.14, 0.2, 0, [-0.155, deck + 0.98, -0.02]);
      });
      machineGun(k, [-0.75, deck + 0.98, -0.42], 1.1);
      smokeTubes(k, [0.55, deck + 0.42, 0.98], 1, 4);
      smokeTubes(k, [0.55, deck + 0.42, -0.98], -1, 4);
    });
    crew(k);
    roofWear(k, -0.6, 0.35, deck + 0.62, 0.72);
    basket(k, [[-1.6, deck + 0.12, 0.95], [-2.3, deck + 0.12, 0.95], [-2.3, deck + 0.12, -0.95], [-1.6, deck + 0.12, -0.95]], 0.42);
    k.loss(1, () => {
      kitbags(k, [-1.98, deck + 0.12, 0.35], 3);
      k.mid(() => k.paint('canvas').box(0.45, 0.32, 0.6, 0.08, [-1.98, deck + 0.3, -0.55]));
      backpack(k, [-2.45, deck + 0.12, 0.1], Math.PI);
    });
    k.loss(2, () => aerial(k, [-1.55, deck + 0.62, 0.75], 2.4));
    aerial(k, [-1.55, deck + 0.62, -0.75], 2.4);
    beacon(k, [-1.35, deck + 0.64, 0], 1.5);
    turretMarks(k, { x: -1.35, y: deck + 0.36, z: 1.05, len: 0.42, tilt: 0.2 }, [-1.1, deck + 0.627, 0], [0.45, 1.6]);
  });
  k.on('mount', [0, 0, 0], () => {
    k.paint('camo').box(0.6, 0.42, 0.62, 0.06, [0.85, GUN, 0]);
    k.mid(() => {
      k.cyl(0.14, 0.4, 'x', 16, [1.25, GUN, 0], 0.11);
      k.paint('gun').cyl(0.026, 0.5, 'x', 10, [1.35, GUN - 0.06, 0.24]);
    });
  });
  cannon(k, 1.3, GUN, 0, 3.15, 0.062, { sleeve: 'bare', bulge: 1, brake: true });
}

// ---------------------------------------------------------------------------

const UK: HullPlan = {
  length: 6.0,
  width: 2.72,
  belly: 0.44,
  fender: 0.96,
  deck: 1.36,
  glacis: 2.2,
  nose: 0.02,
  gear: { idler: [-2.62, 0.7, 0.26], sprocket: [2.5, 0.74, 0.27], road: [1.7, -2.1, 5, 0.38], z: 1.1, width: 0.44 },
};

/** Compact and faceted: a long raked bow, a six-sided turret, bars round hull and turret, five big wheels. */
function unitedKingdom(k: Kit): void {
  const { deck } = UK;
  runningGear(k, UK.gear);
  tub(k, UK);
  slats(k, [[2.1, 0.76, 1.5], [-2.7, 0.76, 1.5]], 0.72, 7, 0.29);
  slats(k, [[-2.7, 0.76, -1.5], [2.1, 0.76, -1.5]], 0.72, 7, 0.29);
  slats(k, [[-3.1, 0.76, 1.2], [-3.1, 0.76, -1.2]], 0.66, 7, 0.12);
  k.paint('camo').both((s) => {
    // Appliqué on the bow; bins over the tracks.
    k.box(2.0, 0.3, 0.3, 0.03, [-1.75, deck + 0.12, s * 1.16]);
    k.mid(() => k.at([1.95, deck - 0.12, s * 0.72], () => k.box(1.35, 0.06, 0.95, 0.02), 0, 0, -0.17));
  });
  grille(k, [1.0, deck + 0.005, -0.66], 0.7, 0.7, 8);
  k.mid(() => {
    hatch(k.paint('camo'), 0.95, deck, 0.7, 0.28, 3);
    k.paint('rust').cyl(0.09, 0.9, 'x', 12, [0.2, deck + 0.08, -1.18]);
    k.paint('camo').box(0.12, 0.66, 1.0, 0.03, [-2.98, 1.06, 0]);
  });
  tools(k, [0.6, deck + 0.04, 1.22], 1);
  roll(k, [2.35, deck - 0.02, 0], 1.7, 0.11);

  k.on('turret', [RING, deck, 0], () => {
    k.paint('dark').cyl(0.95, 0.1, 'y', 26, [RING, deck + 0.03, 0]);
    k.paint('camo');
    k.stack([
      { y: deck + 0.07, ring: plan([[1.1, 0.34], [0.2, 1.05], [-1.2, 1.0], [-1.7, 0.62]]) },
      { y: deck + 0.34, ring: plan([[1.3, 0.34], [0.25, 1.24], [-1.25, 1.16], [-1.85, 0.7]]) },
      { y: deck + 0.8, ring: plan([[0.36, 0.3], [0.0, 0.7], [-1.15, 0.72], [-1.55, 0.48]]) },
    ], 0.03);
    k.outside(() => {
      hatch(k.paint('camo'), -0.7, deck + 0.8, 0.36, 0.3, 7);
      hatch(k.paint('camo'), -0.7, deck + 0.8, -0.38, 0.26, 3);
      // Sight block across the roof, a drum sight behind it.
      sight(k, [0.05, deck + 0.78, -0.3], 0.42, 0.3, 0.52);
      sight(k, [0.12, deck + 0.68, 0.62], 0.36, 0.28, 0.28);
      k.mid(() => k.paint('camo').cyl(0.15, 0.5, 'y', 16, [-0.3, deck + 1.0, 0]).paint('lens').box(0.02, 0.14, 0.18, 0, [-0.15, deck + 1.13, 0]));
      machineGun(k, [-0.75, deck + 1.14, -0.38], 1.1);
      smokeTubes(k, [0.45, deck + 0.52, 0.86], 1, 4);
      smokeTubes(k, [0.45, deck + 0.52, -0.86], -1, 4);
    });
    collar(k, EYE, deck + 0.6, VEHICLE_SCALE);
    crew(k);
    slats(k, [[-0.6, deck + 0.1, 1.4], [-1.5, deck + 0.1, 1.3], [-2.2, deck + 0.1, 0.8], [-2.2, deck + 0.1, -0.8], [-1.5, deck + 0.1, -1.3], [-0.6, deck + 0.1, -1.4]], 0.56, 6);
    k.loss(1, () => {
      roll(k, [-1.95, deck + 0.4, 0], 1.3, 0.14);
      backpack(k, [-1.95, deck + 0.0, 0.3], Math.PI);
      backpack(k, [-1.95, deck + 0.0, -0.3], Math.PI);
    });
    k.loss(2, () => aerial(k, [-1.3, deck + 0.8, 0.55], 2.2));
    aerial(k, [-1.3, deck + 0.8, -0.55], 2.2);
    beacon(k, [-1.38, deck + 0.8, 0], 1.4);
    turretMarks(k, { x: -0.65, y: deck + 0.58, z: 1.0, len: 0.8, tilt: 0.78 }, [-1.05, deck + 0.807, 0], [0.42, 1.25]);
  });
  k.on('mount', [0, 0, 0], () => {
    k.paint('camo').box(0.6, 0.38, 0.5, 0.08, [0.98, GUN, 0]);
    k.mid(() => k.paint('canvas').lathe([[0.2, 0], [0.21, 0.1], [0.16, 0.2], [0.12, 0.34]], 'x', 18, [1.25, GUN, 0]));
  });
  cannon(k, 1.3, GUN, 0, 3.15, 0.07, { sleeve: 'wrapped', evacuator: 0.6, bulge: 1 });
}

// ---------------------------------------------------------------------------

const RUSSIA: HullPlan = {
  length: 6.3,
  width: 2.94,
  belly: 0.42,
  fender: 0.92,
  deck: 1.3,
  glacis: 1.5,
  nose: 0.2,
  undercut: 1.9,
  gear: { idler: [2.35, 0.78, 0.25], sprocket: [-2.6, 0.72, 0.27], road: [1.75, -1.95, 6, 0.34], z: 1.2, width: 0.42 },
};

/** A swimmer: boat bow with a trim vane, water jets astern, bare wheels under thin fenders, a shallow dish of a turret. */
function russia(k: Kit): void {
  const { deck } = RUSSIA;
  runningGear(k, RUSSIA.gear);
  tub(k, RUSSIA);
  k.mid(() => {
    // The vane folded on the bow, ribbed; a breakwater behind it.
    k.at([2.35, deck - 0.02, 0], () => {
      k.paint('camo').box(0.85, 0.045, 2.35, 0.015);
      k.fine(() => {
        k.paint('base');
        for (let i = 0; i < 6; i++) k.box(0.8, 0.03, 0.05, 0.008, [0, 0.035, -1.0 + i * 0.4]);
      });
    }, 0, 0, -0.09);
    k.paint('camo').at([1.72, deck + 0.08, 0], () => k.box(0.04, 0.2, 2.3, 0.01), 0, 0, 0.5);
    k.both((s) => {
      // Water jets in the stern, louvred intakes on the flanks.
      k.paint('camo').cyl(0.27, 0.12, 'x', 22, [-3.1, 0.92, s * 0.78]);
      k.paint('dark').cyl(0.2, 0.03, 'x', 20, [-3.16, 0.92, s * 0.78]);
      k.paint('camo').box(2.6, 0.24, 0.24, 0.04, [-1.35, deck - 0.1, s * 1.34]);
      k.fine(() => {
        k.paint('dark');
        for (let i = 0; i < 6; i++) k.box(0.05, 0.14, 0.012, 0, [-0.35 - i * 0.12, deck - 0.1, s * 1.465]);
        k.paint('base').bar([[1.4, deck, s * 1.3], [1.4, deck + 0.1, s * 1.3], [0.4, deck + 0.1, s * 1.3], [0.4, deck, s * 1.3]], 0.016, 5);
      });
    });
    hatch(k.paint('camo'), 1.25, deck, 0.0, 0.28, 3);
  });
  k.far(() => k.both((s) => k.paint('camo').box(2.6, 0.24, 0.24, 0, [-1.35, deck - 0.1, s * 1.34])));
  grille(k, [-2.2, deck + 0.005, 0.55], 1.2, 0.8, 10);
  grille(k, [-2.2, deck + 0.005, -0.55], 1.2, 0.8, 10);
  k.loss(1, () => k.paint('drum').cyl(0.18, 1.7, 'z', 18, [-2.92, deck + 0.18, 0], 0.18, 0.03));
  k.mid(() => k.paint('wood').cyl(0.09, 2.2, 'x', 12, [-0.4, deck + 0.1, -1.36]));

  const roof = deck + 0.74;
  k.on('turret', [RING, deck, 0], () => {
    k.paint('dark').cyl(1.0, 0.08, 'y', 26, [RING, deck + 0.02, 0]);
    k.paint('camo');
    // A dish turned upside down.
    k.lathe([[1.22, deck + 0.05], [1.32, deck + 0.14], [1.26, deck + 0.24], [0.86, deck + 0.68], [0.8, roof - 0.02], [0.72, roof]], 'y', 32, [RING, 0, 0]);
    k.fine(() => {
      k.paint('base');
      // Grab rails and weld seams.
      k.both((s) => k.bar([[-0.9, deck + 0.4, s * 1.02], [-0.6, deck + 0.44, s * 1.2], [0.0, deck + 0.44, s * 1.18], [0.3, deck + 0.4, s * 0.98]], 0.016, 5));
      k.torus(1.31, 0.014, 'y', [RING, deck + 0.17, 0], 32);
    });
    k.outside(() => {
      hatch(k.paint('camo'), -0.55, roof, 0.38, 0.3, 6);
      hatch(k.paint('camo'), -0.55, roof, -0.38, 0.28, 3);
      sight(k, [0.12, roof - 0.12, 0.45], 0.34, 0.3, 0.28);
      machineGun(k, [-0.25, roof + 0.34, 0.38], 1.5);
      smokeTubes(k, [-0.95, deck + 0.5, 1.08], 1, 3);
      smokeTubes(k, [-0.95, deck + 0.5, -1.08], -1, 3);
      // A missile rail over the gun.
      k.mid(() => {
        k.paint('gun').box(0.6, 0.08, 0.1, 0.02, [0.05, roof + 0.16, -0.28]);
        k.paint('olive').cyl(0.085, 1.25, 'x', 16, [0.15, roof + 0.27, -0.28]);
        k.paint('dark').cyl(0.07, 0.01, 'x', 14, [0.78, roof + 0.27, -0.28]);
      });
    });
    collar(k, EYE, deck + 0.45, VEHICLE_SCALE);
    crew(k);
    k.paint('camo').box(0.42, 0.34, 1.3, 0.04, [-1.72, deck + 0.32, 0]);
    k.loss(1, () => roll(k, [-1.72, deck + 0.6, 0], 1.1, 0.12));
    k.loss(2, () => aerial(k, [-1.1, deck + 0.68, 0.5], 2.2));
    beacon(k, [-1.0, roof - 0.02, 0], 1.4);
    turretMarks(k, { x: RING, y: deck + 0.46, z: 1.09, len: 0.8, tilt: 0.74 }, [-0.85, roof + 0.005, 0], [0.4, 1.15]);
  });
  k.on('mount', [0, 0, 0], () => {
    k.paint('camo').box(0.5, 0.36, 0.56, 0.08, [0.8, GUN - 0.02, 0]);
    // A light automatic beside the big gun.
    k.mid(() => {
      k.cyl(0.15, 0.4, 'x', 16, [1.2, GUN, 0], 0.11);
      k.paint('gun').cyl(0.03, 1.5, 'x', 10, [1.7, GUN + 0.02, 0.2]).cyl(0.045, 0.2, 'x', 10, [2.4, GUN + 0.02, 0.2]);
    });
  });
  cannon(k, 1.3, GUN, 0, 3.15, 0.08, { sleeve: 'bare', evacuator: 0.74, bulge: 1.9 });
}

// ---------------------------------------------------------------------------

const CHINA: HullPlan = {
  length: 6.3,
  width: 2.9,
  belly: 0.44,
  fender: 0.96,
  deck: 1.38,
  glacis: 1.7,
  gear: { idler: [2.55, 0.72, 0.26], sprocket: [-2.6, 0.7, 0.28], road: [1.85, -1.85, 6, 0.32], z: 1.14, width: 0.46 },
};

/** The big tank's arrowhead in small: chevron turret, tiled skirts, a cage astern. */
function china(k: Kit): void {
  const { deck } = CHINA;
  runningGear(k, CHINA.gear);
  tub(k, CHINA);
  k.both((s) => {
    k.paint('camo');
    bricks(k, [0.35, 0.92, s * 1.49], [4.4, 0.52, 0.1], 9, 1);
    k.box(1.7, 0.2, 0.34, 0.03, [-1.9, deck + 0.03, s * 1.24]);
  });
  slats(k, [[-1.95, 0.7, 1.5], [-3.0, 0.7, 1.5]], 0.56, 5);
  slats(k, [[-3.0, 0.7, -1.5], [-1.95, 0.7, -1.5]], 0.56, 5);
  k.paint('camo').at([2.25, deck - 0.1, 0], () => bricks(k, [0, 0, 0], [2.0, 1.0, 0.08], 5, 2, [Math.PI / 2, 0, Math.PI / 2]), 0, 0, -0.17);
  grille(k, [-2.35, deck + 0.005, 0], 1.0, 1.8, 10);
  k.mid(() => {
    hatch(k.paint('camo'), 1.35, deck, 0, 0.28, 3);
    k.paint('camo').box(0.1, 0.4, 1.9, 0.03, [-3.1, deck - 0.24, 0]);
  });

  k.on('turret', [RING, deck, 0], () => {
    k.paint('dark').cyl(0.95, 0.1, 'y', 26, [RING, deck + 0.03, 0]);
    k.paint('camo');
    k.stack([
      { y: deck + 0.07, ring: plan([[0.7, 0.32], [0.35, 0.95], [-1.1, 1.08], [-1.75, 0.9]]) },
      { y: deck + 0.78, ring: plan([[0.48, 0.32], [0.2, 0.76], [-1.1, 0.88], [-1.7, 0.76]]) },
    ], 0.03);
    k.both((s) => {
      const at = (x: number, z: number, y: number): P3 => [x, deck + y, s * z];
      k.loft([
        [at(0.62, 0.34, 0.1), at(1.42, 0.55, 0.1), at(0.2, 1.3, 0.1), at(-0.35, 1.05, 0.1)],
        [at(0.62, 0.34, 0.36), at(1.5, 0.55, 0.36), at(0.18, 1.34, 0.36), at(-0.35, 1.05, 0.36)],
        [at(0.5, 0.34, 0.74), at(0.86, 0.5, 0.74), at(-0.05, 1.02, 0.74), at(-0.35, 0.88, 0.74)],
      ]);
      bricks(k, [-0.95, deck + 0.42, s * 1.08], [1.05, 0.46, 0.12], 3, 1, [s * -0.27, 0, 0]);
    });
    k.outside(() => {
      hatch(k.paint('camo'), -0.7, deck + 0.78, 0.42, 0.3, 7);
      hatch(k.paint('camo'), -0.75, deck + 0.78, -0.42, 0.28, 3);
      sight(k, [0.12, deck + 0.76, 0.46], 0.36, 0.3, 0.32);
      k.mid(() => {
        k.paint('camo').cyl(0.12, 0.36, 'y', 14, [-0.25, deck + 0.94, -0.3]);
        k.box(0.26, 0.24, 0.26, 0.04, [-0.25, deck + 1.22, -0.3]).paint('glass').box(0.02, 0.13, 0.17, 0, [-0.115, deck + 1.22, -0.3]);
      });
      machineGun(k, [-0.75, deck + 1.14, -0.42], 1.3);
      smokeTubes(k, [-1.45, deck + 0.55, 1.0], 1, 4);
      smokeTubes(k, [-1.45, deck + 0.55, -1.0], -1, 4);
    });
    collar(k, EYE, deck + 0.6, VEHICLE_SCALE);
    crew(k);
    roofWear(k, -0.6, 0.25, deck + 0.78, 0.7);
    slats(k, [[-1.6, deck + 0.18, 1.12], [-2.1, deck + 0.18, 0.95], [-2.45, deck + 0.18, 0.5], [-2.45, deck + 0.18, -0.5], [-2.1, deck + 0.18, -0.95], [-1.6, deck + 0.18, -1.12]], 0.5, 6);
    k.loss(1, () => {
      roll(k, [-2.05, deck + 0.4, 0], 1.2, 0.14);
      ammoBox(k, [-2.05, deck + 0.52, 0.3], Math.PI / 2);
    });
    k.loss(2, () => aerial(k, [-1.6, deck + 0.78, 0.62], 2.5));
    aerial(k, [-1.6, deck + 0.78, -0.62], 2.5);
    beacon(k, [-1.45, deck + 0.79, 0], 1.4);
    turretMarks(k, { x: -0.95, y: deck + 0.45, z: 1.15, len: 0.85, tilt: 0.27 }, [-1.12, deck + 0.79, 0], [0.42, 1.45]);
    k.both((s) => k.paint('team').at([0.38, deck + 0.75, s * 0.7], () => k.box(0.75, 0.012, 0.11, 0), 0, s * 0.5, 0));
  });
  k.on('mount', [0, 0, 0], () => {
    k.paint('camo').box(0.6, 0.42, 0.54, 0.09, [0.98, GUN, 0]);
    k.mid(() => k.cyl(0.16, 0.45, 'x', 16, [1.4, GUN, 0], 0.12));
  });
  cannon(k, 1.3, GUN, 0, 3.15, 0.078, { evacuator: 0.56, bulge: 1.75, brake: true });
}

// ---------------------------------------------------------------------------

const IRAN: HullPlan = {
  length: 6.0,
  width: 2.7,
  belly: 0.42,
  fender: 0.94,
  deck: 1.32,
  glacis: 1.9,
  nose: 0.08,
  undercut: 1.3,
  gear: { idler: [2.4, 0.74, 0.25], sprocket: [-2.45, 0.72, 0.27], road: [1.7, -1.8, 5, 0.36], z: 1.1, width: 0.42 },
};

/** A little cone of a turret between two pairs of missile tubes, bars down the flanks, wheels and cans lashed on. */
function iran(k: Kit): void {
  const { deck } = IRAN;
  runningGear(k, IRAN.gear);
  tub(k, IRAN);
  slats(k, [[1.7, 0.84, 1.5], [-2.6, 0.84, 1.5]], 0.6, 5, 0.22);
  slats(k, [[-2.6, 0.84, -1.5], [1.7, 0.84, -1.5]], 0.6, 5, 0.22);
  k.both((s) => {
    k.paint('camo').box(2.4, 0.26, 0.28, 0.04, [-1.35, deck + 0.05, s * 1.2]);
    k.paint('drum').loss(1, () => k.cyl(0.17, 0.7, 'z', 16, [-2.96, deck - 0.14, s * 0.55], 0.17, 0.03));
  });
  k.mid(() => {
    k.at([2.1, deck - 0.02, 0.62], () => k.paint('rubber').cyl(0.33, 0.13, 'y', 20).paint('base').cyl(0.25, 0.14, 'y', 18).paint('gun').cyl(0.09, 0.17, 'y', 12), 0, 0, -0.15);
    hatch(k.paint('camo'), 1.1, deck, -0.55, 0.28, 3);
    k.paint('camo').box(0.1, 0.6, 1.2, 0.03, [-2.98, 1.0, 0]);
  });
  k.fine(() => k.at([2.2, deck - 0.06, -0.6], () => {
    for (let i = 0; i < 4; i++) k.paint('gun').box(0.2, 0.08, 0.28, 0.015, [-0.33 + i * 0.22, 0, 0]).paint('rubber').box(0.1, 0.05, 0.22, 0.01, [-0.33 + i * 0.22, 0.055, 0]);
  }, 0, 0, -0.14));
  grille(k, [-2.1, deck + 0.005, 0], 1.1, 1.7, 9);
  tools(k, [0.2, deck + 0.04, -1.2], -1);

  const roof = deck + 0.76;
  k.on('turret', [RING, deck, 0], () => {
    k.paint('dark').cyl(0.95, 0.08, 'y', 26, [RING, deck + 0.02, 0]);
    k.paint('camo');
    dome(k, RING, deck + 0.05, 0.72, 1.2, 1.05, 0.98);
    k.both((s) => {
      // Missiles in pairs on arms, in their transport tubes.
      const pair = () => k.at([-0.25, deck + 0.74, s * 1.2], () => {
        k.paint('base').box(0.5, 0.1, 0.4, 0.02, [0, -0.2, s * -0.12]);
        k.paint('olive');
        for (const t of [-1, 1]) k.cyl(0.13, 1.75, 'x', 16, [0.05, 0, t * 0.145]);
        k.mid(() => {
          k.paint('dark');
          for (const t of [-1, 1]) k.cyl(0.108, 0.012, 'x', 16, [0.93, 0, t * 0.145]);
          k.fine(() => {
            for (const t of [-1, 1]) for (const x of [-0.6, 0.05, 0.7]) k.paint('gun').torus(0.133, 0.014, 'x', [x, 0, t * 0.145], 16);
          });
        });
      }, 0, 0, 0.07);
      if (s < 0) k.loss(1, pair);
      else pair();
    });
    k.outside(() => {
      k.paint('camo').cyl(0.4, 0.26, 'y', 20, [-0.6, roof, 0.3]);
      hatch(k, -0.6, roof + 0.12, 0.3, 0.3, 5);
      hatch(k.paint('camo'), -0.55, roof - 0.04, -0.42, 0.26, 0);
      machineGun(k, [-0.25, roof + 0.44, 0.3], 1.5);
      sight(k, [0.1, roof - 0.1, -0.3], 0.34, 0.34, 0.3);
      smokeTubes(k, [0.35, deck + 0.55, 0.92], 1, 3);
      smokeTubes(k, [0.35, deck + 0.55, -0.92], -1, 3);
    });
    collar(k, EYE, deck + 0.45, VEHICLE_SCALE);
    crew(k);
    k.mid(() => k.paint('camo').box(0.26, 0.3, 0.32, 0.04, [0.62, deck + 0.72, -0.42]).paint('glass').cyl(0.12, 0.02, 'x', 16, [0.755, deck + 0.72, -0.42]));
    basket(k, [[-1.2, deck + 0.14, 0.75], [-1.95, deck + 0.14, 0.7], [-1.95, deck + 0.14, -0.7], [-1.2, deck + 0.14, -0.75]], 0.36);
    k.loss(1, () => {
      roll(k, [-1.62, deck + 0.3, 0.1], 1.1, 0.15);
      k.mid(() => k.paint('scarf').box(0.36, 0.16, 0.6, 0.06, [-1.62, deck + 0.5, -0.1]));
    });
    k.paint('base');
    jerryCan(k, [-2.05, deck + 0.14, -0.35]);
    k.loss(2, () => aerial(k, [-1.2, deck + 0.55, 0.45], 2.3));
    beacon(k, [-1.1, roof - 0.1, 0], 1.4);
    turretMarks(k, { x: -0.45, y: deck + 0.36, z: 0.985, len: 0.6, tilt: 0.05 }, [-0.62, roof + 0.0, 0], [0.4, 0.9]);
    k.both((s) => k.paint('team').box(0.36, 0.012, 0.42, 0, [-0.75, deck + 0.845, s * 1.2]));
  });
  k.on('mount', [0, 0, 0], () => {
    k.paint('camo').box(0.5, 0.34, 0.44, 0.09, [0.85, GUN - 0.02, 0]);
    k.mid(() => k.cyl(0.14, 0.4, 'x', 16, [1.2, GUN, 0], 0.1));
  });
  cannon(k, 1.3, GUN, 0, 3.15, 0.07, { sleeve: 'bare', bulge: 1.7, evacuator: 0.8 });
}

// ---------------------------------------------------------------------------

const armies: Readonly<Record<Army, (k: Kit) => void>> = { usa, united_kingdom: unitedKingdom, russia, china, iran };

export const lightTank: UnitModel = {
  scale: VEHICLE_SCALE,
  motion: 'tracked',
  turret: [RING, 1.38, 0],
  trunnion: [0.65, GUN, 0],
  elevation: [-10, 24],
  lob: 0,
  recoil: 0.3,
  kick: 1.8,
  muzzles: [[4.45, GUN, 0]],
  eye: EYE,
  boom: [1.8, 0.65],
  stance: [2.0, 1.2],
  swayY: 0.75,
  radius: 4.2,
  look: TANK_LOOK,
  hull: [-3.15, 3.15, 1.55],
  build: usa,
  armies,
};
