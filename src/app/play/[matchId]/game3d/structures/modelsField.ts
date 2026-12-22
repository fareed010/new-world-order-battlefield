/** Models of the radar, defences, the superweapon site, neutral tech buildings, and what stands on building sites. */

import type { Kit, P3 } from './kit';
import {
  PAD,
  PAINT as P,
  antennas,
  barrier,
  block,
  cab,
  container,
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
  railRing,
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
import { LAUNCHER_LIGHT, TURRET_LIGHT } from './threat';

const Y = PAD;

/** Radome of flat panels: a sphere cut off below, with raised ribs. */
function radome(k: Kit, x: number, y: number, z: number, r: number): void {
  const [n, rings, low] = [14, 6, -0.45];
  const at = (i: number, j: number): P3 => {
    const lat = low + (Math.PI / 2 - low) * (j / rings);
    const lon = ((i + (j % 2) * 0.5) / n) * Math.PI * 2;
    return [x + Math.cos(lat) * Math.cos(lon) * r, y + Math.sin(lat) * r, z + Math.cos(lat) * Math.sin(lon) * r];
  };
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < n; i++) {
      const odd = j % 2;
      const [a, b, c, d] = [at(i, j), at(i + 1, j), at(i, j + 1), at(i + 1, j + 1)];
      const faces: P3[][] = odd ? [[b, a, d], [a, c, d]] : [[b, a, c], [b, c, d]];
      for (const f of faces) if (Math.hypot(f[0][0] - f[2][0], f[0][1] - f[2][1], f[0][2] - f[2][2]) > 1e-4) k.poly(f, P.white);
      k.detail(() => {
        k.bar(a, b, 0.004, P.grey, 3);
        k.bar(a, c, 0.004, P.grey, 3);
        k.bar(odd ? a : b, odd ? d : c, 0.004, P.grey, 3);
      });
    }
  }
}

export function radar(k: Kit): void {
  pad(k, 2, 2);
  const roof = block(k, -0.16, -0.28, 1.42, 0.42, 1.0, P.concrete, P.team);
  sides(k, -0.16, -0.28, 1.42, 1.0, (len, side) => {
    k.box(0, Y, 0.008, len + 0.016, 0.09, 0.016, P.concreteDark);
    if (side === 0) {
      door(k, 0.44);
      windows(k, -0.2, Y + 0.2, 0.86, 4, 0.14, 0.11);
      wallLamp(k, 0.2, Y + 0.34, 0.8);
      sign(k, 'restricted', 0.44, Y + 0.29, 0.26, P.white, P.markBlack);
    } else windows(k, 0, Y + 0.2, len * 0.84, side === 2 ? 6 : 4, 0.13, 0.11);
    k.detail(() => {
      for (let i = 0; i <= 5; i++) k.box((i / 5 - 0.5) * (len - 0.04), Y, 0.016, 0.03, 0.42, 0.03, P.concreteDark);
    });
  });
  // Main antenna: a big dish on a turning pedestal.
  const [px, pz] = [-0.36, -0.34];
  k.lathe(px, pz, [[0.24, roof], [0.24, roof + 0.05], [0.24, roof + 0.05], [0.17, roof + 0.05], [0.13, roof + 0.3], [0.17, roof + 0.32], [0.17, roof + 0.36], [0.17, roof + 0.36], [0, roof + 0.36]], P.concreteDark, 16);
  k.moving('spin', [px, 0, pz], [1, 0.8], () => {
    const y = roof + 0.36;
    k.box(px, y, pz, 0.2, 0.06, 0.26, P.grey, { bevel: 0.01 });
    for (const s of [-1, 1]) k.extrudeAt(px, y + 0.04, pz + s * 0.12, [[-0.09, 0], [0.09, 0], [0.04, 0.3], [-0.03, 0.3]], 0.03, P.grey);
    k.bar([px, y + 0.29, pz - 0.15], [px, y + 0.29, pz + 0.15], 0.03, P.dark, 8);
    k.at(px + 0.12, y + 0.34, pz, 0, () => dish(k, 0.46, P.pale, 0.3));
    k.box(px - 0.24, y + 0.18, pz, 0.12, 0.13, 0.17, P.dark, { bevel: 0.01 });
  });
  // Radome on its drum.
  k.lathe(0.3, -0.52, [[0.2, roof], [0.2, roof + 0.13], [0.23, roof + 0.13], [0.23, roof + 0.16], [0.23, roof + 0.16], [0, roof + 0.16]], P.panelDark, 16);
  radome(k, 0.3, roof + 0.26, -0.52, 0.23);
  hvac(k, 0.32, roof, 0.04, 0.15);
  roofUnit(k, -0.02, roof, 0.1, 0.13);
  antennas(k, -0.8, roof, 0.12, 4);
  railRing(k, -0.16, roof + 0.03, -0.28, 1.38, 0.96, 0.09, P.galvanised);
  k.at(-0.87, 0, -0.1, Math.PI / 2, () => ladder(k, 0, Y, roof + 0.05));

  // Lattice mast with drum and panel antennas.
  lattice(k, 0.78, Y, -0.72, 1.7, 0.2, 0.08, 11, P.red, 0.011);
  for (const [y, a] of [[1.1, 0.4], [1.3, 2.2], [1.46, 4]] as const) {
    k.bar([0.78, Y + y, -0.72], [0.78 + Math.cos(a) * 0.12, Y + y, -0.72 + Math.sin(a) * 0.12], 0.05, P.white, 10);
  }
  for (const a of [0, 2.1, 4.2]) k.box(0.78 + Math.cos(a) * 0.07, Y + 1.56, -0.72 + Math.sin(a) * 0.07, 0.03, 0.16, 0.03, P.white);
  k.bar([0.78, Y + 1.7, -0.72], [0.78, Y + 1.95, -0.72], 0.008, P.galvanised);
  k.box(0.78, Y + 1.94, -0.72, 0.025, 0.03, 0.025, P.beacon);
  // Generator and cable trench.
  k.box(-0.56, Y, 0.62, 0.42, 0.2, 0.22, P.steelOlive);
  roofUnit(k, -0.56, Y + 0.2, 0.62, 0.1);
  k.bar([-0.72, Y + 0.2, 0.62], [-0.72, Y + 0.34, 0.62], 0.014, P.dark, 8);
  drums(k, -0.26, 0.58, 4, P.olive);
  k.detail(() => {
    for (let i = 0; i < 9; i++) k.box(0.62, Y, -0.36 + i * 0.13, 0.12, 0.008, 0.11, P.tread);
  });
  line(k, 0.3, 0.62, 0.62, 0.4, P.asphalt);
  flagPole(k, 0.72, 0.62, Y, 0.95);
  fence(k, [[-0.95, 0.32], [-0.95, 0.95], [-0.02, 0.95]]);
  fence(k, [[0.52, 0.95], [0.95, 0.95], [0.95, -0.5]]);
  floodlight(k, -0.88, 0.88, 0.7, 2.4);
  k.fire([-0.1, roof, 0.0], 0.32);
  k.fire([0.3, roof + 0.2, -0.5], 0.24);
}

export function gunTurret(k: Kit): void {
  // Dug-in ring of sandbags on a low plinth.
  k.lathe(0, 0, [[0.48, -5], [0.48, 0.02], [0.46, PAD], [0.46, PAD], [0, PAD]], P.concreteDark, 16);
  const ring = (r: number, a0: number, a1: number, n: number) => Array.from({ length: n + 1 }, (_, i): readonly [number, number] => [Math.cos(a0 + ((a1 - a0) * i) / n) * r, Math.sin(a0 + ((a1 - a0) * i) / n) * r]);
  sandbags(k, ring(0.4, 2.62, 2.62 + Math.PI * 2 - 0.55, 14), 4);
  k.lathe(0, 0, [[0.1, PAD], [0.07, PAD + 0.05], [0.05, PAD + 0.14], [0.08, PAD + 0.15], [0.08, PAD + 0.17], [0.08, PAD + 0.17], [0, PAD + 0.17]], P.bare, 12);
  k.detail(() => {
    for (let i = 0; i < 6; i++) k.bar([-0.1 + i * 0.03, PAD, 0.2 + (i % 3) * 0.02], [-0.085 + i * 0.03, PAD + 0.008, 0.23], 0.005, P.copper, 6);
  });
  const y = PAD + 0.24;
  k.moving('yaw', [0, 0, 0], [], () => {
    k.cylinder(0, PAD + 0.17, 0, 0.075, 0.03, P.dark, 12);
    for (const s of [-1, 1]) k.box(-0.01, PAD + 0.19, s * 0.052, 0.07, 0.08, 0.014, P.olive);
    // Splinter shield, raked back.
    for (const s of [-1, 1]) {
      k.poly([[0.09, PAD + 0.15, s > 0 ? 0.2 : -0.045], [0.09, PAD + 0.15, s > 0 ? 0.045 : -0.2], [0.05, PAD + 0.39, s > 0 ? 0.045 : -0.18], [0.05, PAD + 0.39, s > 0 ? 0.18 : -0.045]], P.olive);
      k.poly([[0.082, PAD + 0.15, s > 0 ? 0.045 : -0.2], [0.082, PAD + 0.15, s > 0 ? 0.2 : -0.045], [0.042, PAD + 0.39, s > 0 ? 0.18 : -0.045], [0.042, PAD + 0.39, s > 0 ? 0.045 : -0.18]], P.sand);
    }
    k.poly([[0.082, PAD + 0.3, 0.045], [0.082, PAD + 0.3, -0.045], [0.054, PAD + 0.39, -0.045], [0.054, PAD + 0.39, 0.045]], P.olive);
    // Searchlight on the shield, and an ammunition chest riding along.
    k.bar([0.055, PAD + 0.37, 0], [0.055, TURRET_LIGHT.y, 0], 0.01, P.dark);
    k.bar([0.015, TURRET_LIGHT.y, 0], [0.085, TURRET_LIGHT.y, 0], 0.03, P.dark, 10, 0.042);
    k.bar([0.084, TURRET_LIGHT.y, 0], [0.09, TURRET_LIGHT.y, 0], 0.036, P.lamp, 10, 0.001);
    k.box(-0.06, PAD + 0.03, 0.13, 0.13, 0.07, 0.07, P.olive);
    gunner(k, -0.215, PAD, 0);
    k.box(0.077, PAD + 0.335, 0.115, 0.006, 0.035, 0.09, P.team);
    k.box(0.077, PAD + 0.335, -0.115, 0.006, 0.035, 0.09, P.team);
  });
  k.gunPart = k.moving('gun', [0, y, 0], [1, 0, 0], () => {
    k.box(-0.04, y - 0.022, 0, 0.17, 0.046, 0.042, P.black, { bevel: 0.006 });
    k.bar([0.04, y, 0], [0.4, y, 0], 0.011, P.black, 8);
    k.bar([0.06, y, 0], [0.24, y, 0], 0.018, P.dark, 8);
    k.bar([0.38, y, 0], [0.43, y, 0], 0.017, P.black, 8);
    k.box(-0.02, y - 0.05, 0.055, 0.085, 0.07, 0.05, P.olive);
    k.bar([0, y + 0.02, 0.055], [0, y + 0.024, 0.01], 0.012, P.copper);
    for (const s of [-1, 1]) k.bar([-0.12, y, s * 0.012], [-0.17, y + 0.012, s * 0.03], 0.007, P.dark);
    k.box(0.0, y + 0.024, 0, 0.05, 0.018, 0.012, P.dark);
    k.muzzle([0.44, y, 0]);
  });
  k.at(-0.41, 0, 0.12, 0, () => flagSmall(k, 0, 0));
  k.lamp([-0.25, 0.4, 0], 0.4);
  k.fire([-0.1, PAD + 0.1, 0.1], 0.18);
}

/** Soldier at the grips of the gun, on a step, facing +X. */
function gunner(k: Kit, x: number, y: number, z: number): void {
  const step = 0.075;
  k.box(x, y + 0.012, z, 0.12, step - 0.012, 0.15, P.wood);
  const f = y + step;
  for (const s of [-1, 1]) {
    k.bar([x - 0.02 * s, f, z + s * 0.024], [x, f + 0.105, z + s * 0.018], 0.016, P.olive);
    k.box(x - 0.02 * s + 0.008, f, z + s * 0.024, 0.05, 0.02, 0.028, P.black);
    k.bar([x + 0.012, f + 0.17, z + s * 0.045], [x + 0.03, f + 0.125, z + s * 0.055], 0.013, P.sand);
    k.bar([x + 0.03, f + 0.125, z + s * 0.055], [-0.165, PAD + 0.252, s * 0.03], 0.011, P.skin);
  }
  k.box(x + 0.004, f + 0.095, z, 0.045, 0.092, 0.074, P.sand, { bevel: 0.008, bottom: true });
  k.box(x + 0.006, f + 0.1, z, 0.056, 0.055, 0.07, P.dark, { bevel: 0.006, bottom: true });
  k.box(x + 0.014, f + 0.186, z, 0.032, 0.034, 0.03, P.skin, { bevel: 0.006, bottom: true });
  k.cylinder(x + 0.012, f + 0.206, z, 0.026, 0.02, P.olive, 8, 0.014);
}

function flagSmall(k: Kit, x: number, z: number): void {
  k.bar([x, PAD, z], [x, PAD + 0.5, z], 0.006, P.pale, 6);
  k.moving('flag', [x, PAD + 0.49, z], [], () => {
    for (let i = 0; i < 5; i++) k.poly([[x + i * 0.034, PAD + 0.38, z], [x + (i + 1) * 0.034, PAD + 0.38, z], [x + (i + 1) * 0.034, PAD + 0.49, z], [x + i * 0.034, PAD + 0.49, z]], P.teamCloth);
  });
}

export function missileEmplacement(k: Kit): void {
  pad(k, 2, 2);
  // Octagonal blast wall with raked faces.
  const profile = (r: number, y: number): readonly [number, number] => [r, Y + y];
  k.at(0, 0, 0, Math.PI / 8, () => {
    k.lathe(0, 0, [profile(0.92, 0), profile(0.8, 0.3), profile(0.8, 0.3), profile(0.7, 0.3), profile(0.7, 0.3), profile(0.68, 0.04)], P.concrete, 8);
    k.lathe(0, 0, [profile(0.806, 0.285), profile(0.806, 0.315), profile(0.806, 0.315), profile(0.76, 0.315)], P.team, 8);
    k.lathe(0, 0, [profile(0.7, 0.03), profile(0, 0.03)], P.slab, 8);
  });
  // Turntable.
  k.lathe(0, 0, [[0.34, Y + 0.03], [0.34, Y + 0.1], [0.34, Y + 0.1], [0.3, Y + 0.1], [0.24, Y + 0.17], [0.24, Y + 0.17], [0, Y + 0.17]], P.bare, 20);
  k.detail(() => {
    for (let i = 0; i < 16; i++) k.at(0, Y + 0.1, 0, (i / 16) * Math.PI * 2, () => k.box(0.32, 0, 0, 0.02, 0.012, 0.02, P.dark));
  });
  const y = Y + 0.44;
  k.moving('yaw', [0, 0, 0], [], () => {
    k.cylinder(0, Y + 0.17, 0, 0.23, 0.05, P.olive, 18);
    for (const s of [-1, 1]) k.extrudeAt(-0.02, Y + 0.2, s * 0.09, [[-0.14, 0], [0.12, 0], [0.06, 0.3], [-0.06, 0.3]], 0.04, P.olive);
    k.box(-0.2, Y + 0.22, 0, 0.14, 0.16, 0.2, P.olive, { bevel: 0.012 });
    // Search radar behind the launcher.
    k.bar([-0.2, Y + 0.38, 0], [-0.2, Y + 0.64, 0], 0.018, P.dark, 8);
    k.box(-0.2, Y + 0.62, 0, 0.04, 0.13, 0.24, P.sand, { bevel: 0.01, bottom: true });
    k.box(-0.178, Y + 0.635, 0, 0.004, 0.1, 0.2, P.dark);
    // Searchlight over it, looking up.
    k.bar([-0.19, Y + 0.74, 0], [-0.17, Y + 0.78, 0], 0.024, P.dark);
    k.bar([-0.215, Y + 0.75, 0], [LAUNCHER_LIGHT.x - 0.01, LAUNCHER_LIGHT.y - 0.01, 0], 0.05, P.dark, 12, 0.068);
    k.bar([LAUNCHER_LIGHT.x - 0.011, LAUNCHER_LIGHT.y - 0.011, 0], [LAUNCHER_LIGHT.x - 0.005, LAUNCHER_LIGHT.y - 0.005, 0], 0.058, P.lamp, 12, 0.001);
  });
  k.gunPart = k.moving('gun', [-0.02, y, 0], [1, 0, 0], () => {
    k.bar([-0.02, y, -0.13], [-0.02, y, 0.13], 0.035, P.dark, 10);
    k.box(0, y - 0.03, 0, 0.3, 0.06, 0.1, P.olive);
    for (const s of [-1, 1]) {
      for (const h of [0, 1]) {
        const [cy, cz] = [y - 0.085 + h * 0.13, s * 0.2];
        k.box(0.03, cy - 0.058, cz, 0.62, 0.118, 0.125, P.olive, { bevel: 0.008, bottom: true });
        k.box(0.343, cy - 0.05, cz, 0.012, 0.1, 0.106, P.black, { bottom: true });
        k.box(-0.283, cy - 0.05, cz, 0.012, 0.1, 0.106, P.dark, { bottom: true });
        k.bar([0.32, cy, cz], [0.37, cy, cz], 0.034, P.white, 10, 0.004);
        k.detail(() => {
          for (const x of [-0.2, 0, 0.22]) k.box(x, cy - 0.062, cz, 0.016, 0.127, 0.133, P.dark, { bottom: true });
        });
        k.muzzle([0.4, cy, cz]);
      }
      k.box(0.03, y - 0.04, s * 0.266, 0.36, 0.05, 0.006, P.team);
    }
  });
  // Magazine, command cabin and stores in the corners.
  k.box(-0.74, Y, 0.74, 0.36, 0.2, 0.3, P.concreteDark, { bevel: 0.02 });
  k.at(-0.55, 0, 0.74, -Math.PI / 2, () => door(k, 0, Y - 0.03, P.team));
  k.box(0.74, Y, -0.76, 0.4, 0.26, 0.3, P.steelOlive);
  k.at(0.74, 0, -0.61, 0, () => {
    window3(k, 0.08, Y + 0.13, 0.12, 0.07, 1);
    wallLamp(k, -0.08, Y + 0.2, 0.5);
  });
  roofUnit(k, 0.7, Y + 0.26, -0.78, 0.1);
  antennas(k, 0.84, Y + 0.26, -0.84, 2);
  for (let i = 0; i < 3; i++) k.box(0.74, Y + i * 0.07, 0.78, 0.38, 0.062, 0.1, i % 2 ? P.sand : P.olive);
  k.box(0.74, Y, 0.64, 0.38, 0.062, 0.1, P.olive);
  sandbags(k, [[-0.94, -0.5], [-0.94, -0.94], [-0.45, -0.94]], 4);
  hazardGround(k, 0, 0.93, 0.62, 0.06);
  floodlight(k, -0.8, -0.8, 0.62, -0.8);
  k.at(-0.9, 0, 0.5, 0, () => flagSmall(k, 0, 0));
  k.fire([0.1, Y + 0.2, 0.3], 0.26);
  k.fire([0.72, Y + 0.25, -0.75], 0.2);
}

export function superweaponSite(k: Kit): void {
  pad(k, 3, 3);
  // Hardened launch ring, ramped outside, with a deep silo in the middle.
  const rim = (r: number, y: number): readonly [number, number] => [r, Y + y];
  k.lathe(0, 0, [rim(1.02, 0), rim(0.84, 0.24), rim(0.84, 0.24), rim(0.5, 0.24), rim(0.5, 0.24), rim(0.5, -2)], P.concrete, 32);
  k.lathe(0, 0, [rim(0.845, 0.245), rim(0.72, 0.245)], P.black, 32);
  for (let i = 0; i < 24; i += 2) k.lathe(0, 0, [rim(0.84, 0.249), rim(0.725, 0.249)], P.yellow, 2, (i / 24) * Math.PI * 2, ((i + 1) / 24) * Math.PI * 2);
  k.lathe(0, 0, [rim(0.5, 0.2), rim(0.5, 0.3), rim(0.5, 0.3), rim(0.56, 0.3), rim(0.56, 0.3), rim(0.6, 0.245)].reverse(), P.team, 32);
  k.cylinder(0, Y, 0, 0.49, 0.004, P.black, 24);
  // Weapon: rises out of the silo as the doors part.
  k.moving('launch', [0, 0, 0], [0, 1.05, 0, 0.42], () => {
    const y = Y - 1.15;
    k.lathe(0, 0, [[0.2, y], [0.2, y + 0.95], [0.21, y + 0.95], [0.21, y + 1.0], [0.18, y + 1.02], [0.17, y + 1.14], [0.11, y + 1.3], [0.04, y + 1.4], [0, y + 1.42]], P.white, 20);
    k.lathe(0, 0, [[0.204, y + 0.7], [0.204, y + 0.82]], P.team, 20);
    k.lathe(0, 0, [[0.204, y + 0.4], [0.204, y + 0.44]], P.black, 20);
    k.lathe(0, 0, [[0.13, y - 0.04], [0.08, y + 0.02]], P.black, 16);
    k.detail(() => {
      for (let i = 0; i < 4; i++) k.at(0, y, 0, (i * Math.PI) / 2 + 0.78, () => k.extrudeAt(0.2, 0, 0, [[-0.02, 0], [0.12, 0], [0.12, 0.08], [-0.02, 0.3]], 0.014, P.dark));
    });
  });
  // The cradle that lifts it, and stays behind.
  k.moving('slide', [0, 0, 0], [0, 1.05, 0, 0.42], () => {
    const y = Y - 1.15;
    k.cylinder(0, y - 0.05, 0, 0.42, 0.05, P.dark, 20);
    for (let i = 0; i < 4; i++) k.at(0, y, 0, (i * Math.PI) / 2 + 0.4, () => k.bar([0.34, 0.0, 0], [0.42, 0.7, 0], 0.016, P.yellow));
  });
  // Clamshell doors.
  for (const s of [-1, 1]) {
    k.moving('slide', [0, 0, 0], [s * 0.46, 0, 0, -0.55], () => {
      const pts = Array.from({ length: 13 }, (_, i): P3 => {
        const a = -Math.PI / 2 + (i / 12) * Math.PI;
        return [s * Math.cos(a) * 0.49, Y + 0.29, Math.sin(a) * 0.49 * -s];
      });
      k.poly(pts, P.plate);
      k.poly([...pts].reverse().map((p): P3 => [p[0], p[1] - 0.05, p[2]]), P.dark);
      k.box(s * 0.012, Y + 0.24, 0, 0.024, 0.062, 0.97, P.yellow, { bottom: true });
      for (const z of [-0.24, 0, 0.24]) k.box(s * 0.22, Y + 0.29, z, 0.36, 0.022, 0.035, P.dark);
    });
  }
  // Four energy pylons.
  for (const [i, [px, pz]] of ([[-1.12, -1.12], [1.12, -1.12], [1.12, 1.12], [-1.12, 1.12]] as const).entries()) {
    k.box(px, Y, pz, 0.38, 0.14, 0.38, P.concreteDark, { bevel: 0.025 });
    k.at(px, 0, pz, Math.atan2(-pz, -px), () => {
      k.extrudeAt(0, Y + 0.14, 0, [[-0.13, 0], [0.1, 0], [0.12, 0.6], [0.24, 1.02], [0.16, 1.05], [-0.02, 0.66]], 0.16, P.panel);
      k.extrudeAt(0, Y + 0.14, 0, [[0.101, 0.05], [0.106, 0.05], [0.126, 0.6], [0.121, 0.6]], 0.05, P.black);
      k.box(-0.01, Y + 0.42, 0, 0.26, 0.05, 0.175, P.team, { bottom: true });
      k.bar([0.16, Y + 1.13, 0], [0.32, Y + 1.0, 0], 0.045, P.dark, 10, 0.02);
      k.box(0.18, Y + 1.19, 0, 0.022, 0.03, 0.022, P.beacon);
      if (i % 2 === 0) k.lamp([0.3, Y + 0.95, 0], 1);
    });
    k.pipe([[px * 0.86, Y + 0.05, pz * 0.86], [px * 0.72, Y + 0.05, pz * 0.72]], 0.04, P.galvanised, 8);
  }
  // Launch control bunker on the front edge, uplink on the back edge.
  k.box(0, Y, 1.22, 0.8, 0.28, 0.4, P.concrete, { bevel: 0.04 });
  k.at(0, 0, 1.42, 0, () => {
    door(k, -0.24);
    window3(k, 0.1, Y + 0.15, 0.36, 0.05, 4);
    sign(k, 'restricted', 0.1, Y + 0.05, 0.36, P.yellow, P.markBlack);
    wallLamp(k, -0.04, Y + 0.24, 0.7);
  });
  roofUnit(k, 0.2, Y + 0.28, 1.2, 0.12);
  antennas(k, -0.3, Y + 0.28, 1.14, 4);
  k.box(0, Y, -1.24, 0.56, 0.2, 0.34, P.panelDark, { bevel: 0.015 });
  k.lathe(0, -1.24, [[0.11, Y + 0.2], [0.07, Y + 0.34], [0, Y + 0.34]], P.grey, 12);
  k.moving('slew', [0, 0, -1.24], [0.9, 0.2, 0, -1.2], () => k.at(0, Y + 0.52, -1.24, 0, () => dish(k, 0.26, P.pale, 0.7)));
  // Coolant plant on both flanks.
  for (const s of [-1, 1]) {
    for (const z of [-0.26, 0.26]) {
      k.bar([s * 1.28, Y + 0.13, z - 0.2], [s * 1.28, Y + 0.13, z + 0.2], 0.1, P.white, 14);
      for (const e of [-0.2, 0.2]) k.at(s * 1.28, Y + 0.13, z + e, e < 0 ? Math.PI : 0, () => k.poly(Array.from({ length: 14 }, (_, i): P3 => [Math.cos((i / 14) * Math.PI * 2) * 0.1, Math.sin((i / 14) * Math.PI * 2) * 0.1, 0]), P.pale));
      for (const e of [-0.13, 0.13]) k.box(s * 1.28, Y, z + e, 0.2, 0.05, 0.03, P.dark);
    }
    k.pipe([[s * 1.28, Y + 0.24, -0.26], [s * 1.28, Y + 0.32, -0.26], [s * 1.02, Y + 0.32, -0.12], [s * 0.86, Y + 0.27, -0.1]], 0.024, P.galvanised);
    k.pipe([[s * 1.28, Y + 0.24, 0.26], [s * 1.28, Y + 0.32, 0.26], [s * 1.02, Y + 0.32, 0.12], [s * 0.86, Y + 0.27, 0.1]], 0.024, P.team);
  }
  k.chimney([-0.62, Y + 0.3, 0.2], 0.09, true);
  k.chimney([0.62, Y + 0.3, -0.2], 0.09, true);
  k.lamp([0, Y + 0.75, 0.5], 1.3);
  k.lamp([0, Y + 0.75, -0.5], 1.3);
  fence(k, [[-1.46, -0.8], [-1.46, 0.8]]);
  fence(k, [[1.46, -0.8], [1.46, 0.8]]);
  fence(k, [[-0.86, 1.46], [-0.46, 1.46]]);
  flagPole(k, 0.62, 1.36, Y, 0.95);
  k.fire([0.5, Y + 0.3, 0.4], 0.36);
  k.fire([-1.1, Y + 0.7, -1.1], 0.26);
  k.fire([0, Y + 0.3, 1.2], 0.26);
}

export function oilDerrick(k: Kit): void {
  pad(k, 2, 2, P.gravel);
  // Pump jack.
  const z = 0.36;
  k.box(-0.12, Y, z, 1.36, 0.05, 0.3, P.concrete);
  for (const s of [-0.09, 0.09]) k.box(-0.12, Y + 0.05, z + s, 1.24, 0.035, 0.035, P.bare);
  const pivot: P3 = [0.08, Y + 0.68, z];
  for (const s of [-1, 1]) {
    k.bar([-0.1, Y + 0.08, z + s * 0.12], [0.07, pivot[1], z + s * 0.03], 0.02, P.team);
    k.bar([0.3, Y + 0.08, z + s * 0.12], [0.09, pivot[1], z + s * 0.03], 0.02, P.team);
    k.bar([0.0, Y + 0.36, z + s * 0.08], [0.18, Y + 0.36, z + s * 0.08], 0.011, P.bare);
  }
  const speed = 1.7;
  k.moving('rock', pivot, [0.2, speed, 0], () => {
    k.box(0.05, pivot[1] - 0.01, z, 1.12, 0.075, 0.055, P.yellow);
    k.extrudeAt(0.6, pivot[1] - 0.18, z, [[-0.03, 0], [0.05, 0.02], [0.085, 0.12], [0.085, 0.24], [0.05, 0.34], [-0.03, 0.36]], 0.075, P.yellow);
    k.box(-0.5, pivot[1] - 0.05, z, 0.1, 0.06, 0.18, P.dark);
  });
  // Polished rod: hangs from the horse head.
  k.moving('bob', [0, 0, 0], [0.12, speed, 0], () => {
    for (const s of [-0.022, 0.022]) k.bar([0.69, Y + 0.78, z + s], [0.69, Y + 0.34, z + s], 0.004, P.black);
    k.box(0.69, Y + 0.32, z, 0.05, 0.03, 0.07, P.dark);
    k.bar([0.69, Y + 0.33, z], [0.69, Y + 0.1, z], 0.008, P.galvanised, 6);
  });
  k.cylinder(0.69, Y, z, 0.045, 0.14, P.red, 10);
  for (const s of [-1, 1]) k.bar([0.69, Y + 0.09, z], [0.69, Y + 0.09, z + s * 0.12], 0.02, P.red, 8);
  // Crank and counterweights.
  const crank: P3 = [-0.46, Y + 0.24, z];
  k.box(crank[0], Y + 0.08, z, 0.2, 0.2, 0.13, P.grey, { bevel: 0.015 });
  k.moving('spin', crank, [2, speed], () => {
    for (const s of [-1, 1]) {
      k.box(crank[0], crank[1] - 0.2, z + s * 0.095, 0.06, 0.26, 0.025, P.dark, { bottom: true });
      k.extrudeAt(crank[0], crank[1] - 0.24, z + s * 0.125, [[-0.07, 0], [0.07, 0], [0.1, 0.07], [0.06, 0.15], [-0.06, 0.15], [-0.1, 0.07]], 0.035, P.yellow);
    }
  });
  k.moving('bob', [0, 0, 0], [-0.1, speed, 0], () => {
    for (const s of [-1, 1]) k.bar([-0.5, Y + 0.66, z + s * 0.09], [-0.48, Y + 0.2, z + s * 0.1], 0.011, P.dark);
  });
  k.box(-0.7, Y + 0.05, z, 0.18, 0.16, 0.16, P.steelOlive);
  railRing(k, -0.44, Y, z, 0.76, 0.44, 0.12);

  // Drilling derrick.
  lattice(k, -0.45, Y + 0.16, -0.46, 1.7, 0.5, 0.12, 9, P.rust, 0.016);
  k.box(-0.45, Y + 0.1, -0.46, 0.66, 0.06, 0.66, P.plate);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(-0.45 + sx * 0.28, Y, -0.46 + sz * 0.28, 0.06, 0.1, 0.06, P.dark);
  k.box(-0.45, Y + 1.86, -0.46, 0.2, 0.05, 0.2, P.yellow);
  k.bar([-0.45, Y + 1.86, -0.46], [-0.45, Y + 0.16, -0.46], 0.012, P.dark, 6);
  k.box(-0.45, Y + 0.98, -0.46, 0.08, 0.13, 0.06, P.yellow);
  for (const s of [-0.03, 0.03]) k.bar([-0.45 + s, Y + 1.1, -0.46], [-0.45 + s, Y + 1.86, -0.46], 0.003, P.black);
  k.box(-0.45, Y + 1.91, -0.46, 0.025, 0.03, 0.025, P.beacon);
  railRing(k, -0.45, Y + 0.16, -0.46, 0.64, 0.64, 0.09);
  k.box(-0.62, Y + 0.16, -0.32, 0.16, 0.15, 0.14, P.steelBlue);
  stair(k, 0.12 - 0.02, Y, -0.46, -0.2, 0.16, 0.12);
  // Tanks and flow lines.
  tank(k, 0.42, -0.52, 0.2, 0.42, P.white);
  tank(k, 0.79, -0.7, 0.14, 0.34, P.rust);
  tank(k, 0.79, -0.34, 0.14, 0.34, P.rust);
  k.pipe([[0.69, Y + 0.09, z - 0.12], [0.69, Y + 0.09, 0.05], [0.42, Y + 0.09, 0.05], [0.42, Y + 0.09, -0.32]], 0.018, P.red);
  k.pipe([[-0.12, Y + 0.2, -0.46], [0.05, Y + 0.2, -0.46], [0.05, Y + 0.07, -0.2], [0.42, Y + 0.07, -0.2]], 0.018, P.galvanised);
  drums(k, 0.3, 0.76, 6);
  k.at(-0.3, 0, 0.87, 0, () => {
    k.bar([-0.12, Y, 0], [-0.12, Y + 0.2, 0], 0.008, P.galvanised);
    k.bar([0.12, Y, 0], [0.12, Y + 0.2, 0], 0.008, P.galvanised);
    sign(k, 'flammable', 0, Y + 0.14, 0.3, P.yellow, P.markBlack);
  });
  flagPole(k, 0.86, 0.82, Y, 0.85);
  floodlight(k, -0.88, 0.84, 0.75, 2.5);
  floodlight(k, 0.1, -0.86, 0.7, 0.3, Y, 0.8);
  k.chimney([0.42, Y + 0.5, -0.52], 0.05);
  k.fire([-0.45, Y + 0.25, -0.46], 0.32);
  k.fire([0.42, Y + 0.45, -0.52], 0.3);
}

export function hospital(k: Kit): void {
  pad(k, 3, 2, P.slab);
  // Three-storey ward block and a lower clinic.
  const roof = block(k, -0.66, -0.36, 1.36, 0.92, 0.86, P.whiteWall, P.team);
  sides(k, -0.66, -0.36, 1.36, 0.86, (len, side) => {
    k.box(0, Y, 0.006, len + 0.012, 0.09, 0.012, P.concreteDark);
    for (let f = 0; f < 3; f++) {
      if (f === 0 && side === 0) {
        windows(k, -0.34, Y + 0.12, 0.5, 3, 0.12, 0.13);
        continue;
      }
      windows(k, 0, Y + 0.12 + f * 0.3, len * 0.9, side % 2 ? 4 : 7, 0.12, 0.14);
      k.box(0, Y + 0.3 * f - 0.015, 0.006, len + 0.012, 0.022, 0.012, P.concrete);
    }
  });
  const low = block(k, 0.66, -0.4, 1.24, 0.4, 0.94, P.whiteWall, P.green);
  sides(k, 0.66, -0.4, 1.24, 0.94, (len, side) => {
    if (side === 1) return;
    k.box(0, Y, 0.006, len + 0.012, 0.09, 0.012, P.concreteDark);
    windows(k, side === 0 ? 0.26 : 0, Y + 0.16, side === 0 ? 0.64 : len * 0.88, side === 0 ? 3 : 5, 0.13, 0.14);
    if (side === 0) {
      door(k, -0.24, Y, P.green);
      wallLamp(k, -0.06, Y + 0.32, 0.8);
      sign(k, 'hospital', 0.2, Y + 0.41, 0.66, P.white, P.markGreen);
    }
  });
  // Green plus on the ward block, front and side, lit at night.
  for (const [x, z, yaw] of [[-0.28, 0.07, 0], [0.02, -0.36, -Math.PI / 2]] as const) {
    k.at(x, 0, z, yaw, () => {
      k.box(0, Y + 0.62, 0.02, 0.09, 0.27, 0.03, P.green, { bottom: true });
      k.box(0, Y + 0.71, 0.022, 0.27, 0.09, 0.03, P.green, { bottom: true });
    });
  }
  // Rooftop helipad.
  k.lathe(-0.66, -0.36, [[0.3, roof + 0.05], [0.36, roof + 0.08], [0.36, roof + 0.11], [0.36, roof + 0.11], [0, roof + 0.11]], P.concreteDark, 24);
  stencil(k, 'plusH', [-0.66 - 0.28, roof + 0.118, -0.36 + 0.28], [0.56, 0, 0], [0, 0, -0.56], P.mark, 0.125, 0.25);
  k.detail(() => {
    for (let i = 0; i < 8; i++) k.box(-0.66 + Math.cos((i * Math.PI) / 4) * 0.34, roof + 0.11, -0.36 + Math.sin((i * Math.PI) / 4) * 0.34, 0.02, 0.014, 0.02, P.lamp);
  });
  k.box(-1.16, roof, -0.6, 0.26, 0.17, 0.28, P.white, { top: P.roof });
  hvac(k, 0.98, low, -0.56, 0.18);
  hvac(k, 0.5, low, -0.62, 0.16);
  roofUnit(k, 0.78, low, -0.2, 0.13);
  antennas(k, -1.2, roof + 0.17, -0.64, 3);
  for (const x of [-0.16, -0.08]) vent(k, x, roof, -0.68, 0.025, 0.07);
  // Ambulance bay.
  k.box(-0.42, Y + 0.33, 0.26, 0.76, 0.03, 0.42, P.white);
  k.box(-0.42, Y + 0.325, 0.474, 0.76, 0.045, 0.012, P.green);
  for (const x of [-0.76, -0.08]) k.bar([x, Y, 0.42], [x, Y + 0.33, 0.42], 0.016, P.pale, 8);
  line(k, -0.42, 0.52, 0.8, 0.86, P.asphalt);
  ambulance(k, -0.42, 0.5);
  line(k, 0.66, 0.62, 1.2, 0.56, P.asphalt);
  k.detail(() => {
    for (let i = 0; i < 6; i++) line(k, 0.16 + i * 0.2, 0.68, 0.012, 0.36, P.line, PAD + 0.006);
  });
  // Ward tents, generator and hedge planters.
  k.at(-1.18, Y, 0.55, 0, () => {
    k.extrude([[-0.17, 0], [0.17, 0], [0.17, 0.12], [0, 0.24], [-0.17, 0.12]], -0.3, 0.3, P.canvas);
    k.box(0, 0, 0.302, 0.12, 0.15, 0.006, P.black);
    k.box(0, 0.165, 0.304, 0.022, 0.05, 0.006, P.green);
    k.box(0, 0.18, 0.305, 0.05, 0.022, 0.006, P.green);
  });
  k.box(1.36, Y, 0.24, 0.18, 0.16, 0.3, P.steelOlive);
  flagPole(k, 0.12, 0.9, Y, 0.95);
  floodlight(k, 1.4, 0.88, 0.8, -2.4);
  floodlight(k, -1.42, 0.12, 0.8, -1);
  k.fire([-0.6, roof, -0.3], 0.34);
  k.fire([0.7, low, -0.4], 0.3);
}

/** Parked box ambulance, nose to +Z. */
function ambulance(k: Kit, x: number, z: number): void {
  k.at(x, Y, z, Math.PI / 2, () => {
    k.box(-0.07, 0.045, 0, 0.32, 0.17, 0.19, P.white, { bevel: 0.012, bottom: true });
    k.box(0.15, 0.045, 0, 0.13, 0.075, 0.175, P.white, { bevel: 0.012, bottom: true });
    k.box(0.115, 0.115, 0, 0.09, 0.07, 0.165, P.glass);
    k.box(-0.07, 0.1, 0, 0.324, 0.022, 0.194, P.green, { bottom: true });
    k.box(0.06, 0.215, 0, 0.022, 0.016, 0.1, P.beacon);
    for (const sx of [-0.15, 0.14]) for (const s of [-1, 1]) k.bar([sx, 0.04, s * 0.06], [sx, 0.04, s * 0.097], 0.04, P.black, 12);
  });
}

export function radarTower(k: Kit): void {
  pad(k, 2, 2, P.gravel);
  const [x, z] = [-0.12, -0.12];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(x + sx * 0.42, Y, z + sz * 0.42, 0.2, 0.1, 0.2, P.concrete, { bevel: 0.015 });
  lattice(k, x, Y + 0.08, z, 1.72, 0.86, 0.36, 7, P.galvanised, 0.02);
  // Alternate bays carry aviation colours.
  for (const f of [0.24, 0.52, 0.8]) {
    const w = 0.86 - 0.5 * f + 0.03;
    for (const s of [-1, 1]) {
      k.box(x, Y + 0.08 + 1.72 * f, z + (s * w) / 2, w + 0.03, 0.05, 0.03, P.red, { bottom: true });
      k.box(x + (s * w) / 2, Y + 0.08 + 1.72 * f, z, 0.03, 0.05, w - 0.03, P.red, { bottom: true });
    }
  }
  const top = Y + 1.8;
  k.box(x, top, z, 0.74, 0.035, 0.74, P.tread, { bottom: true });
  railRing(k, x, top + 0.035, z, 0.72, 0.72, 0.1);
  k.box(x - 0.18, top + 0.035, z - 0.18, 0.26, 0.17, 0.26, P.white, { bevel: 0.01 });
  k.box(x - 0.18, top + 0.14, z - 0.18, 0.27, 0.03, 0.27, P.team, { bottom: true });
  k.cylinder(x + 0.04, top + 0.035, z + 0.04, 0.09, 0.14, P.dark, 12, 0.06);
  // Turning search antenna: a curved slotted reflector.
  k.moving('spin', [x + 0.04, 0, z + 0.04], [1, 1.1], () => {
    const n = 10;
    const [ax, az, y] = [x + 0.04, z + 0.04, top + 0.24];
    k.bar([ax, top + 0.17, az], [ax, y + 0.16, az], 0.03, P.dark, 8);
    for (let i = 0; i < n; i++) {
      const p = (j: number, up: number): P3 => {
        const s = (j / n) * 2 - 1;
        return [ax - 0.05 + s * s * 0.16, y + up * 0.3, az + s * 0.52];
      };
      k.poly([p(i, 0), p(i, 1), p(i + 1, 1), p(i + 1, 0)], P.pale);
      k.poly([p(i + 1, 0), p(i + 1, 1), p(i, 1), p(i, 0)].map((q): P3 => [q[0] - 0.012, q[1], q[2]]), P.grey);
      k.bar(p(i, 0), p(i + 1, 0), 0.008, P.dark);
      k.bar(p(i, 1), p(i + 1, 1), 0.008, P.dark);
    }
    k.bar([ax, y + 0.1, az], [ax + 0.26, y + 0.12, az], 0.01, P.dark);
    k.box(ax + 0.27, y + 0.09, az, 0.05, 0.06, 0.16, P.dark);
    k.box(ax - 0.17, y + 0.06, az, 0.12, 0.13, 0.2, P.grey, { bevel: 0.01 });
  });
  k.box(x + 0.34, top + 0.13, z + 0.34, 0.025, 0.03, 0.025, P.beacon);
  k.box(x - 0.34, top + 0.13, z + 0.34, 0.025, 0.03, 0.025, P.beacon);
  // Zig-zag stair inside the tower.
  for (let i = 0; i < 5; i++) {
    const y = Y + 0.05 + i * 0.34;
    k.at(x, y, z + (i % 2 ? 0.09 : -0.09), i % 2 ? Math.PI : 0, () => stair(k, -0.16, 0, 0, 0.32, 0.34, 0.1));
  }
  // Equipment huts and power.
  const hut = block(k, 0.6, 0.56, 0.56, 0.34, 0.46, P.panel, P.team);
  sides(k, 0.6, 0.56, 0.56, 0.46, (_len, side) => {
    if (side === 0) {
      door(k, -0.12);
      window3(k, 0.12, Y + 0.17, 0.13, 0.1);
      wallLamp(k, 0.02, Y + 0.28, 0.8);
    } else if (side !== 2) window3(k, 0, Y + 0.17, 0.2, 0.1);
  });
  roofUnit(k, 0.62, hut, 0.54, 0.13);
  k.at(0.44, hut, 0.44, 0.6, () => k.at(0, 0.14, 0, 0, () => dish(k, 0.11, P.white, 0.6)));
  container(k, 0.7, -0.62, 0, P.steelOlive);
  drums(k, 0.38, -0.8, 4, P.olive);
  k.detail(() => {
    for (let i = 0; i < 6; i++) k.box(0.36 - i * 0.005, Y, 0.3 - i * 0.12, 0.1, 0.008, 0.1, P.tread);
  });
  k.at(-0.4, 0, 0.955, 0, () => sign(k, 'restricted', 0, Y + 0.09, 0.3, P.yellow, P.markBlack));
  fence(k, [[0.2, 0.95], [-0.95, 0.95], [-0.95, -0.95], [0.95, -0.95], [0.95, 0.2]]);
  flagPole(k, -0.72, 0.72, Y, 0.95);
  floodlight(k, 0.88, 0.0, 0.7, 1);
  k.fire([x, Y + 0.6, z], 0.28);
  k.fire([0.6, hut, 0.55], 0.24);
}

export function borderCheckpoint(k: Kit): void {
  pad(k, 2, 2, P.asphalt);
  // Canopy over two lanes that run east to west.
  for (const [x, z] of [[-0.32, -0.12], [0.36, -0.12], [-0.32, 0.62], [0.36, 0.62]]) {
    k.box(x, Y, z, 0.1, 0.08, 0.1, P.concrete);
    k.bar([x, Y, z], [x, Y + 0.62, z], 0.024, P.pale, 8);
  }
  k.box(0.02, Y + 0.62, 0.25, 0.94, 0.07, 1.06, P.white, { bottom: true, top: P.steelRoof });
  sides(k, 0.02, 0.25, 0.95, 1.07, (len, side) => {
    k.box(0, Y + 0.6, 0.004, len + 0.01, 0.11, 0.012, P.team, { bottom: true });
    if (side !== 2) stencil(k, 'checkpoint', [-0.38, Y + 0.605, 0.0115], [0.76, 0, 0], [0, 0.1, 0], P.mark);
  });
  for (const z of [0.02, 0.48]) {
    k.box(0.02, Y + 0.605, z, 0.3, 0.014, 0.05, P.lamp, { bottom: true });
    k.lamp([0.02, Y + 0.5, z], 0.9);
  }
  // Inspection booth between the lanes.
  k.box(0.02, Y, 0.25, 0.5, 0.05, 0.2, P.concrete, { bevel: 0.012 });
  k.box(0.02, Y + 0.05, 0.25, 0.3, 0.13, 0.15, P.white);
  k.box(0.02, Y + 0.18, 0.25, 0.29, 0.13, 0.14, P.glass);
  k.box(0.02, Y + 0.31, 0.25, 0.36, 0.025, 0.21, P.dark, { bottom: true });
  // Boom gates, raised and lowered.
  for (const [i, x, z, s] of [[0, 0.5, 0.25, -1], [1, -0.46, 0.25, 1]] as const) {
    k.box(x, Y, z, 0.08, 0.17, 0.08, P.yellow, { bevel: 0.008 });
    k.moving('slew', [x, 0, z], [i ? 0.5 : -0.5, 0.45, i * 2, 0], () => {
      const n = 7;
      for (let j = 0; j < n; j++) k.bar([x, Y + 0.14, z + (s * 0.36 * j) / n], [x, Y + 0.14, z + (s * 0.36 * (j + 1)) / n], 0.011, j % 2 ? P.white : P.red);
      k.box(x, Y + 0.11, z - s * 0.07, 0.05, 0.06, 0.08, P.dark);
    });
  }
  // Lane paint.
  for (const z of [0.0, 0.5]) {
    k.detail(() => {
      for (let i = 0; i < 4; i++) line(k, -0.8 + i * 0.5, z + 0.23, 0.22, 0.014, P.line);
    });
    hazardGround(k, 0.68, z, 0.05, 0.38);
    hazardGround(k, -0.66, z, 0.05, 0.38);
  }
  // Guard house.
  const roof = block(k, -0.36, -0.66, 0.96, 0.36, 0.5, P.brick, P.team);
  sides(k, -0.36, -0.66, 0.96, 0.5, (len, side) => {
    k.box(0, Y, 0.006, len + 0.012, 0.07, 0.012, P.concreteDark);
    if (side === 0) {
      door(k, 0.02);
      windows(k, -0.28, Y + 0.16, 0.36, 2, 0.13, 0.11);
      window3(k, 0.3, Y + 0.16, 0.18, 0.11);
      wallLamp(k, 0.15, Y + 0.31, 0.7);
    } else windows(k, 0, Y + 0.16, len * 0.8, side === 2 ? 4 : 2, 0.13, 0.11);
  });
  roofUnit(k, -0.2, roof, -0.68, 0.13);
  antennas(k, -0.7, roof, -0.8, 3);
  // Watchtower.
  const [tx, tz] = [0.66, -0.62];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.bar([tx + sx * 0.18, Y, tz + sz * 0.18], [tx + sx * 0.13, Y + 0.86, tz + sz * 0.13], 0.02, P.wood);
  for (const s of [-1, 1]) {
    k.bar([tx - 0.17, Y + 0.12, tz + s * 0.17], [tx + 0.14, Y + 0.7, tz + s * 0.14], 0.012, P.wood);
    k.bar([tx + s * 0.17, Y + 0.12, tz - 0.17], [tx + s * 0.14, Y + 0.7, tz + 0.14], 0.012, P.wood);
  }
  k.box(tx, Y + 0.84, tz, 0.4, 0.03, 0.4, P.wood, { bottom: true });
  sandbags(k, [[tx - 0.17, tz - 0.17], [tx + 0.17, tz - 0.17], [tx + 0.17, tz + 0.17], [tx - 0.17, tz + 0.17], [tx - 0.17, tz - 0.17]], 3, Y + 0.87);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.bar([tx + sx * 0.17, Y + 0.87, tz + sz * 0.17], [tx + sx * 0.17, Y + 1.2, tz + sz * 0.17], 0.012, P.wood);
  for (const s of [-1, 1]) k.poly(s > 0 ? [[tx - 0.26, Y + 1.18, tz + 0.26], [tx + 0.26, Y + 1.18, tz + 0.26], [tx + 0.26, Y + 1.3, tz], [tx - 0.26, Y + 1.3, tz]] : [[tx + 0.26, Y + 1.18, tz - 0.26], [tx - 0.26, Y + 1.18, tz - 0.26], [tx - 0.26, Y + 1.3, tz], [tx + 0.26, Y + 1.3, tz]], P.steelRoof);
  k.at(tx - 0.2, 0, tz, Math.PI / 2, () => ladder(k, 0, Y, Y + 0.9));
  k.box(tx, Y + 1.0, tz + 0.2, 0.09, 0.08, 0.06, P.dark, { bottom: true });
  k.box(tx, Y + 1.01, tz + 0.232, 0.07, 0.06, 0.006, P.lamp);
  // Barriers.
  barrier(k, -0.8, 0.86, 0, 0.3, P.white);
  barrier(k, -0.46, 0.88, 0.1, 0.3);
  barrier(k, 0.56, 0.88, -0.06, 0.3);
  barrier(k, 0.88, 0.84, 0.12, 0.2, P.white);
  fence(k, [[-0.95, -0.38], [-0.95, -0.95], [0.95, -0.95], [0.95, -0.38]], Y, 0.26);
  flagPole(k, 0.24, -0.4, Y, 1.05);
  k.fire([-0.36, roof, -0.6], 0.26);
  k.fire([0.02, Y + 0.6, 0.3], 0.22);
}

// ---------------------------------------------------------------------------
// Building sites and ruins
// ---------------------------------------------------------------------------

export const BAY = { width: 0.5, height: 0.3 } as const;

/** One bay of tube scaffolding along X, standing at y = 0, outside face at +Z. */
export function scaffoldBay(k: Kit): void {
  const [w, h, d] = [BAY.width, BAY.height, 0.1];
  for (const z of [0, d]) k.bar([-w / 2, 0, z], [-w / 2, h + 0.02, z], 0.007, P.galvanised, 3);
  k.bar([0, 0, d], [0, h + 0.02, d], 0.006, P.galvanised, 3);
  k.bar([-w / 2, 0.13, d], [w / 2, 0.13, d], 0.005, P.galvanised, 3);
  k.bar([-w / 2, 0.01, d + 0.004], [0, h, d + 0.004], 0.005, P.galvanised, 3);
  k.box(0, 0, d / 2, w, 0.012, d - 0.02, P.scaffoldBoard, { bottom: true });
}

/** Tower crane, taller than every building. */
export const CRANE_HEIGHT = 2.25;
export function siteCrane(k: Kit): void {
  const h = CRANE_HEIGHT;
  k.box(0, -0.3, 0, 0.3, 0.36, 0.3, P.concrete);
  lattice(k, 0, 0.05, 0, h - 0.15, 0.1, 0.1, 16, P.yellow, 0.009);
  k.moving('slew', [0, 0, 0], [1.3, 0.3, 0, 0], () => {
    k.box(0, h - 0.11, 0, 0.13, 0.04, 0.13, P.dark);
    cab(k, 0.05, h - 0.08, 0.11, 0.1, 0.13, 0.09);
    k.bar([0, h - 0.08, 0], [0, h + 0.3, 0], 0.02, P.yellow, 4, 0.008);
    for (const z of [-0.035, 0.035]) k.bar([-0.5, h, z], [1.5, h, z], 0.008, P.yellow);
    k.bar([-0.05, h + 0.07, 0], [1.46, h + 0.07, 0], 0.008, P.yellow);
    for (let i = 0; i < 15; i++) {
      const x = i * 0.1;
      k.bar([x, h, -0.035], [x + 0.05, h + 0.07, 0], 0.004, P.yellow);
      k.bar([x + 0.05, h + 0.07, 0], [x + 0.1, h, 0.035], 0.004, P.yellow);
    }
    k.bar([0, h + 0.3, 0], [1.1, h + 0.075, 0], 0.004, P.black);
    k.bar([0, h + 0.3, 0], [-0.45, h + 0.01, 0], 0.004, P.black);
    k.box(-0.44, h - 0.13, 0, 0.13, 0.15, 0.1, P.concrete);
    k.box(0.92, h - 0.035, 0, 0.08, 0.03, 0.09, P.dark);
    k.bar([0.92, h - 0.03, 0], [0.92, h - 0.62, 0], 0.003, P.black);
    k.box(0.92, h - 0.68, 0, 0.03, 0.06, 0.03, P.yellow);
    for (const s of [-1, 1]) k.bar([0.92, h - 0.67, 0], [0.92 + s * 0.13, h - 0.78, 0], 0.003, P.black);
    k.box(0.92, h - 0.81, 0, 0.32, 0.03, 0.05, P.rust);
    k.box(0, h + 0.3, 0, 0.02, 0.025, 0.02, P.beacon);
  });
}
