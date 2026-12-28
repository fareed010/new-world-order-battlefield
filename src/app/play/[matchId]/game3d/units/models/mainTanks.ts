/** The main battle tank, as each army builds it. All five share footprint, gun position and hatch (`heavyTank`). */

import type { Kit, P3 } from '../kit';
import { TANK_LOOK, VEHICLE_SCALE, bricks, cannon, collar, dome, kitbags, plan, plates, roofGun, slats, tub, turretMarks, type HullPlan } from './armour';
import { openHatch, roofWear } from './cabins';
import { builtBy } from './model';
import { aerial, ammoBox, backpack, basket, beacon, cable, grille, hatch, jerryCan, machineGun, roll, runningGear, sight, smokeTubes, tools } from './parts';

const EYE: P3 = [0.55, 2.8, 0.3];
/** Middle of the turret ring, and the height of the gun. */
const [RING, GUN] = [0.1, 1.93];

const crew = (k: Kit) => openHatch(k, EYE, VEHICLE_SCALE, { gun: true });

// ---------------------------------------------------------------------------

const USA: HullPlan = {
  length: 7.7,
  width: 3.66,
  belly: 0.46,
  fender: 1.02,
  deck: 1.44,
  glacis: 2.5,
  nose: 0.2,
  gear: { idler: [3.18, 0.72, 0.31], sprocket: [-3.2, 0.7, 0.33], road: [2.35, -2.4, 7, 0.335], z: 1.42, width: 0.62 },
};

/** Wide and slab-sided: flat cheeks, a long bustle with a full rack, armour tiles on deep skirts, big exhaust louvres. */
function usa(k: Kit): void {
  const { deck } = USA;
  runningGear(k, USA.gear);
  tub(k, USA);
  plates(k, USA, 0.66);
  k.paint('camo').both((s) => bricks(k, [0.75, 0.86, s * 1.83], [4.6, 0.52, 0.05], 9, 2));
  grille(k, [-2.5, deck + 0.005, 0.72], 1.5, 1.2, 11);
  grille(k, [-2.5, deck + 0.005, -0.72], 1.5, 1.2, 11);
  k.mid(() => {
    // The whole back is one exhaust grille.
    k.paint('dark').box(0.05, 0.44, 2.3, 0, [-3.83, deck - 0.28, 0]);
    k.fine(() => {
      k.paint('base');
      for (let i = 0; i < 6; i++) k.at([-3.85, deck - 0.46 + i * 0.072, 0], () => k.box(0.055, 0.014, 2.3, 0), 0, 0, 0.5);
      k.both((s) => k.box(0.06, 0.48, 0.05, 0.01, [-3.85, deck - 0.28, s * 1.16]).box(0.06, 0.48, 0.05, 0.01, [-3.85, deck - 0.28, s * 0.4]));
    });
    hatch(k.paint('camo'), 1.7, deck - 0.05, 0, 0.3, 3);
  });
  cable(k, [[2.0, deck - 0.02, 1.3], [1.0, deck + 0.03, 1.55], [-1.2, deck + 0.03, 1.58], [-2.9, deck + 0.03, 1.5]]);
  tools(k, [-1.4, deck + 0.04, -1.52], -1);
  k.fine(() => k.both((s) => k.at([2.55, deck - 0.13, s * 0.95], () => k.paint('camo').box(0.95, 0.05, 0.8, 0.015), 0, 0, -0.1)));

  k.on('turret', [RING, deck, 0], () => {
    k.paint('dark').cyl(1.12, 0.12, 'y', 28, [RING, deck + 0.03, 0]);
    k.paint('camo');
    k.stack([
      { y: deck + 0.08, ring: plan([[2.0, 0.42], [1.25, 1.62], [-1.5, 1.66], [-2.9, 1.52]]) },
      { y: deck + 0.42, ring: plan([[2.2, 0.42], [1.4, 1.7], [-1.5, 1.72], [-2.95, 1.58]]) },
      { y: deck + 0.98, ring: plan([[1.3, 0.42], [0.85, 1.46], [-1.5, 1.52], [-2.9, 1.42]]) },
    ], 0.035);
    k.fine(() => {
      k.both((s) => {
        // Seams of the cheek armour, blow-off panels, stowage bins along the flanks.
        k.paint('dark').bar([[1.42, deck + 0.44, s * 1.69], [0.9, deck + 0.975, s * 1.44]], 0.012);
        k.bar([[0.2, deck + 0.12, s * 1.65], [0.2, deck + 0.42, s * 1.71], [0.2, deck + 0.97, s * 1.5]], 0.01);
        k.paint('camo').box(1.1, 0.03, 1.05, 0.01, [-2.1, deck + 0.995, s * 0.62]);
        for (let i = 0; i < 3; i++) k.at([-0.35 - i * 0.78, deck + 0.52, s * 1.72], () => k.paint('camo').box(0.72, 0.4, 0.14, 0.02).as('gun', () => k.box(0.1, 0.05, 0.03, 0.005, [0, 0.08, s * 0.08])), s * -0.2, 0, 0);
      });
      k.paint('gun').both((s) => {
        for (let i = 0; i < 4; i++) k.cyl(0.018, 0.02, 'y', 6, [-2.5 + i * 0.28, deck + 1.02, s * 1.2]);
      });
    });
    k.outside(() => {
      hatch(k.paint('camo'), -0.35, deck + 0.98, 0.62, 0.34, 7);
      hatch(k.paint('camo'), -0.35, deck + 0.98, -0.62, 0.3, 3);
      // The gunner's boxed sight, a hunter sight on a post, the loader's gun behind its shield.
      sight(k, [0.75, deck + 0.94, 0.78], 0.6, 0.34, 0.5);
      k.mid(() => {
        k.paint('camo').cyl(0.17, 0.3, 'y', 16, [0.4, deck + 1.12, -0.62]);
        k.box(0.32, 0.3, 0.36, 0.05, [0.4, deck + 1.4, -0.62]);
        k.paint('glass').box(0.02, 0.17, 0.24, 0, [0.565, deck + 1.4, -0.62]);
        k.both((s) => k.at([-0.05, deck + 1.28, -0.62 + s * 0.3], () => k.paint('camo').box(0.5, 0.4, 0.035, 0.01), 0, s * -0.2, 0));
      });
      machineGun(k, [-0.05, deck + 1.36, -0.62], 1.1);
      roofGun(k, [-0.55, deck + 1.02, 0.3]);
      smokeTubes(k, [0.95, deck + 0.74, 1.66], 1);
      smokeTubes(k, [0.95, deck + 0.74, -1.66], -1);
    });
    // The boxes that shoot down rockets: a flat radar face and a launcher on each flank.
    k.outside(() => k.both((s) => {
      k.paint('camo').box(1.25, 0.5, 0.36, 0.05, [-0.55, deck + 0.98, s * 1.66]);
      k.mid(() => {
        k.paint('base').box(0.5, 0.36, 0.04, 0.01, [-0.2, deck + 1.0, s * 1.85]);
        k.paint('dark').box(0.42, 0.3, 0.02, 0, [-0.85, deck + 1.0, s * 1.85]).box(0.04, 0.3, 0.26, 0.01, [0.085, deck + 0.98, s * 1.66]);
        k.paint('base').box(0.9, 0.2, 0.2, 0.02, [-0.55, deck + 0.7, s * 1.6]);
      });
    }));
    crew(k);
    roofWear(k, -0.2, 0.8, deck + 0.98, 1.2);
    basket(k, [[-1.9, deck + 0.3, 1.66], [-2.95, deck + 0.3, 1.62], [-3.62, deck + 0.3, 1.5], [-3.62, deck + 0.3, -1.5], [-2.95, deck + 0.3, -1.62], [-1.9, deck + 0.3, -1.66]], 0.5);
    k.far(() => k.paint('canvas').box(0.6, 0.45, 2.7, 0, [-3.25, deck + 0.52, 0]));
    k.loss(1, () => {
      kitbags(k, [-3.28, deck + 0.3, -0.35], 5);
      k.mid(() => k.paint('canvas').box(0.52, 0.42, 0.62, 0.1, [-3.28, deck + 0.52, 1.02]));
      backpack(k, [-3.8, deck + 0.3, 0.45], Math.PI);
      backpack(k, [-3.8, deck + 0.3, -0.05], Math.PI);
    });
    k.paint('base');
    jerryCan(k, [-3.74, deck + 0.3, -0.8]);
    k.paint('sand');
    jerryCan(k, [-3.74, deck + 0.3, -1.2]);
    k.loss(2, () => aerial(k, [-2.7, deck + 0.98, 1.25], 2.6));
    aerial(k, [-2.7, deck + 0.98, -1.25], 2.6);
    beacon(k, [-2.2, deck + 1.0, 0], 1.6);
    turretMarks(k, { x: -1.1, y: deck + 0.83, z: 1.61, len: 1.5, tilt: 0.36 }, [-1.3, deck + 1.005, 0], [0.6, 2.5]);
  });
  k.on('mount', [0, 0, 0], () => {
    k.paint('camo').box(0.8, 0.6, 0.8, 0.1, [1.75, GUN, 0]);
    k.mid(() => {
      k.cyl(0.21, 0.5, 'x', 18, [2.3, GUN, 0], 0.17);
      k.paint('gun').pipe(0.03, 0.02, 0.3, 'x', 8, [2.2, 2.02, 0.28]);
    });
  });
  cannon(k, 2.2, GUN, 0, 4.15, 0.092);
}

// ---------------------------------------------------------------------------

const UK: HullPlan = {
  length: 7.7,
  width: 3.44,
  belly: 0.48,
  fender: 1.0,
  deck: 1.42,
  glacis: 1.6,
  nose: 0.06,
  gear: { idler: [3.15, 0.78, 0.3], sprocket: [-3.2, 0.74, 0.34], road: [2.3, -2.35, 6, 0.39], z: 1.33, width: 0.62 },
};

/** Low and long: a turret whose whole front is one shallow wedge, boxes of armour down both sides, bars round the engine. */
function unitedKingdom(k: Kit): void {
  const { deck } = UK;
  runningGear(k, UK.gear);
  tub(k, UK);
  k.paint('camo').both((s) => {
    // Armour modules standing proud of the hull, each its own box.
    const n = k.lod === 2 ? 1 : 5;
    for (let i = 0; i < n; i++) {
      const long = 5.2 / n;
      const panel = () => k.at([3.15 - (i + 0.5) * long, 0.9, s * 1.76], () => k.side([[-long / 2 + 0.02, -0.33], [long / 2 - 0.02, -0.33], [long / 2 - 0.02, 0.4], [long / 2 - 0.06, 0.47], [-long / 2 + 0.06, 0.47], [-long / 2 + 0.02, 0.4]], 0.09, 0.03));
      if (i === 3) k.loss(s > 0 ? 1 : 2, panel);
      else panel();
      k.fine(() => k.paint('gun').both((t) => k.cyl(0.028, 0.02, 'z', 6, [3.15 - (i + 0.5) * long + t * long * 0.36, 1.2, s * 1.855])).paint('camo'));
    }
  });
  slats(k, [[-2.1, 0.72, 1.8], [-3.72, 0.72, 1.8]], 0.78, 7, 0.14);
  slats(k, [[-3.72, 0.72, -1.8], [-2.1, 0.72, -1.8]], 0.78, 7, 0.14);
  slats(k, [[-3.8, 0.8, 1.7], [-3.8, 0.8, -1.7]], 0.6);
  grille(k, [-2.4, deck + 0.005, 0.66], 1.0, 1.1, 8);
  grille(k, [-2.4, deck + 0.005, -0.66], 1.0, 1.1, 8);
  k.mid(() => {
    k.paint('camo').both((s) => k.cyl(0.19, 0.95, 'x', 18, [-3.2, deck + 0.13, s * 0.75]));
    k.box(0.5, 0.14, 0.9, 0.03, [-3.25, deck + 0.05, 0]);
    hatch(k, 2.1, deck - 0.02, 0, 0.3, 3);
  });
  // A rolled net along the bow and a tow rope looped over it.
  roll(k, [2.95, deck - 0.02, 0], 2.2, 0.13);
  cable(k, [[3.5, deck - 0.12, 1.05], [2.6, deck + 0.04, 1.32], [2.3, deck + 0.04, 0.85], [2.65, deck + 0.02, 0.62]], 0.026);
  tools(k, [0.6, deck + 0.04, -1.45], -1);

  k.on('turret', [RING, deck, 0], () => {
    k.paint('dark').cyl(1.12, 0.12, 'y', 28, [RING, deck + 0.03, 0]);
    k.paint('camo');
    // Nose low and far out, roof far back: from the side one straight slope.
    k.stack([
      { y: deck + 0.08, ring: plan([[2.35, 0.6], [1.9, 1.05], [-0.6, 1.5], [-2.3, 1.32]]) },
      { y: deck + 0.24, ring: plan([[2.6, 0.6], [2.1, 1.12], [-0.6, 1.62], [-2.4, 1.42]]) },
      { y: deck + 0.94, ring: plan([[0.62, 0.56], [0.5, 0.9], [-0.6, 1.2], [-2.35, 1.12]]) },
    ], 0.03);
    // Boxes along the flanks, a long bin under the bustle.
    k.both((s) => k.at([-0.35, deck + 0.56, s * 1.47], () => bricks(k, [0, 0, 0], [2.4, 0.5, 0.2], 3, 1), s * -0.5, 0.0, 0));
    k.box(0.72, 0.52, 2.2, 0.05, [-2.72, deck + 0.52, 0]);
    k.outside(() => {
      hatch(k.paint('camo'), -0.35, deck + 0.94, 0.55, 0.34, 8);
      hatch(k.paint('camo'), -0.4, deck + 0.94, -0.5, 0.3, 3);
      // Thermal sight in an armoured drum over the gun, the commander's own sight beside his hatch.
      k.mid(() => {
        k.paint('camo').cyl(0.24, 0.5, 'y', 18, [0.35, deck + 1.12, -0.2]);
        k.box(0.42, 0.3, 0.46, 0.05, [0.4, deck + 1.45, -0.2]);
        k.paint('lens').box(0.02, 0.17, 0.3, 0, [0.615, deck + 1.45, -0.2]);
      });
      sight(k, [0.45, deck + 0.9, 0.78], 0.4, 0.32, 0.34);
      machineGun(k, [-0.45, deck + 1.3, -0.5], 1.2);
      smokeTubes(k, [1.35, deck + 0.52, 1.25], 1, 5);
      smokeTubes(k, [1.35, deck + 0.52, -1.25], -1, 5);
    });
    crew(k);
    roofWear(k, -0.3, 0.5, deck + 0.94, 0.95);
    collar(k, EYE, deck + 0.8, VEHICLE_SCALE);
    // Strips of scrim over the wedge.
    k.fine(() => {
      for (let i = 0; i < 26; i++) {
        const t = 0.12 + 0.76 * ((i * 0.618) % 1);
        const z = (((i * 0.382) % 1) - 0.5) * 1.9;
        if (Math.abs(z) < 0.5) continue;
        k.at([2.5 - t * 1.95, deck + 0.25 + t * 0.68, z], () => k.paint(i % 2 ? 'canvas' : 'cloth').box(0.24, 0.02, 0.16, 0.006), 0, i, -0.34);
      }
    });
    basket(k, [[-2.45, deck + 0.8, 1.05], [-3.4, deck + 0.35, 1.05], [-3.4, deck + 0.35, -1.05], [-2.45, deck + 0.8, -1.05]], 0.34);
    k.loss(1, () => {
      roll(k, [-2.75, deck + 0.94, 0], 2.0, 0.17);
      backpack(k, [-3.24, deck + 0.35, 0.6], Math.PI);
      backpack(k, [-3.24, deck + 0.35, 0.1], Math.PI);
      backpack(k, [-3.24, deck + 0.35, -0.42], Math.PI);
    });
    k.loss(2, () => aerial(k, [-2.2, deck + 0.94, 0.95], 2.4));
    aerial(k, [-2.2, deck + 0.94, -0.95], 2.4);
    beacon(k, [-1.95, deck + 0.95, 0], 1.6);
    turretMarks(k, { x: -1.95, y: deck + 0.6, z: 1.36, len: 0.72, tilt: 0.36 }, [-1.3, deck + 0.965, 0], [0.6, 2.0]);
  });
  k.on('mount', [0, 0, 0], () => {
    // No mantlet: the gun comes out of a cloth collar.
    k.paint('camo').box(0.7, 0.42, 0.72, 0.1, [1.6, GUN, 0]);
    k.mid(() => k.paint('canvas').lathe([[0.27, 0], [0.29, 0.12], [0.24, 0.2], [0.25, 0.3], [0.19, 0.42], [0.15, 0.5]], 'x', 20, [1.9, GUN, 0]));
  });
  cannon(k, 2.2, GUN, 0, 4.15, 0.096, { sleeve: 'wrapped', evacuator: 0.56, bulge: 1.95 });
}

// ---------------------------------------------------------------------------

const RUSSIA: HullPlan = {
  length: 6.9,
  width: 3.5,
  belly: 0.42,
  fender: 0.98,
  deck: 1.3,
  glacis: 1.5,
  nose: 0.04,
  gear: { idler: [2.95, 0.74, 0.29], sprocket: [-2.95, 0.72, 0.32], road: [2.15, -2.15, 6, 0.41], z: 1.38, width: 0.58 },
};

/** Low, round and bristling: a dome behind a ring of wedges under a lattice roof on posts, six big wheels, fuel drums and a log across the stern. */
function russia(k: Kit): void {
  const { deck } = RUSSIA;
  runningGear(k, RUSSIA.gear);
  tub(k, RUSSIA);
  k.both((s) => {
    // Rubber skirts, square armour plates hung on them ahead.
    k.paint('rubber').box(5.6, 0.36, 0.03, 0.005, [-0.1, 0.84, s * 1.74]);
    k.paint('camo');
    bricks(k, [1.65, 0.86, s * 1.79], [2.0, 0.5, 0.08], 3, 1);
    // Flat stowage along the fenders.
    k.box(2.6, 0.2, 0.42, 0.03, [-0.9, deck - 0.02, s * 1.5]);
    k.fine(() => {
      k.paint('gun');
      for (let i = 0; i < 4; i++) k.box(0.03, 0.05, 0.12, 0.005, [0.2 - i * 0.7, deck + 0.02, s * 1.72]);
      // Flaps before the tracks.
      k.paint('rubber').box(0.02, 0.4, 0.62, 0, [3.29, 0.63, s * 1.4]);
    });
  });
  // Wedge bricks on the glacis.
  k.paint('camo').at([2.72, deck - 0.09, 0], () => k.at([0, 0, 0], () => bricks(k, [0, 0, 0], [2.5, 1.2, 0.09], 6, 3), Math.PI / 2, 0, Math.PI / 2), 0, 0, -0.17);
  grille(k, [-2.5, deck + 0.005, 0], 1.0, 2.4, 9);
  k.loss(1, () => k.both((s) => {
    k.paint('drum').cyl(0.235, 1.15, 'z', 20, [-3.6, deck - 0.02, s * 0.72], 0.235, 0.03);
    k.fine(() => k.both((t) => k.paint('base').torus(0.24, 0.018, 'z', [-3.6, deck - 0.02, s * 0.72 + t * 0.28], 20)).paint('gun').cyl(0.04, 0.05, 'y', 8, [-3.6, deck + 0.23, s * 0.72]));
  }));
  k.mid(() => {
    k.paint('wood').cyl(0.12, 2.9, 'z', 12, [-3.55, deck - 0.42, 0]);
    k.paint('rust').box(0.75, 0.2, 0.1, 0.03, [-2.0, deck - 0.12, 1.72]);
    hatch(k.paint('camo'), 1.62, deck - 0.02, 0, 0.28, 3);
  });
  cable(k, [[-1.9, deck + 0.03, 1.2], [-2.9, deck + 0.05, 0.9], [-2.95, deck + 0.05, -0.9], [-1.9, deck + 0.03, -1.2]]);

  const roof = deck + 0.88;
  k.on('turret', [RING, deck, 0], () => {
    k.paint('dark').cyl(1.12, 0.1, 'y', 28, [RING, deck + 0.02, 0]);
    k.paint('camo');
    dome(k, RING, deck + 0.05, 0.83, 1.42, 1.45, 1.42);
    // A clamshell of wedges round the front, thin side turned to the enemy.
    k.both((s) => {
      for (let i = 0; i < 4; i++) {
        const a = 0.4 + i * 0.37;
        const wedge = () => k.at([RING + Math.cos(a) * 1.22, deck + 0.14, s * Math.sin(a) * 1.26], () => k.side([[-0.1, 0], [0.32, 0.04], [0.72, 0.3], [0.2, 0.6], [-0.2, 0.68]], 0.27, 0.025), 0, -s * a, 0);
        if (i === 2) k.loss(s > 0 ? 1 : 2, wedge);
        else wedge();
      }
      // Bins round the back.
      for (let i = 0; i < 3; i++) {
        const a = 2.0 + i * 0.36;
        k.at([RING + Math.cos(a) * 1.55, deck + 0.38, s * Math.sin(a) * 1.5], () => k.box(0.36, 0.44, 0.56, 0.04), 0, -s * a, 0);
      }
    });
    // Tiles on the roof.
    k.fine(() => k.both((s) => {
      for (let i = 0; i < 4; i++) k.at([RING + 0.98 - i * 0.1, deck + 0.73 + (i === 3 ? 0.02 : 0), s * (0.46 + i * 0.2)], () => k.paint('camo').box(0.3, 0.07, 0.19, 0.015), s * (0.1 + i * 0.09), 0, -0.5 + i * 0.05);
    }));
    // The wading tube, slung across the stern; box behind.
    k.paint('base').cyl(0.12, 2.3, 'z', 16, [-1.62, deck + 0.78, 0]);
    k.paint('camo').box(0.5, 0.42, 1.5, 0.04, [-1.72, deck + 0.42, 0]);
    k.outside(() => {
      // The commander's cupola with the big gun on it.
      k.paint('camo').cyl(0.46, 0.2, 'y', 22, [-0.3, roof + 0.02, 0.52]);
      hatch(k, -0.3, roof + 0.1, 0.52, 0.32, 6);
      hatch(k.paint('camo'), -0.2, roof - 0.03, -0.55, 0.3, 3);
      k.mid(() => k.paint('gun').bar([[0.1, roof + 0.12, 0.52], [0.24, roof + 0.42, 0.52]], 0.05, 8));
      machineGun(k, [0.28, roof + 0.46, 0.52], 1.9);
      sight(k, [0.75, roof - 0.18, 0.55], 0.42, 0.34, 0.36);
      sight(k, [-0.15, roof, 0.0], 0.3, 0.42, 0.34);
      smokeTubes(k, [0.45, deck + 0.8, 1.36], 1, 6);
      smokeTubes(k, [0.45, deck + 0.8, -1.36], -1, 6);
      canopy(k, roof);
    });
    collar(k, EYE, deck + 0.5, VEHICLE_SCALE);
    crew(k);
    // Two red-eyed jammers beside the gun.
    k.mid(() => k.both((s) => {
      k.paint('camo').box(0.3, 0.32, 0.34, 0.03, [1.5, deck + 0.92, s * 0.6]);
      k.paint('lens').cyl(0.12, 0.03, 'x', 18, [1.66, deck + 0.92, s * 0.6]);
      k.paint('base').box(0.2, 0.3, 0.1, 0.02, [1.42, deck + 0.7, s * 0.6]);
    }));
    k.loss(2, () => aerial(k, [-1.3, deck + 0.75, 0.85], 2.4));
    aerial(k, [-1.3, deck + 0.75, -0.85], 2.0);
    beacon(k, [-1.05, roof - 0.12, 0], 1.6);
    turretMarks(k, { x: -0.62, y: deck + 0.56, z: 1.36, len: 0.62, tilt: 0.34 }, [-0.72, roof + 0.0, -0.05], [0.42, 1.5]);
    k.paint('team').box(0.42, 0.012, 1.4, 0, [-1.72, deck + 0.64, 0]);
  });
  k.on('mount', [0, 0, 0], () => {
    k.paint('camo').box(0.7, 0.46, 0.5, 0.1, [1.6, GUN, 0]);
    k.mid(() => {
      k.paint('canvas').lathe([[0.25, 0], [0.27, 0.1], [0.21, 0.2], [0.2, 0.32], [0.15, 0.42]], 'x', 18, [1.85, GUN, 0]);
      k.paint('gun').pipe(0.028, 0.018, 0.3, 'x', 8, [2.0, GUN + 0.05, 0.3]);
    });
  });
  cannon(k, 2.2, GUN, 0, 4.15, 0.094, { evacuator: 0.7, bulge: 2.0 });
}

// ---------------------------------------------------------------------------

const CHINA: HullPlan = {
  length: 7.6,
  width: 3.54,
  belly: 0.45,
  fender: 1.0,
  deck: 1.42,
  glacis: 2.1,
  gear: { idler: [3.12, 0.74, 0.3], sprocket: [-3.15, 0.72, 0.33], road: [2.3, -2.35, 6, 0.37], z: 1.38, width: 0.6 },
};

/** An arrowhead: two great chevrons beside the gun, a cage curving round the stern, tiles down the skirts. */
function china(k: Kit): void {
  const { deck } = CHINA;
  runningGear(k, CHINA.gear);
  tub(k, CHINA);
  k.both((s) => {
    k.paint('camo').box(6.4, 0.44, 0.03, 0.005, [-0.1, 0.88, s * 1.75]);
    bricks(k, [1.1, 0.88, s * 1.8], [4.0, 0.46, 0.08], 7, 1);
    k.box(2.2, 0.22, 0.4, 0.03, [-1.6, deck + 0.02, s * 1.5]);
  });
  // A chevron of plates on the glacis too.
  k.mid(() => k.both((s) => k.at([2.55, deck - 0.1, s * 0.66], () => {
    k.paint('camo').box(1.5, 0.09, 1.1, 0.02);
    k.fine(() => k.paint('dark').box(0.02, 0.012, 1.05, 0, [0.25, 0.046, 0]).box(0.02, 0.012, 1.05, 0, [-0.25, 0.046, 0]));
  }, 0, s * 0.18, -0.1)));
  grille(k, [-2.65, deck + 0.005, 0.62], 1.4, 1.0, 13);
  grille(k, [-2.65, deck + 0.005, -0.62], 1.4, 1.0, 13);
  k.mid(() => {
    hatch(k.paint('camo'), 1.75, deck + 0.0, 0, 0.29, 3);
    k.paint('camo').box(0.36, 0.34, 2.5, 0.04, [-3.6, deck - 0.02, 0]);
    k.paint('dark').box(0.04, 0.26, 0.8, 0, [-3.79, deck - 0.06, 0.6]);
  });
  cable(k, [[1.6, deck + 0.02, -1.3], [0.4, deck + 0.05, -1.6], [-1.2, deck + 0.05, -1.62]]);

  k.on('turret', [RING, deck, 0], () => {
    k.paint('dark').cyl(1.12, 0.12, 'y', 28, [RING, deck + 0.03, 0]);
    k.paint('camo');
    k.stack([
      { y: deck + 0.08, ring: plan([[1.55, 0.4], [0.9, 1.3], [-1.2, 1.5], [-2.1, 1.25]]) },
      { y: deck + 0.94, ring: plan([[1.15, 0.4], [0.65, 1.05], [-1.2, 1.22], [-2.05, 1.05]]) },
    ], 0.035);
    // The arrowhead: a hollow wedge on either side of the gun, split by a groove.
    k.both((s) => {
      const chevron = (y0: number, y1: number, out: number) => {
        const at = (x: number, z: number, y: number): P3 => [x, y, s * z];
        k.loft([
          [at(1.35, 0.42, y0), at(2.35 + out, 0.72, y0), at(0.75, 1.72, y0), at(0.1, 1.5, y0)],
          [at(1.3, 0.42, y1), at(2.2 + out - (y1 - y0) * 0.9, 0.7, y1), at(0.6, 1.62, y1), at(0.1, 1.3, y1)],
        ]);
      };
      chevron(deck + 0.12, deck + 0.46, 0.16);
      chevron(deck + 0.5, deck + 0.9, 0.12);
      bricks(k, [-0.65, deck + 0.5, s * 1.5], [1.3, 0.62, 0.16], 3, 2, [s * -0.28, 0, 0]);
    });
    k.outside(() => {
      hatch(k.paint('camo'), -0.35, deck + 0.94, 0.55, 0.33, 7);
      hatch(k.paint('camo'), -0.35, deck + 0.94, -0.6, 0.3, 3);
      sight(k, [0.5, deck + 0.92, 0.66], 0.46, 0.34, 0.42);
      // Blinding laser in its ball, and a tall panoramic sight.
      k.mid(() => {
        k.paint('base').cyl(0.2, 0.22, 'y', 18, [-1.2, deck + 1.05, 0.62]);
        k.paint('camo').ellipsoid(0.24, 0.24, 0.24, [-1.2, deck + 1.32, 0.62], 16);
        k.paint('lens').cyl(0.12, 0.04, 'x', 16, [-0.98, deck + 1.34, 0.62]);
        k.paint('camo').cyl(0.15, 0.42, 'y', 16, [0.2, deck + 1.14, -0.3]);
        k.box(0.3, 0.28, 0.32, 0.05, [0.2, deck + 1.46, -0.3]);
        k.paint('glass').box(0.02, 0.16, 0.2, 0, [0.355, deck + 1.46, -0.3]);
      });
      machineGun(k, [-0.3, deck + 1.32, -0.6], 1.6);
      smokeTubes(k, [-1.35, deck + 0.75, 1.52], 1, 5);
      smokeTubes(k, [-1.35, deck + 0.75, -1.52], -1, 5);
    });
    collar(k, EYE, deck + 0.8, VEHICLE_SCALE);
    crew(k);
    roofWear(k, -0.3, 0.7, deck + 0.94, 0.95);
    // The cage follows a curve round the stern, bins inside it.
    const curve = Array.from({ length: 9 }, (_, i): P3 => {
      const a = (i / 8 - 0.5) * 2.5;
      return [-1.5 - Math.cos(a) * 1.75, deck + 0.22, Math.sin(a) * 1.62];
    });
    slats(k, k.lod === 0 ? curve : curve.filter((_, i) => i % 2 === 0), 0.66, 7);
    k.paint('camo').box(0.62, 0.5, 1.9, 0.05, [-2.45, deck + 0.52, 0]);
    k.loss(1, () => roll(k, [-2.4, deck + 0.86, 0], 1.7, 0.14));
    ammoBox(k, [-2.88, deck + 0.36, 0.5], Math.PI / 2);
    ammoBox(k, [-2.88, deck + 0.36, -0.4], Math.PI / 2);
    k.loss(2, () => aerial(k, [-1.95, deck + 0.94, 0.9], 2.7));
    aerial(k, [-1.95, deck + 0.94, -0.9], 2.7);
    beacon(k, [-1.7, deck + 0.95, 0], 1.6);
    turretMarks(k, { x: -1.72, y: deck + 0.56, z: 1.29, len: 0.62, tilt: 0.24 }, [-1.05, deck + 0.965, 0], [0.55, 2.1]);
    // Two bars on the arrowhead make it a chevron from above.
    k.both((s) => k.paint('team').at([1.22, deck + 0.915, s * 1.0], () => k.box(1.15, 0.012, 0.14, 0), 0, s * 0.55, 0));
  });
  k.on('mount', [0, 0, 0], () => {
    k.paint('camo').box(0.7, 0.52, 0.66, 0.1, [1.7, GUN, 0]);
    k.mid(() => {
      k.cyl(0.2, 0.5, 'x', 18, [2.2, GUN, 0], 0.16);
      k.paint('gun').pipe(0.03, 0.02, 0.3, 'x', 8, [2.15, GUN + 0.05, 0.27]);
    });
  });
  cannon(k, 2.2, GUN, 0, 4.15, 0.093, { evacuator: 0.62, bulge: 1.8 });
}

// ---------------------------------------------------------------------------

const IRAN: HullPlan = {
  length: 7.0,
  width: 3.5,
  belly: 0.42,
  fender: 0.98,
  deck: 1.36,
  glacis: 1.5,
  nose: 0.08,
  gear: { idler: [2.95, 0.74, 0.29], sprocket: [-3.0, 0.72, 0.32], road: [2.1, -2.2, 6, 0.4], z: 1.34, width: 0.58 },
};

/** All flat faces: a turret of two great wedges with a square box behind, tiled skirts deep over the tracks, bars at the stern. */
function iran(k: Kit): void {
  const { deck } = IRAN;
  runningGear(k, IRAN.gear);
  tub(k, IRAN);
  k.both((s) => {
    // Deep skirts: slanted blocks along the fighting compartment, plain plate behind, bars round the engine.
    k.paint('camo');
    k.at([1.05, 0.88, s * 1.76], () => {
      const n = k.lod === 0 ? 6 : k.lod === 1 ? 3 : 1;
      for (let i = 0; i < n; i++) {
        const long = 4.1 / n;
        const block = () => k.at([2.05 - (i + 0.5) * long, 0, 0], () => k.side([[-long / 2 + 0.02, -0.42], [long / 2 - 0.1, -0.42], [long / 2 - 0.02, 0.4], [-long / 2 + 0.1, 0.4]], 0.07, 0.02));
        if (i === 4) k.loss(s > 0 ? 1 : 2, block);
        else block();
      }
    });
    k.box(1.1, 0.62, 0.04, 0.01, [-1.6, 0.86, s * 1.75]);
    k.box(3.4, 0.22, 0.46, 0.03, [-0.9, deck, s * 1.44]);
    k.fine(() => {
      k.paint('gun');
      for (let i = 0; i < 5; i++) k.box(0.03, 0.05, 0.1, 0.005, [0.6 - i * 0.7, deck + 0.02, s * 1.68]);
    });
  });
  slats(k, [[-2.1, 0.66, 1.78], [-3.45, 0.66, 1.78]], 0.7, 6, 0.16);
  slats(k, [[-3.45, 0.66, -1.78], [-2.1, 0.66, -1.78]], 0.7, 6, 0.16);
  slats(k, [[-3.74, 0.72, 1.6], [-3.74, 0.72, -1.6]], 0.62, 6, 0.28);
  // A chevron of blocks on the bow.
  k.both((s) => k.paint('camo').at([2.62, deck - 0.09, s * 0.56], () => k.at([0, 0, 0], () => bricks(k, [0, 0, 0], [1.1, 1.05, 0.1], 3, 2), Math.PI / 2, 0, Math.PI / 2 + s * 0.22), 0, 0, -0.17));
  grille(k, [-2.5, deck + 0.005, 0.62], 1.2, 1.05, 9);
  grille(k, [-2.5, deck + 0.005, -0.62], 1.2, 1.05, 9);
  k.mid(() => {
    hatch(k.paint('camo'), 1.72, deck, 0, 0.28, 3);
    k.paint('rust').box(0.75, 0.2, 0.1, 0.03, [-1.9, deck - 0.12, 1.7]);
  });
  cable(k, [[-1.9, deck + 0.03, 1.2], [-3.1, deck + 0.05, 1.15], [-3.15, deck + 0.05, -1.15], [-1.9, deck + 0.03, -1.2]]);

  const roof = deck + 0.88;
  k.on('turret', [RING, deck, 0], () => {
    k.paint('dark').cyl(1.12, 0.1, 'y', 28, [RING, deck + 0.02, 0]);
    k.paint('camo');
    k.stack([
      { y: deck + 0.07, ring: plan([[1.35, 0.42], [0.95, 1.2], [-1.0, 1.42], [-1.35, 1.3]]) },
      { y: deck + 0.42, ring: plan([[1.4, 0.42], [1.0, 1.26], [-1.05, 1.46], [-1.4, 1.34]]) },
      { y: roof, ring: plan([[0.92, 0.42], [0.62, 0.96], [-1.0, 1.18], [-1.35, 1.1]]) },
    ], 0.03);
    k.both((s) => {
      const at = (x: number, z: number, y: number): P3 => [x, deck + y, s * z];
      // The wedge: its nose square and far apart from the other, so the gun stands in a notch.
      k.loft([
        [at(1.3, 0.44, 0.16), at(2.1, 0.62, 0.3), at(1.75, 1.32, 0.3), at(0.6, 1.62, 0.2), at(0.3, 1.3, 0.12)],
        [at(1.3, 0.44, 0.4), at(2.16, 0.62, 0.4), at(1.8, 1.36, 0.4), at(0.6, 1.68, 0.42), at(0.3, 1.32, 0.42)],
        [at(0.9, 0.44, 0.88), at(1.3, 0.62, 0.8), at(1.12, 1.08, 0.8), at(0.45, 1.28, 0.8), at(0.2, 1.0, 0.88)],
      ]);
      k.fine(() => {
        // Seams between its blocks.
        k.paint('dark').bar([[2.02, deck + 0.52, s * 0.98], [1.24, deck + 0.8, s * 0.85]], 0.012, 5).bar([[1.24, deck + 0.44, s * 1.54], [0.82, deck + 0.8, s * 1.2]], 0.012, 5);
      });
      k.paint('camo');
      // Flank boxes, one step wider than the turret.
      bricks(k, [-0.5, deck + 0.44, s * 1.54], [1.35, 0.46, 0.2], 3, 1, [s * -0.14, 0, 0]);
    });
    // The square magazine behind, apart from the crew, with bars round it.
    k.paint('camo').box(1.15, 0.62, 2.0, 0.04, [-1.95, deck + 0.5, 0]);
    k.mid(() => {
      k.both((s) => k.paint('camo').box(1.0, 0.03, 0.88, 0.01, [-1.95, deck + 0.82, s * 0.48]));
      k.fine(() => k.paint('gun').both((s) => {
        for (let i = 0; i < 4; i++) k.cyl(0.018, 0.02, 'y', 6, [-2.35 + i * 0.27, deck + 0.84, s * 0.9]);
      }));
    });
    slats(k, [[-1.35, deck + 0.2, 1.6], [-2.72, deck + 0.2, 1.34], [-2.72, deck + 0.2, -1.34], [-1.35, deck + 0.2, -1.6]], 0.56, 5, 0.1);
    k.mid(() => k.both((s) => k.paint('base').bar([[-2.45, deck + 0.5, s * 0.98], [-2.72, deck + 0.5, s * 1.3]], 0.03, 5)));
    k.outside(() => {
      // A remote gun in its own little turret, the commander's sight on a post.
      k.paint('camo').cyl(0.4, 0.14, 'y', 20, [-0.35, roof + 0.04, 0.5]);
      hatch(k, -0.35, roof + 0.08, 0.5, 0.32, 5);
      hatch(k.paint('camo'), -0.3, roof, -0.55, 0.3, 3);
      k.paint('camo').cyl(0.22, 0.2, 'y', 16, [0.2, roof + 0.08, 0.02]).box(0.4, 0.36, 0.3, 0.04, [0.2, roof + 0.34, 0.02]);
      k.mid(() => k.box(0.42, 0.24, 0.16, 0.02, [0.22, roof + 0.36, -0.2]).paint('glass').box(0.02, 0.14, 0.1, 0, [0.435, roof + 0.38, -0.2]));
      machineGun(k, [0.4, roof + 0.42, 0.05], 1.6);
      sight(k, [0.62, roof - 0.04, 0.62], 0.42, 0.3, 0.36);
      smokeTubes(k, [-0.1, roof - 0.02, 1.12], 1, 5);
      smokeTubes(k, [-0.1, roof - 0.02, -1.12], -1, 5);
    });
    collar(k, EYE, deck + 0.5, VEHICLE_SCALE);
    crew(k);
    k.loss(1, () => {
      roll(k, [-1.7, deck + 0.98, 0.0], 1.6, 0.15);
      k.mid(() => k.paint('scarf').box(0.4, 0.16, 0.7, 0.07, [-2.15, deck + 0.9, 0.3]));
    });
    k.loss(2, () => aerial(k, [-1.2, roof, 0.95], 2.5));
    aerial(k, [-1.2, roof, -0.95], 2.2);
    beacon(k, [-1.05, roof, 0], 1.6);
    turretMarks(k, { x: -0.5, y: deck + 0.44, z: 1.66, len: 1.0, tilt: 0.14 }, [-0.82, roof + 0.007, 0], [0.42, 2.0]);
    k.paint('team').box(0.3, 0.012, 1.7, 0, [-2.32, deck + 0.842, 0]);
  });
  k.on('mount', [0, 0, 0], () => {
    k.paint('camo').box(0.7, 0.5, 0.62, 0.08, [1.6, GUN, 0]);
    k.mid(() => {
      k.cyl(0.2, 0.45, 'x', 18, [2.1, GUN, 0], 0.14);
      k.paint('gun').pipe(0.028, 0.018, 0.3, 'x', 8, [2.0, GUN + 0.05, 0.25]);
    });
  });
  cannon(k, 2.2, GUN, 0, 4.15, 0.092, { evacuator: 0.62, bulge: 2.0 });
}

/** A lattice roof on four posts over the turret, against drones, in the player's colour along its middle. */
function canopy(k: Kit, roof: number): void {
  const [y, x0, x1, half] = [roof + 1.02, -1.85, 1.35, 1.35];
  k.paint('base');
  const corners: P3[] = [[x0, y, half], [x1, y, half * 0.86], [x1, y, -half * 0.86], [x0, y, -half], [x0, y, half]];
  if (k.lod === 2) k.box(x1 - x0, 0.05, half * 1.9, 0, [(x0 + x1) / 2, y, 0]);
  else k.bar(corners, 0.035, 6);
  k.mid(() => {
    k.both((s) => {
      k.bar([[-1.5, roof - 0.5, s * 1.05], [x0 + 0.12, y, s * 1.2]], 0.032, 6);
      k.bar([[0.85, roof - 0.42, s * 0.98], [x1 - 0.12, y, s * 1.05]], 0.032, 6);
    });
    const [nx, nz] = k.lod === 0 ? [15, 13] : [7, 6];
    for (let i = 1; i < nx; i++) k.box(0.03, 0.02, half * 1.86, 0, [x0 + ((x1 - x0) * i) / nx, y, 0]);
    for (let i = 1; i < nz; i++) k.box(x1 - x0, 0.02, 0.03, 0, [(x0 + x1) / 2, y + 0.02, ((i / nz) * 2 - 1) * half * 0.9]);
  });
  k.fine(() => {
    // Sheet and matting thrown over part of it.
    k.paint('canvas').at([-0.95, y + 0.05, -0.55], () => k.box(1.3, 0.03, 1.1, 0.01), 0.02, 0.12, 0);
  });
  k.paint('team').box(k.lod === 2 ? 0.95 : 0.6, 0.03, 2.1, 0, [-0.35, y + 0.06, 0]);
}

// ---------------------------------------------------------------------------

export const heavyTank = builtBy(
  {
    scale: VEHICLE_SCALE,
    motion: 'tracked',
    turret: [RING, 1.44, 0],
    trunnion: [1.35, GUN, 0],
    elevation: [-9, 20],
    lob: 0,
    recoil: 0.36,
    kick: 1.6,
    muzzles: [[6.35, GUN, 0]],
    eye: EYE,
    boom: [2.1, 0.75],
    stance: [2.5, 1.4],
    swayY: 0.8,
    radius: 5.4,
    look: TANK_LOOK,
    hull: [-3.85, 3.85, 1.855],
  },
  { usa, united_kingdom: unitedKingdom, russia, china, iran },
);
