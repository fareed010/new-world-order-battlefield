/** Models of the base buildings: construction, power, production, refining, research. Fronts face +Z. */

import type { Kit, P3 } from './kit';
import { hullOnStands } from './modelsLife';
import {
  PAD,
  PAINT as P,
  antennas,
  barrier,
  block,
  cab,
  container,
  crates,
  digits,
  dish,
  door,
  drums,
  fence,
  flagPole,
  floodlight,
  hazardGround,
  hvac,
  ladder,
  lattice,
  line,
  pad,
  rail,
  railRing,
  rollDoor,
  roofUnit,
  sandbags,
  sides,
  sign,
  stair,
  stencil,
  tank,
  vent,
  wallLamp,
  window3,
  windows,
} from './props';

const Y = PAD;

/** Gabled shed along X: walls, ridge vents and roof sheets with an overhang. Returns the ridge height. */
export function shed(k: Kit, x: number, z: number, w: number, d: number, eave: number, rise: number, wall: typeof P.steel, roof: typeof P.steel): number {
  const [x0, x1, z0, z1] = [x - w / 2, x + w / 2, z - d / 2, z + d / 2];
  const e = Y + eave;
  const top = e + rise;
  k.poly([[x0, Y, z1], [x1, Y, z1], [x1, e, z1], [x0, e, z1]], wall);
  k.poly([[x1, Y, z0], [x0, Y, z0], [x0, e, z0], [x1, e, z0]], wall);
  k.poly([[x1, Y, z1], [x1, Y, z0], [x1, e, z0], [x1, top, z], [x1, e, z1]], wall);
  k.poly([[x0, Y, z0], [x0, Y, z1], [x0, e, z1], [x0, top, z], [x0, e, z0]], wall);
  const [ox, oz] = [0.035, 0.05];
  const drop = (rise * oz) / (d / 2);
  for (const s of [1, -1]) {
    const a: P3 = [x - s * (w / 2 + ox), e - drop, z + s * (d / 2 + oz)];
    const b: P3 = [x + s * (w / 2 + ox), e - drop, z + s * (d / 2 + oz)];
    const c: P3 = [x + s * (w / 2 + ox), top, z];
    const f: P3 = [x - s * (w / 2 + ox), top, z];
    const up = (p: P3): P3 => [p[0], p[1] + 0.022, p[2]];
    k.poly([a, b, c, f].map(up), roof);
    k.poly([a, b, up(b), up(a)], P.team);
    k.poly([b, c, up(c), up(b)], P.dark);
    k.poly([f, a, up(a), up(f)], P.dark);
  }
  k.box(x, top - 0.01, z, w * 0.98, 0.05, 0.1, P.dark, { bevel: 0.012 });
  return top + 0.04;
}

export function constructionYard(k: Kit): void {
  pad(k, 3, 3);
  // Fabrication hall across the back.
  const ridge = shed(k, -0.28, -0.88, 2.2, 1.0, 0.74, 0.2, P.steelTan, P.steelRoof);
  k.at(-0.28, 0, -0.38, 0, () => {
    k.box(0.42, Y, 0.004, 0.72, 0.56, 0.01, P.hall);
    rollDoor(k, 0.42, 0.72, 0.56, 'raised');
    k.box(-0.62, Y, 0.004, 0.86, 0.56, 0.01, P.hall);
    for (const x of [-1.05, -0.62, -0.19]) k.box(x, Y, 0.02, 0.05, 0.62, 0.05, P.yellow);
    k.box(-0.62, Y + 0.56, 0.02, 0.92, 0.06, 0.05, P.team);
    digits(k, '01', 0.42, Y + 0.635, 0.1, P.markBlack);
    wallLamp(k, 0.05, Y + 0.66, 0.8);
    wallLamp(k, -0.62, Y + 0.66, 0.7);
  });
  // Half-built vehicle frame in the open bay.
  k.box(-0.9, Y + 0.05, -0.5, 0.5, 0.05, 0.26, P.rust);
  k.box(-0.95, Y + 0.1, -0.5, 0.2, 0.12, 0.22, P.red);
  for (let i = 0; i < 4; i++) vent(k, -1.1 + i * 0.52, ridge - 0.02, -0.88, 0.05, 0.05);
  sides(k, -0.28, -0.88, 2.2, 1.0, (len, side) => {
    if (side === 0) return;
    windows(k, 0, Y + 0.52, len * 0.86, side === 2 ? 7 : 3, 0.2, 0.1, 3);
    if (side !== 2) return;
    k.detail(() => {
      for (let i = 0; i < 9; i++) k.box(-1 + i * 0.25, Y, 0.012, 0.022, 0.74, 0.024, P.dark);
    });
  });

  // Control tower on the corner.
  k.box(1.14, Y, -0.96, 0.46, 0.95, 0.5, P.panel, { bevel: 0.012 });
  sides(k, 1.14, -0.96, 0.46, 0.5, (len, side) => {
    if (side === 0) door(k, 0);
    for (const y of [0.3, 0.58]) if (side !== 1) windows(k, 0, Y + y, len * 0.8, 2, 0.13, 0.12);
    k.box(0, Y + 0.84, 0.004, len + 0.012, 0.05, 0.01, P.team);
  });
  k.box(1.14, Y + 0.95, -0.96, 0.58, 0.04, 0.62, P.concreteDark);
  k.box(1.14, Y + 0.99, -0.96, 0.44, 0.2, 0.48, P.glass);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(1.14 + sx * 0.22, Y + 0.99, -0.96 + sz * 0.24, 0.025, 0.2, 0.025, P.pale);
  k.box(1.14, Y + 1.19, -0.96, 0.56, 0.045, 0.6, P.pale, { bevel: 0.012 });
  railRing(k, 1.14, Y + 0.99, -0.96, 0.57, 0.61, 0.07);
  antennas(k, 1.02, Y + 1.23, -1.06, 4);
  k.box(1.28, Y + 1.23, -0.8, 0.03, 0.03, 0.03, P.beacon);

  // Travelling gantry crane over the yard.
  const [gx, gz, gy] = [-0.1, 0.62, Y + 1.04];
  for (const s of [-1, 1]) line(k, gx + s * 1.14, 0.62, 0.05, 1.5, P.bare);
  k.moving('slew', [gx - 60, 0, 0], [0.0045, 0.25, 0], () => {
    for (const sx of [-1, 1]) {
      const x = gx + sx * 1.14;
      for (const sz of [-1, 1]) k.bar([x, Y + 0.06, gz + sz * 0.26], [x, gy, gz + sz * 0.08], 0.028, P.yellow);
      k.box(x, Y + 0.03, gz, 0.07, 0.05, 0.66, P.yellow);
      k.bar([x, Y + 0.45, gz + 0.19], [x, Y + 0.45, gz - 0.19], 0.018, P.yellow);
      for (const sz of [-0.25, 0.25]) k.box(x, Y, gz + sz, 0.05, 0.06, 0.08, P.dark);
    }
    for (const sz of [-0.09, 0.09]) k.box(gx, gy, gz + sz, 2.42, 0.1, 0.045, P.yellow);
    cab(k, gx + 0.92, gy - 0.17, gz + 0.17, 0.16, 0.18, 0.13);
    k.box(gx - 0.35, gy + 0.09, gz, 0.26, 0.07, 0.26, P.dark);
    for (const s of [-0.04, 0.04]) k.bar([gx - 0.35 + s, gy + 0.1, gz], [gx - 0.35 + s, Y + 0.5, gz], 0.004, P.black);
    k.box(gx - 0.35, Y + 0.44, gz, 0.13, 0.07, 0.05, P.yellow);
    // Slung precast wall panel.
    for (const s of [-1, 1]) k.bar([gx - 0.35, Y + 0.45, gz], [gx - 0.35 + s * 0.24, Y + 0.34, gz], 0.004, P.black);
    k.box(gx - 0.35, Y + 0.14, gz, 0.56, 0.2, 0.05, P.panel);
    k.detail(() => {
      for (let i = 0; i < 11; i++) k.box(gx - 1.05 + i * 0.21, gy + 0.03, gz + 0.115, 0.012, 0.04, 0.006, P.dark);
    });
  });

  // Laydown yard.
  container(k, 1.18, -0.2, 0, P.steelBlue);
  container(k, 1.18, 0.02, 0, P.team);
  k.at(0, 0.21, 0, 0, () => container(k, 1.18, -0.19, 0.04, P.rust));
  for (let r = 0; r < 3; r++) for (let i = 0; i < 4 - r; i++) k.bar([0.45 + i * 0.09 + r * 0.045, Y + 0.045 + r * 0.075, 0.55], [0.45 + i * 0.09 + r * 0.045, Y + 0.045 + r * 0.075, 1.15], 0.042, P.concrete, 10);
  for (let i = 0; i < 4; i++) k.box(-0.8, Y + i * 0.05, 1.05, 0.7, 0.035, 0.32, i % 2 ? P.panel : P.concrete);
  for (let i = 0; i < 5; i++) k.box(-0.1, Y + i * 0.0125, 0.18, 0.62, 0.012, 0.02 + i * 0.03, P.rust);
  crates(k, 1.15, 0.5, 0.3);
  drums(k, 1.3, 0.78, 4, P.grey);
  hazardGround(k, 0.14, -0.24, 0.76, 0.06);
  // Cement silos.
  for (const z of [1.02, 1.28]) {
    k.lathe(1.2, z, [[0.02, Y + 0.12], [0.1, Y + 0.26], [0.1, Y + 0.72], [0.1, Y + 0.72], [0, Y + 0.77]], P.pale, 14);
    for (const a of [0.8, 2.4, 3.9, 5.5]) k.bar([1.2 + Math.cos(a) * 0.09, Y, z + Math.sin(a) * 0.09], [1.2 + Math.cos(a) * 0.09, Y + 0.3, z + Math.sin(a) * 0.09], 0.01, P.bare);
  }
  k.pipe([[1.2, Y + 0.76, 1.02], [1.2, Y + 0.86, 1.02], [1.2, Y + 0.86, 1.28], [1.2, Y + 0.76, 1.28]], 0.014, P.galvanised);
  flagPole(k, 0.72, 1.38, Y, 1.0);
  floodlight(k, -1.4, 1.38, 0.95, 2.4);
  floodlight(k, 1.41, 1.42, 0.9, -2.5);
  fence(k, [[-1.44, -0.3], [-1.44, 1.44], [-0.75, 1.44]]);
  k.fire([-0.6, ridge - 0.1, -0.7], 0.34);
  k.fire([1.14, Y + 1.0, -0.9], 0.24);
  k.fire([-0.4, Y + 0.2, 0.9], 0.24);
}

export function powerPlant(k: Kit): void {
  pad(k, 2, 2);
  // Hyperbolic cooling tower on raking legs.
  const [cx, cz] = [-0.47, -0.46];
  const shell = (r: number, y: number): readonly [number, number] => [r, Y + y];
  k.lathe(cx, cz, [shell(0.43, 0.09), shell(0.375, 0.28), shell(0.315, 0.52), shell(0.285, 0.75), shell(0.283, 0.9), shell(0.3, 1.08), shell(0.315, 1.17)], P.concrete, 28);
  k.lathe(cx, cz, [shell(0.315, 1.17), shell(0.325, 1.17), shell(0.325, 1.2), shell(0.325, 1.2), shell(0.3, 1.2), shell(0.3, 1.2), shell(0.285, 1.05)], P.concreteDark, 28);
  k.lathe(cx, cz, [shell(0.291, 0.86), shell(0.289, 0.95)], P.team, 28);
  k.cylinder(cx, Y, cz, 0.44, 0.03, P.concreteDark, 24);
  k.cylinder(cx, Y + 0.03, cz, 0.37, 0.05, P.black, 20);
  for (let i = 0; i < 16; i++) {
    const [a, b] = [(i / 16) * Math.PI * 2, ((i + (i % 2 ? 0.7 : -0.7)) / 16) * Math.PI * 2];
    k.bar([cx + Math.cos(a) * 0.435, Y + 0.02, cz + Math.sin(a) * 0.435], [cx + Math.cos(b) * 0.425, Y + 0.1, cz + Math.sin(b) * 0.425], 0.011, P.concrete);
  }
  k.chimney([cx, Y + 1.16, cz], 0.3, true);
  k.at(cx, 0, cz, 0.75, () => k.at(0, 0, 0.33, 0, () => ladder(k, 0, Y + 0.1, Y + 1.18)));

  // Turbine hall.
  const roof = block(k, 0.42, 0.34, 1.0, 0.52, 0.86, P.steelBlue, P.team);
  sides(k, 0.42, 0.34, 1.0, 0.86, (len, side) => {
    k.box(0, Y, 0.008, len + 0.016, 0.1, 0.016, P.concreteDark);
    if (side === 0) {
      rollDoor(k, -0.24, 0.32, 0.3);
      door(k, 0.14);
      windows(k, 0.32, Y + 0.17, 0.24, 1, 0.18, 0.1);
      wallLamp(k, 0.02, Y + 0.44, 0.7);
    }
    windows(k, 0, Y + 0.37, len * 0.9, side % 2 ? 4 : 5, 0.14, 0.085, 3);
    if (side === 3) sign(k, 'highVoltage', 0, Y + 0.2, 0.36);
  });
  k.onRoof(() => k.box(0.42, roof, 0.34, 0.7, 0.13, 0.26, P.steelRoof, { bevel: 0.02 }));
  sides(k, 0.42, 0.34, 0.7, 0.26, (len, side) => {
    if (side % 2 === 0) k.onRoof(() => windows(k, 0, roof + 0.035, len * 0.92, 6, 0.09, 0.06, 1));
  });
  hvac(k, 0.72, roof, 0.64, 0.14);
  roofUnit(k, 0.14, roof, 0.64, 0.12);
  for (let i = 0; i < 3; i++) vent(k, 0.12 + i * 0.13, roof, 0.05, 0.03, 0.06);

  // Boiler house with twin striped stacks.
  const boiler = block(k, 0.4, -0.52, 0.62, 0.66, 0.5, P.steel, P.dark);
  sides(k, 0.4, -0.52, 0.62, 0.5, (len, side) => {
    if (side === 2 || side === 3) windows(k, 0, Y + 0.45, len * 0.85, 3, 0.12, 0.1);
    k.detail(() => {
      for (const f of [-0.5, -0.17, 0.17, 0.5]) k.box(f * (len - 0.03), Y, 0.01, 0.02, 0.66, 0.02, P.dark);
    });
  });
  for (const x of [0.27, 0.55]) {
    const [r0, r1, base, top] = [0.062, 0.045, boiler, 1.86];
    const n = 7;
    for (let i = 0; i < n; i++) {
      const at = (j: number): readonly [number, number] => [r0 + ((r1 - r0) * j) / n, base + ((top - base) * j) / n];
      k.lathe(x, -0.58, [at(i), at(i + 1)], i > 3 ? (i % 2 ? P.white : P.red) : P.concrete, 14);
    }
    k.lathe(x, -0.58, [[r1, top], [r1 + 0.012, top], [r1 + 0.012, top + 0.03], [r1 + 0.012, top + 0.03], [r1 - 0.012, top + 0.03], [r1 - 0.012, top - 0.05], [0, top - 0.05]], P.dark, 14);
    k.box(x + 0.055, top - 0.02, -0.58, 0.02, 0.02, 0.02, P.beacon);
    k.chimney([x, top + 0.04, -0.58], 0.09);
    k.lathe(x, -0.58, [[0.052, 1.35], [0.095, 1.35], [0.095, 1.36], [0.095, 1.36], [0.05, 1.36]], P.dark, 12);
    k.detail(() => {
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        k.bar([x + Math.cos(a) * 0.09, 1.36, -0.58 + Math.sin(a) * 0.09], [x + Math.cos(a) * 0.09, 1.43, -0.58 + Math.sin(a) * 0.09], 0.003, P.yellow);
      }
    });
  }
  // Pipework from tower to boiler to turbine hall.
  for (const [dy, dz] of [[0, 0], [0.09, 0.07]]) k.pipe([[-0.08, Y + 0.12 + dy, -0.42 + dz], [0.02, Y + 0.12 + dy, -0.42 + dz], [0.02, Y + 0.28 + dy, -0.42 + dz], [0.12, Y + 0.28 + dy, -0.42 + dz]], 0.032, dy ? P.galvanised : P.team, 10);
  k.pipe([[0.5, Y + 0.5, -0.28], [0.5, Y + 0.5, -0.18], [0.5, Y + 0.38, -0.18], [0.5, Y + 0.38, -0.08]], 0.045, P.pale, 10);

  // Transformer yard.
  line(k, -0.52, 0.47, 0.8, 0.86, P.gravel);
  for (const z of [0.26, 0.66]) {
    k.box(-0.6, Y, z, 0.24, 0.05, 0.22, P.concrete);
    k.box(-0.6, Y + 0.05, z, 0.19, 0.2, 0.14, P.olive, { bevel: 0.01 });
    for (const s of [-1, 1]) for (let i = 0; i < 4; i++) k.box(-0.66 + i * 0.04, Y + 0.08, z + s * 0.09, 0.012, 0.14, 0.04, P.grey);
    k.bar([-0.68, Y + 0.31, z], [-0.52, Y + 0.31, z], 0.024, P.olive, 8);
    for (let i = 0; i < 3; i++) k.lathe(-0.66 + i * 0.06, z, [[0.012, Y + 0.24], [0.016, Y + 0.27], [0.009, Y + 0.29], [0.016, Y + 0.31], [0.009, Y + 0.33], [0.014, Y + 0.35], [0, Y + 0.37]], P.copper, 8);
  }
  for (const z of [0.13, 0.8]) {
    lattice(k, -0.84, Y, z, 0.62, 0.07, 0.04, 5, P.galvanised, 0.008);
  }
  k.bar([-0.84, Y + 0.6, 0.1], [-0.84, Y + 0.6, 0.83], 0.014, P.galvanised);
  for (const z of [0.26, 0.46, 0.66]) {
    k.bar([-0.84, Y + 0.6, z], [-0.84, Y + 0.52, z], 0.009, P.copper, 6);
    k.detail(() => {
      k.bar([-0.84, Y + 0.52, z], [-0.62, Y + 0.37, z], 0.003, P.black);
      k.bar([-0.62, Y + 0.36, z], [-0.08, Y + 0.44, z], 0.003, P.black);
    });
  }
  fence(k, [[-0.95, 0.03], [-0.13, 0.03], [-0.13, 0.94], [-0.95, 0.94], [-0.95, 0.03]], Y, 0.22);
  k.at(-0.54, 0, 0.945, 0, () => sign(k, 'highVoltage', 0, Y + 0.09, 0.24));
  floodlight(k, -0.06, 0.94, 0.75, 2.6);
  k.fire([0.42, roof + 0.1, 0.34], 0.34);
  k.fire([0.4, boiler, -0.5], 0.28);
  k.fire([-0.6, Y + 0.25, 0.3], 0.2);
}

export function barracks(k: Kit): void {
  pad(k, 2, 2, P.asphalt);
  // Accommodation block, two storeys, with a wing.
  const roof = block(k, -0.08, -0.6, 1.72, 0.62, 0.62, P.plaster, P.team);
  const wing = block(k, -0.68, 0.06, 0.52, 0.62, 0.7, P.plaster, P.team);
  sides(k, -0.08, -0.6, 1.72, 0.62, (len, side) => {
    k.box(0, Y, 0.006, len + 0.012, 0.09, 0.012, P.concreteDark);
    k.box(0, Y + 0.325, 0.006, len + 0.012, 0.03, 0.012, P.concreteDark);
    const [n, mid, span] = side === 0 ? [5, 0.26, 1.16] : side === 2 ? [8, 0, 1.6] : [2, 0, 0.5];
    windows(k, mid, Y + 0.42, span, n, 0.11, 0.14);
    if (side === 0) {
      door(k, 0.02);
      windows(k, 0.54, Y + 0.13, 0.62, 3, 0.11, 0.14);
      windows(k, -0.2, Y + 0.13, 0.2, 1, 0.11, 0.14);
      wallLamp(k, 0.3, Y + 0.36, 0.7);
    } else windows(k, mid, Y + 0.13, span, n, 0.11, 0.14);
  });
  sides(k, -0.68, 0.06, 0.52, 0.7, (len, side) => {
    if (side === 2) return;
    k.box(0, Y, 0.006, len + 0.012, 0.09, 0.012, P.concreteDark);
    k.box(0, Y + 0.325, 0.006, len + 0.012, 0.03, 0.012, P.concreteDark);
    windows(k, 0, Y + 0.42, len * 0.8, side === 0 ? 2 : 3, 0.11, 0.14);
    if (side === 0) {
      // Troops file out here.
      k.box(0, Y, 0.006, 0.19, 0.3, 0.012, P.black);
      for (const s of [-1, 1]) k.box(s * 0.11, Y, 0.012, 0.03, 0.33, 0.03, P.team);
      k.box(0, Y + 0.3, 0.05, 0.27, 0.03, 0.12, P.team, { bottom: true });
      wallLamp(k, 0, Y + 0.29, 0.6);
    } else windows(k, 0, Y + 0.13, len * 0.8, 3, 0.11, 0.14);
  });
  // Entrance canopy and external stair.
  k.box(-0.06, Y + 0.29, -0.2, 0.4, 0.03, 0.2, P.concrete);
  for (const x of [-0.23, 0.11]) k.bar([x, Y, -0.13], [x, Y + 0.29, -0.13], 0.014, P.dark);
  stair(k, 0.24, Y, 0.98 - 1.14, 0.5, 0.33, 0.1);
  k.box(0.79, Y + 0.31, -0.2, 0.12, 0.02, 0.19, P.tread, { bottom: true });
  // Roofs.
  hvac(k, 0.5, roof, -0.62, 0.15);
  roofUnit(k, 0.12, roof, -0.7, 0.13);
  roofUnit(k, -0.7, wing, 0.12, 0.13);
  k.onRoof(() => {
    k.lathe(-0.62, -0.68, [[0.1, roof + 0.1], [0.1, roof + 0.26], [0.1, roof + 0.26], [0, roof + 0.31]], P.steelOlive, 14);
    for (const s of [-1, 1]) for (const t of [-1, 1]) k.bar([-0.62 + s * 0.07, roof, -0.68 + t * 0.07], [-0.62 + s * 0.06, roof + 0.11, -0.68 + t * 0.06], 0.009, P.bare);
  });
  antennas(k, -0.3, roof, -0.78, 3);
  for (const x of [-0.12, 0.72]) vent(k, x, roof, -0.44, 0.025, 0.05);

  // Parade ground.
  k.detail(() => {
    for (let i = 0; i < 5; i++) line(k, 0.33 + i * 0.1, 0.45, 0.012, 0.5);
    line(k, 0.53, 0.75, 0.5, 0.014);
  });
  flagPole(k, -0.26, 0.55, Y, 1.05);
  // Field tent and stores.
  k.at(0.02, Y, 0.12, 0, () => {
    k.extrude([[-0.14, 0], [0.14, 0], [0.14, 0.1], [0, 0.22], [-0.14, 0.1]], -0.17, 0.17, P.canvas);
    k.box(0, 0, 0.172, 0.1, 0.13, 0.006, P.black);
  });
  crates(k, 0.72, 0.1, 0.2);
  crates(k, 0.76, 0.27, -0.3);
  // Guard post at the gate.
  sandbags(k, [[0.5, 0.92], [0.92, 0.92], [0.92, 0.62]], 4);
  k.box(0.72, Y, 0.78, 0.2, 0.3, 0.17, P.olive);
  k.box(0.72, Y + 0.3, 0.78, 0.26, 0.02, 0.23, P.dark, { bottom: true });
  k.at(0.72, 0, 0.865, 0, () => window3(k, 0, Y + 0.16, 0.13, 0.09, 1));
  fence(k, [[-0.95, 0.52], [-0.95, 0.95], [-0.1, 0.95]]);
  barrier(k, 0.2, 0.93, 0, 0.3);
  floodlight(k, 0.93, -0.18, 0.78, 0.9);
  k.fire([0.2, roof, -0.55], 0.3);
  k.fire([-0.68, wing, 0.1], 0.26);
}

/** Top of the belt from the hopper into the smelter, bottom to top. */
export const ORE_BELT = { from: [-0.66, PAD + 0.24, 0.48], to: [-0.26, PAD + 1.0, -0.32] } as const;

export function refinery(k: Kit): void {
  pad(k, 3, 2);
  // Crusher and smelter hall.
  const roof = block(k, -0.36, -0.52, 1.02, 0.72, 0.8, P.steelTan, P.team);
  sides(k, -0.36, -0.52, 1.02, 0.8, (len, side) => {
    k.box(0, Y, 0.008, len + 0.016, 0.12, 0.016, P.concreteDark);
    if (side === 0) {
      door(k, -0.36);
      windows(k, 0.06, Y + 0.2, 0.5, 3, 0.12, 0.12);
      wallLamp(k, -0.1, Y + 0.44, 0.7);
      digits(k, '3', 0.38, Y + 0.24, 0.16);
    }
    windows(k, 0, Y + 0.52, len * 0.9, side % 2 ? 4 : 5, 0.14, 0.09, 3);
    k.detail(() => {
      for (let i = 0; i <= 5; i++) k.box((i / 5 - 0.5) * (len - 0.03), Y + 0.12, 0.01, 0.022, 0.6, 0.02, P.dark);
    });
  });
  const upper = block(k, -0.5, -0.56, 0.5, 0.34, 0.5, P.steel, P.dark, roof);
  sides(k, -0.5, -0.56, 0.5, 0.5, (len) => windows(k, 0, roof + 0.17, len * 0.86, 3, 0.1, 0.08));
  hvac(k, 0.0, roof, -0.7, 0.15);
  roofUnit(k, 0.02, roof, -0.34, 0.12);
  railRing(k, -0.36, roof + 0.03, -0.52, 1.0, 0.78, 0.09);
  // Furnace stack.
  k.lathe(-1.06, -0.66, [[0.12, Y], [0.12, Y + 0.12], [0.085, Y + 0.2], [0.06, Y + 1.5], [0.075, Y + 1.52], [0.075, Y + 1.58], [0.075, Y + 1.58], [0.05, Y + 1.58], [0.05, Y + 1.5], [0, Y + 1.5]], P.brick, 14);
  for (const y of [0.55, 0.95, 1.35]) k.lathe(-1.06, -0.66, [[0.1 - y * 0.018, Y + y], [0.1 - y * 0.018, Y + y + 0.025]], P.dark, 14);
  k.box(-0.98, Y + 1.52, -0.66, 0.02, 0.02, 0.02, P.beacon);
  k.chimney([-1.06, Y + 1.6, -0.66], 0.13);
  k.pipe([[-0.87, Y + 0.46, -0.66], [-1.06, Y + 0.46, -0.66]], 0.055, P.galvanised, 10);

  // Receiving hopper where harvesters tip, and the conveyor up to the hall.
  hazardGround(k, -0.92, 0.9, 0.66, 0.07);
  line(k, -0.92, 0.72, 0.62, 0.3, P.asphalt);
  k.box(-0.92, Y, 0.42, 0.66, 0.16, 0.36, P.concrete, { bevel: 0.012, top: P.dark });
  for (const [x, z, w, d] of [[-0.92, 0.26, 0.66, 0.04], [-0.92, 0.58, 0.66, 0.04], [-1.23, 0.42, 0.04, 0.36], [-0.61, 0.42, 0.04, 0.36]]) k.box(x, Y + 0.16, z, w, 0.1, d, P.yellow);
  k.poly([[-1.21, Y + 0.225, 0.56], [-0.63, Y + 0.225, 0.56], [-0.63, Y + 0.225, 0.28], [-1.21, Y + 0.225, 0.28]], P.copper);
  k.detail(() => {
    for (let i = 0; i < 26; i++) {
      const [a, b] = [Math.sin(i * 12.99) * 0.5, Math.sin(i * 78.2) * 0.5];
      k.box(-0.92 + a * 0.5, Y + 0.22, 0.42 + b * 0.24, 0.05, 0.03 + Math.abs(a) * 0.05, 0.05, i % 3 ? P.copper : P.yellow, { bevel: 0.012 });
    }
    for (let i = 1; i < 8; i++) k.bar([-1.21 + i * 0.0725, Y + 0.262, 0.27], [-1.21 + i * 0.0725, Y + 0.262, 0.57], 0.005, P.dark);
  });
  const belt = (f: number): P3 => [ORE_BELT.from[0] + (ORE_BELT.to[0] - ORE_BELT.from[0]) * f, ORE_BELT.from[1] + (ORE_BELT.to[1] - ORE_BELT.from[1]) * f, ORE_BELT.from[2] + (ORE_BELT.to[2] - ORE_BELT.from[2]) * f];
  const along = (side: number, lift: number, r: number, m: typeof P.steel) => {
    const [a, b] = [belt(0), belt(1)];
    // Across the belt on the ground plane.
    const [ax, az] = [0.894 * side, 0.447 * side];
    k.bar([a[0] + ax, a[1] + lift, a[2] + az], [b[0] + ax, b[1] + lift, b[2] + az], r, m);
  };
  along(0, -0.062, 0.07, P.steelBlue);
  along(0, -0.034, 0.064, P.black);
  for (const s of [-0.062, 0.062]) along(s, 0.012, 0.018, P.team);
  for (const f of [0.35, 0.68]) {
    const p = belt(f);
    for (const s of [-0.05, 0.05]) k.bar([p[0] + s * 1.8, Y, p[2] + s], [p[0] + s, p[1] - 0.04, p[2]], 0.013, P.bare);
  }

  // Tank farm in a bund.
  for (const [x, z, w, d] of [[0.88, 0.02, 1.1, 0.03], [0.88, 0.93, 1.1, 0.03], [0.34, 0.475, 0.03, 0.94], [1.42, 0.475, 0.03, 0.94]]) k.box(x, Y, z, w, 0.09, d, P.concrete);
  tank(k, 0.64, 0.3, 0.22, 0.5);
  tank(k, 1.14, 0.3, 0.22, 0.5);
  tank(k, 0.64, 0.74, 0.14, 0.34, P.galvanised);
  for (const x of [0.98, 1.24]) {
    k.bar([x, Y + 0.17, 0.62], [x, Y + 0.17, 0.88], 0.085, P.pale, 14);
    for (const z of [0.67, 0.83]) k.box(x, Y, z, 0.14, 0.1, 0.03, P.concrete);
    k.box(x, Y + 0.255, 0.75, 0.04, 0.03, 0.04, P.dark);
    for (const z of [0.62, 0.88]) k.at(x, Y + 0.17, z, z < 0.75 ? Math.PI : 0, () => {
      // Dished ends.
      const dish = [[0, 0.085], [0.012, 0.079], [0.024, 0.058], [0.031, 0.028], [0.033, 0]] as const;
      for (let i = 0; i + 1 < dish.length; i++) k.bar([0, 0, dish[i][0]], [0, 0, dish[i + 1][0]], dish[i][1], P.enamel, 14, dish[i + 1][1]);
    });
  }
  k.at(0.88, 0, 0.945, 0, () => sign(k, 'flammable', 0, Y + 0.02, 0.36, P.red, P.mark));

  // Fractionating columns and a pipe rack.
  for (const [x, h, r] of [[0.52, 1.12, 0.085], [0.78, 0.9, 0.065], [1.0, 1.26, 0.055]]) {
    k.lathe(x, -0.55, [[r * 1.3, Y], [r * 1.3, Y + 0.06], [r, Y + 0.08], [r, Y + h], [r * 0.7, Y + h + r * 0.6], [0, Y + h + r * 0.8]], P.pale, 14);
    for (let y = 0.35; y < h; y += 0.32) {
      k.lathe(x, -0.55, [[r, Y + y], [r + 0.055, Y + y], [r + 0.055, Y + y + 0.01], [r + 0.055, Y + y + 0.01], [r, Y + y + 0.01]], P.dark, 12);
      k.detail(() => {
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * Math.PI * 2;
          k.bar([x + Math.cos(a) * (r + 0.05), Y + y, -0.55 + Math.sin(a) * (r + 0.05)], [x + Math.cos(a) * (r + 0.05), Y + y + 0.075, -0.55 + Math.sin(a) * (r + 0.05)], 0.003, P.yellow);
        }
        k.lathe(x, -0.55, [[r + 0.051, Y + y + 0.07], [r + 0.051, Y + y + 0.078]], P.yellow, 12);
      });
    }
    k.pipe([[x, Y + h + r * 0.7, -0.55], [x, Y + h + 0.13, -0.55], [x, Y + h + 0.13, -0.41], [x, Y + 0.4, -0.41]], 0.016, P.galvanised);
  }
  for (const x of [0.3, 0.8, 1.3]) {
    for (const z of [-0.42, -0.22]) k.bar([x, Y, z], [x, Y + 0.46, z], 0.014, P.bare);
    for (const y of [0.3, 0.44]) k.bar([x, Y + y, -0.45], [x, Y + y, -0.19], 0.012, P.bare);
  }
  [P.galvanised, P.team, P.galvanised, P.yellow, P.pale].forEach((m, i) => k.bar([0.12, Y + (i % 2 ? 0.33 : 0.47), -0.4 + i * 0.04], [1.38, Y + (i % 2 ? 0.33 : 0.47), -0.4 + i * 0.04], 0.015, m, 8));
  k.pipe([[0.64, Y + 0.46, 0.1], [0.64, Y + 0.6, 0.1], [0.64, Y + 0.6, -0.24], [0.64, Y + 0.5, -0.24]], 0.018, P.galvanised);
  k.pipe([[1.14, Y + 0.46, 0.1], [1.14, Y + 0.6, 0.1], [1.14, Y + 0.6, -0.24], [1.14, Y + 0.5, -0.24]], 0.018, P.team);
  // Flare stack.
  lattice(k, 1.32, Y, -0.8, 1.35, 0.13, 0.05, 9, P.galvanised, 0.008);
  k.bar([1.32, Y, -0.8], [1.32, Y + 1.46, -0.8], 0.016, P.dark, 8);
  floodlight(k, 0.2, 0.9, 0.85, 2.7);
  floodlight(k, -1.4, 0.1, 0.8, -1.2);
  fence(k, [[-1.45, -0.95], [-1.45, 0.05]]);
  k.fire([-0.4, roof, -0.4], 0.34);
  k.fire([-0.5, upper, -0.56], 0.28);
  k.fire([0.9, Y + 0.5, 0.35], 0.32);
}

export function warFactory(k: Kit): void {
  pad(k, 3, 3);
  // Main hall: a wide barrel roof on concrete walls.
  const [hx, hz, hw, hd, eave] = [-0.3, -0.42, 2.2, 1.9, 0.66];
  const wall = 0.04;
  for (const s of [-1, 1]) k.box(hx + s * (hw / 2 - wall / 2), Y, hz, wall, eave, hd, P.panel);
  k.box(hx, Y, hz - hd / 2 + wall / 2, hw - 2 * wall, eave, wall, P.panel);
  // Front wall between and above the two doorways.
  for (const [x, w] of [[-1.04, 0.12], [0, 0.24], [1.04, 0.12]]) k.box(hx + x, Y, hz + hd / 2 - wall / 2, w, eave, wall, P.panel);
  k.box(hx, Y + 0.58, hz + hd / 2 - wall / 2, hw, eave - 0.58, wall, P.panel, { bottom: true });
  // The assembly hall inside, seen through the doors.
  const [ix, iz] = [hw / 2 - wall - 0.002, hd / 2 - wall - 0.002];
  const [fl, ce] = [Y + 0.008, Y + eave - 0.004];
  k.poly([[hx - ix, fl, hz + iz], [hx + ix, fl, hz + iz], [hx + ix, fl, hz - iz], [hx - ix, fl, hz - iz]], P.bayFloor);
  k.poly([[hx - ix, ce, hz - iz], [hx + ix, ce, hz - iz], [hx + ix, ce, hz + iz], [hx - ix, ce, hz + iz]], P.bayDark);
  k.poly([[hx - ix, fl, hz - iz], [hx + ix, fl, hz - iz], [hx + ix, ce, hz - iz], [hx - ix, ce, hz - iz]], P.bayWall);
  k.poly([[hx - ix, fl, hz + iz], [hx - ix, fl, hz - iz], [hx - ix, ce, hz - iz], [hx - ix, ce, hz + iz]], P.bayWall);
  k.poly([[hx + ix, fl, hz - iz], [hx + ix, fl, hz + iz], [hx + ix, ce, hz + iz], [hx + ix, ce, hz - iz]], P.bayWall);
  for (const x of [-0.8, -0.3, 0.3, 0.8]) for (const z of [-0.55, 0.1, 0.6]) k.box(hx + x, ce - 0.02, hz + z, 0.05, 0.012, 0.36, P.bayLamp, { bottom: true });
  for (const x of [-0.92, 0.02]) k.box(hx + x, fl, hz - 0.86, 0.5, 0.2, 0.1, P.bayDark);
  for (const x of [0.12, 0.98]) k.poly([[hx + x - 0.012, fl + 0.004, hz + iz], [hx + x + 0.012, fl + 0.004, hz + iz], [hx + x + 0.012, fl + 0.004, hz - iz], [hx + x - 0.012, fl + 0.004, hz - iz]], P.lineYellow);
  hullOnStands(k, hx - 0.66, fl, hz + 0.3);
  const arc = (r: number, i: number, n: number): readonly [number, number] => {
    const a = Math.PI - (i / n) * Math.PI;
    return [Math.cos(a) * r, Y + eave + Math.sin(a) * r * 0.36];
  };
  const n = 14;
  const half = hw / 2;
  const [z0, z1] = [hz - hd / 2, hz + hd / 2];
  for (let i = 0; i < n; i++) {
    const [ax, ay] = arc(half + 0.03, i, n);
    const [bx, by] = arc(half + 0.03, i + 1, n);
    k.poly([[hx + ax, ay, z1 + 0.05], [hx + bx, by, z1 + 0.05], [hx + bx, by, z0 - 0.05], [hx + ax, ay, z0 - 0.05]], { ...P.steelRoof, turned: false });
    const [cx, cy] = arc(half - 0.03, i, n);
    const [dx, dy] = arc(half - 0.03, i + 1, n);
    k.poly([[hx + cx, cy, z1 + 0.05], [hx + dx, dy, z1 + 0.05], [hx + bx, by, z1 + 0.05], [hx + ax, ay, z1 + 0.05]], P.team);
    for (const [z, back] of [[z1, false], [z0, true]] as const) {
      const tri: P3[] = [[hx, Y + eave, z], [hx + dx, dy, z], [hx + cx, cy, z]];
      k.poly(back ? tri.reverse() : tri, P.steel);
    }
  }
  const crown = Y + eave + half * 0.36;
  k.box(hx, crown - 0.02, hz, 0.34, 0.12, hd * 0.86, P.steelRoof, { bevel: 0.03 });
  k.at(hx - 0.17, 0, hz, Math.PI / 2, () => windows(k, 0, crown + 0.02, hd * 0.8, 9, 0.14, 0.05, 1));
  k.at(hx + 0.17, 0, hz, -Math.PI / 2, () => windows(k, 0, crown + 0.02, hd * 0.8, 9, 0.14, 0.05, 1));
  for (let i = 0; i < 4; i++) vent(k, hx - 0.6, crown - 0.13, hz - 0.66 + i * 0.44, 0.055, 0.06);

  // Front: two vehicle doors.
  k.at(hx, 0, z1, 0, () => {
    rollDoor(k, -0.55, 0.86, 0.58, 'raised');
    rollDoor(k, 0.55, 0.86, 0.58, 'through');
    digits(k, '1', -0.55, Y + 0.72, 0.14, P.markBlack);
    digits(k, '2', 0.55, Y + 0.72, 0.14, P.markBlack);
    windows(k, 0, Y + 0.9, 0.7, 4, 0.13, 0.07, 1);
    k.lamp([-0.55, Y + 0.62, 0.12], 0.9);
    k.lamp([0.55, Y + 0.62, 0.12], 0.9);
    k.box(0, Y, 0.03, 0.1, 0.66, 0.1, P.concreteDark);
  });
  sides(k, hx, hz, hw, hd, (len, side) => {
    if (side === 0) return;
    k.box(0, Y, 0.012, len + 0.02, 0.1, 0.024, P.concreteDark);
    windows(k, 0, Y + 0.42, len * 0.92, 8, 0.17, 0.12, 3);
    for (let i = 0; i <= 6; i++) k.box((i / 6 - 0.5) * (len - 0.06), Y, 0.025, 0.05, eave, 0.05, P.concrete);
    if (side === 2) k.pipe([[-0.8, Y + 0.2, 0.05], [0.8, Y + 0.2, 0.05]], 0.025, P.galvanised);
  });
  // Exhaust stacks.
  for (const z of [-0.95, -0.7]) {
    k.lathe(-1.28, z, [[0.045, Y + 0.6], [0.045, Y + 1.32], [0.06, Y + 1.32], [0.06, Y + 1.37], [0.06, Y + 1.37], [0.035, Y + 1.37], [0.035, Y + 1.3], [0, Y + 1.3]], P.galvanised, 12);
    k.chimney([-1.28, Y + 1.38, z], 0.075);
  }

  // Office and stores wing.
  const wing = block(k, 1.1, -0.62, 0.62, 0.62, 1.5, P.plaster, P.team);
  sides(k, 1.1, -0.62, 0.62, 1.5, (len, side) => {
    if (side === 1) return;
    k.box(0, Y, 0.006, len + 0.012, 0.09, 0.012, P.concreteDark);
    windows(k, 0, Y + 0.41, len * 0.86, side === 3 ? 6 : 2, 0.15, 0.13);
    if (side === 3) windows(k, 0, Y + 0.13, len * 0.86, 6, 0.15, 0.13);
    if (side !== 0) return;
    door(k, 0);
    wallLamp(k, 0.18, Y + 0.34, 0.6);
  });
  hvac(k, 1.14, wing, -0.95, 0.18);
  roofUnit(k, 1.06, wing, -0.5, 0.15);
  antennas(k, 1.02, wing, -0.18, 3);

  // Apron.
  for (const x of [-0.85, 0.25]) {
    hazardGround(k, x, 0.63, 0.94, 0.07);
    line(k, x, 1.02, 0.86, 0.66, P.asphalt);
    k.detail(() => {
      for (const s of [-1, 1]) line(k, x + s * 0.4, 1.03, 0.02, 0.6, P.lineYellow, PAD + 0.006);
      for (let i = 0; i < 3; i++) line(k, x, 0.84 + i * 0.2, 0.02, 0.1, P.line, PAD + 0.006);
    });
  }
  // Yard crane and stores.
  k.cylinder(1.05, Y, 0.62, 0.07, 0.05, P.concrete, 10);
  k.bar([1.05, Y, 0.62], [1.05, Y + 0.74, 0.62], 0.032, P.yellow, 10);
  k.moving('slew', [1.05, 0, 0.62], [0.7, 0.35, 0, 0.4], () => {
    k.bar([0.86, Y + 0.7, 0.62], [1.05 + 0.5, Y + 0.7, 0.62], 0.026, P.yellow);
    k.bar([1.05, Y + 0.84, 0.62], [1.5, Y + 0.73, 0.62], 0.008, P.dark);
    k.box(1.42, Y + 0.64, 0.62, 0.07, 0.05, 0.06, P.dark);
    k.bar([1.42, Y + 0.64, 0.62], [1.42, Y + 0.34, 0.62], 0.004, P.black);
    k.box(1.42, Y + 0.3, 0.62, 0.05, 0.04, 0.03, P.yellow);
  });
  for (let i = 0; i < 4; i++) k.at(1.2, Y + i * 0.055, 1.02, i * 0.7, () => k.lathe(0, 0, [[0.04, 0], [0.095, 0], [0.105, 0.025], [0.095, 0.05], [0.04, 0.05]], P.black, 14));
  crates(k, 1.02, 1.28, 0.1);
  drums(k, 1.32, 1.24, 6);
  container(k, -1.24, 1.12, Math.PI / 2, P.steelOlive);
  flagPole(k, 0.78, 1.38, Y, 1.0);
  floodlight(k, -1.42, 0.68, 0.9, -2.4);
  floodlight(k, 1.42, 0.36, 0.9, 0.6);
  k.fire([hx - 0.4, crown - 0.1, hz + 0.3], 0.38);
  k.fire([hx + 0.5, crown - 0.16, hz - 0.5], 0.36);
  k.fire([1.1, wing, -0.6], 0.28);
}

export function techCenter(k: Kit): void {
  pad(k, 2, 2);
  // Glass laboratory tower between two concrete cores.
  const [x, z, w, d, h] = [0.16, -0.2, 0.94, 0.92, 1.12];
  k.box(x, Y, z, w, h, d, P.glass, { top: P.roof });
  sides(k, x, z, w, d, (len, side) => {
    const floors = 5;
    for (let i = 0; i <= floors; i++) k.box(0, Y + (h * i) / floors - (i ? 0.02 : 0), 0.012, len + 0.05, i ? 0.035 : 0.05, 0.026, i === floors ? P.team : P.pale);
    k.detail(() => {
      const n = 9;
      for (let i = 0; i <= n; i++) k.box((i / n - 0.5) * len, Y, 0.008, 0.01, h, 0.016, P.dark);
    });
    if (side === 0) {
      k.box(0, Y, 0.1, 0.32, 0.2, 0.18, P.glass, { top: P.pale });
      k.box(0, Y + 0.2, 0.13, 0.44, 0.025, 0.28, P.pale);
      wallLamp(k, 0.14, Y + 0.2, 0.9);
    }
  });
  k.box(-0.42, Y, -0.3, 0.3, 1.34, 0.52, P.concrete, { bevel: 0.015 });
  k.box(-0.42, Y + 1.12, -0.3, 0.316, 0.06, 0.536, P.team);
  k.at(-0.57, 0, -0.3, Math.PI / 2, () => {
    windows(k, 0, Y + 0.2, 0.2, 1, 0.07, 0.86, 1);
    ladder(k, 0.18, Y + 0.1, Y + 1.34);
  });
  k.box(0.68, Y, -0.46, 0.16, 1.22, 0.36, P.concrete, { bevel: 0.015 });
  const roof = Y + h;
  hvac(k, 0.02, roof, -0.42, 0.18);
  roofUnit(k, 0.02, roof, -0.12, 0.15);
  k.onRoof(() => railRing(k, x, roof + 0.02, z, w - 0.04, d - 0.04, 0.09, P.galvanised));
  // Phased array on the roof corner and a tracking dish on the core.
  k.onRoof(() =>
    k.at(0.4, roof, 0.04, -0.6, () => {
      k.extrude([[-0.12, 0], [0.12, 0], [0.04, 0.3], [-0.12, 0.3]], -0.16, 0.16, P.pale);
      k.poly([[0.125, 0.02, 0.14], [0.125, 0.02, -0.14], [0.05, 0.28, -0.14], [0.05, 0.28, 0.14]], P.dark);
    }),
  );
  k.bar([-0.42, Y + 1.34, -0.4], [-0.42, Y + 1.46, -0.4], 0.03, P.grey, 8);
  k.moving('spin', [-0.42, 0, -0.4], [1, 0.35], () => k.at(-0.42, Y + 1.53, -0.4, 0, () => dish(k, 0.17, P.white, 0.5)));
  k.bar([-0.42, Y + 1.34, -0.14], [-0.42, Y + 1.95, -0.14], 0.014, P.galvanised, 6, 0.005);
  for (const y of [1.5, 1.62, 1.74]) k.box(-0.42, Y + y, -0.14, 0.12 - (y - 1.5) * 0.2, 0.012, 0.012, P.galvanised);
  k.box(-0.42, Y + 1.94, -0.14, 0.02, 0.025, 0.02, P.beacon);

  // Low test hall with sawtooth rooflights.
  const low = Y + 0.36;
  k.box(-0.52, Y, 0.5, 0.78, 0.36, 0.66, P.panel, { bevel: 0.01, top: P.roof });
  for (let i = 0; i < 3; i++) {
    const zz = 0.26 + i * 0.22;
    k.poly([[-0.88, low, zz + 0.2], [-0.16, low, zz + 0.2], [-0.16, low + 0.12, zz + 0.02], [-0.88, low + 0.12, zz + 0.02]], P.steelRoof);
    k.poly([[-0.16, low, zz], [-0.88, low, zz], [-0.88, low + 0.12, zz + 0.02], [-0.16, low + 0.12, zz + 0.02]], P.glass);
    k.poly([[-0.16, low, zz + 0.2], [-0.16, low, zz], [-0.16, low + 0.12, zz + 0.02]], P.panel);
    k.poly([[-0.88, low, zz], [-0.88, low, zz + 0.2], [-0.88, low + 0.12, zz + 0.02]], P.panel);
  }
  k.at(-0.52, 0, 0.83, 0, () => {
    rollDoor(k, -0.12, 0.34, 0.26);
    door(k, 0.24);
    wallLamp(k, 0.1, Y + 0.33, 0.7);
  });
  k.at(-0.91, 0, 0.5, Math.PI / 2, () => windows(k, 0, Y + 0.17, 0.56, 4, 0.1, 0.1));
  // Cryogenic plant.
  for (const zz of [0.44, 0.66]) {
    k.lathe(0.76, zz, [[0.075, Y + 0.06], [0.085, Y + 0.12], [0.085, Y + 0.48], [0.06, Y + 0.54], [0, Y + 0.56]], P.white, 14);
    for (const a of [0.8, 2.9, 5]) k.bar([0.76 + Math.cos(a) * 0.07, Y, zz + Math.sin(a) * 0.07], [0.76 + Math.cos(a) * 0.07, Y + 0.12, zz + Math.sin(a) * 0.07], 0.01, P.bare);
    k.pipe([[0.76, Y + 0.55, zz], [0.76, Y + 0.62, zz], [0.62, Y + 0.62, zz], [0.62, Y + 0.3, zz], [0.62, Y + 0.3, 0.27]], 0.013, P.galvanised);
  }
  line(k, 0.22, 0.68, 0.5, 0.46, P.asphalt);
  k.detail(() => {
    for (let i = 0; i < 4; i++) line(k, 0.04 + i * 0.12, 0.76, 0.01, 0.24, P.line, PAD + 0.006);
  });
  flagPole(k, 0.55, 0.9, Y, 0.85);
  floodlight(k, 0.92, 0.92, 0.75, -2.4);
  fence(k, [[0.4, 0.96], [0.96, 0.96], [0.96, 0.3]]);
  k.fire([0.2, roof, -0.2], 0.32);
  k.fire([-0.5, low, 0.5], 0.26);
  k.fire([-0.42, Y + 1.2, -0.2], 0.22);
}

export function navalYard(k: Kit): void {
  // Quays on piles round a slip that opens to the south.
  const deck = (x: number, z: number, w: number, d: number) => {
    k.box(x, 0.02, z, w, 0.16, d, P.concrete, { bevel: 0.012, bottom: true, top: P.slab });
    const [nx, nz] = [Math.max(1, Math.round(w / 0.5)), Math.max(1, Math.round(d / 0.5))];
    for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) if (i === 0 || j === 0 || i === nx || j === nz) k.bar([x + (i / nx - 0.5) * (w - 0.12), -2, z + (j / nz - 0.5) * (d - 0.12)], [x + (i / nx - 0.5) * (w - 0.12), 0.05, z + (j / nz - 0.5) * (d - 0.12)], 0.04, P.concreteDark, 8);
  };
  const Q = 0.18;
  deck(-1.04, 0.32, 0.86, 2.3);
  deck(1.14, 0.32, 0.66, 2.3);
  deck(0, -1.12, 2.94, 0.7);
  // Shipyard hall on the west quay.
  k.at(0, Q - Y, 0, 0, () => {
    const roof = block(k, -1.1, -0.72, 0.68, 0.72, 1.4, P.steelBlue, P.team);
    sides(k, -1.1, -0.72, 0.68, 1.4, (len, side) => {
      k.box(0, Y, 0.008, len + 0.016, 0.1, 0.016, P.concreteDark);
      if (side === 0) {
        rollDoor(k, 0, 0.46, 0.46);
        digits(k, '7', 0, Y + 0.54, 0.12);
        wallLamp(k, 0.2, Y + 0.55, 0.7);
      } else windows(k, 0, Y + 0.44, len * 0.88, side === 2 ? 2 : 6, 0.16, 0.13, 3);
      if (side === 3) windows(k, 0, Y + 0.17, len * 0.88, 6, 0.16, 0.13, 3);
    });
    hvac(k, -1.12, roof, -1.1, 0.17);
    roofUnit(k, -1.1, roof, -0.66, 0.15);
    antennas(k, -1.24, roof, -0.2, 4);
    // Harbour control.
    k.box(0.98, Y, -1.12, 0.42, 0.62, 0.42, P.plaster);
    sides(k, 0.98, -1.12, 0.42, 0.42, (len, side) => {
      if (side === 0) door(k, 0);
      windows(k, 0, Y + 0.34, len * 0.8, 2, 0.13, 0.12);
      k.box(0, Y + 0.54, 0.004, len + 0.01, 0.04, 0.01, P.team);
    });
    k.box(0.98, Y + 0.62, -1.12, 0.5, 0.03, 0.5, P.concreteDark);
    k.box(0.98, Y + 0.65, -1.12, 0.36, 0.16, 0.36, P.glass);
    k.box(0.98, Y + 0.81, -1.12, 0.46, 0.035, 0.46, P.pale);
    railRing(k, 0.98, Y + 0.65, -1.12, 0.49, 0.49, 0.07);
    k.moving('spin', [0.98, 0, -1.12], [1, 1.8], () => k.box(0.98, Y + 0.88, -1.12, 0.32, 0.05, 0.03, P.white));
    k.bar([0.98, Y + 0.84, -1.12], [0.98, Y + 0.88, -1.12], 0.02, P.dark, 6);

    // Hammerhead crane on the east quay.
    const [cx, cz] = [1.14, 0.3];
    for (const s of [-1, 1]) line(k, cx + s * 0.22, 0.42, 0.03, 1.9, P.bare);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.bar([cx + sx * 0.22, Y, cz + sz * 0.24], [cx + sx * 0.12, Y + 0.5, cz + sz * 0.12], 0.026, P.yellow);
    k.box(cx, Y + 0.48, cz, 0.34, 0.05, 0.34, P.yellow);
    lattice(k, cx, Y + 0.53, cz, 0.5, 0.22, 0.2, 3, P.yellow, 0.014);
    k.moving('slew', [cx, 0, cz], [0.6, 0.22, 0, Math.PI], () => {
      const y = Y + 1.06;
      k.box(cx - 0.02, y - 0.035, cz, 0.26, 0.09, 0.26, P.dark);
      for (const s of [-0.06, 0.06]) {
        k.bar([cx - 0.36, y + 0.06, cz + s], [cx + 1.12, y + 0.06, cz + s], 0.018, P.yellow);
        k.bar([cx - 0.36, y + 0.2, cz + s], [cx + 0.7, y + 0.2, cz + s], 0.014, P.yellow);
        k.bar([cx + 0.7, y + 0.2, cz + s], [cx + 1.12, y + 0.07, cz + s], 0.014, P.yellow);
        for (let i = 0; i < 7; i++) k.bar([cx - 0.36 + i * 0.15, y + (i % 2 ? 0.2 : 0.06), cz + s], [cx - 0.21 + i * 0.15, y + (i % 2 ? 0.06 : 0.2), cz + s], 0.009, P.yellow);
      }
      k.box(cx - 0.36, y - 0.06, cz, 0.18, 0.2, 0.2, P.concrete);
      cab(k, cx + 0.13, y - 0.13, cz + 0.13, 0.13, 0.15, 0.11);
      k.box(cx + 0.8, y - 0.01, cz, 0.12, 0.05, 0.16, P.dark);
      k.bar([cx + 0.8, y, cz], [cx + 0.8, Y + 0.45, cz], 0.005, P.black);
      k.box(cx + 0.8, Y + 0.38, cz, 0.06, 0.07, 0.05, P.yellow);
      k.bar([cx + 1.1, y + 0.09, cz - 0.06], [cx + 1.1, y + 0.09, cz + 0.06], 0.012, P.yellow);
      k.box(cx + 1.1, y + 0.1, cz, 0.02, 0.025, 0.02, P.beacon);
    });
    container(k, 1.14, 1.2, Math.PI / 2, P.team);
    crates(k, -1.2, 0.5, 0.2);
    drums(k, -1.3, 0.8, 4);
    for (let i = 0; i < 3; i++) k.at(-0.86, Y, 0.36 + i * 0.16, 0, () => k.lathe(0, 0, [[0.03, 0], [0.065, 0], [0.065, 0.05], [0.065, 0.05], [0.03, 0.05]], P.bag, 12));
    flagPole(k, -1.36, 1.36, Y, 0.9);
    floodlight(k, -0.72, 1.38, 0.8, 2.4);
    floodlight(k, 0.4, -0.86, 0.8, 0);
    // Bollards along the slip.
    for (const [x, z] of [[-0.68, 0.0], [-0.68, 0.5], [-0.68, 1.0], [0.87, 0.0], [0.87, 0.5], [0.87, 1.0]]) {
      k.cylinder(x, Y, z, 0.03, 0.06, P.dark, 8, 0.036);
    }
    rail(k, [[-0.3, Y, -0.79], [0.7, Y, -0.79]], 0.1);
  });
  k.detail(() => {
    for (let i = 0; i < 6; i++) {
      for (const x of [-0.6, 0.8]) k.box(x, -0.04, -0.6 + i * 0.38, 0.03, 0.2, 0.12, P.black, { bottom: true });
    }
  });
  // Slip gate walls.
  for (const x of [-0.58, 0.78]) k.box(x, -2, 0.36, 0.03, 2.12, 2.2, P.plate);
  k.box(0.1, -2, -0.76, 1.36, 2.12, 0.03, P.plate);
  k.fire([-1.1, Q + 0.72, -0.7], 0.34);
  k.fire([0.98, Q + 0.7, -1.1], 0.24);
}

export function airfield(k: Kit): void {
  pad(k, 3, 2, P.asphalt);
  // Two landing spots, left clear.
  for (const [x, n] of [[-0.86, '1'], [0.16, '2']] as const) {
    const z = 0.4;
    line(k, x, z, 0.96, 1.0, P.slab);
    stencil(k, 'plusH', [x - 0.42, PAD + 0.012, z + 0.42], [0.84, 0, 0], [0, 0, -0.84], P.markYellow, 0.125, 0.25);
    k.detail(() => {
      digits3(k, n, x + 0.36, z + 0.44);
      for (const sx of [-1, 1]) for (const sz of [-1, 0, 1]) k.box(x + sx * 0.46, PAD, z + sz * 0.47, 0.022, 0.018, 0.022, sz ? P.lamp : P.beacon);
    });
  }
  // Arched hangar at the back.
  const [hx, hz, r] = [-0.62, -0.6, 0.52];
  const n = 14;
  const arch = (rr: number, i: number): readonly [number, number] => [hx + Math.cos(Math.PI * (1 - i / n)) * rr * 1.35, Y + 0.06 + Math.sin(Math.PI * (1 - i / n)) * rr];
  const [z0, z1] = [hz - 0.35, hz + 0.32];
  for (let i = 0; i < n; i++) {
    const [ax, ay] = arch(r, i);
    const [bx, by] = arch(r, i + 1);
    k.poly([[ax, ay, z1], [bx, by, z1], [bx, by, z0], [ax, ay, z0]], P.steelOlive);
    const [cx, cy] = arch(r - 0.045, i);
    const [dx, dy] = arch(r - 0.045, i + 1);
    k.poly([[cx, cy, z1], [dx, dy, z1], [bx, by, z1], [ax, ay, z1]], P.team);
    k.poly([[dx, dy, z1], [cx, cy, z1], [cx, cy, z0], [dx, dy, z0]], P.dark);
    k.poly([[hx, Y, z0], [ax, ay, z0], [bx, by, z0]], P.steelOlive);
    k.poly([[hx, Y, z0 + 0.02], [dx, dy, z0 + 0.02], [cx, cy, z0 + 0.02]], P.dark);
  }
  for (const s of [-1, 1]) k.box(hx + s * r * 1.35, Y, hz, 0.07, 0.09, 0.7, P.concrete);
  // Tail and work stands inside, seen through the open front.
  k.box(hx - 0.2, Y + 0.09, hz - 0.1, 0.5, 0.09, 0.1, P.grey, { bevel: 0.02 });
  k.extrudeAt(hx - 0.42, Y + 0.17, hz - 0.1, [[0, 0], [0.13, 0], [0.05, 0.13], [-0.03, 0.13]], 0.012, P.team);
  k.box(hx + 0.3, Y, hz - 0.08, 0.16, 0.12, 0.12, P.yellow);
  for (const x of [-0.3, 0.3]) k.box(hx + x, Y + 0.38, hz + 0.1, 0.1, 0.02, 0.04, P.lamp);
  k.lamp([hx, Y + 0.32, hz + 0.2], 0.9);

  // Control tower.
  const [tx, tz] = [1.12, -0.6];
  k.box(tx, Y, tz, 0.62, 0.3, 0.6, P.plaster, { top: P.roof });
  sides(k, tx, tz, 0.62, 0.6, (len, side) => {
    k.box(0, Y + 0.26, 0.006, len + 0.012, 0.045, 0.012, P.team);
    if (side === 0) door(k, 0.18);
    windows(k, side === 0 ? -0.08 : 0, Y + 0.11, len * 0.6, 2, 0.12, 0.1);
  });
  k.lathe(tx, tz, [[0.15, Y + 0.3], [0.12, Y + 0.45], [0.12, Y + 1.02], [0.2, Y + 1.12]], P.concrete, 8);
  k.lathe(tx, tz, [[0.2, Y + 1.12], [0.25, Y + 1.12], [0.25, Y + 1.16], [0.25, Y + 1.16], [0.2, Y + 1.16]], P.concreteDark, 8);
  k.lathe(tx, tz, [[0.19, Y + 1.16], [0.235, Y + 1.32]], P.glass, 8);
  k.lathe(tx, tz, [[0.24, Y + 1.32], [0.27, Y + 1.32], [0.27, Y + 1.36], [0.27, Y + 1.36], [0, Y + 1.39]], P.pale, 8);
  k.detail(() => {
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      k.bar([tx + Math.cos(a) * 0.192, Y + 1.16, tz + Math.sin(a) * 0.192], [tx + Math.cos(a) * 0.238, Y + 1.32, tz + Math.sin(a) * 0.238], 0.007, P.dark);
    }
  });
  k.bar([tx, Y + 1.38, tz], [tx, Y + 1.5, tz], 0.018, P.dark, 8);
  k.moving('spin', [tx, 0, tz], [1, 2.2], () => {
    k.box(tx, Y + 1.5, tz, 0.035, 0.045, 0.27, P.white, { bevel: 0.01, bottom: true });
  });
  k.box(tx + 0.12, Y + 1.38, tz, 0.022, 0.03, 0.022, P.beacon);
  antennas(k, tx - 0.24, Y + 0.3, tz - 0.22, 3);
  // Fuel point.
  k.bar([0.24, Y + 0.17, -0.82], [0.66, Y + 0.17, -0.82], 0.1, P.white, 14);
  for (const x of [0.24, 0.66]) k.at(x, Y + 0.17, -0.82, x < 0.4 ? Math.PI / 2 : -Math.PI / 2, () => k.poly(Array.from({ length: 14 }, (_, i): P3 => [Math.cos((i / 14) * Math.PI * 2) * 0.1, Math.sin((i / 14) * Math.PI * 2) * 0.1, 0.001]), P.team));
  for (const x of [0.32, 0.58]) k.box(x, Y, -0.82, 0.04, 0.1, 0.18, P.concrete);
  k.at(0.45, 0, -0.72, 0, () => sign(k, 'flammable', 0, Y + 0.14, 0.24, P.red, P.mark));
  k.box(0.45, Y, -0.55, 0.12, 0.16, 0.08, P.team);
  // Rearming trolleys and windsock.
  for (const z of [0.1, 0.3, 0.5]) {
    k.box(1.16, Y + 0.04, z, 0.34, 0.02, 0.12, P.olive, { bottom: true });
    for (const s of [-1, 1]) k.bar([1.16 + s * 0.12, Y + 0.022, z - 0.066], [1.16 + s * 0.12, Y + 0.022, z + 0.066], 0.022, P.dark, 8);
    for (const s of [-1, 1]) k.bar([1.02, Y + 0.085, z + s * 0.03], [1.3, Y + 0.085, z + s * 0.03], 0.022, P.white, 8, 0.012);
  }
  k.bar([1.36, Y, 0.86], [1.36, Y + 0.5, 0.86], 0.01, P.pale, 6);
  k.moving('flag', [1.36, Y + 0.5, 0.86], [], () => {
    for (let i = 0; i < 5; i++) k.bar([1.36 + i * 0.05, Y + 0.47, 0.86], [1.41 + i * 0.05, Y + 0.47, 0.86], 0.04 - i * 0.005, i % 2 ? P.white : P.red, 8, 0.035 - i * 0.005);
  });
  flagPole(k, 0.84, 0.86, Y, 0.8);
  floodlight(k, 0.78, -0.2, 0.9, 2.2);
  floodlight(k, -1.42, -0.12, 0.9, -0.7);
  k.fire([hx, Y + 0.45, hz], 0.36);
  k.fire([tx, Y + 1.1, tz], 0.22);
  k.fire([0.45, Y + 0.2, -0.8], 0.26);
}

function digits3(k: Kit, text: string, x: number, z: number): void {
  const d = Number(text);
  stencil(k, 'digits', [x - 0.05, PAD + 0.012, z], [0.09, 0, 0], [0, 0, -0.13], P.mark, d / 10 + 0.012, (d + 1) / 10 - 0.012);
}
