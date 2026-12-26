/** The ships World Crisis adds: missile boat, submarine and aircraft carrier. The origin is on the waterline. */

import type { Kit, P2, P3 } from '../kit';
import { bridge } from './cabins';
import type { UnitModel } from './model';
import { NAVAL_LOOK, rails, vessel, windows, type Station } from './naval';
import { aerial, beacon, grille } from './parts';

const BOAT: Station[] = [
  { x: 12.4, deck: 0.12, water: 0.02, top: 2.2 },
  { x: 10.2, deck: 1.1, water: 0.4, top: 2.0 },
  { x: 7.4, deck: 1.95, water: 1.1, top: 1.8 },
  { x: 4.0, deck: 2.45, water: 1.8, top: 1.6 },
  { x: -1.0, deck: 2.6, water: 2.2, top: 1.45 },
  { x: -6.5, deck: 2.55, water: 2.3, top: 1.35 },
  { x: -11.4, deck: 2.4, water: 2.2, top: 1.35 },
];

/** Where the four canisters stand, and how they lean: out over the side and up. */
const RACK = { x: [-3.6, -7.4], y: 2.35, z: 1.25, up: 0.24, out: 0.16, length: 5.4, r: 0.46 } as const;

export const missileBoat: UnitModel = {
  scale: 0.088,
  motion: 'ship',
  nimble: 1.4,
  turret: null,
  trunnion: [-3.6, 2.4, 0],
  elevation: [0, 30],
  lob: 0,
  recoil: 0,
  kick: 0.6,
  muzzles: [-1, 1].flatMap((s) => RACK.x.map((x): P3 => [x + Math.cos(RACK.up) * Math.cos(RACK.out) * RACK.length * 0.5, RACK.y + Math.sin(RACK.up) * RACK.length * 0.5, s * (RACK.z + Math.sin(RACK.out) * RACK.length * 0.5)])),
  eye: [3.0, 4.95, 0],
  eyeOn: 'hull',
  boom: [3.1, 1.15],
  stance: [8.5, 1.9],
  swayY: 0.5,
  radius: 12.8,
  look: NAVAL_LOOK,
  wake: [[11.8, 0, 0], [-11.4, 0, 0]],
  build(k) {
    vessel(k, BOAT, 1.2, 0.2, 0.13);
    bridge(k, missileBoat.eye, missileBoat.scale, 1.4);
    rails(k, BOAT, 7.4, -11.4, 0.8, 0.025);
    // One faceted house, everything on it leaning in.
    const low: P2[] = [[5.6, 0.8], [5.6, -0.8], [4.0, -1.95], [-1.4, -2.1], [-1.4, 2.1], [4.0, 1.95]];
    const sill: P2[] = [[4.5, 0.75], [4.5, -0.75], [3.3, -1.72], [-1.2, -1.86], [-1.2, 1.86], [3.3, 1.72]];
    const roof: P2[] = [[3.6, 0.66], [3.6, -0.66], [2.6, -1.42], [-0.9, -1.55], [-0.9, 1.55], [2.6, 1.42]];
    k.paint('naval').stack([{ y: 1.45, ring: low }, { y: 3.55, ring: sill }], 0.05);
    k.stack([{ y: 3.55, ring: sill }, { y: 4.95, ring: roof }], 0.06);
    windows(k, [[4.24, 4.0, -0.66], [4.24, 4.0, 0.66]], 0.6, -0.38, 5);
    k.both((s) => windows(k, [[4.2, 4.0, s * 0.78], [3.12, 4.0, s * 1.62]], 0.6, -0.32, 5));
    k.both((s) => windows(k, [[2.5, 4.0, s * 1.68], [0.2, 4.0, s * 1.76]], 0.5, -0.04, 5));
    k.mid(() => {
      // Mast: a faceted tower with a turning radar and a dome.
      k.paint('naval').stack([{ y: 4.85, ring: [[0.9, 0.7], [0.9, -0.7], [-0.7, -0.7], [-0.7, 0.7]] }, { y: 6.9, ring: [[0.3, 0.3], [0.3, -0.3], [-0.5, -0.3], [-0.5, 0.3]] }], 0.05);
      k.box(0.16, 0.12, 2.2, 0.03, [-0.1, 6.3, 0]);
      k.on('radar', [-0.1, 6.9, 0], () => k.paint('white').box(0.2, 0.3, 1.7, 0.05, [-0.1, 7.03, 0]), 0.045);
      k.paint('white').ellipsoid(0.42, 0.48, 0.42, [1.9, 5.25, 0], 16);
      grille(k, [-0.55, 4.97, 0], 0.5, 1.6, 6);
    });
    // Forward gun, small, under a faceted cover.
    k.paint('naval').stack([{ y: 1.8, ring: [[8.4, 0.35], [8.4, -0.35], [7.0, -0.7], [6.5, -0.5], [6.5, 0.5], [7.0, 0.7]] }, { y: 2.85, ring: [[7.7, 0.2], [7.7, -0.2], [7.0, -0.4], [6.7, -0.3], [6.7, 0.3], [7.0, 0.4]] }], 0.05);
    k.paint('gun').cyl(0.09, 2.3, 'x', 12, [8.7, 2.5, 0]);
    // Canisters on their cradles.
    k.both((s) => {
      for (const x of RACK.x) {
        k.mid(() => {
          k.paint('navalDark').box(0.3, 1.0, 1.5, 0.03, [x + 1.3, 1.95, s * (RACK.z + 0.2)]).box(0.3, 0.6, 1.5, 0.03, [x - 1.3, 1.65, s * (RACK.z - 0.2)]);
        });
        k.at([x, RACK.y, s * RACK.z], () => {
          k.paint('naval').cyl(RACK.r, RACK.length, 'x', 20);
          k.mid(() => {
            for (const t of [-0.42, -0.15, 0.15, 0.42]) k.paint('navalDark').torus(RACK.r, 0.05, 'x', [RACK.length * t, 0, 0], 20);
            k.paint('white').cyl(RACK.r * 0.86, 0.06, 'x', 20, [RACK.length / 2, 0, 0]);
          });
          k.paint('team').lathe([[RACK.r * 1.02, -0.5], [RACK.r * 1.02, 0.1]], 'x', 20, [1.7, 0, 0], true);
        }, 0, -s * RACK.out, RACK.up);
      }
    });
    k.paint('naval').box(1.8, 0.8, 2.6, 0.08, [-10.0, 1.7, 0]);
    k.mid(() => {
      // Close-in gun aft, mine rails down each side.
      k.paint('white').cyl(0.34, 0.9, 'y', 16, [-9.8, 2.5, 0]).ellipsoid(0.34, 0.34, 0.34, [-9.8, 2.95, 0], 14);
      k.paint('gun').cyl(0.08, 1.3, 'x', 8, [-10.4, 2.5, 0]);
      k.both((s) => k.paint('steel').box(7.0, 0.08, 0.1, 0.01, [-7.8, 1.4, s * 2.15]));
      k.fine(() => k.both((s) => {
        for (let i = 0; i < 4; i++) k.paint('dark').ellipsoid(0.28, 0.28, 0.28, [-10.6 + i * 0.75, 1.66, s * 2.1], 12);
      }));
      k.paint('steel').bar([[-11.2, 1.35, 0], [-11.8, 3.9, 0]], 0.04, 6);
      k.paint('team').plate([[-11.35, 2.6, 0], [-11.75, 3.85, 0], [-13.2, 3.7, 0.15], [-12.8, 2.5, -0.1]], 0.02);
    });
    aerial(k, [-0.1, 6.35, 0.9], 2.4);
    k.both((s) => k.paint('team').plate([[8.2, 0.9, s * 1.42], [6.0, 0.85, s * 1.98], [5.8, 1.35, s * 2.14], [8.0, 1.45, s * 1.68]], 0.08));
    k.paint('team').box(1.3, 0.02, 2.3, 0, [2.0, 4.965, 0]);
    beacon(k, [-0.1, 7.17, 0], 2.8);
  },
};

// ---------------------------------------------------------------------------

/** A boat running on the surface: as much of her as anybody ever sees. */
export const submarine: UnitModel = {
  scale: 0.15,
  motion: 'ship',
  turret: null,
  trunnion: [0, 0.3, 0],
  elevation: [0, 0],
  lob: 0,
  recoil: 0,
  kick: 0,
  muzzles: [[8.55, 0.05, 0.3], [8.55, 0.05, -0.3]],
  eye: [2.55, 2.3, 0],
  eyeOn: 'hull',
  boom: [3.6, 1.3],
  stance: [7, 0.8],
  swayY: 0.1,
  radius: 9.4,
  look: { blotch: 1.6, panel: 0.8, panelStrength: 0.3, dust: 0 },
  wake: [[8.6, 0, 0], [-7.6, 0, 0]],
  build(k) {
    const ring = (x: number, r: number, y = -0.28): P3[] => {
      const n = k.lod === 0 ? 28 : k.lod === 1 ? 14 : 8;
      return Array.from({ length: n }, (_, i): P3 => {
        const a = (i / n) * Math.PI * 2;
        return [x, y + Math.sin(a) * r, Math.cos(a) * r];
      });
    };
    const hull: readonly P2[] = [[9.1, 0.12], [8.95, 0.4], [8.5, 0.68], [7.6, 0.88], [6.2, 1.0], [2, 1.02], [-3.2, 1.0], [-5.6, 0.82], [-7.4, 0.5], [-8.6, 0.2]];
    k.paint('boot2').loft(hull.map(([x, r]) => ring(x, r)), { smooth: true });
    // Flat casing along the back.
    k.paint('navalDark').loft([[6.7, 0.2, 0.62], [6.0, 0.42, 0.71], [2, 0.5, 0.8], [-3.2, 0.5, 0.78], [-5.6, 0.3, 0.56]].map(([x, z, y]): P3[] => [[x, 0.1, z * 1.5], [x, y, z], [x, y, -z], [x, 0.1, -z * 1.5]]));
    // Sail: a leaning fin, planes on it, masts out of it.
    const sail = (g: number): P2[] => [[3.15 - g, 0], [2.7 - g, 0.22 - g * 0.1], [1.6, 0.3 - g * 0.1], [0.4 + g, 0.22 - g * 0.1], [-0.3 + g, 0.02], [-0.3 + g, -0.02], [0.4 + g, -0.22 + g * 0.1], [1.6, -0.3 + g * 0.1], [2.7 - g, -0.22 + g * 0.1]];
    k.paint('boot2').stack([{ y: 0.62, ring: sail(-0.2) }, { y: 1.0, ring: sail(0) }, { y: 2.0, ring: sail(0.12) }], 0.05);
    k.both((s) => k.paint('boot2').plate([[2.3, 1.45, s * 0.2], [1.5, 1.45, s * 0.2], [1.6, 1.45, s * 1.25], [2.05, 1.45, s * 1.25]], 0.07));
    k.mid(() => {
      k.paint('steel').cyl(0.035, 1.3, 'y', 10, [1.5, 2.6, 0]).cyl(0.05, 0.95, 'y', 10, [1.15, 2.4, 0.06]);
      k.paint('gun').box(0.12, 0.14, 0.09, 0.02, [1.51, 3.28, 0]).cyl(0.08, 0.2, 'y', 12, [1.15, 2.9, 0.06]);
      k.on('radar', [0.75, 2.6, 0], () => k.paint('white').box(0.06, 0.1, 0.62, 0.02, [0.75, 2.66, 0]), 0.04);
      k.paint('steel').cyl(0.03, 0.75, 'y', 8, [0.75, 2.3, 0]);
      // Rudder and stern planes.
      k.paint('boot2').plate([[-7.1, 0.0, 0], [-8.35, 0.0, 0], [-8.3, 1.0, 0], [-7.6, 1.0, 0]], 0.09);
      k.both((s) => k.plate([[-7.2, -0.28, s * 0.2], [-8.3, -0.28, s * 0.12], [-8.2, -0.28, s * 1.15], [-7.7, -0.28, s * 1.15]], 0.08));
      // Hatches and the doors of the vertical tubes.
      for (const x of [5.2, -1.6, -3.4]) k.paint('dark').cyl(0.17, 0.03, 'y', 18, [x, 0.8, 0]);
      k.fine(() => {
        for (let i = 0; i < 6; i++) k.both((s) => k.paint('dark').cyl(0.12, 0.02, 'y', 14, [4.7 - i * 0.32, 0.8, s * 0.2]));
        k.paint('steel').both((s) => k.bar([[4.6, 0.8, s * 0.36], [4.6, 1.05, s * 0.36], [3.3, 1.05, s * 0.4], [3.3, 0.8, s * 0.4]], 0.012, 5));
        k.both((s) => {
          for (let i = 0; i < 12; i++) k.paint('dark').box(0.2, 0.05, 0.02, 0, [5.4 - i * 0.75, 0.42, s * 0.59]);
        });
      });
      k.paint('dark').both((s) => k.cyl(0.11, 0.16, 'x', 14, [8.52, 0.05, s * 0.3]));
    });
    k.paint('team').both((s) => k.plate([[1.95, 1.62, s * 0.285], [0.95, 1.62, s * 0.275], [0.95, 1.86, s * 0.27], [1.95, 1.86, s * 0.275]], 0.03));
    k.paint('team').box(1.0, 0.014, 0.5, 0, [-0.95, 0.8, 0]);
    beacon(k, [0.35, 2.02, 0], 1.0);
    bridge(k, submarine.eye, submarine.scale, 1.4);
  },
};

// ---------------------------------------------------------------------------

const CARRIER: Station[] = [
  { x: 10.6, deck: 0.35, water: 0.04, top: 1.34 },
  { x: 9.0, deck: 0.95, water: 0.36, top: 1.34 },
  { x: 6.4, deck: 1.4, water: 0.9, top: 1.34 },
  { x: 2.6, deck: 1.6, water: 1.3, top: 1.34 },
  { x: -4.0, deck: 1.6, water: 1.34, top: 1.34 },
  { x: -8.2, deck: 1.5, water: 1.24, top: 1.34 },
  { x: -10.4, deck: 1.36, water: 1.1, top: 1.34 },
];
/** Top of the flight deck. */
const TOP = 1.72;
/** The landing strip leans to port by this much, and runs from the stern to the port side ahead of the island. */
const ANGLE = (9 * Math.PI) / 180;

/** A strike jet with folded wings, 1.15 long. */
function parked(k: Kit, x: number, z: number, yaw: number): void {
  k.at([x, TOP + 0.075, z], () => {
    k.paint('airDark').loft([[[0.6, 0, 0.01], [0.6, 0.03, 0], [0.6, 0, -0.01]], [[0.28, 0, 0.075], [0.28, 0.12, 0], [0.28, 0, -0.075]], [[-0.45, 0, 0.09], [-0.45, 0.09, 0], [-0.45, 0, -0.09]]]);
    k.both((s) => {
      k.paint('air').plate([[0.16, 0.03, s * 0.06], [-0.2, 0.03, s * 0.3], [-0.36, 0.03, s * 0.3], [-0.34, 0.03, s * 0.06]], 0.018);
      k.mid(() => {
        k.paint('air').plate([[-0.24, 0.05, s * 0.09], [-0.5, 0.05, s * 0.09], [-0.56, 0.26, s * 0.15], [-0.42, 0.26, s * 0.15]], 0.014);
        k.plate([[-0.22, 0.04, s * 0.29], [-0.35, 0.04, s * 0.29], [-0.33, 0.22, s * 0.25], [-0.26, 0.22, s * 0.25]], 0.014);
      });
    });
    k.fine(() => {
      k.paint('glass').ellipsoid(0.13, 0.05, 0.045, [0.26, 0.1, 0], 10);
      k.paint('dark').box(0.02, 0.1, 0.02, 0, [0.3, -0.03, 0]).box(0.02, 0.1, 0.02, 0, [-0.2, -0.03, 0.07]).box(0.02, 0.1, 0.02, 0, [-0.2, -0.03, -0.07]);
    });
  }, 0, yaw, 0);
}

export const carrier: UnitModel = {
  scale: 0.25,
  motion: 'ship',
  turret: null,
  trunnion: [0, 2, 0],
  elevation: [0, 0],
  lob: 0,
  recoil: 0,
  kick: 0,
  muzzles: [],
  eye: [1.2, 5.2, 1.94],
  eyeOn: 'hull',
  boom: [5.6, 2.3],
  stance: [8, 1.2],
  swayY: 0.2,
  radius: 11.2,
  look: { blotch: 1.6, panel: 0.7, panelStrength: 0.35, dust: 0 },
  wake: [[10.0, 0, 0], [-10.4, 0, 0]],
  build(k) {
    vessel(k, CARRIER, 0.8, 0, 0.07);
    // Sponsons that carry the deck out over the water, and the deck itself.
    const under: P2[] = [[9.8, 0.8], [9.8, -0.75], [5.6, -1.4], [3.2, -1.6], [-7.0, -1.6], [-9.4, -1.45], [-10.3, -1.3], [-10.3, 1.3], [-7.0, 1.55], [3.6, 1.55], [6.2, 1.35]];
    const deck: P2[] = [[10.9, 0.62], [10.9, -0.6], [6.6, -1.5], [4.4, -2.65], [1.2, -2.95], [-6.8, -2.55], [-9.6, -1.85], [-10.6, -1.7], [-10.6, 1.4], [-8.6, 1.75], [-7.2, 2.5], [2.9, 2.5], [4.6, 2.2], [7.2, 1.55]];
    k.paint('naval').loft([under.map(([x, z]): P3 => [x, 1.2, z]), under.map(([x, z]): P3 => [x, 1.45, z * 1.35])]);
    k.paint('naval').stack([{ y: 1.4, ring: deck.map(([x, z]): P2 => [x * 0.985, z * 0.94]) }, { y: TOP - 0.05, ring: deck }], 0);
    k.paint('deck').stack([{ y: TOP - 0.06, ring: deck }, { y: TOP, ring: deck }], 0.02);
    k.mid(() => {
      const mark = (x: number, z: number, l: number, w: number, yaw = 0, paint: 'white' | 'yellow' | 'team' | 'dark' = 'white', y = 0) => k.at([x, TOP + 0.004 + y, z], () => k.paint(paint).box(l, 0.008, w, 0), 0, yaw, 0);
      // The landing strip: edges, a broken middle line, four wires.
      const across = (d: number, off: number): P2 => [-3.2 + Math.cos(ANGLE) * d + Math.sin(ANGLE) * off, -0.62 - Math.sin(ANGLE) * d + Math.cos(ANGLE) * off];
      const strip = (d: number, off: number, l: number, w: number, p: 'white' | 'yellow' | 'dark' = 'white', y = 0) => mark(...across(d, off), l, w, ANGLE, p, y);
      strip(0, 0, 13.4, 1.5, 'dark', -0.003);
      for (const s of [-1, 1]) strip(0, s * 0.72, 13.2, 0.05);
      for (let i = 0; i < 12; i++) strip(-6.0 + i * 1.1, 0, 0.62, 0.05, 'yellow', 0.003);
      for (let i = 0; i < 4; i++) strip(-4.6 + i * 0.62, 0, 0.022, 1.6, 'yellow', 0.012);
      // Four catapults, their blast shields up behind them.
      for (const [x, z, l, yaw] of [[7.4, 0.55, 5.4, 0.03], [7.4, -0.3, 5.4, -0.03], [2.2, -2.05, 4.6, 0.09], [1.6, -2.42, 4.4, 0.09]] as const) {
        mark(x, z, l, 0.07, yaw, 'dark', 0.003);
        mark(x, z - 0.06, l, 0.018, yaw, 'white', 0.005);
        k.at([x - Math.cos(yaw) * (l / 2 + 0.25), TOP + 0.13, z + Math.sin(yaw) * (l / 2 + 0.25)], () => k.paint('naval').box(0.05, 0.36, 0.7, 0.01), 0, yaw, 0.55);
      }
      // Lifts at the deck's edge: a line round each, one of them down.
      for (const [x, z] of [[4.05, 1.85], [-2.9, 2.05], [-5.9, 2.05], [-7.2, -2.15]] as const) {
        for (const s of [-1, 1]) mark(x, z + s * 0.38, 1.3, 0.03, 0, 'yellow', 0.002);
        for (const s of [-1, 1]) mark(x + s * 0.65, z, 0.03, 0.78, 0, 'yellow', 0.002);
      }
      // The ship's number on the bow, and the owner's colour right aft.
      for (const [x, z, l, w] of [[9.4, 0.2, 0.6, 0.06], [9.4, -0.12, 0.6, 0.06], [9.7, -0.28, 0.06, 0.36], [9.12, -0.28, 0.06, 0.36], [9.4, -0.42, 0.6, 0.06]] as const) mark(x, z, l, w, 0, 'white', 0.002);
      mark(-10.0, 0.1, 0.8, 2.4, 0, 'team', 0.002);
      // Galleries round the edge, hangar openings under the lifts.
      k.both((s) => k.paint('navalDark').box(6.4, 0.12, 0.3, 0.02, [-2.0, 1.3, s * 2.05]));
      k.paint('dark').box(1.5, 0.5, 0.06, 0.01, [-2.9, 1.0, 1.6]).box(1.5, 0.5, 0.06, 0.01, [-5.9, 1.0, 1.58]).box(1.4, 0.5, 0.06, 0.01, [4.0, 1.0, 1.55]).box(1.4, 0.5, 0.06, 0.01, [-7.2, 1.0, -1.54]);
      // Self-defence: two launchers and two close-in guns on the corners.
      for (const [x, z] of [[8.2, 1.2], [-9.0, -1.72]] as const) k.paint('white').cyl(0.1, 0.4, 'y', 14, [x, TOP + 0.05, z]).ellipsoid(0.1, 0.1, 0.1, [x, TOP + 0.26, z], 12);
      k.paint('gun').cyl(0.03, 0.44, 'x', 8, [8.42, TOP + 0.14, 1.2]).cyl(0.03, 0.44, 'x', 8, [-9.2, TOP + 0.14, -1.72]);
    });
    k.far(() => k.at([-3.2, TOP + 0.01, -0.62], () => k.paint('dark').box(13.2, 0.02, 1.5, 0), 0, ANGLE, 0));
    k.both((s) => k.paint('team').plate([[8.6, 0.55, s * 0.72], [6.6, 0.5, s * 1.1], [6.5, 0.9, s * 1.26], [8.5, 0.95, s * 0.9]], 0.06));
    // Island on the starboard side: two storeys of bridges, a funnel block and the mast.
    k.paint('naval').stack([{ y: TOP - 0.02, ring: [[1.1, 1.62], [1.1, 2.3], [-1.9, 2.3], [-1.9, 1.62]] }, { y: 2.95, ring: [[1.05, 1.56], [1.05, 2.34], [-1.85, 2.34], [-1.85, 1.56]] }], 0.03);
    k.stack([{ y: 2.95, ring: [[1.16, 1.46], [1.16, 2.42], [-0.5, 2.42], [-0.5, 1.46]] }, { y: 3.62, ring: [[1.0, 1.54], [1.0, 2.36], [-0.45, 2.36], [-0.45, 1.54]] }], 0.03);
    k.paint('naval').stack([{ y: 2.95, ring: [[-0.7, 1.64], [-0.7, 2.28], [-1.7, 2.28], [-1.7, 1.64]] }, { y: 3.5, ring: [[-0.8, 1.7], [-0.8, 2.22], [-1.7, 2.22], [-1.7, 1.7]] }], 0.03);
    windows(k, [[1.09, 3.24, 1.52], [1.09, 3.24, 2.36]], 0.18, -0.05, 40);
    windows(k, [[1.04, 3.24, 1.5], [-0.4, 3.24, 1.49]], 0.18, 0, 30);
    windows(k, [[1.04, 3.24, 2.4], [-0.4, 3.24, 2.4]], 0.18, 0, 30);
    k.mid(() => {
      k.paint('dark').box(0.7, 0.08, 0.36, 0.02, [-1.25, 3.52, 1.96]);
      k.paint('navalDark').box(1.7, 0.05, 1.12, 0.015, [0.33, 2.95, 1.94]);
      k.at([0.35, 3.62, 1.95], () => {
        k.paint('naval').stack([{ y: -0.04, ring: [[0.35, 0.3], [0.35, -0.3], [-0.45, -0.3], [-0.45, 0.3]] }, { y: 0.95, ring: [[0.05, 0.09], [0.05, -0.09], [-0.2, -0.09], [-0.2, 0.09]] }], 0.02);
        k.cyl(0.035, 0.9, 'y', 10, [-0.08, 1.35, 0]);
        k.box(0.06, 0.04, 1.3, 0.01, [-0.08, 1.2, 0]).box(0.05, 0.04, 0.8, 0.01, [-0.08, 1.55, 0]);
        k.paint('white').both((s) => k.ellipsoid(0.1, 0.12, 0.1, [-0.08, 1.3, s * 0.5], 12));
      });
      k.on('radar', [0.75, 3.62, 1.95], () => k.paint('navalDark').box(0.05, 0.3, 0.72, 0.02, [0.75, 3.86, 1.95]), 0.03);
      k.paint('naval').cyl(0.05, 0.16, 'y', 10, [0.75, 3.68, 1.95]);
      k.on('radar', [-1.55, 3.5, 1.95], () => k.paint('white').box(0.05, 0.2, 0.6, 0.02, [-1.55, 3.76, 1.95]), 0.045);
      k.paint('naval').cyl(0.04, 0.24, 'y', 10, [-1.55, 3.58, 1.95]);
      k.paint('white').both((s) => k.at([-0.4, 2.35, 1.95 + s * 0.4], () => k.box(0.5, 0.36, 0.02, 0)));
      k.fine(() => {
        // Deck tractors, fire truck, crates of arms beside the island.
        for (const [x, z] of [[1.7, 1.9], [1.9, 1.65], [-2.2, 1.35], [2.2, 2.1]] as const) k.paint('yellow').box(0.2, 0.09, 0.11, 0.015, [x, TOP + 0.05, z]);
        k.paint('white').box(0.3, 0.12, 0.13, 0.02, [1.55, TOP + 0.06, 1.4]);
        k.paint('steel').bar([[-10.55, TOP, 0.1], [-10.75, TOP + 0.8, 0.1]], 0.012, 5);
      });
      k.paint('team').plate([[-10.6, TOP + 0.35, 0.1], [-10.72, TOP + 0.78, 0.1], [-11.4, TOP + 0.72, 0.16], [-11.2, TOP + 0.3, 0.06]], 0.01);
    });
    k.paint('team').box(0.9, 0.012, 0.7, 0, [0.4, 3.632, 1.95]);
    // Her aircraft: parked along the starboard bow and round the island, two waiting on the catapults.
    const jets: readonly (readonly [number, number, number])[] = [[6.0, 1.0, 0.7], [5.2, 1.2, 0.7], [3.2, 1.75, 1.2], [2.5, 1.9, 1.2], [-2.7, 1.75, 1.3], [-3.5, 1.8, 1.3], [-4.6, 1.8, 1.3], [-5.6, 1.85, 1.3], [-6.6, 1.8, 1.3], [-8.6, 1.0, 1.6], [4.6, -0.3, -0.03], [-0.6, -1.85, 0.09]];
    jets.forEach(([x, z, yaw], i) => {
      if (k.lod < 2 || i % 3 === 0) parked(k, x, z, yaw);
    });
    beacon(k, [0.27, 5.45, 1.95], 1.0);
    bridge(k, carrier.eye, carrier.scale, 1.6);
  },
};
