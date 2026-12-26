/** Models of World Crisis on land: headquarters, bases, radar, oil and air defence. Fronts face +Z. */

import type { Kit, P3, Surface } from './kit';
import { shed } from './modelsBase';
import { flagSmall, radome } from './modelsField';
import {
  PAD,
  PAINT as P,
  antennas,
  barrier,
  block,
  container,
  crates,
  dish,
  door,
  drums,
  fence,
  flagPole,
  floodlight,
  hazardGround,
  hvac,
  lattice,
  line,
  pad,
  rail,
  railRing,
  rollDoor,
  roofUnit,
  sandbags,
  sides,
  stair,
  stencil,
  tank,
  wallLamp,
  windows,
} from './props';

const Y = PAD;

/** Earth-filled wire baskets along a path: the wall round everything put up in a week. */
function baskets(k: Kit, path: readonly (readonly [number, number])[], h = 0.16, y = Y): void {
  for (let i = 0; i + 1 < path.length; i++) {
    const [[ax, az], [bx, bz]] = [path[i], path[i + 1]];
    const run = Math.hypot(bx - ax, bz - az);
    const n = k.level > 1 ? 1 : Math.max(1, Math.round(run / 0.17));
    k.at((ax + bx) / 2, y, (az + bz) / 2, Math.atan2(bz - az, bx - ax), () => {
      for (let j = 0; j < n; j++) k.box(((j + 0.5) / n - 0.5) * run, 0, 0, run / n - (n > 1 ? 0.008 : 0), h * (j % 3 ? 1 : 0.96), 0.11, j % 2 ? P.bag : P.bagDark, { bevel: 0.012 });
    });
  }
}

/** A strike jet on its wheels, nose along +X, 0.62 long. */
function jet(k: Kit, x: number, z: number, yaw: number, m: Surface = P.grey, y = Y): void {
  k.at(x, y, z, yaw, () => {
    k.bar([-0.24, 0.075, 0], [0.12, 0.075, 0], 0.036, m, k.level ? 6 : 10, 0.032);
    k.bar([0.12, 0.075, 0], [0.33, 0.07, 0], 0.032, m, k.level ? 6 : 10, 0.004);
    k.bar([0.02, 0.1, 0], [0.16, 0.092, 0], 0.02, P.glass, 6, 0.008);
    const flat = (pts: readonly (readonly [number, number])[], h: number) => {
      k.poly(pts.map(([px, pz]): P3 => [px, h, pz]), m);
      k.poly([...pts].reverse().map(([px, pz]): P3 => [px, h - 0.007, pz]), m);
    };
    flat([[-0.2, 0.03], [-0.14, 0.22], [-0.09, 0.22], [0.09, 0.03]], 0.08);
    flat([[0.09, -0.03], [-0.09, -0.22], [-0.14, -0.22], [-0.2, -0.03]], 0.08);
    if (k.level < 2) {
      flat([[-0.3, 0.03], [-0.31, 0.12], [-0.27, 0.12], [-0.19, 0.03]], 0.078);
      flat([[-0.19, -0.03], [-0.27, -0.12], [-0.31, -0.12], [-0.3, -0.03]], 0.078);
      for (const s of [-1, 1]) k.extrudeAt(-0.24, 0.09, s * 0.04, [[-0.05, 0], [0.06, 0], [-0.02, 0.1], [-0.06, 0.1]], 0.008, m);
    }
    k.detail(() => {
      for (const [wx, wz] of [[0.17, 0], [-0.08, 0.05], [-0.08, -0.05]]) {
        k.bar([wx, 0.012, wz], [wx, 0.075, wz], 0.006, P.pale);
        k.bar([wx, 0.014, wz - 0.008], [wx, 0.014, wz + 0.008], 0.014, P.black, 8);
      }
      k.bar([-0.24, 0.075, 0], [-0.262, 0.075, 0], 0.03, P.black, 10, 0.026);
      for (const s of [-1, 1]) k.bar([-0.12, 0.064, s * 0.13], [0.03, 0.064, s * 0.13], 0.009, P.white, 6, 0.004);
    });
  });
}

/** Hardened shelter: an arch of thick concrete under earth, open to +Z with its doors slid back. */
function shelter(k: Kit, x: number, z: number, r: number, depth: number, content: () => void): void {
  const n = k.level > 1 ? 6 : 10;
  const [z0, z1] = [z - depth / 2, z + depth / 2];
  const arc = (rr: number, i: number): readonly [number, number] => [x + Math.cos(Math.PI * (1 - i / n)) * rr, Y + Math.sin(Math.PI * (1 - i / n)) * rr * 0.86];
  for (let i = 0; i < n; i++) {
    const [ax, ay] = arc(r, i);
    const [bx, by] = arc(r, i + 1);
    const [cx, cy] = arc(r - 0.05, i);
    const [dx, dy] = arc(r - 0.05, i + 1);
    k.poly([[ax, ay, z1], [bx, by, z1], [bx, by, z0], [ax, ay, z0]], P.concrete);
    k.poly([[cx, cy, z1], [dx, dy, z1], [bx, by, z1], [ax, ay, z1]], P.team);
    k.poly([[dx, dy, z1], [cx, cy, z1], [cx, cy, z0 + 0.02], [dx, dy, z0 + 0.02]], P.dark);
    k.poly([[x, Y, z0], [ax, ay, z0], [bx, by, z0]], P.concreteDark);
    k.poly([[x, Y, z0 + 0.02], [dx, dy, z0 + 0.02], [cx, cy, z0 + 0.02]], P.black);
  }
  for (const s of [-1, 1]) k.box(x + s * (r + 0.08), Y, z1 - 0.03, 0.2, r * 0.62, 0.05, P.grey);
  k.at(x, 0, z, 0, content);
}

/** Pitched tent along X. */
function tent(k: Kit, x: number, z: number, w: number, d: number, h: number, m: Surface = P.canvas): void {
  const [a, b] = [w / 2, d / 2];
  k.at(x, Y, z, 0, () => {
    for (const s of [1, -1]) {
      k.poly([[-s * a, 0, s * b], [s * a, 0, s * b], [s * a, h * 0.5, s * b * 0.94], [-s * a, h * 0.5, s * b * 0.94]], m);
      k.poly([[-s * a, h * 0.5, s * b * 0.94], [s * a, h * 0.5, s * b * 0.94], [s * a, h, 0], [-s * a, h, 0]], m);
      const end: P3[] = [[s * a, 0, b], [s * a, 0, -b], [s * a, h * 0.5, -b * 0.94], [s * a, h, 0], [s * a, h * 0.5, b * 0.94]];
      k.poly(s > 0 ? end : end.reverse(), m);
    }
    k.box(a + 0.002, 0, 0, 0.006, h * 0.6, d * 0.26, P.black);
    k.detail(() => {
      for (const s of [-1, 1]) for (const t of [-0.8, 0, 0.8]) k.bar([t * a, h * 0.5, s * b * 0.93], [t * a, 0, s * (b + 0.06)], 0.003, P.pale, 3);
    });
  });
}

/** An eight-wheeled truck, nose along +X, 0.6 long; `load` builds on its bed at the given height. */
function truck(k: Kit, x: number, z: number, yaw: number, load: (bed: number) => void, m: Surface = P.olive): void {
  k.at(x, Y, z, yaw, () => {
    k.box(0, 0.045, 0, 0.58, 0.035, 0.15, P.dark);
    k.box(0.23, 0.06, 0, 0.14, 0.13, 0.17, m, { bevel: 0.015 });
    k.box(0.285, 0.115, 0, 0.034, 0.05, 0.14, P.glass);
    k.box(-0.07, 0.08, 0, 0.44, 0.016, 0.17, m);
    for (const wx of k.level > 1 ? [0.2, -0.17] : [0.22, 0.1, -0.12, -0.23]) for (const s of [-1, 1]) k.bar([wx, 0.04, s * 0.055], [wx, 0.04, s * 0.092], 0.04, P.black, k.level ? 6 : 10);
    load(0.096);
  });
}

/** A flat array radar on a mast: what looks for missiles. In the current space, its face to +X. */
function panel(k: Kit, w: number, h: number): void {
  k.box(0, 0, 0, 0.05, h, w, P.olive, { bevel: 0.01, bottom: true });
  k.box(0.028, 0.025, 0, 0.006, h - 0.05, w - 0.05, P.dark, { bottom: true });
  k.detail(() => {
    for (let i = 1; i < 6; i++) k.box(0.032, 0.025, (i / 6 - 0.5) * (w - 0.05), 0.003, h - 0.05, 0.006, P.grey, { bottom: true });
    for (let i = 1; i < 4; i++) k.box(0.032, 0.02 + (i / 4) * (h - 0.05), 0, 0.003, 0.006, w - 0.05, P.grey, { bottom: true });
  });
  k.box(-0.045, h * 0.2, 0, 0.05, h * 0.5, w * 0.5, P.sand, { bottom: true });
}

// ---------------------------------------------------------------------------

export function commandCentre(k: Kit): void {
  pad(k, 3, 3);
  line(k, 0.2, 1.12, 2.3, 0.56, P.asphalt);
  // Main block of three storeys with a set-back top, a wing to the west, and the bunker mouth in front of it.
  const roof = block(k, 0.34, -0.5, 1.7, 0.86, 1.2, P.concrete, P.team);
  sides(k, 0.34, -0.5, 1.7, 1.2, (len, side) => {
    k.box(0, Y, 0.008, len + 0.016, 0.1, 0.016, P.concreteDark);
    for (let f = 0; f < 3; f++) if (side !== 0 || f) windows(k, 0, Y + 0.15 + f * 0.25, len * 0.88, side % 2 ? 5 : 7, 0.14, 0.12);
    if (side === 0) {
      for (const s of [-1, 1]) windows(k, s * 0.56, Y + 0.15, 0.48, 2, 0.14, 0.12);
      door(k, -0.08);
      door(k, 0.08);
      wallLamp(k, -0.28, Y + 0.34, 0.8);
      wallLamp(k, 0.28, Y + 0.34, 0.8);
    }
    k.detail(() => {
      for (let i = 0; i <= 6; i++) k.box((i / 6 - 0.5) * (len - 0.05), Y + 0.36, 0.014, 0.03, 0.48, 0.028, P.concreteDark);
    });
  });
  // Porch on four columns, steps, the state's flags.
  k.box(0.34, Y + 0.36, 0.28, 0.72, 0.05, 0.36, P.concreteDark);
  k.box(0.34, Y + 0.41, 0.28, 0.6, 0.03, 0.3, P.team);
  for (const x of [0.04, 0.24, 0.44, 0.64]) k.bar([x, Y, 0.42], [x, Y + 0.36, 0.42], 0.022, P.cast, 8);
  k.box(0.34, Y, 0.3, 0.7, 0.03, 0.36, P.cast);
  const top = block(k, 0.5, -0.62, 0.9, 0.34, 0.7, P.panel, P.dark, roof);
  sides(k, 0.5, -0.62, 0.9, 0.7, (len) => windows(k, 0, roof + 0.13, len * 0.9, 5, 0.13, 0.13));
  k.lathe(0.78, -0.72, [[0.15, top], [0.15, top + 0.08], [0.17, top + 0.08], [0.17, top + 0.1], [0.17, top + 0.1], [0, top + 0.1]], P.panelDark, 14);
  radome(k, 0.78, top + 0.18, -0.72, 0.17);
  // A dish that follows its satellite, and the mast.
  k.moving('spin', [0.28, 0, -0.7], [1, 0.25], () => {
    k.bar([0.28, top, -0.7], [0.28, top + 0.18, -0.7], 0.03, P.grey, 8);
    k.at(0.32, top + 0.26, -0.7, 0, () => dish(k, 0.2, P.pale, 0.6));
  });
  lattice(k, -0.36, roof, -0.9, 1.0, 0.15, 0.05, 7, P.red, 0.01);
  for (const [y, a] of [[0.6, 0.4], [0.78, 2.4]] as const) k.bar([-0.36, roof + y, -0.9], [-0.36 + Math.cos(a) * 0.1, roof + y, -0.9 + Math.sin(a) * 0.1], 0.042, P.white, 10);
  k.box(-0.36, roof + 0.99, -0.9, 0.03, 0.035, 0.03, P.beacon);
  hvac(k, -0.28, roof, -0.3, 0.17);
  roofUnit(k, 0.0, roof, -0.18, 0.15);
  antennas(k, 0.9, roof, -0.05, 4);
  railRing(k, 0.34, roof + 0.03, -0.5, 1.64, 1.14, 0.08, P.galvanised);
  // The bunker: a low vault under earth with a blast door.
  const wing = block(k, -1.02, -0.7, 0.72, 0.42, 1.0, P.concreteDark, P.dark);
  k.box(-1.02, wing - 0.02, -0.7, 0.62, 0.1, 0.9, P.gravel, { bevel: 0.05 });
  k.at(-1.02, 0, -0.2, 0, () => {
    rollDoor(k, 0, 0.36, 0.3);
    k.box(0, Y + 0.36, 0.05, 0.6, 0.04, 0.14, P.concrete, { bottom: true });
  });
  hazardGround(k, -1.02, -0.05, 0.5, 0.07);
  // Landing ground for the general's helicopter.
  line(k, -1.0, 0.72, 0.74, 0.74, P.asphalt);
  stencil(k, 'plusH', [-1.32, Y + 0.013, 1.04], [0.64, 0, 0], [0, 0, -0.64], P.markYellow, 0.125, 0.25);
  k.detail(() => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(-1.0 + sx * 0.35, Y, 0.72 + sz * 0.35, 0.02, 0.018, 0.02, P.lamp);
  });
  // Staff cars and guards' walls at the gate.
  k.detail(() => {
    for (const [x, m] of [[0.9, P.black], [1.14, P.black], [1.38, P.pale]] as const) {
      k.box(x, Y + 0.012, 0.44, 0.09, 0.035, 0.2, m, { bevel: 0.01, bottom: true });
      k.box(x, Y + 0.045, 0.43, 0.08, 0.03, 0.1, P.glass);
    }
  });
  sandbags(k, [[-0.42, 1.42], [-0.42, 1.2], [-0.2, 1.2]], 4);
  sandbags(k, [[0.9, 1.2], [1.12, 1.2], [1.12, 1.42]], 4);
  for (const x of [0.0, 0.7]) barrier(k, x, 1.36, 0, 0.3, P.concrete);
  flagPole(k, -0.12, 0.78, Y, 1.15);
  flagPole(k, 0.8, 0.78, Y, 1.15);
  fence(k, [[-1.46, 0.2], [-1.46, 1.46], [-0.5, 1.46]]);
  fence(k, [[1.2, 1.46], [1.46, 1.46], [1.46, -1.46], [-1.46, -1.46], [-1.46, -0.2]]);
  floodlight(k, -1.38, 0.28, 0.9, -0.8);
  floodlight(k, 1.38, 1.3, 0.9, 2.4);
  k.fire([0.34, roof, -0.3], 0.36);
  k.fire([0.6, top, -0.5], 0.26);
  k.fire([-1.0, wing, -0.6], 0.26);
}

export function airBase(k: Kit): void {
  pad(k, 4, 3, P.gravel);
  // The runway along the front, its taxiway and the apron: what one knows the place by from above.
  const rz = 1.02;
  line(k, 0, rz, 3.9, 0.66, P.asphalt);
  line(k, 0, 0.36, 3.6, 0.26, P.asphalt);
  line(k, -0.7, -0.12, 2.1, 0.72, P.slab);
  for (const x of [-1.62, 0.1, 1.62]) line(k, x, 0.6, 0.26, 0.3, P.asphalt);
  const paint = (x: number, z: number, w: number, d: number, m: Surface = P.line) => line(k, x, z, w, d, m, Y + 0.007);
  for (const s of [-1, 1]) {
    paint(0, rz + s * 0.3, 3.8, 0.02);
    for (let i = 0; i < 6; i++) paint(s * 1.76, rz - 0.23 + i * 0.092, 0.24, 0.045);
    for (const t of [-1, 1]) paint(s * 1.24, rz + t * 0.12, 0.26, 0.05);
  }
  for (let i = 0; i < 7; i++) paint(-0.96 + i * 0.32, rz, 0.18, 0.022);
  for (let i = 0; i < 8; i++) paint(-1.5 + i * 0.43, 0.36, 0.3, 0.014, P.lineYellow);
  k.detail(() => {
    for (let i = 0; i < 14; i++) for (const s of [-1, 1]) k.box(-1.82 + i * 0.28, Y, rz + s * 0.34, 0.02, 0.016, 0.02, i % 13 ? P.lamp : P.beacon);
  });
  // Three hardened shelters, one with its jet half out, and jets on the apron.
  [-1.62, -0.98, -0.34].forEach((x, i) =>
    shelter(k, x, -1.06, 0.3, 0.7, () => {
      if (i !== 1) jet(k, 0, i ? 0.02 : 0.2, Math.PI / 2, P.pale);
      k.box(0, Y + 0.2, -0.1, 0.12, 0.02, 0.04, P.lamp);
    }),
  );
  k.lamp([-0.98, Y + 0.16, -0.9], 0.8);
  [-1.5, -1.02, -0.54].forEach((x) => jet(k, x, -0.12, Math.PI / 2 - 0.35));
  // A drone with long wings beside them.
  k.at(0.06, Y, -0.1, Math.PI / 2, () => {
    k.bar([-0.17, 0.06, 0], [0.17, 0.06, 0], 0.018, P.pale, 8, 0.022);
    k.box(0.02, 0.068, 0, 0.05, 0.007, 0.62, P.pale);
    for (const s of [-1, 1]) k.bar([-0.15, 0.06, 0], [-0.19, 0.13, s * 0.08], 0.006, P.pale);
    k.bar([0.12, 0.0, 0], [0.12, 0.06, 0], 0.005, P.dark);
    for (const s of [-1, 1]) k.bar([-0.03, 0.0, s * 0.05], [-0.02, 0.06, 0], 0.005, P.dark);
  });
  // Control tower on the operations block.
  const [tx, tz] = [0.72, -0.86];
  const roof = block(k, tx + 0.16, tz - 0.06, 0.86, 0.36, 0.66, P.plaster, P.team);
  sides(k, tx + 0.16, tz - 0.06, 0.86, 0.66, (len, side) => {
    if (side === 0) door(k, 0.24);
    windows(k, side === 0 ? -0.12 : 0, Y + 0.14, len * 0.64, side % 2 ? 3 : 4, 0.12, 0.11);
  });
  k.lathe(tx, tz, [[0.17, roof], [0.13, roof + 0.12], [0.13, roof + 0.62], [0.23, roof + 0.74]], P.concrete, 8);
  k.lathe(tx, tz, [[0.23, roof + 0.74], [0.27, roof + 0.74], [0.27, roof + 0.78], [0.27, roof + 0.78], [0.2, roof + 0.78]], P.concreteDark, 8);
  k.lathe(tx, tz, [[0.21, roof + 0.78], [0.26, roof + 0.96]], P.glass, 8);
  k.lathe(tx, tz, [[0.27, roof + 0.96], [0.3, roof + 0.96], [0.3, roof + 1.0], [0.3, roof + 1.0], [0, roof + 1.04]], P.team, 8);
  k.bar([tx, roof + 1.03, tz], [tx, roof + 1.14, tz], 0.018, P.dark, 8);
  k.moving('spin', [tx, 0, tz], [1, 2.2], () => k.box(tx, roof + 1.14, tz, 0.035, 0.05, 0.3, P.white, { bevel: 0.01, bottom: true }));
  antennas(k, tx + 0.34, roof, tz - 0.24, 3);
  roofUnit(k, tx + 0.36, roof, tz + 0.1, 0.13);
  // Big hangar at the east end.
  const ridge = shed(k, 1.52, -0.86, 0.78, 0.92, 0.42, 0.2, P.steelTan, P.steelRoof);
  k.at(1.52, 0, -0.4, 0, () => rollDoor(k, 0, 0.58, 0.34));
  k.at(1.52, 0, -0.38, 0, () => wallLamp(k, 0, Y + 0.44, 0.7));
  // Landing pad for helicopters and whatever the works finish; fuel in revetments beside it.
  line(k, 1.0, -0.04, 0.6, 0.52, P.slab);
  stencil(k, 'plusH', [0.76, Y + 0.013, 0.2], [0.48, 0, 0], [0, 0, -0.48], P.markYellow, 0.125, 0.25);
  for (const z of [-0.12, 0.1]) k.bar([1.5, Y + 0.08, z], [1.84, Y + 0.08, z], 0.07, P.white, 12);
  for (const x of [1.56, 1.78]) k.box(x, Y, -0.01, 0.04, 0.05, 0.34, P.concrete);
  k.detail(() => {
    for (const [x, z] of [[-0.2, 0.12], [-1.8, 0.02]]) {
      k.box(x, Y + 0.02, z, 0.16, 0.05, 0.08, P.yellow, { bottom: true });
      for (const s of [-1, 1]) k.bar([x + s * 0.05, Y + 0.018, z - 0.05], [x + s * 0.05, Y + 0.018, z + 0.05], 0.018, P.black, 8);
    }
  });
  k.bar([1.88, Y, 0.6], [1.88, Y + 0.4, 0.6], 0.01, P.pale, 6);
  k.moving('flag', [1.88, Y + 0.4, 0.6], [], () => {
    for (let i = 0; i < 4; i++) k.bar([1.88 + i * 0.045, Y + 0.37, 0.6], [1.925 + i * 0.045, Y + 0.37, 0.6], 0.036 - i * 0.005, i % 2 ? P.white : P.red, 8, 0.031 - i * 0.005);
  });
  flagPole(k, 0.42, -0.36, Y, 0.85);
  floodlight(k, -1.9, -0.55, 0.85, -0.8);
  floodlight(k, 0.34, 0.12, 0.85, 2.4);
  k.fire([-0.98, Y + 0.24, -1.06], 0.3);
  k.fire([1.52, ridge - 0.05, -0.86], 0.3);
  k.fire([tx, roof + 0.6, tz], 0.22);
  k.fire([-0.54, Y + 0.1, -0.12], 0.2);
}

export function armyBase(k: Kit): void {
  pad(k, 3, 2);
  line(k, 0.42, 0.42, 1.7, 1.0, P.asphalt);
  // Two rows of barracks to the west, the vehicle hall behind the yard.
  for (const z of [-0.62, -0.06]) {
    shed(k, -0.98, z, 0.84, 0.36, 0.26, 0.13, P.panel, P.steelRoof);
    for (const s of [0, Math.PI]) k.at(-0.98, 0, z, s, () => k.at(0, 0, 0.18, 0, () => windows(k, 0, Y + 0.1, 0.72, 5, 0.08, 0.09)));
    k.at(-0.56, 0, z, -Math.PI / 2, () => door(k, 0));
  }
  const ridge = shed(k, 0.5, -0.58, 1.7, 0.66, 0.5, 0.2, P.steelOlive, P.steelRoof);
  k.at(0.5, 0, -0.25, 0, () => {
    for (const x of [-0.61, 0.61]) rollDoor(k, x, 0.38, 0.36);
    rollDoor(k, 0, 0.62, 0.4);
    for (const x of [-0.37, 0.37]) wallLamp(k, x, Y + 0.43, 0.6);
  });
  k.at(1.35, 0, -0.58, -Math.PI / 2, () => windows(k, 0, Y + 0.26, 0.5, 3, 0.12, 0.12));
  k.at(0.5, 0, -0.91, Math.PI, () => windows(k, 0, Y + 0.3, 1.5, 6, 0.14, 0.1));
  // Vehicles drawn up in the yard, facing the road.
  const parked = (x: number, z: number, tanky: boolean) =>
    k.at(x, Y, z, Math.PI / 2, () => {
      for (const s of [-1, 1]) k.box(0, 0, s * 0.066, 0.3, 0.055, 0.036, P.dark, { bevel: 0.015 });
      k.box(0, 0.035, 0, 0.29, 0.05, 0.13, P.olive, { bevel: 0.012 });
      if (tanky) {
        k.box(-0.02, 0.085, 0, 0.14, 0.042, 0.1, P.olive, { bevel: 0.014 });
        k.bar([0.05, 0.106, 0], [0.23, 0.108, 0], 0.008, P.olive, 6);
      } else k.box(-0.04, 0.085, 0, 0.18, 0.05, 0.12, P.canvas, { bevel: 0.014 });
      k.box(-0.02, tanky ? 0.127 : 0.135, 0, 0.06, 0.003, 0.06, P.team);
    });
  [1.02, 1.28].forEach((x) => parked(x, 0.32, true));
  [1.02, 1.28].forEach((x) => parked(x, 0.74, false));
  parked(-0.22, 0.34, true);
  parked(-0.22, 0.76, true);
  // Parade ground with the colours, stores under nets, a watch tower at the gate.
  line(k, -0.92, 0.54, 0.86, 0.58, P.slab);
  k.detail(() => {
    for (let i = 0; i < 5; i++) line(k, -1.26 + i * 0.17, 0.54, 0.01, 0.5, P.line, Y + 0.007);
  });
  flagPole(k, -0.92, 0.3, Y, 1.0);
  crates(k, -1.34, 0.32, 0.1);
  crates(k, -1.34, 0.9, 0.0);
  k.box(1.36, Y, -0.04, 0.16, 0.1, 0.2, P.canvas, { bevel: 0.03 });
  const [wx, wz] = [-0.44, 0.84];
  lattice(k, wx, Y, wz, 0.56, 0.17, 0.13, 3, P.galvanised, 0.012);
  k.box(wx, Y + 0.55, wz, 0.24, 0.02, 0.24, P.scaffoldBoard);
  k.box(wx, Y + 0.57, wz, 0.22, 0.07, 0.22, P.olive, { bottom: true });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.bar([wx + sx * 0.1, Y + 0.6, wz + sz * 0.1], [wx + sx * 0.1, Y + 0.78, wz + sz * 0.1], 0.008, P.dark);
  k.box(wx, Y + 0.77, wz, 0.27, 0.02, 0.27, P.team);
  baskets(k, [[-1.44, 0.1], [-1.44, 0.92], [-0.62, 0.92]]);
  fence(k, [[1.46, 0.92], [1.46, -0.94]]);
  floodlight(k, 1.38, 0.08, 0.75, 2.4);
  floodlight(k, -0.6, 0.12, 0.75, -0.6);
  k.fire([0.5, ridge - 0.05, -0.58], 0.34);
  k.fire([-0.98, Y + 0.36, -0.4], 0.24);
  k.fire([1.1, Y + 0.1, 0.5], 0.18);
}

export function missileGarrison(k: Kit): void {
  pad(k, 3, 2, P.gravel);
  line(k, 0.2, 0.46, 2.4, 0.86, P.asphalt);
  // Two tunnels into a mound of earth and rock, each with a blast door big enough for a launcher.
  const mound = (x: number, w: number, h: number) => k.at(x, 0, -0.52, 0, () => {
    const [a, b] = [w / 2, 0.42];
    const top = Y + h;
    const lip = 0.72;
    k.poly([[-a, Y, b], [a, Y, b], [a * lip, top, b * 0.62], [-a * lip, top, b * 0.62]], P.concreteDark);
    k.poly([[a, Y, -b], [-a, Y, -b], [-a * lip, top, -b * 0.5], [a * lip, top, -b * 0.5]], P.gravel);
    k.poly([[a, Y, b], [a, Y, -b], [a * lip, top, -b * 0.5], [a * lip, top, b * 0.62]], P.gravel);
    k.poly([[-a, Y, -b], [-a, Y, b], [-a * lip, top, b * 0.62], [-a * lip, top, -b * 0.5]], P.gravel);
    k.poly([[-a * lip, top, b * 0.62], [a * lip, top, b * 0.62], [a * lip, top, -b * 0.5], [-a * lip, top, -b * 0.5]], P.roof);
    k.box(0, Y, b - 0.06, 0.72, 0.42, 0.2, P.concrete, { bevel: 0.02 });
    k.at(0, 0, b + 0.04, 0, () => {
      rollDoor(k, 0, 0.56, 0.32);
      hazardGround(k, 0, 0.12, 0.6, 0.06);
      wallLamp(k, 0, Y + 0.39, 0.8);
    });
    for (const s of [-1, 1]) k.at(s * 0.46, 0, b - 0.02, 0, () => k.box(0, Y, 0, 0.16, 0.24, 0.16, P.concrete, { bevel: 0.03 }));
  });
  mound(-0.66, 1.6, 0.56);
  mound(0.86, 1.1, 0.48);
  k.lathe(-0.9, -0.55, [[0.06, Y + 0.56], [0.06, Y + 0.66], [0.06, Y + 0.66], [0.1, Y + 0.66], [0.1, Y + 0.66], [0, Y + 0.72]], P.galvanised, 10);
  k.lathe(-0.44, -0.55, [[0.06, Y + 0.56], [0.06, Y + 0.66], [0.06, Y + 0.66], [0.1, Y + 0.66], [0.1, Y + 0.66], [0, Y + 0.72]], P.galvanised, 10);
  // Missiles on their trolleys, and a crane over the one being loaded.
  const rocket = (len: number, r: number, y: number) => {
    k.bar([-len * 0.5, y, 0], [len * 0.22, y, 0], r, P.sand, k.level > 1 ? 6 : 12);
    k.bar([len * 0.22, y, 0], [len * 0.5, y, 0], r, P.sand, k.level > 1 ? 6 : 12, 0.003);
    k.bar([-len * 0.1, y, 0], [-len * 0.02, y, 0], r * 1.04, P.team, k.level > 1 ? 6 : 12);
    for (const s of [-1, 1]) k.box(-len * 0.44, y - 0.004, s * r * 1.5, len * 0.1, 0.008, r * 1.4, P.dark);
    k.box(-len * 0.44, y - r * 2.1, 0, len * 0.1, r * 4.2, 0.008, P.dark);
  };
  truck(k, 0.06, 0.62, 0, (bed) => {
    for (const x of [-0.2, 0.06]) k.box(x, bed, 0, 0.03, 0.03, 0.1, P.dark);
    k.at(-0.04, 0, 0, 0, () => rocket(0.56, 0.036, bed + 0.062));
  });
  for (const z of [0.3, 0.74]) {
    k.at(1.12, Y, z, 0, () => {
      for (const x of [-0.14, 0.12]) k.box(x, 0, 0, 0.05, 0.07, 0.12, P.yellow);
      rocket(0.52, 0.034, 0.1);
    });
  }
  k.moving('slew', [0.72, 0, 0.66], [0.5, 0.3, 0, 0], () => {
    k.bar([0.72, Y, 0.66], [0.72, Y + 0.5, 0.66], 0.03, P.yellow, 8);
    k.bar([0.6, Y + 0.5, 0.66], [1.06, Y + 0.56, 0.66], 0.022, P.yellow, 6, 0.014);
    k.bar([1.04, Y + 0.56, 0.66], [1.04, Y + 0.3, 0.66], 0.004, P.black, 3);
    k.box(0.58, Y + 0.46, 0.66, 0.08, 0.08, 0.09, P.concrete);
  });
  // Guard post, spoil, fence: hidden places have few lamps.
  k.box(-1.2, Y, 0.62, 0.26, 0.24, 0.24, P.steelOlive);
  k.box(-1.2, Y + 0.24, 0.62, 0.32, 0.025, 0.3, P.team);
  k.at(-1.07, 0, 0.62, -Math.PI / 2, () => windows(k, 0, Y + 0.12, 0.2, 1, 0.13, 0.07));
  sandbags(k, [[-1.42, 0.9], [-0.98, 0.9]], 4);
  drums(k, -1.34, 0.26, 4, P.olive);
  crates(k, 0.4, 0.86, 0.1);
  barrier(k, -0.12, 0.92, 0, 0.3);
  fence(k, [[-1.46, 0.1], [-1.46, 0.95], [-0.98, 0.95]]);
  fence(k, [[0.5, 0.95], [1.46, 0.95], [1.46, 0.05]]);
  floodlight(k, 1.4, 0.88, 0.6, 2.4, Y, 0.6);
  antennas(k, -1.24, Y + 0.26, 0.6, 3);
  k.fire([-0.66, Y + 0.5, -0.4], 0.32);
  k.fire([0.86, Y + 0.44, -0.4], 0.26);
  k.fire([1.12, Y + 0.12, 0.5], 0.2);
}

export function earlyRadar(k: Kit): void {
  pad(k, 2, 2);
  // A wedge of a building whose leaning face is the radar: a disc of thousands of elements looking over the horizon.
  const [h, a, back, foot, lean] = [1.12, 0.72, -0.74, 0.36, 0.42];
  const wall: readonly (readonly [number, number])[] = [[back, 0], [foot, 0], [foot - lean, h], [back, h]];
  k.at(0, Y, 0, Math.PI / 2, () => {
    k.extrude(wall.map(([z, y]): readonly [number, number] => [z, y]), -a, a, P.panel, P.panel);
    // Its face, in the wall's own plane.
    const up = Math.hypot(h, lean);
    const on = (u: number, v: number, out: number): P3 => [foot - (lean * v) / up + (h / up) * out, (h * v) / up + (lean / up) * out, u];
    const n = k.level > 1 ? 12 : 24;
    const disc = (r: number, out: number, m: Surface) => k.poly(Array.from({ length: n }, (_, i): P3 => on(-Math.cos((i / n) * Math.PI * 2) * r, up * 0.54 + Math.sin((i / n) * Math.PI * 2) * r, out)), m);
    const ring = (r0: number, r1: number, out: number, m: Surface) => {
      for (let i = 0; i < n; i++) {
        const [p, q] = [(i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2];
        const at = (t: number, r: number): P3 => on(-Math.cos(t) * r, up * 0.54 + Math.sin(t) * r, out);
        k.poly([at(p, r0), at(p, r1), at(q, r1), at(q, r0)], m);
      }
    };
    disc(0.48, 0.006, P.dark);
    ring(0.48, 0.53, 0.012, P.team);
    k.detail(() => {
      for (let i = -9; i <= 9; i++) {
        const c = Math.sqrt(Math.max(0, 0.45 * 0.45 - (i * 0.048) ** 2));
        k.bar(on(-c, up * 0.54 + i * 0.048, 0.008), on(c, up * 0.54 + i * 0.048, 0.008), 0.004, P.grey, 3);
        k.bar(on(i * 0.048, up * 0.54 - c, 0.008), on(i * 0.048, up * 0.54 + c, 0.008), 0.004, P.grey, 3);
      }
    });
  });
  k.at(0, 0, back, Math.PI, () => {
    door(k, 0.3);
    windows(k, -0.2, Y + 0.14, 0.6, 3, 0.12, 0.1);
  });
  k.box(0, Y + h, -0.4, 1.36, 0.03, 0.62, P.roof);
  roofUnit(k, -0.36, Y + h + 0.03, -0.3, 0.15);
  roofUnit(k, 0.0, Y + h + 0.03, -0.3, 0.15);
  antennas(k, 0.36, Y + h + 0.03, -0.42, 4);
  k.box(0.6, Y + h + 0.03, -0.4, 0.03, 0.04, 0.03, P.beacon);
  // Power house, dish to report by, fence.
  k.box(0.72, Y, 0.66, 0.36, 0.2, 0.3, P.steelOlive);
  roofUnit(k, 0.72, Y + 0.2, 0.66, 0.12);
  k.bar([-0.7, Y, 0.62], [-0.7, Y + 0.2, 0.62], 0.03, P.grey, 8);
  k.moving('spin', [-0.7, 0, 0.62], [1, 0.3], () => k.at(-0.67, Y + 0.28, 0.62, 0, () => dish(k, 0.19, P.pale, 0.7)));
  drums(k, 0.36, 0.7, 4, P.olive);
  fence(k, [[-0.95, -0.5], [-0.95, 0.95], [-0.2, 0.95]]);
  fence(k, [[0.3, 0.95], [0.95, 0.95], [0.95, -0.5]]);
  flagPole(k, 0.06, 0.82, Y, 0.85);
  floodlight(k, -0.86, 0.36, 0.55, -0.4);
  k.fire([0, Y + h * 0.7, -0.2], 0.32);
  k.fire([0.7, Y + 0.2, 0.66], 0.2);
}

export function oilTerminal(k: Kit): void {
  pad(k, 2, 2);
  // Three tanks in their bund, the loading rack, a flare.
  for (const [x, z, r, h] of [[-0.52, -0.5, 0.38, 0.52], [0.4, -0.56, 0.33, 0.44], [-0.6, 0.38, 0.27, 0.36]] as const) {
    tank(k, x, z, r, h);
    k.detail(() => railRing(k, x, Y + h + 0.03, z, r * 1.1, r * 1.1, 0.05));
  }
  for (const [x, z, w, d] of [[-0.06, -0.96, 1.84, 0.04], [-0.96, -0.12, 0.04, 1.64], [0.86, -0.56, 0.04, 0.78]] as const) k.box(x, Y, z, w, 0.07, d, P.concreteDark);
  // Pipes run to the front edge, where the tankers' line begins.
  const pipe = (z: number, m: Surface, r: number) => k.pipe([[-0.5, Y + 0.09, z - 0.02], [0.24, Y + 0.09, z - 0.02], [0.24, Y + 0.09, 0.96]], r, m, k.level ? 4 : 8);
  pipe(-0.04, P.pale, 0.026);
  k.pipe([[0.4, Y + 0.09, -0.2], [0.4, Y + 0.09, 0.96]], 0.026, P.green, k.level ? 4 : 8);
  k.pipe([[-0.32, Y + 0.09, 0.4], [0.12, Y + 0.09, 0.4], [0.12, Y + 0.09, 0.96]], 0.022, P.orange, k.level ? 4 : 8);
  for (const z of [0.2, 0.5, 0.8]) k.box(0.26, Y, z, 0.4, 0.065, 0.03, P.concrete);
  k.detail(() => {
    for (const [x, z] of [[0.24, 0.34], [0.4, 0.34], [0.12, 0.66], [0.4, 0.66]] as const) {
      k.bar([x, Y + 0.1, z], [x, Y + 0.17, z], 0.008, P.dark);
      k.cylinder(x, Y + 0.17, z, 0.03, 0.008, P.red, 10);
    }
  });
  // Pump house.
  const roof = block(k, 0.7, 0.22, 0.4, 0.26, 0.44, P.plaster, P.team);
  k.at(0.7, 0, 0.44, 0, () => door(k, 0));
  k.at(0.9, 0, 0.22, -Math.PI / 2, () => windows(k, 0, Y + 0.1, 0.36, 2, 0.12, 0.1));
  roofUnit(k, 0.7, roof, 0.2, 0.12);
  // Flare stack: the fire that says oil is coming.
  k.box(0.8, Y, -0.04, 0.1, 0.03, 0.1, P.concrete);
  lattice(k, 0.8, Y, -0.04, 1.2, 0.09, 0.05, 6, P.red, 0.009);
  k.bar([0.8, Y, -0.04], [0.8, Y + 1.3, -0.04], 0.014, P.dark, 6);
  k.lamp([0.8, Y + 1.38, -0.04], 1);
  k.box(0.8, Y + 1.3, -0.04, 0.024, 0.04, 0.024, P.amber);
  k.chimney([0.8, Y + 1.34, -0.04], 0.11);
  container(k, 0.66, 0.8, 0, P.team);
  fence(k, [[-0.95, 0.75], [-0.95, 0.95], [-0.04, 0.95]]);
  floodlight(k, -0.86, 0.84, 0.7, 2.4);
  flagSmallAt(k, -0.14, 0.8);
  k.fire([-0.52, Y + 0.52, -0.5], 0.34);
  k.fire([0.4, Y + 0.44, -0.56], 0.3);
  k.fire([-0.6, Y + 0.36, 0.38], 0.24);
}
const flagSmallAt = (k: Kit, x: number, z: number) => k.at(x, 0, z, 0, () => flagSmall(k, 0, 0));

export function seaPost(k: Kit): void {
  // A concrete drum that stands on rock or on the bottom alike, with a watch room, a radar and a landing.
  k.lathe(0, 0, [[0.49, -5], [0.49, 0.03], [0.46, PAD + 0.02], [0.46, PAD + 0.02], [0, PAD + 0.02]], P.concreteDark, 12);
  k.lathe(-0.06, -0.06, [[0.26, Y], [0.23, Y + 0.34], [0.23, Y + 0.34], [0.29, Y + 0.36], [0.29, Y + 0.4], [0.29, Y + 0.4], [0, Y + 0.4]], P.concrete, 10);
  k.lathe(-0.06, -0.06, [[0.2, Y + 0.4], [0.22, Y + 0.54]], P.glass, 10);
  k.lathe(-0.06, -0.06, [[0.23, Y + 0.54], [0.27, Y + 0.54], [0.27, Y + 0.57], [0.27, Y + 0.57], [0, Y + 0.61]], P.team, 10);
  k.at(-0.06, 0, 0.19, 0, () => door(k, 0));
  k.bar([-0.06, Y + 0.6, -0.06], [-0.06, Y + 0.72, -0.06], 0.016, P.dark, 8);
  k.moving('spin', [-0.06, 0, -0.06], [1, 1.8], () => k.box(-0.06, Y + 0.72, -0.06, 0.03, 0.045, 0.26, P.white, { bevel: 0.008, bottom: true }));
  lattice(k, 0.27, Y, -0.22, 0.86, 0.1, 0.04, 6, P.red, 0.008);
  k.box(0.27, Y + 0.85, -0.22, 0.024, 0.03, 0.024, P.beacon);
  sandbags(k, [[0.12, 0.38], [0.36, 0.2], [0.4, -0.06]], 4);
  k.detail(() => {
    k.bar([0.22, Y, 0.16], [0.22, Y + 0.16, 0.16], 0.012, P.dark);
    k.bar([0.14, Y + 0.17, 0.12], [0.38, Y + 0.19, 0.26], 0.009, P.black, 6);
    drums(k, -0.34, 0.24, 2, P.olive);
  });
  flagSmallAt(k, -0.36, -0.12);
  k.lamp([-0.06, Y + 0.44, 0.24], 0.7);
  k.fire([-0.06, Y + 0.38, -0.06], 0.22);
}

// ---------------------------------------------------------------------------
// Air defence. The launcher turns to what it fires at; the radar beside it never stops looking.
// ---------------------------------------------------------------------------

export function samPoint(k: Kit): void {
  k.lathe(0, 0, [[0.49, -5], [0.49, 0.02], [0.47, PAD], [0.47, PAD], [0, PAD]], P.concreteDark, 12);
  const ring = (r: number, a0: number, a1: number, n: number) => Array.from({ length: n + 1 }, (_, i): readonly [number, number] => [Math.cos(a0 + ((a1 - a0) * i) / n) * r, Math.sin(a0 + ((a1 - a0) * i) / n) * r]);
  baskets(k, ring(0.41, 0.5, 0.5 + Math.PI * 2 - 0.9, 9), 0.13);
  k.lathe(0, 0, [[0.16, Y], [0.14, Y + 0.06], [0.14, Y + 0.06], [0, Y + 0.06]], P.bare, 14);
  const y = Y + 0.25;
  k.moving('yaw', [0, 0, 0], [], () => {
    k.box(-0.01, Y + 0.06, 0, 0.26, 0.09, 0.2, P.olive, { bevel: 0.02 });
    k.box(-0.04, Y + 0.15, 0, 0.16, 0.13, 0.13, P.olive, { bevel: 0.025 });
    k.box(0.06, Y + 0.17, 0, 0.05, 0.08, 0.1, P.dark, { bevel: 0.015 });
    k.box(-0.04, Y + 0.28, 0, 0.1, 0.004, 0.1, P.team);
    k.bar([-0.1, Y + 0.28, 0], [-0.1, Y + 0.36, 0], 0.013, P.dark, 6);
    k.at(-0.09, Y + 0.35, 0, 0, () => panel(k, 0.2, 0.09));
  });
  // Twin guns, and four small missiles over them on each side.
  k.gunPart = k.moving('gun', [0, y, 0], [1, 0, 0], () => {
    k.bar([0, y, -0.16], [0, y, 0.16], 0.022, P.dark, 8);
    for (const s of [-1, 1]) {
      k.box(0.0, y - 0.03, s * 0.12, 0.17, 0.05, 0.04, P.dark, { bevel: 0.008, bottom: true });
      for (const t of [-0.012, 0.012]) k.bar([0.08, y - 0.005, s * 0.12 + t], [0.36, y - 0.005, s * 0.12 + t], 0.008, P.black, 6);
      for (let i = 0; i < 2; i++) {
        k.bar([-0.12, y + 0.045 + i * 0.042, s * 0.13], [0.18, y + 0.045 + i * 0.042, s * 0.13], 0.018, P.sand, k.level ? 6 : 10);
        k.bar([0.18, y + 0.045 + i * 0.042, s * 0.13], [0.184, y + 0.045 + i * 0.042, s * 0.13], 0.014, P.white, 8);
      }
      k.box(0.02, y + 0.018, s * 0.13, 0.12, 0.012, 0.03, P.olive, { bottom: true });
      k.muzzle([0.37, y, s * 0.12]);
    }
  });
  crates(k, -0.16, 0.26, 0.2);
  flagSmallAt(k, -0.32, -0.2);
  k.lamp([-0.2, 0.4, 0.1], 0.4);
  k.fire([0, Y + 0.12, 0], 0.18);
}

export function samMedium(k: Kit): void {
  pad(k, 2, 2, P.gravel);
  line(k, 0.0, 0.62, 1.7, 0.5, P.asphalt);
  // The launcher in a pit walled with baskets: six box canisters leaning up on a turntable.
  baskets(k, [[-0.72, -0.86], [0.42, -0.86], [0.66, -0.6], [0.66, 0.26]], 0.17);
  baskets(k, [[-0.86, -0.72], [-0.86, 0.26], [-0.4, 0.3]], 0.17);
  k.lathe(-0.1, -0.26, [[0.36, Y], [0.36, Y + 0.05], [0.36, Y + 0.05], [0.3, Y + 0.05], [0.26, Y + 0.12], [0.26, Y + 0.12], [0, Y + 0.12]], P.bare, 18);
  const [lx, lz, y] = [-0.1, -0.26, Y + 0.32];
  k.moving('yaw', [lx, 0, lz], [], () => {
    k.box(lx - 0.02, Y + 0.12, lz, 0.5, 0.05, 0.34, P.olive, { bevel: 0.01 });
    for (const s of [-1, 1]) k.extrudeAt(lx - 0.1, Y + 0.16, lz + s * 0.15, [[-0.12, 0], [0.12, 0], [0.04, 0.2], [-0.05, 0.2]], 0.03, P.olive);
    k.box(lx + 0.2, Y + 0.17, lz, 0.1, 0.08, 0.26, P.sand, { bevel: 0.01 });
  });
  k.gunPart = k.moving('gun', [lx - 0.1, y, lz], [1, lx, lz], () => {
    k.bar([lx - 0.1, y, lz - 0.17], [lx - 0.1, y, lz + 0.17], 0.028, P.dark, 8);
    k.box(lx, y - 0.02, lz, 0.6, 0.035, 0.36, P.olive);
    for (let i = 0; i < 6; i++) {
      const [cy, cz] = [y + 0.018 + Math.floor(i / 3) * 0.118, lz + ((i % 3) - 1) * 0.122];
      k.box(lx + 0.02, cy, cz, 0.68, 0.112, 0.116, P.olive, { bevel: 0.006, bottom: true });
      k.box(lx + 0.362, cy + 0.01, cz, 0.006, 0.092, 0.096, P.white, { bottom: true });
      k.detail(() => {
        for (const x of [-0.2, 0.02, 0.24]) k.box(lx + x, cy - 0.002, cz, 0.014, 0.117, 0.12, P.dark, { bottom: true });
      });
      if (i % 2 === 0) k.muzzle([lx + 0.37, cy + 0.055, cz]);
    }
    k.box(lx, y + 0.255, lz, 0.16, 0.004, 0.35, P.team);
  });
  // Its radar on a truck, the control cabin and a truck with rounds.
  truck(k, 0.3, 0.64, 0, (bed) => {
    k.box(-0.2, bed, 0, 0.12, 0.1, 0.15, P.olive, { bevel: 0.01 });
    k.bar([-0.02, bed, 0], [-0.02, bed + 0.3, 0], 0.022, P.dark, 8);
  });
  k.moving('spin', [0.28, 0, 0.64], [1, 1.4], () => k.at(0.3, Y + 0.38, 0.64, 0, () => panel(k, 0.34, 0.2)));
  truck(k, -0.52, 0.66, Math.PI, (bed) => {
    for (let i = 0; i < 4; i++) k.box(-0.06, bed + (i >> 1) * 0.062, (i % 2 ? 1 : -1) * 0.04, 0.38, 0.058, 0.072, i ? P.olive : P.sand);
  });
  k.box(0.78, Y, 0.3, 0.24, 0.19, 0.34, P.steelOlive);
  roofUnit(k, 0.78, Y + 0.19, 0.24, 0.1);
  antennas(k, 0.74, Y + 0.19, 0.4, 3);
  sandbags(k, [[0.9, 0.9], [0.6, 0.9]], 3);
  crates(k, 0.46, 0.2, 0.3);
  flagSmallAt(k, -0.92, 0.86);
  floodlight(k, 0.86, -0.82, 0.6, 2.4, Y, 0.6);
  k.fire([lx, Y + 0.3, lz], 0.28);
  k.fire([0.3, Y + 0.18, 0.64], 0.2);
}

export function samLong(k: Kit): void {
  pad(k, 2, 2, P.gravel);
  line(k, 0, 0.6, 1.8, 0.52, P.asphalt);
  baskets(k, [[-0.88, 0.2], [-0.88, -0.88], [0.88, -0.88], [0.88, 0.2]], 0.18);
  // Two launchers with their long tubes stood upright: this is what tells it from the smaller battery.
  const upright = (x: number, z: number, turned: boolean) => {
    const tube = (i: number, y0: number, h: number): readonly [number, number, number, number] => [x + (i % 2 ? 0.062 : -0.062), z + (i > 1 ? 0.062 : -0.062), y0, h];
    const tubes = () => {
      for (let i = 0; i < 4; i++) {
        const [tx, tz, y0, h] = tube(i, Y + 0.12, 0.92);
        k.cylinder(tx, y0, tz, 0.056, h, P.olive, k.level > 1 ? 6 : 12);
        if (k.level < 2) {
          k.cylinder(tx, y0 + h, tz, 0.05, 0.014, P.white, 12);
          for (const f of [0.12, 0.5, 0.86]) k.cylinder(tx, y0 + h * f, tz, 0.061, 0.02, P.dark, 10);
        }
      }
      k.box(x, Y + 0.62, z, 0.255, 0.05, 0.255, P.team, { bottom: true });
    };
    k.box(x, Y + 0.03, z, 0.34, 0.06, 0.3, P.dark, { bevel: 0.01 });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      k.box(x + sx * 0.22, Y, z + sz * 0.17, 0.08, 0.03, 0.08, P.bare);
      k.box(x + sx * 0.19, Y + 0.03, z + sz * 0.15, 0.08, 0.04, 0.05, P.dark);
    }
    if (!turned) {
      k.box(x, Y + 0.09, z, 0.28, 0.03, 0.28, P.olive);
      tubes();
    }
    else {
      k.moving('yaw', [x, 0, z], [], () => k.box(x, Y + 0.09, z, 0.28, 0.03, 0.28, P.olive));
      k.gunPart = k.moving('gun', [x, Y + 0.12, z], [1, x, z], () => {
        tubes();
        for (let i = 0; i < 4; i++) k.muzzle([x + (i % 2 ? 0.062 : -0.062), Y + 1.06, z + (i > 1 ? 0.062 : -0.062)]);
      });
    }
  };
  upright(-0.46, -0.42, true);
  upright(0.12, -0.42, false);
  // The big radar on its own mast.
  k.box(0.62, Y, -0.42, 0.26, 0.05, 0.26, P.concrete);
  lattice(k, 0.62, Y + 0.05, -0.42, 0.5, 0.17, 0.12, 4, P.olive, 0.014);
  k.box(0.62, Y + 0.54, -0.42, 0.16, 0.05, 0.16, P.dark);
  k.moving('spin', [0.62, 0, -0.42], [1, 0.9], () => k.at(0.62, Y + 0.585, -0.42, 0, () => panel(k, 0.5, 0.36)));
  // Command truck, one with spare tubes, the power truck.
  truck(k, -0.5, 0.52, 0, (bed) => {
    k.box(-0.08, bed, 0, 0.36, 0.15, 0.16, P.steelOlive);
    antennas(k, -0.18, bed + 0.15, 0, 2);
  });
  truck(k, 0.42, 0.52, 0, (bed) => {
    for (const s of [-1, 1]) k.bar([-0.28, bed + 0.05, s * 0.052], [0.1, bed + 0.05, s * 0.052], 0.05, P.olive, k.level > 1 ? 6 : 10);
  });
  for (const x of [-0.46, 0.38]) sandbags(k, [[x - 0.2, 0.88], [x + 0.2, 0.88]], 3);
  crates(k, 0.68, 0.06, 0.2);
  drums(k, -0.74, 0.02, 4, P.olive);
  k.pipe([[-0.4, Y + 0.012, 0.42], [-0.2, Y + 0.012, 0.0], [0.4, Y + 0.012, -0.1], [0.6, Y + 0.012, -0.3]], 0.01, P.black, 4);
  flagSmallAt(k, -0.92, 0.86);
  floodlight(k, 0.88, 0.76, 0.6, 2.4, Y, 0.6);
  k.fire([-0.46, Y + 0.5, -0.42], 0.26);
  k.fire([0.62, Y + 0.4, -0.42], 0.22);
  k.fire([-0.5, Y + 0.16, 0.52], 0.2);
}

export function forwardBase(k: Kit): void {
  pad(k, 3, 2, P.gravel);
  // Baskets all round with one gate, a strip of steel matting to land on, tents, a net over the works.
  baskets(k, [[-0.3, 0.9], [-1.4, 0.9], [-1.4, -0.9], [1.4, -0.9], [1.4, 0.9], [0.86, 0.9]], 0.19);
  line(k, -0.82, 0.34, 0.96, 0.9, P.plate);
  k.detail(() => {
    for (let i = 1; i < 6; i++) line(k, -0.82, -0.11 + i * 0.15, 0.94, 0.006, P.dark, Y + 0.002);
  });
  stencil(k, 'plusH', [-1.18, Y + 0.013, 0.7], [0.72, 0, 0], [0, 0, -0.72], P.mark, 0.125, 0.25);
  jet(k, -0.44, 0.5, -Math.PI / 2, P.grey);
  for (const [x, z, w] of [[-1.0, -0.58, 0.56], [-0.32, -0.58, 0.56], [-0.32, -0.24, 0.44]] as const) tent(k, x, z, w, 0.27, 0.2);
  // Workshop under a tarpaulin arch: vehicles come out of it to the front.
  const [wx, wz, r] = [0.44, -0.42, 0.42];
  const n = k.level > 1 ? 6 : 10;
  for (let i = 0; i < n; i++) {
    const at = (j: number, rr: number): readonly [number, number] => [wx + Math.cos(Math.PI * (1 - j / n)) * rr, Y + Math.sin(Math.PI * (1 - j / n)) * rr * 1.02];
    const [[ax, ay], [bx, by]] = [at(i, r), at(i + 1, r)];
    const [[cx, cy], [dx, dy]] = [at(i, r - 0.02), at(i + 1, r - 0.02)];
    k.poly([[ax, ay, wz + 0.4], [bx, by, wz + 0.4], [bx, by, wz - 0.4], [ax, ay, wz - 0.4]], i === 4 || i === 5 ? P.team : P.canvas);
    k.poly([[dx, dy, wz + 0.4], [cx, cy, wz + 0.4], [cx, cy, wz - 0.38], [dx, dy, wz - 0.38]], P.dark);
    k.poly([[cx, cy, wz + 0.4], [dx, dy, wz + 0.4], [bx, by, wz + 0.4], [ax, ay, wz + 0.4]], P.bagDark);
    k.poly([[wx, Y, wz - 0.4], [ax, ay, wz - 0.4], [bx, by, wz - 0.4]], P.canvas);
    k.poly([[wx, Y, wz - 0.38], [dx, dy, wz - 0.38], [cx, cy, wz - 0.38]], P.black);
  }
  k.box(wx - 0.02, Y + 0.34, wz, 0.2, 0.014, 0.05, P.lamp);
  k.bar([wx, Y + 0.35, wz], [wx, Y + 0.41, wz], 0.008, P.dark);
  k.lamp([wx, Y + 0.24, wz + 0.2], 0.9);
  // Command cabin, mast and dish, fuel bladders in their own ring, stores.
  container(k, 1.1, -0.64, 0, P.sand);
  container(k, 1.1, -0.4, 0, P.team);
  antennas(k, 1.0, Y + 0.2, -0.66, 3);
  lattice(k, 1.24, Y, -0.12, 0.95, 0.12, 0.05, 6, P.galvanised, 0.009);
  k.box(1.24, Y + 0.94, -0.12, 0.024, 0.03, 0.024, P.beacon);
  k.bar([0.98, Y, -0.1], [0.98, Y + 0.12, -0.1], 0.02, P.grey, 6);
  k.at(1.0, Y + 0.2, -0.1, -0.6, () => dish(k, 0.14, P.pale, 0.7));
  for (const z of [0.26, 0.52]) k.box(1.14, Y, z, 0.36, 0.07, 0.2, P.bagDark, { bevel: 0.03 });
  crates(k, -0.14, 0.1, 0.2);
  crates(k, 1.06, 0.74, 0);
  sandbags(k, [[-0.28, 0.72], [-0.06, 0.72]], 4);
  flagPole(k, -0.12, 0.42, Y, 0.95);
  floodlight(k, -1.28, -0.24, 0.65, -0.6);
  floodlight(k, 1.26, 0.74, 0.65, 2.4);
  k.fire([wx, Y + 0.36, wz], 0.3);
  k.fire([-0.9, Y + 0.16, -0.58], 0.24);
  k.fire([1.14, Y + 0.08, 0.4], 0.2);
}

// ---------------------------------------------------------------------------
// On the water: y = 0 is the surface, and a deck stands at 0.18.
// ---------------------------------------------------------------------------

const DECK = 0.18;

/** Concrete deck on piles. */
function pier(k: Kit, x: number, z: number, w: number, d: number): void {
  k.box(x, 0.02, z, w, 0.16, d, P.concrete, { bevel: 0.012, bottom: true, top: P.slab });
  const [nx, nz] = [Math.max(1, Math.round(w / 0.5)), Math.max(1, Math.round(d / 0.5))];
  for (let i = 0; i <= nx; i++)
    for (let j = 0; j <= nz; j++) {
      if (i && j && i < nx && j < nz) continue;
      const [px, pz] = [x + (i / nx - 0.5) * (w - 0.12), z + (j / nz - 0.5) * (d - 0.12)];
      k.bar([px, -2, pz], [px, 0.05, pz], 0.04, P.concreteDark, k.level ? 5 : 8);
    }
}

/** A grey warship moored with its bow to +Z, `s` tiles long. */
function moored(k: Kit, x: number, z: number, s: number, tanker = false): void {
  k.at(x, 0, z, 0, () => {
    const hull: readonly (readonly [number, number])[] = [[-0.5, 0.075], [-0.44, 0.09], [0.2, 0.09], [0.38, 0.055], [0.5, 0.0]];
    const side = tanker ? P.dark : P.grey;
    const [low, high] = [-0.12, 0.13];
    const rim = [...hull.map(([l, b]) => [l, b] as const), ...[...hull].reverse().slice(1).map(([l, b]) => [l, -b] as const)];
    const at = (i: number, y: number, narrow: number): P3 => [rim[i % rim.length][1] * s * narrow, y, rim[i % rim.length][0] * s];
    for (let i = 0; i < rim.length; i++) k.poly([at(i, low, 0.7), at(i + 1, low, 0.7), at(i + 1, high, 1), at(i, high, 1)], i === rim.length - 1 ? P.dark : side);
    k.poly(rim.map((_, i) => at(i, high, 1)), tanker ? P.red : P.panelDark);
    k.poly(rim.map((_, i) => at(i, low, 0.7)).reverse(), P.dark);
    if (tanker) {
      k.box(0, high, -0.38 * s, 0.13 * s, 0.17, 0.12 * s, P.white, { bevel: 0.01 });
      k.box(0, high + 0.17, -0.37 * s, 0.17 * s, 0.05, 0.07 * s, P.glass);
      k.box(0, high + 0.22, -0.37 * s, 0.18 * s, 0.015, 0.08 * s, P.team);
      k.cylinder(0, high + 0.17, -0.42 * s, 0.03, 0.12, P.team, 8);
      k.bar([0, high + 0.03, -0.28 * s], [0, high + 0.03, 0.34 * s], 0.014, P.pale, 6);
      for (const t of [-0.12, 0.12]) k.bar([0, high, t * s], [0, high + 0.2, t * s], 0.012, P.yellow, 6);
      return;
    }
    k.box(0, high, 0.06 * s, 0.13 * s, 0.09, 0.2 * s, P.grey, { bevel: 0.014 });
    k.box(0, high + 0.09, 0.09 * s, 0.11 * s, 0.05, 0.09 * s, P.glass);
    k.box(0, high + 0.14, 0.08 * s, 0.12 * s, 0.014, 0.12 * s, P.team);
    k.box(0, high, -0.16 * s, 0.11 * s, 0.1, 0.12 * s, P.grey, { bevel: 0.014 });
    k.bar([0, high + 0.14, 0.05 * s], [0, high + 0.38, 0.03 * s], 0.014, P.dark, 6, 0.006);
    k.box(0, high + 0.27, 0.04 * s, 0.1, 0.02, 0.02, P.dark, { bottom: true });
    k.box(0, high, 0.27 * s, 0.05 * s, 0.04, 0.06 * s, P.grey, { bevel: 0.012 });
    k.bar([0, high + 0.025, 0.29 * s], [0, high + 0.035, 0.37 * s], 0.008, P.dark, 6);
    line(k, 0, -0.34 * s, 0.13 * s, 0.16 * s, P.asphalt, high + 0.003);
  });
}

export function navalBase(k: Kit): void {
  pier(k, 0, -1.12, 2.94, 0.7);
  pier(k, -1.2, 0.32, 0.54, 2.3);
  pier(k, 1.2, 0.32, 0.54, 2.3);
  k.at(0, DECK - Y, 0, 0, () => {
    // Headquarters with its look-out, stores beside it.
    const roof = block(k, -0.9, -1.14, 0.96, 0.46, 0.52, P.concrete, P.team);
    sides(k, -0.9, -1.14, 0.96, 0.52, (len, side) => {
      for (let f = 0; f < 2; f++) if (side || f) windows(k, 0, Y + 0.1 + f * 0.2, len * 0.88, side % 2 ? 3 : 5, 0.1, 0.1);
      if (side === 0) {
        door(k, 0);
        for (const s of [-1, 1]) windows(k, s * 0.29, Y + 0.1, 0.3, 2, 0.1, 0.1);
      }
    });
    k.lathe(-1.14, -1.16, [[0.12, roof], [0.1, roof + 0.3], [0.17, roof + 0.36], [0.17, roof + 0.38]], P.plaster, 10);
    k.lathe(-1.14, -1.16, [[0.15, roof + 0.38], [0.18, roof + 0.5]], P.glass, 10);
    k.lathe(-1.14, -1.16, [[0.2, roof + 0.5], [0.21, roof + 0.53], [0.21, roof + 0.53], [0, roof + 0.56]], P.team, 10);
    k.bar([-1.14, roof + 0.55, -1.16], [-1.14, roof + 0.66, -1.16], 0.016, P.dark, 6);
    k.moving('spin', [-1.14, 0, -1.16], [1, 1.8], () => k.box(-1.14, roof + 0.66, -1.16, 0.3, 0.045, 0.03, P.white, { bottom: true }));
    roofUnit(k, -0.74, roof, -1.12, 0.14);
    antennas(k, -0.7, roof, -1.28, 4);
    // Two boat pens: roofed berths a bomb must first come through.
    const pens = block(k, 0.66, -1.14, 1.5, 0.44, 0.56, P.concreteDark, P.gravel);
    k.box(0.66, pens - 0.02, -1.14, 1.4, 0.06, 0.48, P.concrete, { bevel: 0.03 });
    k.at(0.66, 0, -0.862, 0, () => {
      for (const s of [-1, 1]) rollDoor(k, s * 0.38, 0.5, 0.32);
      wallLamp(k, 0, Y + 0.38, 0.8);
    });
    hazardGround(k, 0.66, -0.81, 1.3, 0.05);
    // Coast launchers on the east pier, stores and a crane on the west one.
    for (const z of [0.1, 0.62])
      truck(k, 1.22, z, Math.PI / 2, (bed) => {
        for (const s of [-1, 1]) k.bar([-0.27, bed + 0.04, s * 0.045], [0.12, bed + 0.12, s * 0.045], 0.042, P.olive, k.level > 1 ? 6 : 10);
      }, P.olive);
    lattice(k, -1.3, Y, 0.34, 0.5, 0.16, 0.13, 4, P.yellow, 0.012);
    k.moving('slew', [-1.3, 0, 0.34], [0.5, 0.25, 0, 0], () => {
      const y = Y + 0.5;
      k.box(-1.3, y, 0.34, 0.16, 0.09, 0.16, P.yellow);
      k.bar([-1.26, y + 0.06, 0.34], [-0.72, y + 0.3, 0.34], 0.022, P.yellow, 6, 0.012);
      k.bar([-1.36, y + 0.08, 0.34], [-1.32, y + 0.24, 0.34], 0.012, P.yellow, 6);
      k.bar([-1.32, y + 0.24, 0.34], [-0.72, y + 0.3, 0.34], 0.005, P.black, 3);
      k.bar([-0.73, y + 0.3, 0.34], [-0.73, y - 0.06, 0.34], 0.005, P.black, 3);
      k.box(-1.42, y + 0.01, 0.34, 0.1, 0.09, 0.13, P.concrete);
    });
    container(k, -1.26, 0.86, Math.PI / 2, P.team);
    crates(k, -1.12, -0.16, 0.2);
    drums(k, -1.3, -0.4, 4);
    crates(k, 1.1, 1.1, 0.4);
    flagPole(k, -1.36, 1.36, Y, 0.95);
    floodlight(k, -1.02, 1.38, 0.8, 2.4);
    floodlight(k, 1.38, 1.36, 0.8, 2.4);
    for (const x of [-0.97, 0.97]) for (const z of [-0.2, 0.4, 1.0]) k.cylinder(x, Y, z, 0.026, 0.055, P.dark, 8, 0.032);
  });
  moored(k, -0.76, 0.36, 1.7);
  k.detail(() => {
    for (const [z0, z1] of [[-0.2, -0.3], [1.0, 0.86]]) k.bar([-0.97, 0.22, z0], [-0.88, 0.14, z1], 0.006, P.bag, 3);
    for (let i = 0; i < 6; i++) for (const x of [-0.92, 0.92]) k.box(x, -0.04, -0.6 + i * 0.38, 0.03, 0.2, 0.12, P.black, { bottom: true });
  });
  k.fire([-0.9, DECK + 0.46, -1.1], 0.3);
  k.fire([0.66, DECK + 0.44, -1.1], 0.3);
  k.fire([-0.76, 0.24, 0.3], 0.2);
}

export function fleetAnchorage(k: Kit): void {
  // A floating pier of steel barges with a store ship alongside: a harbour that came by sea.
  const barge = (x: number, z: number, w: number, d: number) => {
    k.box(x, -0.14, z, w, 0.32, d, P.plate, { bevel: 0.012, bottom: true, top: P.slab });
    k.box(x, 0.1, z, w + 0.02, 0.05, d + 0.02, P.yellow, { bottom: true });
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.bar([x + sx * (w / 2 - 0.06), -2, z + sz * (d / 2 - 0.06)], [x + sx * (w / 2 - 0.06), 0.62, z + sz * (d / 2 - 0.06)], 0.035, P.grey, 8);
  };
  barge(-0.98, -1.1, 0.94, 0.66);
  barge(0, -1.1, 0.96, 0.66);
  barge(0.98, -1.1, 0.94, 0.66);
  barge(1.12, -0.06, 0.62, 1.3);
  barge(1.12, 1.02, 0.62, 0.76);
  k.at(0, DECK - Y, 0, 0, () => {
    // Launcher for air defence on the corner barge.
    const [lx, lz, y] = [1.12, 1.0, Y + 0.24];
    k.lathe(lx, lz, [[0.2, Y], [0.17, Y + 0.08], [0.17, Y + 0.08], [0, Y + 0.08]], P.bare, 14);
    k.moving('yaw', [lx, 0, lz], [], () => {
      k.box(lx, Y + 0.08, lz, 0.22, 0.05, 0.24, P.grey, { bevel: 0.01 });
      for (const s of [-1, 1]) k.box(lx - 0.02, Y + 0.13, lz + s * 0.11, 0.12, 0.14, 0.025, P.grey);
    });
    k.gunPart = k.moving('gun', [lx, y, lz], [1, lx, lz], () => {
      k.bar([lx, y, lz - 0.12], [lx, y, lz + 0.12], 0.024, P.dark, 8);
      for (let i = 0; i < 4; i++) {
        const [cy, cz] = [y - 0.02 + (i >> 1) * 0.09, lz + (i % 2 ? 0.05 : -0.05)];
        k.box(lx + 0.02, cy, cz, 0.42, 0.084, 0.092, P.pale, { bevel: 0.006, bottom: true });
        k.box(lx + 0.232, cy + 0.01, cz, 0.006, 0.064, 0.072, P.red, { bottom: true });
        k.muzzle([lx + 0.24, cy + 0.04, cz]);
      }
      k.box(lx, y + 0.155, lz, 0.12, 0.004, 0.19, P.team);
    });
    // Control tower of cabins, its radar and dome.
    container(k, -1.08, -1.2, 0, P.pale);
    container(k, -1.08, -0.94, 0, P.team);
    k.box(-1.08, Y + 0.18, -1.07, 0.42, 0.2, 0.36, P.panel, { bevel: 0.01 });
    k.box(-1.08, Y + 0.38, -1.07, 0.36, 0.12, 0.3, P.glass);
    k.box(-1.08, Y + 0.5, -1.07, 0.44, 0.03, 0.38, P.team);
    k.bar([-1.18, Y + 0.52, -1.07], [-1.18, Y + 0.62, -1.07], 0.016, P.dark, 6);
    k.moving('spin', [-1.18, 0, -1.07], [1, 1.6], () => k.at(-1.18, Y + 0.6, -1.07, 0, () => panel(k, 0.26, 0.14)));
    radome(k, -0.96, Y + 0.6, -1.07, 0.1);
    k.lathe(-0.96, -1.07, [[0.07, Y + 0.52], [0.09, Y + 0.57]], P.pale, 10);
    // Stores for a fleet: containers two high, ammunition, fuel hoses, a gantry.
    for (let i = 0; i < 3; i++) container(k, -0.12 + (i % 2) * 0.02, -1.32 + i * 0.2, 0, [P.sand, P.team, P.steelBlue][i]);
    k.at(0, 0.18, 0, 0, () => container(k, -0.12, -1.22, 0, P.pale));
    for (const x of [0.56, 1.3]) for (const z of [-1.32, -0.88]) k.bar([x, Y, z], [x, Y + 0.52, z], 0.022, P.yellow, 6);
    for (const z of [-1.32, -0.88]) k.box(0.93, Y + 0.5, z, 0.8, 0.045, 0.04, P.yellow, { bottom: true });
    k.box(0.86, Y + 0.54, -1.1, 0.1, 0.05, 0.5, P.yellow, { bottom: true });
    k.bar([0.86, Y + 0.54, -1.1], [0.86, Y + 0.2, -1.1], 0.005, P.black, 3);
    container(k, 0.9, -1.1, 0, P.orange);
    for (const z of [-0.5, -0.26, -0.02]) k.bar([1.0, Y + 0.05, z], [1.3, Y + 0.05, z], 0.046, P.white, 10);
    k.pipe([[1.28, Y + 0.02, 0.1], [1.0, Y + 0.02, 0.24], [0.84, Y + 0.02, 0.24]], 0.014, P.black, 4);
    crates(k, 1.16, 0.38, 0.2);
    flagPole(k, -0.62, -0.84, Y, 0.95);
    floodlight(k, 0.42, -0.86, 0.75, 2.0);
    floodlight(k, 1.36, 0.52, 0.75, 2.6);
    k.lamp([-1.08, Y + 0.44, -0.86], 0.8);
  });
  moored(k, -1.02, 0.42, 1.95, true);
  // Mooring buoys at the free corners.
  for (const [x, z] of [[-0.5, 1.36], [-0.5, -0.5]] as const) {
    k.lathe(x, z, [[0.0, -0.1], [0.08, -0.04], [0.09, 0.04], [0.03, 0.1], [0.02, 0.2], [0, 0.2]], P.orange, 10);
    k.box(x, 0.19, z, 0.02, 0.025, 0.02, P.beacon);
  }
  k.fire([-1.08, DECK + 0.34, -1.0], 0.26);
  k.fire([0.1, DECK + 0.22, -1.1], 0.26);
  k.fire([-1.02, 0.22, 0.2], 0.24);
}
