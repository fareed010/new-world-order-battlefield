/** Models of what stands in the silos of the superweapon sites, and of their doors. Built lowered; the shader lifts them. */

import type { Kit, P3 } from './kit';
import { PAD, PAINT as P } from './props';
import { BARREL_UP, DRONES_UP, RACK_UP, RISE, SEAT, type Drill, type Mechanism } from './silo';

const Y = PAD;
/** The floor of the works while they are down. */
const L = Y - 1.15;
/** Share of the opening after which the works come up. */
const START = 0.42;
export const LIFT = [0, RISE, 0, START] as const;
/** Radius of the shaft, and how deep it is. */
export const SHAFT = { r: 0.49, top: Y + 0.24, bottom: Y - 2 } as const;
const TAU = Math.PI * 2;

function doors(k: Kit, m: Mechanism): void {
  const half = Math.PI / m.leaves;
  const paint = P[m.paint];
  for (let i = 0; i < m.leaves; i++) {
    const a = m.turn + i * half * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const slide = m.leaves === 2 ? 0.46 : 0.5;
    k.moving('slide', [0, 0, 0], [c * slide, 0, s * slide, -0.55], () => {
      const n = Math.round(24 / m.leaves);
      const rim = Array.from({ length: n + 1 }, (_, j): P3 => {
        const t = a + half - (j / n) * half * 2;
        return [Math.cos(t) * SHAFT.r, Y + 0.29, Math.sin(t) * SHAFT.r];
      });
      const pts: P3[] = m.leaves === 2 ? rim : [[0, Y + 0.29, 0], ...rim];
      k.poly(pts, paint);
      k.poly([...pts].reverse().map((p): P3 => [p[0], p[1] - 0.05, p[2]]), P.dark);
      k.at(0, 0, 0, a, () => {
        if (m.leaves === 2) {
          k.box(0.012, Y + 0.24, 0, 0.024, 0.062, 0.97, P.yellow, { bottom: true });
          for (const z of [-0.24, 0, 0.24]) k.box(0.22, Y + 0.29, z, 0.36, 0.022, 0.035, P.dark);
        } else {
          k.box(0.27, Y + 0.29, 0, 0.36, 0.022, 0.04, P.dark);
          for (const side of [-1, 1]) k.at(0, 0, 0, side * half, () => k.box(0.25, Y + 0.245, -side * 0.012, 0.46, 0.056, 0.022, P.yellow, { bottom: true }));
        }
      });
    });
  }
}

/** The platform everything stands on. */
function platform(k: Kit, y = L): void {
  k.cylinder(0, y - 0.05, 0, 0.44, 0.05, P.dark, 20);
  k.lathe(0, 0, [[0.445, y - 0.05], [0.445, y + 0.015], [0.41, y + 0.015]], P.yellow, 20);
}
const lifted = (k: Kit, build: () => void) => k.moving('slide', [0, 0, 0], LIFT, build);

type Build = (k: Kit, m: Mechanism) => void;

const rocket: Build = (k) => {
  k.moving('leave', [0, 0, 0], [0, RISE, Math.PI / 2, START], () => {
    k.lathe(0, 0, [[0.22, L], [0.22, L + 0.85], [0.23, L + 0.85], [0.23, L + 0.9], [0.24, L + 0.95], [0.24, L + 1.08], [0.17, L + 1.27], [0.07, L + 1.36], [0, L + 1.38]], P.white, 22);
    k.lathe(0, 0, [[0.224, L + 0.62], [0.224, L + 0.76]], P.team, 22);
    k.lathe(0, 0, [[0.224, L + 0.34], [0.224, L + 0.39]], P.black, 22);
    k.lathe(0, 0, [[0.15, L - 0.04], [0.09, L + 0.02]], P.black, 16);
    for (let i = 0; i < 4; i++) k.at(0, L, 0, (i * Math.PI) / 2 + 0.78, () => k.extrudeAt(0.22, 0, 0, [[-0.02, 0], [0.12, 0], [0.12, 0.08], [-0.02, 0.3]], 0.016, P.dark));
  });
  lifted(k, () => {
    platform(k);
    for (let i = 0; i < 4; i++) k.at(0, L, 0, (i * Math.PI) / 2, () => {
      k.bar([0.36, 0, 0], [0.4, 0.92, 0], 0.02, P.yellow);
      k.bar([0.4, 0.88, 0], [0.24, 0.88, 0], 0.018, P.dark);
    });
  });
};

/** A tube lying along the elevation `up`, from `from` to `to` tiles along it. */
function tube(k: Kit, x: number, y: number, z: number, up: number, from: number, to: number, r: number, m: (typeof P)[keyof typeof P], end = r, sides = 12): void {
  const at = (d: number): P3 => [x + Math.cos(up) * d, y + Math.sin(up) * d, z];
  k.bar(at(from), at(to), r, m, sides, end);
}

const battery: Build = (k, m) => {
  for (const s of m.shots) {
    k.moving('kick', [0, 0, 0], [s.at, RISE, SEAT.battery.every, START], () => {
      const [x, y] = [SEAT.battery.x, L + SEAT.battery.y];
      tube(k, x, y, s.z, BARREL_UP, -0.12, 0.3, 0.068, P.grey);
      tube(k, x, y, s.z, BARREL_UP, 0.3, 1.05, 0.05, P.dark);
      tube(k, x, y, s.z, BARREL_UP, 0.94, SEAT.battery.length, 0.07, P.black);
      tube(k, x, y, s.z, BARREL_UP, 0.2, 0.26, 0.073, P.team);
      // The bore.
      tube(k, x, y, s.z, BARREL_UP, 1.081, 1.083, 0.045, P.black, 0.001);
    });
  }
  k.moving('kick', [0, 0, 0], [0, RISE, 0, START], () => {
    platform(k);
    k.box(-0.1, L, 0, 0.4, 0.12, 0.62, P.grey, { bevel: 0.02 });
    for (const z of [-0.18, 0, 0.18]) k.extrudeAt(-0.06, L + 0.1, z, [[-0.14, 0], [0.16, 0], [0.1, 0.34], [0.0, 0.34]], 0.035, P.olive);
    k.bar([-0.1, L + 0.24, -0.3], [-0.1, L + 0.24, 0.3], 0.04, P.bare, 10);
  });
};

const rack: Build = (k, m) => {
  for (const s of m.shots) {
    k.moving('leave', [0, 0, 0], [s.at, RISE, RACK_UP, START], () => {
      const [x, y] = [s.x + SEAT.rack.x, s.y + L + SEAT.rack.y];
      tube(k, x, y, s.z, RACK_UP, 0, 0.68, 0.056, P.white);
      tube(k, x, y, s.z, RACK_UP, 0.68, 0.83, 0.056, P.orange, 0.012);
      tube(k, x, y, s.z, RACK_UP, 0.5, 0.56, 0.062, P.black);
      tube(k, x, y, s.z, RACK_UP, -0.04, 0.12, 0.066, P.dark);
    });
  }
  k.moving('kick', [0, 0, 0], [0, RISE, 0, START], () => {
    platform(k);
    k.bar([-0.12, L, 0], [-0.12, L + 0.34, 0], 0.09, P.dark, 12);
    k.at(SEAT.rack.x, L + SEAT.rack.y, 0, 0, () => {
      const at = (d: number, off: number, z: number): P3 => [Math.cos(RACK_UP) * d - Math.sin(RACK_UP) * off, Math.sin(RACK_UP) * d + Math.cos(RACK_UP) * off, z];
      for (const z of [-0.3, -0.15, 0, 0.15, 0.3]) for (const off of [-0.185, 0, 0.185]) k.bar(at(0.02, off, z), at(0.62, off, z), 0.013, P.team);
      for (const d of [0.05, 0.33, 0.6]) for (const off of [-0.185, 0.185]) k.bar(at(d, off, -0.31), at(d, off, 0.31), 0.017, P.dark);
      for (const d of [0.05, 0.6]) for (const z of [-0.3, 0.3]) k.bar(at(d, -0.185, z), at(d, 0.185, z), 0.017, P.dark);
    });
    k.bar([-0.3, L, 0.12], [0.06, L + 0.52, 0.12], 0.022, P.galvanised, 6);
    k.bar([-0.3, L, -0.12], [0.06, L + 0.52, -0.12], 0.022, P.galvanised, 6);
  });
};

const cells: Build = (k, m) => {
  const top = L + 1.12;
  for (const s of m.shots) {
    k.moving('hop', [s.x, L + SEAT.cells.y + SEAT.cells.half, s.z], [s.at, RISE, 0, START], () => {
      k.lathe(s.x, s.z, [[0.03, L + 0.24], [0.062, L + 0.3], [0.062, L + 0.98], [0.05, L + 1.05], [0.02, L + 1.1], [0, L + 1.11]], P.white, 12);
      k.lathe(s.x, s.z, [[0.065, L + 0.84], [0.065, L + 0.9]], P.team, 12);
      k.box(s.x, L + 0.62, s.z, 0.02, 0.02, 0.3, P.dark, { bottom: true });
    });
  }
  lifted(k, () => {
    platform(k);
    // An egg box of armoured cells.
    for (const x of [-0.22, 0, 0.22]) k.box(x, L, 0, 0.03, 1.12, 0.82, P.grey, { bevel: 0.006 });
    for (const z of [-0.4, -0.2, 0, 0.2, 0.4]) k.box(0, L, z, 0.44, 1.12, 0.028, P.grey);
    k.box(0, L + 0.1, 0, 0.42, 0.04, 0.78, P.black);
    for (const x of [-1, 1]) {
      k.box(x * 0.243, L + 0.9, 0, 0.014, 0.07, 0.8, P.team);
      for (const z of [-0.3, -0.1, 0.1, 0.3]) {
        // Hatches, folded back.
        k.at(x * 0.24, top, z, 0, () => k.extrudeAt(0, 0, 0, x > 0 ? [[0, 0], [0.012, -0.004], [0.075, 0.17], [0.06, 0.18]] : [[0, 0], [-0.06, 0.18], [-0.075, 0.17], [-0.012, -0.004]], 0.15, P.navy));
      }
    }
  });
};

const uplink: Build = (k) => {
  lifted(k, () => {
    platform(k);
    k.lathe(0, 0, [[0.2, L], [0.16, L + 0.1], [0.12, L + 0.42]], P.panel, 16);
    for (let i = 0; i < 4; i++) k.at(0, 0, 0, (i * Math.PI) / 2, () => k.bar([0.34, L, 0], [0.1, L + 0.5, 0], 0.022, P.dark));
    const bowl = [[0.08, L + 0.46], [0.24, L + 0.52], [0.36, L + 0.64], [0.45, L + 0.82]] as const;
    k.lathe(0, 0, bowl, P.pale, 32);
    k.lathe(0, 0, bowl.map(([r, y]) => [r - 0.004, y + 0.012] as const).reverse(), P.white, 32);
    k.lathe(0, 0, [[0.45, L + 0.8], [0.462, L + 0.8], [0.462, L + 0.835], [0.445, L + 0.835]], P.team, 32);
    k.lathe(0, 0, [[0.07, L + 0.5], [0.045, L + 0.8], [0.06, L + 0.84], [0.06, L + 0.96], [0.02, L + 1.2], [0, L + 1.2]], P.bare, 14);
    for (let i = 0; i < 3; i++) k.at(0, 0, 0, (i * TAU) / 3, () => k.bar([0.42, L + 0.8, 0], [0.04, L + 1.05, 0], 0.012, P.dark));
  });
  // The ring that narrows the beam.
  k.moving('rotor', [0, 0, 0], [1, RISE, 0, START], () => {
    k.lathe(0, 0, [[0.2, L + 1.12], [0.225, L + 1.12], [0.225, L + 1.17], [0.2, L + 1.17], [0.2, L + 1.12]], P.dark, 24);
    for (let i = 0; i < 6; i++) k.at(0, 0, 0, (i * TAU) / 6, () => k.box(0.24, L + 1.09, 0, 0.05, 0.12, 0.06, i % 2 ? P.pale : P.team));
  });
};

const coil: Build = (k) => {
  lifted(k, () => {
    platform(k);
    k.cylinder(0, L, 0, 0.3, 0.14, P.dark, 20);
    // A stack of insulators.
    for (let i = 0; i < 7; i++) {
      const [y, r] = [L + 0.14 + i * 0.105, 0.25 - i * 0.016];
      k.lathe(0, 0, [[r * 0.6, y], [r, y + 0.03], [r, y + 0.045], [r * 0.6, y + 0.105]], i % 2 ? P.white : P.copper, 18);
    }
    k.cylinder(0, L + 0.86, 0, 0.06, 0.24, P.bare, 12);
    const torus = Array.from({ length: 11 }, (_, i) => [0.24 + Math.cos(Math.PI + 0.001 - (i / 10) * TAU) * -0.075, L + 1.12 + Math.sin(-Math.PI / 2 + (i / 10) * TAU) * 0.075] as const);
    k.lathe(0, 0, torus, P.galvanised, 28);
    k.cylinder(0, L + 1.09, 0, 0.2, 0.05, P.bare, 20);
    k.lathe(0, 0, [[0.05, L + 1.14], [0.012, L + 1.36], [0, L + 1.36]], P.team, 10);
  });
  k.moving('rotor', [0, 0, 0], [1, RISE, 0, START], () => {
    for (let i = 0; i < 3; i++) k.at(0, 0, 0, (i * TAU) / 3, () => {
      k.bar([0.36, L + 0.08, 0], [0.36, L + 0.78, 0], 0.024, P.copper, 8);
      k.lathe(0.36, 0, [[0, L + 0.76], [0.05, L + 0.79], [0.05, L + 0.83], [0, L + 0.86]], P.galvanised, 12);
    });
    k.lathe(0, 0, [[0.34, L + 0.42], [0.38, L + 0.42], [0.38, L + 0.47], [0.34, L + 0.47], [0.34, L + 0.42]], P.team, 28);
  });
};

const fan: Build = (k) => {
  const top = L + 1.2;
  lifted(k, () => {
    platform(k);
    // A flared duct, open at the top.
    k.lathe(0, 0, [[0.4, L], [0.4, L + 0.82], [0.41, L + 0.82], [0.47, top], [0.47, top], [0.455, top], [0.455, top], [0.385, L + 0.8], [0.385, L + 0.1]], P.galvanised, 32);
    for (const y of [L + 0.32, L + 0.62]) k.lathe(0, 0, [[0.405, y], [0.42, y + 0.01], [0.42, y + 0.05], [0.405, y + 0.06]], P.dark, 28);
    k.lathe(0, 0, [[0.436, L + 0.96], [0.456, L + 1.08]], P.team, 32);
    for (let i = 0; i < 4; i++) k.at(0, 0, 0, (i * Math.PI) / 2 + 0.4, () => k.box(0.22, L + 0.8, 0, 0.36, 0.05, 0.02, P.dark, { bottom: true }));
  });
  k.moving('rotor', [0, 0, 0], [1, RISE, 0, START], () => {
    k.lathe(0, 0, [[0.1, L + 0.86], [0.1, L + 0.98], [0.06, L + 1.08], [0, L + 1.1]], P.yellow, 16);
    for (let i = 0; i < 7; i++) k.at(0, L + 0.94, 0, (i * TAU) / 7, () => {
      const [a, b, c, d]: P3[] = [[0.08, 0.05, -0.05], [0.08, -0.03, 0.06], [0.39, -0.01, 0.12], [0.39, 0.035, -0.06]];
      k.poly([a, b, c, d], P.pale);
      k.poly([d, c, b, a], P.grey);
    });
  });
};

const flares: Build = (k, m) => {
  lifted(k, () => {
    platform(k);
    // A signal mast with horns, among the flare mortars.
    k.bar([0, L, 0], [0, L + 1.3, 0], 0.045, P.galvanised, 10, 0.022);
    for (let i = 0; i < 4; i++) k.at(0, L + 1.0, 0, (i * Math.PI) / 2 + 0.3, () => {
      k.bar([0.02, 0, 0], [0.08, 0, 0], 0.02, P.dark, 8);
      k.bar([0.07, 0, 0], [0.2, 0, 0], 0.02, P.red, 14, 0.09);
      k.bar([0.198, 0, 0], [0.2, 0, 0], 0.085, P.black, 14, 0.001);
    });
    k.cylinder(0, L + 1.26, 0, 0.055, 0.09, P.beacon, 12);
    k.cylinder(0, L + 1.35, 0, 0.07, 0.02, P.dark, 12);
    for (const s of m.shots) {
      k.cylinder(s.x, L, s.z, 0.13, 0.05, P.grey, 16);
      k.lathe(s.x, s.z, [[0.085, L + 0.05], [0.085, L + 0.62], [0.1, L + 0.62], [0.1, L + 0.68], [0.07, L + 0.68], [0.07, L + 0.3]], P.olive, 16);
      k.lathe(s.x, s.z, [[0.089, L + 0.42], [0.089, L + 0.5]], P.yellow, 16);
    }
    k.box(0.02, L, -0.02, 0.24, 0.26, 0.2, P.team, { bevel: 0.015 });
  });
};

const canisters: Build = (k, m) => {
  lifted(k, () => {
    platform(k);
    k.lathe(0, 0, [[0.2, L], [0.2, L + 0.3], [0.1, L + 0.42], [0, L + 0.42]], P.olive, 12);
    // Short fat mortars leaning outwards.
    for (const s of m.shots) {
      const [ux, uz] = [s.x / SEAT.canisters.r, s.z / SEAT.canisters.r];
      const at = (d: number): P3 => [s.x * 0.7 + ux * d * 0.32, L + 0.22 + d * 0.95, s.z * 0.7 + uz * d * 0.32];
      k.bar(at(0), at(0.5), 0.075, P.olive, 12, 0.08);
      k.bar(at(0.42), at(0.5), 0.092, P.green, 12);
      k.bar(at(0.501), at(0.503), 0.07, P.black, 12, 0.001);
      k.bar(at(0.1), at(0.16), 0.085, P.dark, 12);
    }
    // Netting on poles over them, with leaves in it.
    k.bar([0, L + 0.4, 0], [0, L + 1.22, 0], 0.02, P.wood, 6);
    for (let i = 0; i < 6; i++) {
      const [a, b] = [(i / 6) * TAU + 0.5, ((i + 1) / 6) * TAU + 0.5];
      const edge = (t: number, r: number, y: number): P3 => [Math.cos(t) * r, L + y, Math.sin(t) * r];
      const [p, q, r]: P3[] = [[0, L + 1.24, 0], edge(a, 0.3, 1.1 + (i % 2) * 0.05), edge(b, 0.3, 1.1 + ((i + 1) % 2) * 0.05)];
      k.poly([p, r, q], i % 2 ? P.canvas : P.green);
      k.poly([p, q, r], P.olive);
      k.bar(edge(a, 0.1, 0.9), q, 0.01, P.wood);
      k.box(Math.cos(a) * 0.2, L + 1.14, Math.sin(a) * 0.2, 0.14, 0.03, 0.09, P.green, { bottom: true });
    }
    k.box(0, L + 0.42, 0, 0.13, 0.05, 0.13, P.team);
  });
};

const pairs: Build = (k, m) => {
  for (const s of m.shots) {
    k.moving('leave', [0, 0, 0], [s.at, RISE, Math.PI / 2, START], () => {
      const y = L + s.y;
      k.lathe(s.x, s.z, [[0.05, y - 0.03], [0.068, y + 0.02], [0.068, y + 0.76], [0.052, y + 0.98], [0.022, y + 1.16], [0, y + 1.19]], P.olive, 14);
      k.lathe(s.x, s.z, [[0.071, y + 0.68], [0.071, y + 0.74]], P.team, 14);
      k.lathe(s.x, s.z, [[0.07, y + 0.4], [0.07, y + 0.42]], P.black, 14);
      for (let i = 0; i < 4; i++) k.at(s.x, y, s.z, (i * Math.PI) / 2 + 0.78, () => k.extrudeAt(0.066, 0, 0, [[-0.01, 0.02], [0.05, 0.02], [0.05, 0.07], [-0.01, 0.16]], 0.01, P.dark));
    });
  }
  lifted(k, () => {
    platform(k);
    // A stand between every two, and the arm that holds them.
    k.cylinder(0, L, 0, 0.1, 0.12, P.dark, 12);
    k.bar([0, L, 0], [0, L + 1.0, 0], 0.045, P.bare, 10);
    for (let i = 0; i < 6; i++) k.at(0, 0, 0, (i * TAU) / 6, () => {
      k.cylinder(SEAT.pairs.r, L, 0, 0.085, 0.045, P.grey, 12);
      for (const y of [0.34, 0.8]) k.bar([0.03, L + y, 0], [SEAT.pairs.r - 0.07, L + y, 0], 0.014, P.yellow);
    });
  });
};

const drones: Build = (k, m) => {
  const [c, s] = [Math.cos(DRONES_UP), Math.sin(DRONES_UP)];
  for (const shot of m.shots) {
    k.moving('leave', [0, 0, 0], [shot.at, RISE, DRONES_UP, START], () => {
      const [x, y] = [SEAT.drones.x, L + SEAT.drones.y + shot.y];
      const at = (d: number, off: number, z: number): P3 => [x + c * d - s * off, y + s * d + c * off, z];
      // A flat triangle with a round body along it, and a fin at each tip.
      const [nose, left, right] = [[0.42, 0], [0.04, -0.25], [0.04, 0.25]] as const;
      const face = (off: number) => [nose, left, right].map(([d, z]) => at(d, off, z));
      k.poly(face(0.009).reverse(), P.sand);
      k.poly(face(-0.009), P.sand);
      for (const [[d0, z0], [d1, z1]] of [[nose, right], [right, left], [left, nose]] as const) k.poly([at(d0, -0.009, z0), at(d1, -0.009, z1), at(d1, 0.009, z1), at(d0, 0.009, z0)].reverse(), P.sand);
      k.bar(at(0, 0, 0), at(0.42, 0, 0), 0.032, P.sand, 8);
      k.bar(at(0.42, 0, 0), at(0.5, 0, 0), 0.032, P.pale, 8, 0.006);
      k.bar(at(-0.03, 0, 0), at(0, 0, 0), 0.02, P.black, 6, 0.032);
      for (const z of [-0.245, 0.245]) k.bar(at(0.04, -0.03, z), at(0.1, 0.04, z), 0.012, P.team);
    });
  }
  // The rack turns with them.
  k.moving('kick', [0, 0, 0], [0, RISE, 0, START], () => {
    platform(k);
    for (const z of [-0.29, 0.29]) {
      k.bar([-0.2, L, z], [-0.2, L + 1.06, z], 0.016, P.dark);
      k.bar([0.16, L, z], [0.16, L + 1.24, z], 0.016, P.dark);
      for (const shot of m.shots) k.bar([-0.22, L + SEAT.drones.y + shot.y - 0.025, z], [0.18, L + SEAT.drones.y + shot.y + 0.4 * Math.tan(DRONES_UP) - 0.025, z], 0.009, P.team);
    }
    for (const [x, y] of [[-0.2, 1.06], [0.16, 1.24]] as const) k.bar([x, L + y, -0.29], [x, L + y, 0.29], 0.016, P.dark);
  });
};

export const BUILDS: Readonly<Record<Drill, Build>> = { rocket, battery, cells, rack, uplink, coil, fan, flares, canisters, signal: uplink, pairs, drones };

export function siloWorks(k: Kit, m: Mechanism): void {
  BUILDS[m.drill](k, m);
  doors(k, m);
}
