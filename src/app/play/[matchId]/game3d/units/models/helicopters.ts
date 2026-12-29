/**
 * The attack helicopter of each army, as different from above as they are in life: who flies it shows in its outline, never in
 * its colour alone (`__checks__/outlines.ts`). The origin is on the ground under the mast; wheels or skids stand at y = 0.
 */

import type { Kit, P3 } from '../kit';
import { missile, rings, section } from './aircraft';
import { cockpit } from './cabins';
import type { UnitModel } from './model';
import { aerial, beacon } from './parts';

/** Fuselage from nose to tail: x, height of its middle, half width, up, down, and how square (2 = round). */
type Rib = readonly [number, number, number, number, number, number?];
const ribs = (k: Kit, list: readonly Rib[], full = 22, z = 0) =>
  k.loft(list.map(([x, y, w, up, down, square]) => section(x, y, w, up, down, rings(k, full), square).map(([a, b, c]): P3 => [a, b, c + z])), { smooth: true });

interface Rotor {
  hub: P3;
  blades: number;
  /** Length of a blade from the mast, and its depth, in metres. */
  radius: number;
  chord: number;
  /**
   * Times as fast as the Apache's; negative turns the other way. A whole number of sixtieths, because rig.ts starts its count
   * over after sixty turns.
   */
  speed: number;
  /** Radians the first blade is off the nose: from high above only blades near the long axis are drawn (shader.ts), and a pair of them should be. */
  phase?: number;
}

/** Blades that droop a little to their tips, on a hub with its links, and the haze they leave. */
function rotor(k: Kit, { hub, blades, radius: r, chord: c, speed, phase = 0 }: Rotor): void {
  const [x, y, z] = hub;
  k.on('rotorMain', hub, () => {
    k.paint('gun').cyl(0.3, 0.14, 'y', 18, hub, 0.24);
    for (let i = 0; i < blades; i++)
      k.at([x, y + 0.02, z], () => {
        k.paint('gun').box(r * 0.13, 0.09, 0.15, 0.03, [r * 0.075, 0, 0]);
        k.fine(() => k.bar([[0.3, -0.35, 0.12], [0.55, -0.02, 0.14]], 0.022, 6));
        const cut = (at: number, lead: number, drop: number, deep = c): P3[] => [[r * at, 0.03 - drop, -lead], [r * at, 0.03 - drop, deep - lead], [r * at, -drop - 0.02, deep - lead + 0.03], [r * at, -drop - 0.01, -lead - 0.02]];
        k.paint('dark').loft([cut(0.13, c / 2, 0), cut(0.58, c / 2, 0.03), cut(0.94, c / 2, 0.12), cut(1, c * 0.1, 0.15, c * 0.5)]);
        k.mid(() => k.paint('yellow').box(0.16, 0.05, c + 0.03, 0, [r * 0.925, -0.105, 0.01]));
      }, 0, phase + (i * Math.PI * 2) / blades, 0);
    k.outside(() => k.mid(() => k.paint('blur').cyl(r * 0.985, 0.01, 'y', 40, [x, y - 0.06, z], r * 0.985, 0)));
  }, speed);
}

/** The small rotor at the tail, on side `s`, its blades at these angles. */
function tailRotor(k: Kit, [x, y, z]: P3, s: number, r: number, chord: number, angles: readonly number[], speed: number): void {
  k.on('rotorTail', [x, y, z], () => {
    k.paint('gun').cyl(0.09, 0.34, 'z', 10, [x, y, z + s * 0.12]);
    for (const a of angles) k.at([x, y, z + s * 0.24], () => k.paint('dark').box(chord, r - 0.1, 0.03, 0.005, [0, r / 2 + 0.05, 0]), 0, 0, a);
    k.mid(() => k.paint('blur').cyl(r, 0.008, 'z', 28, [x, y, z + s * 0.24], r, 0));
  }, speed);
}
const quarters = [0, 1, 2, 3].map((i) => (i * Math.PI) / 2);

/** How a helicopter with a wheel at its tail stands: nose up by so much, its origin so much lower. */
const tailDown = (main: number, tail: number, under: number): readonly [number, number] => {
  const up = Math.atan2(under, main - tail);
  return [up, Math.sin(up) * main];
};

/** Wheel on a leg from the hull. */
function gear(k: Kit, from: P3, axle: P3, r: number, w: number): void {
  k.paint('base').bar([from, [axle[0], axle[1], axle[2] - Math.sign(axle[2]) * w * 0.4]], 0.07, 8);
  k.paint('rubber').cyl(r, w, 'z', 18, axle);
  k.mid(() => k.paint('base').cyl(r * 0.46, w + 0.02, 'z', 14, axle));
}

/** Tubes of unguided rockets in a round pod, its mouth forward. */
function pod(k: Kit, [x, y, z]: P3, length: number, r: number): void {
  k.paint('airDark').cyl(r, length, 'x', 18, [x, y, z]);
  k.mid(() => k.paint('dark').cyl(r * 0.9, 0.02, 'x', 18, [x + length / 2 + 0.005, y, z]));
  k.fine(() => {
    k.paint('steel');
    for (let i = 0; i < 7; i++) {
      const [a, d] = [(i / 6) * Math.PI * 2, i === 6 ? 0 : r * 0.56];
      k.lathe([[r * 0.19, 0], [r * 0.17, 0.04], [0.01, 0.1]], 'x', 8, [x + length / 2 + 0.01, y + Math.sin(a) * d, z + Math.cos(a) * d]);
    }
  });
}

/** A straight wing from the hull to its tip: leading and trailing edge, height, distance from the middle, thickness. */
type Edge = readonly [number, number, number, number, number];
const plane = (k: Kit, s: number, root: Edge, tip: Edge) =>
  k.loft([root, tip].map(([lead, trail, y, z, t]): P3[] => [[lead, y, s * z], [lead - (lead - trail) * 0.3, y + t / 2, s * z], [trail, y, s * z], [lead - (lead - trail) * 0.3, y - t / 2, s * z]]));
/** The same standing up, in the middle plane or beside it. */
const fin = (k: Kit, z: number, foot: readonly [number, number, number, number], top: readonly [number, number, number, number]) =>
  k.loft([foot, top].map(([lead, trail, y, t]): P3[] => [[lead, y, z], [(lead + trail) / 2, y, z + t / 2], [trail, y, z], [(lead + trail) / 2, y, z - t / 2]]));

/** An engine at the shoulder: a barrel with an open mouth, and an exhaust turned out and up. */
function engine(k: Kit, s: number, list: readonly Rib[], z: number, exhaust: P3, out: number, up: number): void {
  k.paint('camo');
  ribs(k, list, 16, s * z);
  const [x, y, w] = list[0];
  k.mid(() => {
    k.paint('dark').cyl(w * 0.82, 0.03, 'x', 14, [x + 0.005, y, s * z]);
    k.at([exhaust[0], exhaust[1], s * exhaust[2]], () => {
      k.paint('rust').cyl(0.24, 0.7, 'x', 14, [-0.1, 0, 0], 0.27);
      k.paint('heat').cyl(0.2, 0.03, 'x', 14, [-0.46, 0, 0]);
    }, 0, s * out, -up);
  });
}

/** Hoops of a canopy from side to side. */
function hoops(k: Kit, list: readonly (readonly [number, number, number, number])[]): void {
  k.paint('base');
  for (const [x, y, w, up] of list) k.bar(section(x, y, w + 0.012, up + 0.012, 0, 24, 3.4).slice(0, 13), 0.028, 5);
}

/** Gun under the chin, on a mount that turns with the target. */
function chinGun(k: Kit, [x, y]: P3, length: number, barrels = 1): void {
  k.on('turret', [x, y, 0], () => k.paint('base').cyl(0.22, 0.26, 'y', 16, [x, y - 0.04, 0]));
  k.on('mount', [0, 0, 0], () => k.mid(() => k.paint('gun').box(0.5, 0.2, 0.2, 0.03, [x - 0.05, y - 0.17, 0])));
  k.on('barrel', [0, 0, 0], () => {
    k.paint('gun');
    if (barrels === 1) k.cyl(0.035, length, 'x', 10, [x + length / 2, y - 0.17, 0]);
    else for (let i = 0; i < barrels; i++) k.cyl(0.022, length, 'x', 8, [x + length / 2, y - 0.17 + Math.cos((i / barrels) * Math.PI * 2) * 0.04, Math.sin((i / barrels) * Math.PI * 2) * 0.04]);
    k.mid(() => k.cyl(0.06, 0.16, 'x', 10, [x + length - 0.1, y - 0.17, 0]));
  });
}

/** Colours of the owner on both sides of the boom and on the fin, and the lights he is known by at night. */
function marks(k: Kit, boom: P3, tail: P3, light: P3, belly: P3): void {
  k.both((s) => {
    k.paint('team').box(1.1, 0.24, 0.02, 0, [boom[0], boom[1], s * boom[2]]);
    k.mid(() => k.paint('team').box(0.5, 0.5, 0.02, 0, [tail[0], tail[1], s * tail[2]]));
  });
  beacon(k, light, 1.6);
  k.at(belly, () => k.paint('teamLight').ellipsoid(0.09, 0.06, 0.09, [0, 0, 0], 8));
}

const COMMON = {
  scale: 0.084,
  motion: 'helicopter',
  elevation: [-60, 12],
  lob: 0,
  recoil: 0.06,
  kick: 0.5,
  eyeOn: 'hull',
  boom: [2.0, 0.7],
  swayY: 1.6,
  radius: 8.2,
  look: { blotch: 1.3, panel: 0.95, panelStrength: 0.6, dust: 0 },
} as const satisfies Partial<UnitModel>;

// ---------------------------------------------------------------------------

/** AH-64E: broad cheeks beside two stepped seats, engines standing off the hull, and the radar's dome over the rotor. */
export const apache: UnitModel = {
  ...COMMON,
  turret: [4.05, 0.78, 0],
  trunnion: [4.05, 0.61, 0],
  muzzles: [[1.45, 0.82, 2.25], [1.45, 0.82, -2.25]],
  eye: [2.3, 2.42, 0],
  stance: [3, 1.4],
  parked: tailDown(1.8, -7.0, 0.6),
  build(k) {
    k.paint('camo');
    ribs(k, [
      [5.1, 1.1, 0.24, 0.22, 0.24, 3.4], [4.6, 1.08, 0.42, 0.38, 0.4, 3.6], [3.4, 1.15, 0.52, 0.5, 0.52, 4], [1.6, 1.28, 0.62, 0.8, 0.62, 4], [0.2, 1.35, 0.7, 0.95, 0.68, 3.6],
      [-1.6, 1.45, 0.62, 0.82, 0.58, 3.2], [-2.9, 1.6, 0.4, 0.5, 0.42, 3], [-5.2, 1.8, 0.27, 0.32, 0.3], [-7.6, 1.95, 0.19, 0.26, 0.22], [-8.0, 1.98, 0.06, 0.12, 0.1],
    ]);
    k.both((s) => {
      // Cheeks: the long bays for the electronics.
      k.paint('camo').loft([
        [[4.35, 0.95, s * 0.36], [4.3, 0.95, s * 0.52], [4.3, 1.25, s * 0.52], [4.35, 1.25, s * 0.36]],
        [[3.6, 0.72, s * 0.4], [3.6, 0.72, s * 0.98], [3.6, 1.42, s * 0.92], [3.6, 1.48, s * 0.4]],
        [[0.7, 0.72, s * 0.4], [0.7, 0.72, s * 1.05], [0.7, 1.46, s * 1.0], [0.7, 1.55, s * 0.4]],
        [[-0.5, 0.95, s * 0.4], [-0.5, 0.95, s * 0.66], [-0.5, 1.4, s * 0.66], [-0.5, 1.45, s * 0.4]],
      ]);
      engine(k, s, [[1.3, 2.05, 0.32, 0.34, 0.34], [1.1, 2.05, 0.42, 0.42, 0.42], [-0.7, 2.05, 0.44, 0.44, 0.44], [-1.8, 2.05, 0.32, 0.32, 0.32]], 1.12, [-1.8, 2.1, 1.2], 0.4, 0.15);
      k.paint('camo').box(1.5, 0.4, 0.4, 0.05, [-0.1, 1.98, s * 0.66]);
      // Wings with rockets inboard and four missiles outboard.
      plane(k, s, [1.2, -0.1, 1.24, 0.5, 0.16], [0.95, 0.05, 1.14, 2.6, 0.1]);
      k.mid(() => {
        k.paint('base').box(0.7, 0.26, 0.1, 0.02, [0.5, 1.02, s * 1.5]).box(0.7, 0.26, 0.1, 0.02, [0.5, 1.0, s * 2.25]);
        pod(k, [0.6, 0.76, s * 1.5], 1.7, 0.24);
        k.paint('gun').box(0.9, 0.07, 0.42, 0.015, [0.5, 0.82, s * 2.25]);
        for (const [dy, dz] of [[-0.12, -0.15], [-0.12, 0.15], [0.12, -0.16], [0.12, 0.16]]) missile(k, [0.62, 0.82 + dy, s * 2.25 + dz], 1.6, 0.09);
        k.paint('teamLight').ellipsoid(0.07, 0.05, 0.05, [0.5, 1.14, s * 2.62], 8);
      });
      gear(k, [2.4, 0.9, s * 0.55], [1.8, 0.34, s * 1.1], 0.34, 0.24);
      // One wide tailplane at the foot of the fin.
      k.paint('camo');
      plane(k, s, [-6.95, -8.05, 1.82, 0, 0.1], [-7.1, -7.95, 1.82, 1.75, 0.06]);
    });
    // Gearbox and mast.
    k.paint('camo');
    ribs(k, [[1.2, 2.2, 0.22, 0.16, 0.2], [0.4, 2.3, 0.42, 0.36, 0.3], [-0.8, 2.28, 0.38, 0.32, 0.3], [-2.2, 2.1, 0.16, 0.12, 0.2]], 14);
    k.paint('gun').cyl(0.13, 1.0, 'y', 14, [0.1, 2.95, 0]);
    // The radar in its dome stands on the mast, above the turning blades.
    k.mid(() => k.paint('base').cyl(0.1, 0.5, 'y', 12, [0.1, 3.5, 0]));
    k.paint('camo').lathe([[0.3, -0.24], [0.72, -0.15], [0.8, 0.02], [0.7, 0.2], [0.4, 0.31], [0.02, 0.34]], 'y', 22, [0.1, 3.86, 0]);
    k.outside(() => {
      k.paint('glass');
      k.loft([section(4.25, 1.5, 0.2, 0.05, 0.1, 14, 3), section(3.6, 1.55, 0.42, 0.36, 0.2, 14, 4), section(2.6, 1.62, 0.47, 0.46, 0.2, 14, 4)]);
      k.loft([section(2.62, 1.8, 0.4, 0.24, 0.2, 14, 4), section(2.2, 1.85, 0.48, 0.56, 0.2, 14, 4), section(1.3, 1.85, 0.5, 0.62, 0.2, 14, 4), section(0.95, 1.9, 0.44, 0.42, 0.2, 14, 4)]);
      k.mid(() => {
        hoops(k, [[3.58, 1.55, 0.42, 0.36], [2.72, 1.6, 0.46, 0.45], [2.18, 1.85, 0.48, 0.56], [1.3, 1.85, 0.5, 0.62]]);
        k.both((s) => k.bar([[4.2, 1.55, s * 0.18], [3.6, 1.62, s * 0.42], [2.6, 1.66, s * 0.475], [1.0, 1.95, s * 0.47]], 0.03, 5));
      });
    });
    cockpit(k, apache.eye, apache.scale, true);
    // Two drums at the nose: night sight above, day sight and laser below.
    k.paint('base').cyl(0.24, 0.62, 'z', 16, [5.22, 1.0, 0]);
    k.mid(() => {
      k.paint('base').cyl(0.17, 0.3, 'z', 14, [5.18, 1.32, 0]);
      k.paint('glass').box(0.02, 0.2, 0.2, 0.01, [5.455, 1.0, 0.16]).box(0.02, 0.2, 0.16, 0.01, [5.455, 1.0, -0.17]).box(0.02, 0.12, 0.18, 0.01, [5.345, 1.33, 0]);
    });
    chinGun(k, apache.turret!, 1.7);
    // Tail: the rotor on the left, its two pairs of blades set like scissors.
    k.paint('camo');
    fin(k, 0, [-6.6, -7.95, 2.05, 0.18], [-7.75, -8.5, 3.75, 0.1]);
    tailRotor(k, [-8.05, 3.3, -0.06], -1, 1.35, 0.24, [0.3, 1.25, 0.3 + Math.PI, 1.25 + Math.PI], 1.7);
    k.mid(() => {
      k.paint('base').bar([[-6.7, 1.75, 0], [-7.0, 0.85, 0]], 0.06, 6);
      k.paint('rubber').cyl(0.18, 0.14, 'z', 14, [-7.0, 0.78, 0]);
    });
    rotor(k, { hub: [0.1, 3.22, 0], blades: 4, radius: 7.2, chord: 0.42, speed: 1 });
    marks(k, [-4.0, 1.74, 0.345], [-7.9, 2.9, 0.065], [-2.6, 2.02, 0], [1.0, 0.68, 0]);
  },
};

// ---------------------------------------------------------------------------

/** Z-10: as narrow as the two men who sit in it, wings swept back, five blades. */
export const z10: UnitModel = {
  ...COMMON,
  turret: [4.0, 0.86, 0],
  trunnion: [4.0, 0.69, 0],
  muzzles: [[1.05, 0.86, 1.78], [1.05, 0.86, -1.78]],
  eye: [2.0, 2.5, 0],
  stance: [3, 1.1],
  parked: tailDown(2.0, -7.1, 0.78),
  build(k) {
    k.paint('camo');
    ribs(k, [
      [5.0, 1.2, 0.18, 0.16, 0.16, 3], [4.5, 1.2, 0.3, 0.28, 0.28, 3.2], [3.4, 1.3, 0.38, 0.44, 0.46, 3.6], [1.8, 1.4, 0.44, 0.66, 0.56, 3.8], [0.2, 1.5, 0.48, 0.86, 0.62, 3.4],
      [-1.8, 1.6, 0.42, 0.66, 0.56, 3], [-3.4, 1.72, 0.32, 0.42, 0.42], [-5.4, 1.88, 0.24, 0.32, 0.32], [-7.4, 2.0, 0.17, 0.26, 0.24], [-7.8, 2.05, 0.05, 0.12, 0.1],
    ]);
    // A tall housing for the gears right behind the rear seat.
    k.paint('camo').side([[0.95, 2.2], [0.75, 2.85], [0.35, 3.05], [-0.5, 3.0], [-1.6, 2.3], [-1.6, 2.1]], 0.26, 0.05);
    k.paint('gun').cyl(0.12, 0.6, 'y', 14, [0.1, 3.2, 0]);
    k.both((s) => {
      engine(k, s, [[0.75, 2.2, 0.24, 0.26, 0.26], [0.55, 2.2, 0.3, 0.32, 0.32], [-0.9, 2.2, 0.3, 0.32, 0.32], [-1.7, 2.16, 0.22, 0.24, 0.24]], 0.5, [-1.65, 2.3, 0.52], 0.12, 0.75);
      // Wings swept back and down, two racks under each.
      k.paint('camo');
      plane(k, s, [0.95, -0.35, 1.5, 0.36, 0.17], [0.05, -0.8, 1.22, 2.1, 0.09]);
      k.mid(() => {
        for (const [x, z] of [[0.3, 1.1], [0.15, 1.78]] as const) {
          k.paint('base').box(0.6, 0.34, 0.09, 0.02, [x - 0.25, 1.14, s * z]);
          k.paint('gun').box(0.8, 0.07, 0.36, 0.015, [x - 0.1, 0.92, s * z]);
          for (const dz of [-0.13, 0.13]) for (const dy of [-0.1, 0.1]) missile(k, [x + 0.1, 0.92 + dy, s * z + dz], 1.6, 0.08);
        }
        k.paint('teamLight').ellipsoid(0.07, 0.05, 0.05, [-0.35, 1.22, s * 2.1], 8);
      });
      gear(k, [2.55, 1.0, s * 0.36], [2.0, 0.3, s * 0.82], 0.3, 0.2);
      // Small planes under the fin, swept and hanging.
      k.paint('camo');
      plane(k, s, [-6.5, -7.35, 1.95, 0.1, 0.1], [-7.2, -7.75, 1.62, 1.05, 0.06]);
    });
    k.outside(() => {
      k.paint('glass');
      k.loft([section(4.2, 1.56, 0.12, 0.04, 0.1, 14, 3), section(3.5, 1.62, 0.32, 0.42, 0.2, 14, 4), section(2.5, 1.7, 0.36, 0.52, 0.2, 14, 4)]);
      k.loft([section(2.52, 1.9, 0.3, 0.3, 0.2, 14, 4), section(2.1, 1.95, 0.36, 0.62, 0.2, 14, 4), section(1.2, 1.95, 0.4, 0.68, 0.2, 14, 4), section(0.8, 1.95, 0.36, 0.52, 0.2, 14, 4)]);
      k.mid(() => {
        hoops(k, [[3.48, 1.62, 0.32, 0.42], [2.54, 1.7, 0.36, 0.52], [2.08, 1.95, 0.36, 0.62], [1.2, 1.95, 0.4, 0.68]]);
        k.both((s) => k.bar([[4.15, 1.6, s * 0.1], [3.5, 1.68, s * 0.33], [2.5, 1.76, s * 0.37], [0.85, 2.0, s * 0.39]], 0.028, 5));
      });
    });
    cockpit(k, z10.eye, z10.scale, true);
    // The sight hangs before the nose in a ball.
    k.paint('base').ellipsoid(0.27, 0.3, 0.29, [5.2, 1.12, 0], 16);
    k.mid(() => {
      k.paint('glass').box(0.03, 0.2, 0.24, 0.02, [5.455, 1.14, 0]);
      k.paint('base').box(0.34, 0.16, 0.3, 0.05, [4.98, 1.42, 0]);
    });
    chinGun(k, z10.turret!, 1.9);
    k.paint('camo');
    fin(k, 0, [-6.0, -7.85, 2.1, 0.2], [-7.7, -8.45, 4.0, 0.1]);
    tailRotor(k, [-7.95, 3.65, 0.06], 1, 1.3, 0.22, quarters, 1.8);
    k.mid(() => {
      k.paint('base').bar([[-6.8, 1.8, 0], [-7.1, 1.0, 0]], 0.06, 6);
      k.paint('rubber').cyl(0.18, 0.14, 'z', 14, [-7.1, 0.96, 0]);
    });
    rotor(k, { hub: [0.1, 3.5, 0], blades: 5, radius: 6.6, chord: 0.36, speed: 1.2, phase: Math.PI / 2 });
    marks(k, [-4.2, 1.84, 0.29], [-7.55, 2.9, 0.085], [-2.6, 2.17, 0], [1.0, 0.82, 0]);
  },
};

// ---------------------------------------------------------------------------

/** One rack of light missiles: five tubes side by side in a frame. */
function martlets(k: Kit, x: number, y: number, z: number): void {
  k.paint('base').box(0.7, 0.24, 0.92, 0.03, [x, y, z]);
  k.mid(() => {
    for (let i = 0; i < 5; i++) {
      k.paint('airDark').cyl(0.082, 1.5, 'x', 12, [x + 0.1, y, z + (i - 2) * 0.178]);
      k.paint('dark').cyl(0.066, 0.01, 'x', 10, [x + 0.855, y, z + (i - 2) * 0.178]);
    }
  });
}

/** Wildcat: a short round cabin with doors on a long thin tail, a radar under the nose, missile racks on outriggers at its sides. */
export const wildcat: UnitModel = {
  ...COMMON,
  turret: null,
  trunnion: [1, 1.1, 0],
  muzzles: [[1.95, 1.18, 1.85], [1.95, 1.18, -1.85]],
  eye: [3.0, 2.42, 0.46],
  stance: [2.4, 1.3],
  radius: 7.9,
  build(k) {
    k.paint('camo');
    // Nose, cabin, and the step down to the boom.
    ribs(k, [
      [5.35, 1.12, 0.42, 0.2, 0.22, 4], [5.2, 1.14, 0.6, 0.32, 0.32, 4.4], [4.4, 1.22, 0.82, 0.48, 0.5, 4], [3.7, 1.4, 1.0, 0.72, 0.68, 4], [2.6, 1.6, 1.08, 1.12, 0.9, 4.2],
      [-0.2, 1.65, 1.08, 1.15, 0.92, 4.2], [-1.0, 1.9, 0.84, 0.9, 0.72, 3.6], [-2.1, 2.2, 0.44, 0.5, 0.4, 3], [-5.0, 2.35, 0.27, 0.32, 0.28], [-7.2, 2.48, 0.19, 0.24, 0.2], [-7.5, 2.5, 0.06, 0.1, 0.1],
    ]);
    // Engines and gears in one low hump on the roof.
    ribs(k, [[2.5, 2.78, 0.3, 0.1, 0.2], [1.9, 2.85, 0.62, 0.36, 0.3, 3], [0.0, 2.9, 0.7, 0.46, 0.4, 3], [-1.2, 2.8, 0.5, 0.36, 0.4, 3], [-1.9, 2.6, 0.24, 0.16, 0.3]], 16);
    k.paint('gun').cyl(0.14, 0.7, 'y', 14, [0.6, 3.5, 0]);
    k.both((s) => {
      k.mid(() => {
        k.paint('dark').box(0.05, 0.26, 0.36, 0.05, [1.93, 2.92, s * 0.32]);
        k.at([-0.9, 2.95, s * 0.62], () => {
          k.paint('rust').cyl(0.22, 0.6, 'x', 14, [-0.1, 0, 0], 0.25);
          k.paint('heat').cyl(0.18, 0.03, 'x', 14, [-0.41, 0, 0]);
        }, 0, s * 0.75, -0.2);
        // Sliding door with its window and rail, the crew's door before it.
        k.paint('base').box(2.6, 0.06, 0.05, 0.01, [0.6, 2.5, s * 1.06]);
        k.paint('dark').box(0.02, 1.5, 0.03, 0, [1.9, 1.65, s * 1.075]).box(0.02, 1.5, 0.03, 0, [0.1, 1.65, s * 1.075]);
        k.outside(() => k.paint('glass').box(0.75, 0.62, 0.05, 0.05, [1.0, 2.05, s * 1.07]).box(0.8, 0.72, 0.06, 0.05, [2.65, 2.05, s * 1.06]));
        k.paint('teamLight').ellipsoid(0.07, 0.05, 0.05, [0.9, 1.3, s * 2.36], 8);
      });
      // Outrigger with two racks, one above the other.
      k.paint('camo').box(0.8, 0.14, 1.3, 0.04, [0.9, 1.34, s * 1.62]);
      martlets(k, 1.0, 1.14, s * 1.85);
      martlets(k, 1.0, 0.86, s * 1.85);
      k.paint('base').box(0.5, 0.5, 0.1, 0.02, [0.9, 1.05, s * 1.36]);
      // Main wheels on stubs behind the cabin.
      gear(k, [-0.5, 1.1, s * 0.85], [-0.7, 0.32, s * 1.2], 0.32, 0.24);
      // Tailplane low on the fin, with plates at its ends.
      k.paint('camo');
      plane(k, s, [-6.6, -7.35, 2.5, 0.1, 0.1], [-6.75, -7.35, 2.5, 1.3, 0.06]);
      fin(k, s * 1.3, [-6.65, -7.45, 2.2, 0.05], [-6.85, -7.45, 2.95, 0.05]);
      gear(k, [3.5, 0.8, s * 0.1], [3.4, 0.25, s * 0.24], 0.25, 0.14);
    });
    // Radar drum under the chin, sight on the nose.
    k.paint('base').cyl(0.56, 0.42, 'y', 22, [4.45, 0.66, 0], 0.52);
    k.paint('base').cyl(0.25, 0.34, 'y', 16, [5.02, 1.56, 0]);
    k.mid(() => k.paint('glass').box(0.03, 0.16, 0.24, 0.02, [5.265, 1.6, 0]));
    // Windscreen: wide panes round two seats side by side.
    k.outside(() => {
      k.paint('glass').loft([section(4.35, 1.66, 0.66, 0.06, 0.1, 14, 4), section(3.75, 1.9, 0.9, 0.5, 0.3, 14, 4), section(3.2, 1.95, 1.02, 0.74, 0.3, 14, 4), section(2.7, 1.95, 1.04, 0.78, 0.3, 14, 4)]);
      k.mid(() => {
        hoops(k, [[3.2, 1.95, 1.02, 0.74]]);
        k.bar([[4.32, 1.74, 0], [3.75, 2.41, 0], [3.2, 2.7, 0]], 0.04, 5);
        k.both((s) => k.bar([[4.3, 1.7, s * 0.6], [3.75, 2.3, s * 0.76], [3.2, 2.62, s * 0.82]], 0.035, 5));
      });
    });
    cockpit(k, wildcat.eye, wildcat.scale, true);
    k.paint('camo');
    fin(k, 0, [-6.3, -7.6, 2.55, 0.2], [-7.65, -8.3, 4.15, 0.12]);
    tailRotor(k, [-7.9, 3.8, -0.06], -1, 1.15, 0.2, quarters, 1.9);
    rotor(k, { hub: [0.6, 3.82, 0], blades: 4, radius: 6.4, chord: 0.4, speed: 1.4 });
    // The paddle tips of its blades.
    k.on('rotorMain', [0.6, 3.82, 0], () => {
      for (let i = 0; i < 4; i++) k.at([0.6, 3.72, 0], () => k.paint('dark').box(0.75, 0.05, 0.66, 0.01, [5.85, 0, 0]), 0, (i * Math.PI) / 2, 0);
    }, 1.4);
    marks(k, [-3.6, 2.28, 0.355], [-7.55, 3.3, 0.085], [-2.3, 2.62, 0], [1.0, 0.74, 0]);
    aerial(k, [-4.4, 2.62, 0], 0.7);
  },
};

// ---------------------------------------------------------------------------

/** Ka-52: two rotors on one tall mast that turn against each other and need no tail rotor, a broad blunt nose, long wings hung with arms. */
export const ka52: UnitModel = {
  ...COMMON,
  turret: null,
  trunnion: [1, 1.1, 0],
  muzzles: [[1.35, 1.06, 2.5], [1.35, 1.06, -2.5]],
  eye: [3.55, 2.4, -0.42],
  boom: [2.15, 0.8],
  stance: [2.8, 1.5],
  radius: 8.0,
  build(k) {
    k.paint('camo');
    ribs(k, [
      [5.0, 1.32, 0.78, 0.42, 0.42, 2.8], [4.3, 1.4, 0.98, 0.6, 0.62, 3.2], [3.2, 1.5, 1.06, 0.9, 0.82, 3.6], [1.8, 1.55, 1.04, 1.1, 0.88, 3.8], [0.0, 1.6, 0.9, 1.15, 0.86, 3.6], [-1.8, 1.7, 0.7, 0.9, 0.7, 3.2],
      [-3.4, 1.85, 0.48, 0.6, 0.5, 2.8], [-5.4, 2.0, 0.32, 0.4, 0.34], [-7.2, 2.1, 0.2, 0.28, 0.24], [-7.5, 2.12, 0.06, 0.12, 0.1],
    ]);
    // Radar nose of another paint, the sight in a ball under it.
    k.paint('air');
    ribs(k, [[5.85, 1.3, 0.1, 0.08, 0.08], [5.75, 1.3, 0.4, 0.22, 0.24], [5.45, 1.31, 0.66, 0.35, 0.36], [4.98, 1.32, 0.79, 0.43, 0.43, 2.8]], 20);
    k.paint('air').cyl(0.3, 0.3, 'y', 16, [4.8, 0.86, 0]).ellipsoid(0.36, 0.36, 0.36, [4.8, 0.62, 0], 16);
    k.mid(() => k.paint('glass').box(0.03, 0.22, 0.3, 0.02, [5.15, 0.6, 0]));
    k.both((s) => {
      // Engines wide apart high on the hull, with domed filters before their mouths.
      engine(k, s, [[1.5, 2.38, 0.36, 0.38, 0.38], [1.25, 2.38, 0.46, 0.46, 0.46], [-0.9, 2.38, 0.46, 0.46, 0.46], [-2.0, 2.34, 0.34, 0.34, 0.34]], 1.12, [-1.9, 2.4, 1.24], 0.65, 0.1);
      k.paint('camo').box(2.0, 0.5, 0.5, 0.06, [-0.1, 2.26, s * 0.7]);
      k.mid(() => k.paint('base').ellipsoid(0.24, 0.27, 0.27, [1.55, 2.38, s * 1.12], 12));
      // Long wings: rocket pod, block of tubes, single missile, and a pod at the tip.
      k.paint('camo');
      plane(k, s, [1.0, -0.65, 1.62, 0.7, 0.2], [0.55, -0.45, 1.46, 3.5, 0.12]);
      k.paint('base').cyl(0.17, 1.5, 'x', 12, [0.1, 1.46, s * 3.55]);
      k.mid(() => {
        k.paint('base');
        for (const z of [1.65, 2.5, 3.15]) k.box(0.7, 0.3, 0.1, 0.02, [0.2, 1.36, s * z]);
        pod(k, [0.35, 1.02, s * 1.65], 1.7, 0.27);
        for (const dy of [-0.11, 0.11]) for (const dz of [-0.225, 0, 0.225]) {
          k.paint('airDark').cyl(0.115, 2.2, 'x', 12, [0.25, 1.06 + dy, s * 2.5 + dz]);
          k.paint('dark').cyl(0.095, 0.01, 'x', 10, [1.355, 1.06 + dy, s * 2.5 + dz]);
        }
        k.paint('gun').box(0.8, 0.1, 0.66, 0.02, [0.2, 1.24, s * 2.5]);
        missile(k, [0.3, 1.14, s * 3.15], 1.7, 0.08);
        k.paint('teamLight').ellipsoid(0.08, 0.06, 0.06, [0.86, 1.46, s * 3.55], 8);
      });
      // Main wheels under the wings, two small ones under the nose.
      gear(k, [0.1, 1.0, s * 0.75], [-0.3, 0.38, s * 1.3], 0.38, 0.26);
      gear(k, [3.7, 0.8, s * 0.08], [3.6, 0.25, s * 0.2], 0.25, 0.13);
      // Tailplane before the fin, with a plate at each end.
      k.paint('camo');
      plane(k, s, [-4.9, -6.0, 2.1, 0.2, 0.12], [-5.15, -5.95, 2.1, 1.85, 0.08]);
      fin(k, s * 1.85, [-4.95, -6.15, 1.6, 0.07], [-5.35, -6.25, 2.8, 0.07]);
    });
    // One big fin and no rotor on it.
    k.paint('camo');
    fin(k, 0, [-5.9, -7.6, 1.75, 0.22], [-7.2, -8.0, 4.1, 0.12]);
    // Gun on the right side of the hull.
    k.mid(() => {
      k.paint('base').box(1.2, 0.34, 0.34, 0.05, [1.9, 1.12, 1.14]);
      k.paint('gun').cyl(0.045, 2.2, 'x', 10, [3.3, 1.12, 1.18]).cyl(0.075, 0.24, 'x', 10, [4.3, 1.12, 1.18]);
    });
    k.outside(() => {
      k.paint('glass').loft([section(4.75, 1.72, 0.5, 0.06, 0.1, 14, 3), section(4.2, 1.85, 0.82, 0.42, 0.3, 14, 3.2), section(3.5, 1.95, 0.94, 0.74, 0.3, 14, 3.2), section(2.7, 1.95, 0.96, 0.8, 0.3, 14, 3.2), section(2.2, 1.95, 0.88, 0.7, 0.3, 14, 3.2)]);
      k.mid(() => {
        hoops(k, [[4.18, 1.85, 0.82, 0.42], [3.4, 1.95, 0.94, 0.75], [2.6, 1.95, 0.96, 0.8]]);
        k.bar([[4.7, 1.78, 0], [4.2, 2.28, 0], [3.4, 2.71, 0], [2.2, 2.68, 0]], 0.04, 5);
      });
    });
    cockpit(k, ka52.eye, ka52.scale, true);
    // Mast: a column through the lower hub up to the higher one.
    k.paint('camo');
    ribs(k, [[1.3, 2.6, 0.3, 0.14, 0.2], [0.6, 2.7, 0.5, 0.36, 0.3], [-0.6, 2.7, 0.5, 0.36, 0.3], [-2.0, 2.45, 0.2, 0.16, 0.2]], 14);
    k.paint('gun').cyl(0.17, 2.3, 'y', 14, [0.1, 3.95, 0], 0.13);
    k.mid(() => k.paint('steel').cyl(0.24, 0.5, 'y', 14, [0.1, 4.25, 0], 0.2));
    rotor(k, { hub: [0.1, 3.62, 0], blades: 3, radius: 7.2, chord: 0.5, speed: 0.9, phase: -Math.PI / 2 });
    rotor(k, { hub: [0.1, 4.95, 0], blades: 3, radius: 7.2, chord: 0.5, speed: -0.9, phase: Math.PI / 2 });
    marks(k, [-3.7, 1.92, 0.455], [-7.0, 2.9, 0.095], [-3.0, 2.48, 0], [1.6, 0.7, 0]);
  },
};

// ---------------------------------------------------------------------------

/** Toufan: the first of all gunships in outline, a blade of a hull on skids under one pair of very wide blades. */
export const toufan: UnitModel = {
  ...COMMON,
  turret: [3.75, 0.98, 0],
  trunnion: [3.75, 0.81, 0],
  muzzles: [[1.0, 1.24, 1.42], [1.0, 1.24, -1.42]],
  eye: [1.75, 2.42, 0],
  stance: [1.8, 1.05],
  build(k) {
    k.paint('camo');
    ribs(k, [
      [5.2, 1.42, 0.12, 0.1, 0.12], [4.8, 1.42, 0.28, 0.2, 0.24, 3], [3.8, 1.42, 0.38, 0.34, 0.4, 3.2], [2.2, 1.5, 0.44, 0.5, 0.58, 3.4], [0.6, 1.6, 0.47, 0.72, 0.68, 3.4], [-1.0, 1.66, 0.45, 0.66, 0.64, 3.2],
      [-2.4, 1.78, 0.32, 0.4, 0.42], [-4.6, 1.95, 0.22, 0.26, 0.28], [-7.0, 2.1, 0.15, 0.2, 0.2], [-7.3, 2.12, 0.05, 0.1, 0.1],
    ]);
    // Rounded mast fairing, and behind it both engines in one short fat pair of barrels.
    k.paint('camo').side([[1.05, 2.1], [0.95, 2.6], [0.55, 2.95], [-0.25, 2.95], [-1.3, 2.4], [-1.3, 2.1]], 0.3, 0.07);
    k.paint('gun').cyl(0.1, 0.95, 'y', 14, [0.15, 3.35, 0]);
    k.both((s) => {
      engine(k, s, [[0.5, 2.36, 0.26, 0.38, 0.38, 3], [0.3, 2.36, 0.33, 0.44, 0.44, 3], [-1.3, 2.36, 0.34, 0.42, 0.42], [-2.3, 2.34, 0.26, 0.28, 0.28]], 0.52, [-2.25, 2.36, 0.52], 0.1, 0.12);
      // Short wings: missiles outboard, rockets inboard.
      k.paint('camo');
      plane(k, s, [0.75, -0.25, 1.68, 0.4, 0.16], [0.6, -0.15, 1.6, 1.62, 0.1]);
      k.mid(() => {
        k.paint('base').box(0.5, 0.2, 0.08, 0.02, [0.2, 1.52, s * 0.92]).box(0.5, 0.2, 0.08, 0.02, [0.2, 1.48, s * 1.42]);
        pod(k, [0.3, 1.25, s * 0.92], 1.4, 0.2);
        for (const dy of [-0.12, 0.12]) for (const dz of [-0.12, 0.12]) k.paint('canvas').cyl(0.1, 1.5, 'x', 12, [0.25, 1.26 + dy, s * 1.42 + dz]);
        k.paint('gun').box(0.5, 0.05, 0.48, 0.01, [0.2, 1.42, s * 1.42]).box(0.3, 0.48, 0.05, 0.01, [0.2, 1.26, s * 1.42]);
        k.paint('teamLight').ellipsoid(0.07, 0.05, 0.05, [0.2, 1.6, s * 1.66], 8);
      });
      // Skids on two bows.
      k.paint('base').bar([[2.75, 0.34, s * 1.08], [2.45, 0.1, s * 1.08], [2.1, 0.06, s * 1.08], [-1.2, 0.06, s * 1.08], [-1.4, 0.1, s * 1.08]], 0.06, 8);
      for (const x of [1.4, -0.6]) k.bar([[x, 1.02, s * 0.2], [x, 0.8, s * 0.72], [x, 0.4, s * 1.0], [x, 0.07, s * 1.08]], 0.055, 8);
      // Small planes half way down the boom.
      k.paint('camo');
      plane(k, s, [-4.3, -5.05, 2.0, 0.15, 0.09], [-4.5, -5.1, 2.0, 1.05, 0.05]);
    });
    k.outside(() => {
      // One long bubble over both seats.
      k.paint('glass').loft([section(4.15, 1.66, 0.12, 0.04, 0.1, 14), section(3.5, 1.7, 0.3, 0.38, 0.2, 14, 3), section(2.6, 1.78, 0.38, 0.6, 0.2, 14, 3), section(1.7, 1.84, 0.41, 0.78, 0.2, 14, 3), section(0.95, 1.9, 0.36, 0.7, 0.2, 14, 3)], { smooth: true });
      k.mid(() => {
        hoops(k, [[2.62, 1.78, 0.38, 0.6], [1.68, 1.84, 0.41, 0.78]]);
        k.both((s) => k.bar([[4.1, 1.7, s * 0.1], [3.5, 1.78, s * 0.31], [2.6, 1.88, s * 0.39], [1.0, 2.05, s * 0.37]], 0.028, 5));
      });
    });
    cockpit(k, toufan.eye, toufan.scale, true);
    k.paint('base').ellipsoid(0.2, 0.2, 0.2, [5.3, 1.36, 0], 14);
    k.mid(() => k.paint('glass').box(0.03, 0.14, 0.16, 0.02, [5.485, 1.38, 0]));
    chinGun(k, toufan.turret!, 1.5, 3);
    k.paint('camo');
    fin(k, 0, [-5.9, -7.35, 2.1, 0.18], [-7.55, -8.2, 4.0, 0.1]);
    k.mid(() => {
      fin(k, 0, [-6.5, -7.3, 2.0, 0.1], [-6.8, -7.2, 1.55, 0.06]);
      k.paint('steel').bar([[-6.95, 1.6, 0], [-7.5, 1.35, 0]], 0.025, 5);
    });
    tailRotor(k, [-7.8, 3.75, 0.06], 1, 1.3, 0.3, [0.7, 0.7 + Math.PI], 1.5);
    rotor(k, { hub: [0.15, 3.82, 0], blades: 2, radius: 7.2, chord: 0.84, speed: 0.7 });
    marks(k, [-3.5, 1.86, 0.275], [-7.35, 2.95, 0.075], [-2.7, 2.14, 0], [0.6, 0.92, 0]);
  },
};
