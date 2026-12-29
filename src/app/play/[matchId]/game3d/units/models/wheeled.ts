/** Wheeled vehicles: armoured raider, ore hauler and construction vehicle, and the parts that the trucks and scouts are built from. */

import type { Kit, P2, P3 } from '../kit';
import { openHatch, truckCab } from './cabins';
import type { UnitModel } from './model';
import { aerial, ammoBox, basket, beacon, cable, grille, hatch, headLamp, roll, sight, smokeTubes, tailLamp, tyre } from './parts';

const LOOK = { blotch: 0.75, panel: 1.1, panelStrength: 0.35, dust: 1.0 };

/** Suspension arms and damper of one wheel. */
export function strut(k: Kit, x: number, y: number, inner: number, outer: number, top: number): void {
  k.mid(() =>
    k.on('chassis', [0, 0, 0], () => {
      k.paint('dark').bar([[x - 0.18, y + 0.06, inner], [x, y, outer]], 0.03).bar([[x + 0.18, y + 0.06, inner], [x, y, outer]], 0.03);
      k.fine(() => {
        k.paint('steel').bar([[x + 0.05, y + 0.02, inner + (outer - inner) * 0.7], [x + 0.05, top, inner + (outer - inner) * 0.1]], 0.028);
        k.paint('yellow');
        for (let i = 0; i < 7; i++) {
          const t = 0.35 + i * 0.08;
          k.torus(0.055, 0.012, 'y', [x + 0.05, y + (top - y) * t, inner + (outer - inner) * (0.7 - 0.6 * t)], 10);
        }
      });
    }),
  );
}

export function seat(k: Kit, p: P3): void {
  k.mid(() =>
    k.at(p, () => {
      k.paint('canvas').box(0.48, 0.12, 0.48, 0.05, [0, 0.06, 0]);
      k.at([-0.26, 0.42, 0], () => k.box(0.12, 0.66, 0.46, 0.05), 0, 0, 0.14);
      k.fine(() => k.at([-0.36, 0.82, 0], () => k.box(0.1, 0.18, 0.28, 0.04), 0, 0, 0.14));
    }),
  );
}

/** A soldier's upper body at the wheel or a gun: helmet, face, armour, arms reaching forward. */
export function crewman(k: Kit, p: P3, reach = 0.5): void {
  k.mid(() =>
    k.at(p, () => {
      const oval = (y: number, rx: number, rz: number, x = 0): P3[] => {
        const n = k.lod === 0 ? 16 : 7;
        return Array.from({ length: n }, (_, i): P3 => [x + Math.sin((i / n) * Math.PI * 2) * rx, y, Math.cos((i / n) * Math.PI * 2) * rz]);
      };
      k.paint('cloth').loft([oval(0, 0.12, 0.17), oval(0.12, 0.115, 0.16), oval(0.3, 0.125, 0.185), oval(0.42, 0.11, 0.19), oval(0.49, 0.08, 0.13), oval(0.53, 0.055, 0.06)], { smooth: true });
      k.paint('webbing').box(0.05, 0.3, 0.27, 0.02, [0.125, 0.29, 0]).box(0.05, 0.32, 0.28, 0.02, [-0.125, 0.29, 0]);
      k.paint('skin').ellipsoid(0.083, 0.115, 0.07, [0.012, 0.655, 0], 14);
      k.paint('cloth').ellipsoid(0.089, 0.075, 0.077, [0.012, 0.6, 0], 12, 0, 0.66).ellipsoid(0.136, 0.118, 0.122, [-0.006, 0.7, 0], 18, 0.47, 1);
      k.fine(() => {
        k.paint('glass').box(0.035, 0.04, 0.132, 0.013, [0.08, 0.668, 0]);
        k.paint('dark').both((s) => k.ellipsoid(0.038, 0.045, 0.022, [-0.01, 0.645, s * 0.09], 10));
        k.paint('webbing');
        for (let i = 0; i < 3; i++) k.box(0.045, 0.12, 0.07, 0.012, [0.165, 0.18, (i - 1) * 0.08]);
        k.paint('team').both((s) => k.box(0.09, 0.09, 0.012, 0, [0.02, 0.36, s * 0.268]));
      });
      k.paint('cloth').both((s) => k.bar([[-0.01, 0.47, s * 0.17], [0.0, 0.42, s * 0.215], [0.07, 0.2, s * 0.25], [reach * 0.6, 0.2, s * 0.18], [reach, 0.27, s * 0.12]], 0.062, 10, 0.036));
      k.paint('boot2').both((s) => k.box(0.08, 0.06, 0.06, 0.02, [reach + 0.03, 0.28, s * 0.12]));
    }),
  );
}

export const dingoRaider: UnitModel = {
  scale: 0.115,
  motion: 'wheeled',
  turret: [-0.7, 2.18, 0],
  trunnion: [-0.65, 2.52, 0],
  elevation: [-8, 55],
  lob: 0,
  recoil: 0.04,
  kick: 0.7,
  muzzles: [[0.12, 2.58, 0.36], [0.12, 2.58, -0.36]],
  eye: [-0.1, 2.78, 0],
  boom: [1.6, 0.6],
  stance: [1.6, 0.95],
  swayY: 0.7,
  radius: 3.0,
  look: { ...LOOK, blotch: 0.7, dust: 1.1 },
  build(k) {
    const [wf, wr, r] = [1.7, -1.6, 0.54];
    k.both((s) => {
      tyre(k, wf, s * 0.95, r, 0.36, s, true);
      tyre(k, wr, s * 0.95, r, 0.36, s);
      strut(k, wf, r, s * 0.4, s * 0.8, 1.15);
      strut(k, wr, r, s * 0.4, s * 0.8, 1.15);
    });
    k.paint('camo');
    // V-hull, bonnet, armoured cab, open rear bed.
    k.loft([
      [[2.1, 0.75, -0.3], [2.1, 0.75, 0.3], [2.1, 1.02, 0.62], [2.1, 1.02, -0.62]],
      [[-2.35, 0.72, -0.3], [-2.35, 0.72, 0.3], [-2.35, 1.02, 0.62], [-2.35, 1.02, -0.62]],
    ]);
    k.side([[2.35, 0.86], [2.3, 1.2], [2.12, 1.36], [0.95, 1.5], [0.95, 0.9]], 0.7, 0.05);
    const cabLow: P2[] = [[1.0, 0.92], [1.0, -0.92], [-1.15, -0.98], [-1.15, 0.98]];
    const cabMid: P2[] = [[1.05, 0.98], [1.05, -0.98], [-1.2, -1.03], [-1.2, 1.03]];
    const cabTop: P2[] = [[0.35, 0.74], [0.35, -0.74], [-1.1, -0.78], [-1.1, 0.78]];
    k.stack([{ y: 0.92, ring: cabLow }, { y: 1.45, ring: cabMid }, { y: 2.14, ring: cabTop }], 0.05);
    k.box(1.3, 0.5, 1.9, 0.05, [-1.8, 1.18, 0]);
    k.mid(() => {
      // Bed: inner well with sides, stowage and spare wheel.
      k.paint('dark').box(1.1, 0.02, 1.6, 0, [-1.8, 1.44, 0]);
      k.paint('camo').both((s) => k.box(1.3, 0.24, 0.07, 0.02, [-1.8, 1.54, s * 0.92]));
      k.box(0.07, 0.24, 1.84, 0.02, [-2.42, 1.54, 0]);
      // Glass.
      k.paint('glass');
      k.both((s) => {
        k.plate([[0.92, 1.56, s * 0.07], [0.45, 2.02, s * 0.06], [0.45, 2.02, s * 0.68], [0.92, 1.56, s * 0.85]], 0.05);
        k.plate([[0.72, 1.54, s * 1.0], [0.32, 2.0, s * 0.83], [-0.25, 2.0, s * 0.83], [-0.25, 1.54, s * 1.005]], 0.03);
        k.plate([[-0.36, 1.54, s * 1.01], [-0.36, 2.0, s * 0.83], [-0.98, 2.0, s * 0.84], [-0.98, 1.54, s * 1.02]], 0.03);
      });
      k.paint('camo').both((s) => {
        for (const x of [wf, wr]) k.arch(x, r, r + 0.13, s * 0.7, s * 1.18, 8, 172, 0.045);
        k.box(1.6, 0.07, 0.24, 0.02, [0.05, 0.68, s * 1.02]);
        for (const x of [-0.5, 0.6]) k.box(0.08, 0.3, 0.1, 0.01, [x, 0.82, s * 0.94]);
      });
      k.paint('gun').bar([[2.2, 0.7, -0.7], [2.62, 0.74, -0.7], [2.58, 1.3, -0.5], [2.58, 1.3, 0.5], [2.62, 0.74, 0.7], [2.2, 0.7, 0.7]], 0.045, 8);
      k.box(0.12, 0.2, 1.7, 0.03, [2.42, 0.78, 0]);
      k.paint('dark').box(0.03, 0.2, 0.8, 0.01, [2.34, 1.05, 0]);
      k.fine(() => {
        k.paint('gun').both((s) => k.bar([[2.58, 0.78, s * 0.2], [2.58, 1.3, s * 0.2]], 0.03));
        // Snorkel, mirrors, door handles, roof lamps.
        k.paint('dark').bar([[1.3, 1.35, 0.76], [0.95, 1.6, 0.98], [0.42, 2.2, 0.86]], 0.05, 8);
        k.box(0.16, 0.14, 0.12, 0.03, [0.42, 2.25, 0.86]);
        k.both((s) => {
          k.bar([[0.8, 1.6, s * 0.98], [0.88, 1.72, s * 1.2]], 0.014);
          k.box(0.05, 0.26, 0.17, 0.02, [0.88, 1.78, s * 1.24]);
          k.box(0.16, 0.03, 0.03, 0.005, [-0.12, 1.4, s * 1.05]).box(0.16, 0.03, 0.03, 0.005, [-0.9, 1.4, s * 1.06]);
        });
        for (let i = 0; i < 4; i++) headLamp(k, [0.42, 2.22, -0.45 + i * 0.3], 0.07);
      });
      k.loss(1, () => {
        k.on('hull', [0, 0, 0], () => k.paint('rubber').cyl(0.46, 0.3, 'y', 20, [-1.75, 1.66, 0.35]));
        roll(k, [-2.2, 1.7, -0.3], 0.9, 0.14);
        ammoBox(k, [-1.5, 1.46, -0.6]);
        ammoBox(k, [-1.5, 1.46, -0.35]);
      });
    });
    k.both((s) => headLamp(k, [2.34, 1.12, s * 0.56], 0.1));
    k.both((s) => tailLamp(k, [-2.47, 1.25, s * 0.8]));
    k.paint('team').box(0.75, 0.012, 0.6, 0, [1.5, 1.455, 0]);
    k.both((s) => k.paint('team').box(0.9, 0.17, 0.012, 0, [-0.1, 1.2, s * 1.015]));
    beacon(k, [-1.0, 2.14, -0.55], 1.2);
    aerial(k, [-1.05, 2.14, 0.6], 1.9);
    k.on('turret', [-0.7, 2.15, 0], () => {
      k.paint('base').cyl(0.36, 0.1, 'y', 20, [-0.7, 2.2, 0]);
      k.box(0.3, 0.36, 0.22, 0.04, [-0.68, 2.42, 0]);
      openHatch(k, dingoRaider.eye, dingoRaider.scale, { extra: true });
    });
    k.on('mount', [0, 0, 0], () => {
      k.outside(() => sight(k, [-0.55, 2.62, 0], 0.26, 0.2, 0.24, 'base'));
      k.paint('gun').cyl(0.07, 0.7, 'z', 12, [-0.6, 2.52, 0]);
      k.both((s) => {
        k.paint('camo').box(0.95, 0.36, 0.36, 0.03, [-0.4, 2.58, s * 0.36]);
        k.mid(() => {
          for (let i = 0; i < 4; i++) {
            const c: P3 = [0.08, 2.5 + (i >> 1) * 0.16, s * 0.36 + ((i & 1) - 0.5) * 0.16];
            k.paint('dark').cyl(0.066, 0.02, 'x', 12, c);
            k.fine(() => k.paint('rust').lathe([[0.05, -0.06], [0.045, 0.0], [0.01, 0.06]], 'x', 10, [c[0] - 0.005, c[1], c[2]]));
          }
        });
      });
    });
  },
};

// ---------------------------------------------------------------------------
// Heavy trucks
// ---------------------------------------------------------------------------

/** Ladder frame, tanks and toolboxes of a heavy truck. */
export function chassis(k: Kit, front: number, rear: number, axles: readonly number[], r: number, half: number, steering: number): void {
  k.both((s) => {
    axles.forEach((x, i) => {
      tyre(k, x, s * half, r, 0.46, s, i < steering);
      k.mid(() => k.on('chassis', [0, 0, 0], () => k.paint('dark').cyl(0.09, half - 0.2, 'z', 8, [x, r, (s * (half - 0.2)) / 2])));
    });
    k.paint('dark').box(front - rear, 0.26, 0.1, 0.02, [(front + rear) / 2, r + 0.42, s * 0.44]);
  });
  k.mid(() => {
    k.paint('dark');
    for (let x = rear + 0.3; x < front; x += 1.4) k.box(0.12, 0.18, 0.86, 0.01, [x, r + 0.42, 0]);
  });
}

/** Armoured flat-nosed cab with split windscreen. `x` is its front face. */
export function cab(k: Kit, x: number, floor: number, length: number, half: number, height: number): void {
  const top = floor + height;
  k.paint('camo');
  k.side([[x, floor], [x + 0.08, floor + height * 0.42], [x - 0.2, top - 0.08], [x - 0.35, top], [x - length, top], [x - length, floor], [x - length + 0.1, floor - 0.12], [x - 0.12, floor - 0.12]], half, 0.06);
  k.mid(() => {
    k.paint('glass');
    const [y0, y1] = [floor + height * 0.48, top - 0.18];
    const at = (y: number) => x + 0.09 - ((y - floor - height * 0.42) / (height * 0.58 - 0.08)) * 0.28;
    k.both((s) => {
      k.plate([[at(y0), y0, s * 0.05], [at(y1), y1, s * 0.05], [at(y1), y1, s * (half - 0.14)], [at(y0), y0, s * (half - 0.1)]], 0.05);
      k.plate([[x - 0.25, y0, s * (half + 0.005)], [x - 0.4, y1, s * (half + 0.005)], [x - length * 0.52, y1, s * (half + 0.005)], [x - length * 0.52, y0, s * (half + 0.005)]], 0.03);
      if (length > 1.9) k.plate([[x - length * 0.6, y0, s * (half + 0.005)], [x - length * 0.6, y1, s * (half + 0.005)], [x - length * 0.88, y1, s * (half + 0.005)], [x - length * 0.88, y0, s * (half + 0.005)]], 0.03);
    });
    // Bumper, grille, lamps, steps, mirrors, wipers.
    k.paint('camo').box(0.28, 0.38, half * 2 + 0.06, 0.05, [x + 0.05, floor - 0.22, 0]);
    k.paint('dark').box(0.03, height * 0.2, half * 1.1, 0.01, [x + 0.05, floor + height * 0.2, 0]);
    k.fine(() => {
      k.paint('base');
      for (let i = 0; i < 5; i++) k.box(0.03, 0.025, half * 1.1, 0.005, [x + 0.065, floor + height * 0.12 + i * height * 0.04, 0]);
      k.paint('gun').both((s) => {
        k.bar([[x + 0.02, floor + height * 0.55, s * (half + 0.02)], [x + 0.16, floor + height * 0.62, s * (half + 0.2)], [x + 0.16, floor + height * 0.88, s * (half + 0.2)]], 0.016);
        k.box(0.06, 0.4, 0.2, 0.03, [x + 0.15, floor + height * 0.74, s * (half + 0.22)]);
        k.bar([[x + 0.11, y0 - 0.02, s * half * 0.5], [at(y1 - 0.15) + 0.06, y1 - 0.15, s * half * 0.3]], 0.01);
        k.box(0.36, 0.05, 0.16, 0.01, [x - 0.5, floor - 0.32, s * (half - 0.02)]);
        for (const t of [-0.14, 0.14]) k.box(0.03, 0.26, 0.05, 0.005, [x - 0.5 + t, floor - 0.2, s * (half - 0.06)]);
        k.box(0.16, 0.03, 0.03, 0.005, [x - length * 0.46, floor + height * 0.4, s * (half + 0.02)]);
        k.bar([[x - 0.18, floor + 0.2, s * (half + 0.04)], [x - 0.18, floor + height * 0.9, s * (half + 0.04)]], 0.014);
      });
      k.paint('dark').both((s) => k.bar([[x - 0.12, floor - 0.02, s * (half + 0.004)], [x - 0.12, top - 0.1, s * (half + 0.004)]], 0.008));
    });
    k.both((s) => headLamp(k, [x + 0.21, floor - 0.2, s * (half - 0.24)], 0.1));
  });
}

export const harvester: UnitModel = {
  scale: 0.094,
  motion: 'wheeled',
  turret: null,
  trunnion: [0, 2.5, 0],
  elevation: [0, 0],
  lob: 0,
  recoil: 0,
  kick: 0,
  muzzles: [],
  eye: [3.55, 3.5, -0.75],
  eyeOn: 'hull',
  boom: [2.3, 0.95],
  stance: [2.7, 1.5],
  swayY: 1.4,
  radius: 5.6,
  look: { ...LOOK, blotch: 1.5, panel: 1.3, panelStrength: 0.45, dust: 1.9 },
  build(k) {
    const r = 0.88;
    k.both((s) => {
      tyre(k, 2.55, s * 1.4, r, 0.66, s, true);
      tyre(k, -1.35, s * 1.4, r, 0.7, s);
      tyre(k, -3.2, s * 1.4, r, 0.7, s);
      k.paint('dark').box(8.2, 0.34, 0.14, 0.02, [-0.3, 1.25, s * 0.62]);
    });
    k.on('chassis', [0, 0, 0], () => {
      k.paint('dark');
      for (const x of [2.55, -1.35, -3.2]) k.cyl(0.14, 2.3, 'z', 10, [x, r, 0]);
    });
    // Engine house and offset cab.
    k.paint('industrial');
    k.side([[4.0, 1.1], [4.05, 2.0], [3.7, 2.35], [1.7, 2.35], [1.7, 1.1]], 1.3, 0.07);
    truckCab(k, harvester.eye, harvester.scale, { left: 0.72, right: 0.72, load: true });
    k.mid(() => {
      k.outside(() => k.at([3.05, 2.35, -0.72], () => {
        const low: P2[] = [[0.95, 0.66], [0.95, -0.66], [-0.75, -0.66], [-0.75, 0.66]];
        const top: P2[] = [[0.6, 0.6], [0.6, -0.6], [-0.75, -0.6], [-0.75, 0.6]];
        k.paint('industrial').stack([{ y: 0, ring: low }, { y: 0.4, ring: low }, { y: 1.3, ring: top }], 0.05);
        k.paint('glass').plate([[0.94, 0.45, -0.56], [0.67, 1.18, -0.52], [0.67, 1.18, 0.52], [0.94, 0.45, 0.56]], 0.05);
        k.both((s) => k.plate([[0.78, 0.45, s * 0.655], [0.5, 1.16, s * 0.61], [-0.55, 1.16, s * 0.61], [-0.55, 0.45, s * 0.655]], 0.03));
        k.fine(() => {
          k.paint('dark').bar([[0.3, 1.3, -0.3], [0.3, 1.42, -0.3]], 0.03);
          for (let i = 0; i < 3; i++) headLamp(k, [0.62, 1.36, -0.4 + i * 0.4], 0.075);
        });
      }));
      grille(k, [2.75, 2.36, 0.72], 1.5, 0.9, 12);
      k.paint('rust').cyl(0.12, 1.3, 'y', 14, [1.95, 2.95, 0.95]);
      k.fine(() => k.paint('steel').cyl(0.17, 0.8, 'y', 14, [1.95, 2.85, 0.95]));
      k.paint('dark').box(0.04, 0.6, 1.5, 0.01, [4.05, 1.62, 0.3]);
      k.fine(() => {
        k.paint('industrial');
        for (let i = 0; i < 8; i++) k.box(0.05, 0.035, 1.5, 0.005, [4.07, 1.38 + i * 0.07, 0.3]);
      });
      // Ladder and handrail to the cab.
      k.paint('yellow');
      k.fine(() => {
        k.bar([[3.6, 0.75, -1.42], [3.6, 2.35, -1.42]], 0.022).bar([[3.1, 0.75, -1.42], [3.1, 2.35, -1.42]], 0.022);
        for (let i = 0; i < 5; i++) k.bar([[3.6, 0.85 + i * 0.34, -1.42], [3.1, 0.85 + i * 0.34, -1.42]], 0.018);
      });
      basket(k, [[3.95, 2.36, 1.24], [1.8, 2.36, 1.24]], 0.62, 3);
    });
    k.both((s) => headLamp(k, [4.07, 1.3, s * 1.0], 0.13));
    // Cutting drum on arms at the front.
    k.on('wheel', [4.95, 0.62, 0], () => {
      k.paint('steel').cyl(0.4, 2.7, 'z', 20, [4.95, 0.62, 0]);
      k.mid(() => {
        k.paint('rust');
        const [n, m] = k.lod === 0 ? [15, 5] : [7, 4];
        for (let i = 0; i < n; i++)
          for (let j = 0; j < m; j++) {
            const a = (j / m) * Math.PI * 2 + i * 0.42;
            k.at([4.95 + Math.cos(a) * 0.44, 0.62 + Math.sin(a) * 0.44, (i / (n - 1) - 0.5) * 2.5], () => k.box(0.2, 0.09, 0.09, 0.02), 0, 0, a + 0.4);
          }
      });
    }, 0.62);
    k.on('chassis', [0, 0, 0], () => {
      k.paint('yellow');
      k.both((s) => {
        k.side([[5.1, 0.5], [5.1, 0.76], [4.6, 1.05], [3.6, 1.5], [3.6, 1.2], [4.6, 0.78]], 0.09, 0.02);
        k.at([0, 0, s * 1.46], () => k.side([[5.12, 0.48], [5.12, 0.78], [4.6, 1.08], [3.5, 1.5], [3.5, 1.2], [4.6, 0.78]], 0.08, 0.02));
        k.mid(() => k.paint('steel').bar([[3.8, 2.0, s * 1.1], [4.65, 0.95, s * 1.4]], 0.07, 10));
        k.paint('yellow');
      });
      // Hood over the drum.
      k.side([[5.35, 1.1], [4.95, 1.24], [4.5, 1.12], [4.5, 1.04], [4.95, 1.14], [5.33, 1.02]], 1.42, 0.01);
    });
    // Hopper: sloped sides around an open well.
    const wall = (x0: number, x1: number, z: number, lift: number): P3[] => [[x0, 1.5, z * 0.72], [x1, 1.5, z * 0.72], [x1 - 0.15, 3.0 + lift, z], [x0 + 0.05, 3.0 + lift, z]];
    k.paint('industrial');
    k.both((s) => k.plate(wall(1.45, -4.35, s * 1.62, 0), 0.08));
    k.plate([[1.45, 1.5, -1.17], [1.5, 3.15, -1.62], [1.5, 3.15, 1.62], [1.45, 1.5, 1.17]], 0.08);
    k.plate([[-4.35, 1.5, -1.17], [-4.5, 3.0, -1.62], [-4.5, 3.0, 1.62], [-4.35, 1.5, 1.17]], 0.08);
    k.box(5.8, 0.1, 2.4, 0.02, [-1.45, 1.5, 0]);
    k.mid(() => {
      k.paint('industrial');
      const n = k.lod === 0 ? 8 : 4;
      k.both((s) => {
        for (let i = 0; i < n; i++) {
          const x = 1.15 - (i * 5.2) / (n - 1);
          k.bar([[x, 1.5, s * 1.23], [x, 2.98, s * 1.68]], 0.06, 4);
        }
        k.bar([[1.5, 3.0, s * 1.64], [-4.5, 3.0, s * 1.64]], 0.07, 8);
      });
      k.bar([[-4.5, 3.0, -1.64], [-4.5, 3.0, 1.64]], 0.07, 8);
      // Rock guard over the cab.
      k.paint('industrial').at([1.9, 3.22, 0], () => k.box(1.0, 0.07, 3.1, 0.02), 0, 0, 0.1);
    });
    k.on('cargo', [0, 1.7, 0], () => {
      k.paint('ore');
      const [nx, nz] = k.lod === 0 ? [18, 10] : k.lod === 1 ? [8, 5] : [3, 3];
      const verts: P3[] = [];
      const faces: number[][] = [];
      for (let i = 0; i <= nx; i++)
        for (let j = 0; j <= nz; j++) {
          const [u, v] = [i / nx, j / nz];
          const heap = Math.sin(u * Math.PI) ** 0.6 * Math.sin(v * Math.PI) ** 0.6;
          const bump = Math.sin(i * 12.9898 + j * 78.233) * 43758.5453;
          verts.push([1.35 - u * 5.65, 2.55 + heap * 0.75 + (bump - Math.floor(bump) - 0.5) * 0.2, (v - 0.5) * 3.0]);
        }
      for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) faces.push([i * (nz + 1) + j, i * (nz + 1) + j + 1, (i + 1) * (nz + 1) + j + 1, (i + 1) * (nz + 1) + j]);
      const base = verts.length;
      verts.push([1.35, 1.7, -1.5], [1.35, 1.7, 1.5], [-4.3, 1.7, 1.5], [-4.3, 1.7, -1.5]);
      faces.push([base, base + 3, base + 2, base + 1]);
      k.mesh(verts, faces, [], 0.8);
    }, 0.3);
    k.both((s) => tailLamp(k, [-4.52, 1.75, s * 0.95]));
    k.both((s) => k.paint('team').plate([[-0.2, 2.15, s * 1.46], [-2.2, 2.15, s * 1.46], [-2.2, 2.55, s * 1.585], [-0.2, 2.55, s * 1.585]], 0.02));
    k.paint('team').box(0.7, 0.012, 1.1, 0, [2.95, 3.66, -0.72]);
    k.at([1.9, 3.262, 0], () => k.paint('team').box(0.5, 0.012, 2.6, 0), 0, 0, 0.1);
    beacon(k, [2.6, 3.66, -0.3], 1.9);
    aerial(k, [2.35, 3.64, -1.2], 1.8);
  },
};

export const mcv: UnitModel = {
  scale: 0.094,
  motion: 'wheeled',
  turret: null,
  trunnion: [0, 2.5, 0],
  elevation: [0, 0],
  lob: 0,
  recoil: 0,
  kick: 0,
  muzzles: [],
  eye: [4.3, 3.0, -0.6],
  eyeOn: 'hull',
  boom: [2.5, 1.0],
  stance: [3.7, 1.25],
  swayY: 1.4,
  radius: 6.4,
  look: { ...LOOK, blotch: 1.6, panel: 1.5, panelStrength: 0.5, dust: 1.5 },
  build(k) {
    chassis(k, 5.0, -5.7, [4.1, 2.3, -1.2, -2.85, -4.5], 0.7, 1.32, 2);
    k.outside(() => {
      cab(k, 5.6, 1.3, 2.4, 1.5, 1.75);
      hatch(k.paint('camo'), 4.2, 3.05, 0.6, 0.3, 0);
    });
    truckCab(k, mcv.eye, mcv.scale, { right: 1.9 });
    k.paint('camo');
    // Folded command building on the bed: main block, side wings, roof plant.
    k.box(6.6, 0.24, 2.9, 0.05, [-2.3, 1.62, 0]);
    k.box(5.7, 1.75, 2.3, 0.07, [-2.5, 2.6, 0]);
    k.mid(() => {
      k.both((s) => {
        // Fold-out panels with stiffeners and hinges.
        k.paint('industrial').box(5.2, 1.5, 0.12, 0.03, [-2.5, 2.55, s * 1.3]);
        const n = k.lod === 0 ? 9 : 5;
        for (let i = 0; i < n; i++) k.box(0.1, 1.5, 0.1, 0.02, [-4.95 + (i * 4.9) / (n - 1), 2.55, s * 1.39]);
        k.fine(() => {
          k.box(5.2, 0.08, 0.1, 0.02, [-2.5, 2.0, s * 1.39]).box(5.2, 0.08, 0.1, 0.02, [-2.5, 3.1, s * 1.39]);
          k.paint('gun');
          for (let i = 0; i < 5; i++) k.cyl(0.05, 0.3, 'x', 10, [-4.6 + i * 1.05, 1.8, s * 1.4]);
        });
        // Outriggers stowed upright, feet ready.
        k.paint('yellow');
        for (const x of [0.75, -5.45]) {
          k.box(0.26, 1.3, 0.26, 0.03, [x, 1.55, s * 1.42]);
          k.paint('gun').cyl(0.26, 0.07, 'y', 16, [x, 0.88, s * 1.42]);
          k.fine(() => k.paint('steel').cyl(0.08, 0.3, 'y', 12, [x, 1.0, s * 1.42]));
          k.paint('yellow');
        }
        k.paint('base').cyl(0.36, 1.7, 'x', 18, [0.55, 1.0, s * 1.16]);
      });
      // Crane: slewing post, boom folded back along the roof, hook block.
      k.paint('yellow').cyl(0.42, 0.7, 'y', 20, [1.3, 2.2, 0]);
      k.box(0.8, 0.75, 0.7, 0.06, [1.3, 2.9, 0]);
      k.box(6.3, 0.42, 0.4, 0.04, [-1.6, 3.78, 0.0]);
      k.box(5.2, 0.3, 0.29, 0.03, [-2.6, 3.78, 0]);
      k.at([1.35, 3.45, 0], () => k.box(0.5, 0.7, 0.6, 0.06));
      k.paint('steel').bar([[1.1, 2.85, 0.42], [-0.7, 3.62, 0.24]], 0.08, 10).bar([[1.1, 2.85, -0.42], [-0.7, 3.62, -0.24]], 0.08, 10);
      k.fine(() => {
        k.paint('gun').cyl(0.17, 0.5, 'z', 16, [-4.9, 3.72, 0]);
        k.paint('dark');
        for (let i = 0; i < 9; i++) k.both((s) => k.at([0.6 - i * 0.62, 3.79, s * 0.203], () => k.box(0.3, 0.05, 0.01, 0), 0, 0, i % 2 ? 0.6 : -0.6));
        k.paint('rust').torus(0.12, 0.035, 'x', [-4.9, 3.4, 0], 14);
      });
      // Roof plant and dish.
      k.paint('base').box(1.0, 0.4, 0.75, 0.04, [-3.6, 3.66, 0.72]);
      grille(k, [-3.6, 3.87, 0.72], 0.8, 0.6, 7);
      k.paint('base').box(0.8, 0.34, 0.6, 0.04, [-2.0, 3.63, -0.78]);
      k.paint('white').lathe([[0.02, 0], [0.22, 0.03], [0.42, 0.13], [0.44, 0.13], [0.23, 0.0], [0.02, -0.04]], 'y', 20, [-3.7, 3.72, -0.65]);
      k.paint('dark').box(0.05, 1.2, 0.8, 0.02, [-5.37, 2.45, 0]);
      grille(k, [2.55, 2.42, 0.0], 0.5, 1.8, 6);
      k.paint('camo').box(0.85, 0.95, 2.6, 0.06, [2.55, 1.92, 0]);
      cable(k, [[1.0, 1.75, 1.3], [-0.5, 1.78, 1.46], [-2.0, 1.75, 1.46]], 0.035);
    });
    k.both((s) => tailLamp(k, [-5.61, 1.55, s * 1.1]));
    k.both((s) => k.paint('team').box(1.5, 0.42, 0.012, 0, [-2.5, 2.55, s * 1.447]));
    k.outside(() => k.paint('team').box(0.9, 0.012, 2.0, 0, [4.2, 3.057, 0]));
    k.both((s) => k.paint('team').box(1.0, 0.012, 0.7, 0, [-0.7, 3.483, s * 0.7]));
    k.outside(() => beacon(k, [4.95, 3.06, 1.0], 2));
    beacon(k, [-5.0, 3.48, 0.8], 1.8);
    aerial(k, [3.4, 3.05, -1.3], 2.6);
    k.outside(() => smokeTubes(k, [4.9, 3.1, -1.1], -1, 3));
  },
};
