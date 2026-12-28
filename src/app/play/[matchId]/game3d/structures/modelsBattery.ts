/**
 * The missile battery of a base as each nation builds its own (`nativeArms`): Patriot, HQ-9, Sky Sabre, S-400 and 3rd Khordad.
 * All stand on the plot of the Missile Emplacement, with its cabin, its store and the ways of its crew, and what they fire is in
 * src/app/arsenal/calls.ts. As many muzzles as the real launcher has tubes or rails, each at the mouth of its own.
 */

import type { PlayableCountryId } from '@/config/countries';
import type { Aim } from './kinds';
import type { Kit, P3, Surface } from './kit';
import type { Spotlight } from './threat';
import { flagSmall } from './modelsField';
import { PAD, PAINT as P, antennas, barrier, crates, door, floodlight, hazardGround, lattice, line, pad, roofUnit, wallLamp, window3 } from './props';

const Y = PAD;

export interface Battery {
  readonly build: (k: Kit) => void;
  readonly aim: Aim;
  readonly light: Spotlight;
}

// ---------------------------------------------------------------------------
// What several of them have
// ---------------------------------------------------------------------------

/** Slab, command cabin, store, lamp and flag. The crew walks along the east and the south edge (routes.ts). */
function plot(k: Kit, ground: Surface = P.slab): void {
  pad(k, 2, 2, ground);
  k.box(0.74, Y, -0.76, 0.4, 0.26, 0.3, P.steelOlive);
  k.at(0.74, 0, -0.61, 0, () => {
    window3(k, 0.08, Y + 0.13, 0.12, 0.07, 1);
    wallLamp(k, -0.08, Y + 0.2, 0.5);
  });
  roofUnit(k, 0.7, Y + 0.26, -0.78, 0.1);
  antennas(k, 0.84, Y + 0.26, -0.84, 2);
  k.box(-0.74, Y, 0.74, 0.36, 0.2, 0.3, P.concreteDark, { bevel: 0.02 });
  k.at(-0.55, 0, 0.74, -Math.PI / 2, () => door(k, 0, Y - 0.03, P.team));
  hazardGround(k, 0, 0.93, 0.62, 0.06);
  floodlight(k, -0.92, -0.92, 0.62, -0.8);
  flagSmall(k, -0.94, 0.5);
  k.fire([0.72, Y + 0.25, -0.75], 0.2);
}

/** Height of the bed of a lorry over its wheels. */
const BED = Y + 0.125;
/** A heavy lorry along X, its cab at +X, in the current space; `axles` are where its wheels stand. */
function lorry(k: Kit, long: number, wide: number, axles: readonly number[], paint: Surface = P.olive): void {
  const front = long / 2;
  k.box(0, Y + 0.055, 0, long, 0.04, wide * 0.55, P.dark);
  k.box(-0.1, BED - 0.032, 0, long - 0.2, 0.032, wide, paint);
  k.box(front - 0.09, Y + 0.07, 0, 0.19, 0.175, wide, paint, { bevel: 0.022 });
  k.box(front - 0.002, Y + 0.155, 0, 0.016, 0.06, wide * 0.84, P.glass);
  k.box(front - 0.09, Y + 0.245, 0, 0.12, 0.006, wide * 0.7, P.team);
  // From very far off a lorry is a box.
  if (k.level === 3) return;
  for (const x of axles)
    for (const s of [-1, 1]) {
      const [inner, outer] = [s * wide * 0.27, s * wide * 0.49];
      k.bar([x, Y + 0.05, inner], [x, Y + 0.05, outer], 0.05, P.black, 10);
      k.bar([x, Y + 0.05, outer], [x, Y + 0.05, outer + s * 0.002], 0.05, P.dark, 10, 0.001);
    }
}

/** Feet a launcher stands on when it fires. */
function feet(k: Kit, x: number, z: number): void {
  for (const s of [-1, 1]) {
    k.box(x, Y + 0.07, s * z * 0.75, 0.05, 0.03, z * 0.5, P.dark);
    k.box(x, Y, s * z, 0.045, 0.1, 0.03, P.bare);
    k.box(x, Y, s * z, 0.1, 0.014, 0.08, P.dark);
  }
}

/** A bank of earth from one place to another, sloped on both sides. */
function bank(k: Kit, [ax, az]: readonly [number, number], [bx, bz]: readonly [number, number], high: number, m: Surface): void {
  const long = Math.hypot(bx - ax, bz - az);
  k.at((ax + bx) / 2, Y, (az + bz) / 2, Math.atan2(bz - az, bx - ax) + Math.PI / 2, () => k.extrude([[-0.12, 0], [0.12, 0], [0.045, high], [-0.045, high]], -long / 2, long / 2, m));
}

/** A flat radar face looking along +X and up by `lean`, standing at the origin of the current space. */
function face(k: Kit, wide: number, high: number, lean: number, m: Surface): void {
  const [c, s] = [Math.cos(lean), Math.sin(lean)];
  const at = (out: number, up: number, z: number): P3 => [out * c - up * s, out * s + up * c, z];
  const slab = (out: number, deep: number, low: number, top: number, w: number, paint: Surface) => {
    const [z0, z1] = [-w / 2, w / 2];
    const quad = (a: P3, b: P3, d: P3, e: P3) => k.poly([a, b, d, e], paint);
    const back = out - deep;
    quad(at(out, low, z1), at(out, low, z0), at(out, top, z0), at(out, top, z1));
    quad(at(back, low, z0), at(back, low, z1), at(back, top, z1), at(back, top, z0));
    quad(at(back, top, z1), at(out, top, z1), at(out, top, z0), at(back, top, z0));
    quad(at(out, low, z1), at(back, low, z1), at(back, low, z0), at(out, low, z0));
    quad(at(back, low, z1), at(out, low, z1), at(out, top, z1), at(back, top, z1));
    quad(at(out, low, z0), at(back, low, z0), at(back, top, z0), at(out, top, z0));
  };
  slab(0.03, 0.06, 0, high, wide, m);
  slab(0.036, 0.008, 0.03, high - 0.03, wide - 0.06, P.dark);
}

/** Warning lamp and searchlight, on whatever ends at the height `from`. */
function light(k: Kit, { x, y, z }: Spotlight, from: number): void {
  k.bar([x - 0.06, from, z], [x - 0.06, y - 0.03, z], 0.014, P.dark);
  k.bar([x - 0.085, y - 0.02, z], [x - 0.01, y - 0.004, z], 0.04, P.dark, 12, 0.055);
  k.bar([x - 0.011, y - 0.004, z], [x - 0.005, y - 0.002, z], 0.048, P.lamp, 12, 0.001);
}

/** A round of tubes that stand upright: the missile leaves straight up, so they never turn. */
function upright(k: Kit, places: readonly (readonly [number, number])[], r: number, high: number, m: Surface): void {
  const top = BED + high;
  k.gunPart = k.moving('gun', [places[0][0], BED, places[0][1]], [0, places[0][0], places[0][1]], () => {
    for (const [x, z] of places) {
      k.cylinder(x, BED - 0.004, z, r, high, m, 12);
      k.cylinder(x, top - 0.004, z, r * 0.84, 0.014, P.white, 12);
      k.detail(() => {
        for (const f of [0.1, 0.45, 0.82]) k.lathe(x, z, [[r, BED + high * f], [r * 1.08, BED + high * f], [r * 1.08, BED + high * f + 0.022], [r, BED + high * f + 0.022]], P.dark, 12);
      });
      k.muzzle([x, top + 0.03, z]);
    }
  });
}

const grid = (xs: readonly number[], zs: readonly number[]) => xs.flatMap((x) => zs.map((z) => [x, z] as const));

// ---------------------------------------------------------------------------
// The five
// ---------------------------------------------------------------------------

const UPRIGHT: Aim = { missile: true, drop: true, rest: 0, lights: true, still: true };
const turning = (rest: number): Aim => ({ missile: true, drop: false, rest, lights: true });

const PATRIOT_LIGHT: Spotlight = { x: -0.3, y: Y + 0.52, z: 0, lamp: -0.36 };
/** Four big boxes on a turntable, slanted while they wait, and a square radar face on a trailer. */
function patriot(k: Kit): void {
  plot(k);
  // The trailer, and walls of concrete slabs on two sides.
  k.box(0, Y + 0.09, 0, 1.24, 0.05, 0.3, P.sand);
  for (const x of [-0.5, -0.38]) for (const s of [-1, 1]) k.bar([x, Y + 0.052, s * 0.09], [x, Y + 0.052, s * 0.165], 0.052, P.black, 10);
  for (const x of [-0.2, 0.44]) feet(k, x, 0.36);
  for (let i = 0; i < 6; i++) k.box(-0.6 + i * 0.2, Y, -0.86, 0.19, 0.27, 0.05, P.concrete, { bevel: 0.01 });
  for (let i = 0; i < 6; i++) k.box(-0.86, Y, -0.72 + i * 0.2, 0.05, 0.27, 0.19, P.concrete, { bevel: 0.01 });
  k.cylinder(0, Y + 0.14, 0, 0.19, 0.04, P.bare, 18);
  const [px, py] = [-0.2, Y + 0.24];
  k.moving('yaw', [0, 0, 0], [], () => {
    k.cylinder(0, Y + 0.18, 0, 0.17, 0.02, P.dark, 18);
    k.box(-0.08, Y + 0.18, 0, 0.36, 0.05, 0.3, P.sand);
    for (const s of [-1, 1]) k.extrudeAt(px, Y + 0.2, s * 0.13, [[-0.07, 0], [0.09, 0], [0.03, 0.075], [-0.03, 0.075]], 0.03, P.sand);
    light(k, PATRIOT_LIGHT, Y + 0.2);
    k.box(-0.3, Y + 0.18, 0, 0.14, 0.04, 0.08, P.sand);
  });
  k.gunPart = k.moving('gun', [px, py, 0], [1, 0, 0], () => {
    k.bar([px, py, -0.15], [px, py, 0.15], 0.026, P.dark, 8);
    k.box(px + 0.32, py - 0.015, 0, 0.72, 0.03, 0.44, P.dark, { bottom: true });
    for (const s of [-1, 1])
      for (const h of [0, 1]) {
        const [cy, cz] = [py + 0.016 + h * 0.208, s * 0.122];
        k.box(px + 0.34, cy, cz, 0.78, 0.2, 0.236, P.sand, { bevel: 0.012, bottom: true });
        k.box(px + 0.731, cy + 0.02, cz, 0.006, 0.16, 0.196, P.pale, { bottom: true });
        k.box(px - 0.052, cy + 0.02, cz, 0.006, 0.16, 0.196, P.dark, { bottom: true });
        k.detail(() => {
          for (const x of [0.06, 0.34, 0.62]) k.box(px + x, cy - 0.003, cz, 0.022, 0.208, 0.243, P.dark, { bottom: true });
        });
        k.muzzle([px + 0.76, cy + 0.1, cz]);
      }
    k.box(px + 0.34, py + 0.424, 0, 0.2, 0.004, 0.46, P.team);
  });
  // The radar, slanted back on its own trailer.
  k.box(0.62, Y + 0.06, 0.6, 0.4, 0.06, 0.26, P.sand);
  for (const s of [-1, 1]) k.bar([0.52, Y + 0.045, 0.6 + s * 0.08], [0.52, Y + 0.045, 0.6 + s * 0.13], 0.045, P.black, 10);
  k.box(0.76, Y, 0.6, 0.05, 0.07, 0.16, P.dark);
  k.box(0.56, Y + 0.12, 0.6, 0.18, 0.16, 0.24, P.sand, { bevel: 0.015 });
  k.at(0.7, Y + 0.115, 0.6, 0, () => face(k, 0.4, 0.42, 0.3, P.sand));
  k.fire([0.0, Y + 0.25, 0.1], 0.26);
}

const HQ9_LIGHT: Spotlight = { x: 0.56, y: Y + 0.36, z: -0.08, lamp: 0.5 };
/** One long lorry with four upright tubes at its tail, in a pen of earth banks, and a radar lorry beside it. */
function hq9(k: Kit): void {
  plot(k, P.gravel);
  line(k, 0, -0.08, 1.7, 0.5, P.asphalt);
  bank(k, [-0.86, -0.66], [0.42, -0.66], 0.3, P.bag);
  bank(k, [-0.8, -0.6], [-0.8, 0.42], 0.3, P.bag);
  k.at(0.02, 0, -0.08, 0, () => {
    lorry(k, 1.32, 0.32, [0.46, 0.28, -0.3, -0.48]);
    for (const x of [-0.12, -0.61]) feet(k, x, 0.24);
    k.box(0.22, BED, 0, 0.3, 0.14, 0.28, P.olive, { bevel: 0.015 });
    k.box(-0.36, BED, 0, 0.4, 0.03, 0.3, P.dark);
  });
  light(k, HQ9_LIGHT, Y + 0.24);
  upright(k, grid([-0.43, -0.26], [-0.165, 0.005]), 0.078, 0.86, P.olive);
  k.box(-0.345, BED + 0.6, -0.08, 0.34, 0.05, 0.34, P.team, { bottom: true });
  // The guidance radar: one tall face over the whole lorry.
  k.at(0.34, 0, 0.52, 0, () => {
    lorry(k, 0.84, 0.24, [0.26, -0.12, -0.28]);
    k.box(-0.2, BED, 0, 0.24, 0.09, 0.22, P.olive, { bevel: 0.012 });
    k.at(-0.1, BED - 0.005, 0, -Math.PI / 2, () => face(k, 0.5, 0.46, 0.2, P.olive));
  });
  crates(k, -0.4, 0.62, 0.2);
  k.fire([-0.34, Y + 0.45, -0.08], 0.24);
}

const SABRE_LIGHT: Spotlight = { x: -0.3, y: Y + 0.36, z: 0.33, lamp: -0.36 };
/** Eight slim square cells on a lorry that stands across the plot, and a small radar turning on a high mast. */
function skySabre(k: Kit): void {
  plot(k);
  line(k, -0.36, -0.12, 0.44, 1.4, P.asphalt);
  k.at(-0.36, 0, -0.14, Math.PI / 2, () => {
    lorry(k, 1.2, 0.3, [0.42, 0.24, -0.28, -0.44], P.olive);
    for (const x of [-0.06, -0.56]) feet(k, x, 0.22);
    k.box(-0.32, BED, 0, 0.42, 0.03, 0.29, P.dark);
    k.box(0.16, BED, 0, 0.24, 0.13, 0.26, P.steelOlive);
  });
  light(k, SABRE_LIGHT, Y + 0.24);
  const [top, places] = [BED + 0.7, grid([-0.43, -0.29], [-0.62, -0.51, -0.4, -0.29])];
  k.gunPart = k.moving('gun', [-0.36, BED, -0.46], [0, -0.36, -0.46], () => {
    for (const [x, z] of places) {
      k.box(x, BED - 0.004, z, 0.128, 0.7, 0.1, P.olive);
      k.box(x, top - 0.004, z, 0.1, 0.012, 0.074, P.white);
      k.muzzle([x, top + 0.03, z]);
    }
    k.box(-0.36, BED + 0.46, -0.455, 0.282, 0.05, 0.446, P.team, { bottom: true });
    k.box(-0.36, BED + 0.16, -0.455, 0.276, 0.03, 0.44, P.dark, { bottom: true });
  });
  // The radar lorry with its mast up.
  k.at(0.36, 0, 0.18, Math.PI / 2, () => {
    lorry(k, 0.86, 0.26, [0.28, -0.14, -0.3], P.olive);
    k.box(-0.22, BED, 0, 0.3, 0.12, 0.24, P.olive, { bevel: 0.012 });
    k.box(0.08, BED, 0, 0.14, 0.06, 0.14, P.dark);
    k.bar([0.08, BED + 0.05, 0], [0.08, BED + 0.5, 0], 0.034, P.bare, 8);
    k.bar([0.08, BED + 0.5, 0], [0.08, BED + 0.96, 0], 0.024, P.galvanised, 8);
  });
  k.moving('spin', [0.36, 0, 0.26], [1, 1.9], () => {
    k.box(0.36, BED + 0.95, 0.26, 0.12, 0.17, 0.3, P.pale, { bevel: 0.02, bottom: true });
    k.box(0.422, BED + 0.97, 0.26, 0.008, 0.13, 0.26, P.dark, { bottom: true });
  });
  for (let i = 0; i < 4; i++) barrier(k, -0.62 + i * 0.32, -0.88, Math.PI / 2, 0.3);
  for (let i = 0; i < 3; i++) barrier(k, 0.7, -0.34 + i * 0.32, 0, 0.3);
  crates(k, 0.62, 0.66, 1.2);
  k.fire([-0.36, Y + 0.4, -0.44], 0.24);
}

const TRIUMF_LIGHT: Spotlight = { x: 0.6, y: Y + 0.36, z: 0, lamp: 0.54 };
/** Four thick, very tall tubes on a lorry inside a round bank, and a radar on a lattice tower in the corner. */
function s400(k: Kit): void {
  plot(k);
  // A round bank of earth, low and broad, with a ring of blocks on it.
  k.lathe(0, 0, [[0.85, Y], [0.78, Y + 0.13], [0.78, Y + 0.13], [0.71, Y + 0.13], [0.71, Y + 0.13], [0.66, Y + 0.01]], P.bag, 24);
  for (let i = 0; i < 12; i++) k.at(0, Y + 0.12, 0, ((i + 0.5) / 12) * Math.PI * 2, () => k.box(0.745, 0, 0, 0.05, 0.07, 0.2, i % 3 ? P.concrete : P.team));
  k.at(0.02, 0, 0, 0, () => {
    lorry(k, 1.28, 0.36, [0.46, 0.28, -0.32, -0.48], P.olive);
    for (const x of [-0.02, -0.6]) feet(k, x, 0.27);
    k.box(-0.3, BED, 0, 0.52, 0.04, 0.42, P.dark);
    k.box(0.2, BED, 0, 0.26, 0.16, 0.3, P.olive, { bevel: 0.015 });
  });
  light(k, TRIUMF_LIGHT, Y + 0.24);
  upright(k, grid([-0.4, -0.18], [-0.11, 0.11]), 0.102, 1.04, P.olive);
  for (const f of [0.34, 0.76]) k.box(-0.29, BED + f, 0, 0.44, 0.045, 0.44, f > 0.5 ? P.team : P.dark, { bottom: true });
  lattice(k, 0.74, Y, 0.74, 1.12, 0.2, 0.11, k.level > 1 ? 2 : 5, P.galvanised, 0.014);
  k.box(0.74, Y + 1.11, 0.74, 0.14, 0.03, 0.14, P.dark, { bottom: true });
  k.moving('spin', [0.74, 0, 0.74], [1, 0.9], () => {
    k.box(0.74, Y + 1.13, 0.74, 0.07, 0.24, 0.36, P.olive, { bevel: 0.012, bottom: true });
    k.box(0.778, Y + 1.15, 0.74, 0.008, 0.2, 0.31, P.dark, { bottom: true });
  });
  k.fire([-0.29, Y + 0.5, 0], 0.26);
}

const KHORDAD_LIGHT: Spotlight = { x: -0.3, y: Y + 0.5, z: 0, lamp: -0.36 };
/** Three bare missiles side by side on rails that turn on a lorry, behind a wedge of sand. */
function khordad(k: Kit): void {
  plot(k, P.gravel);
  bank(k, [-0.88, 0.3], [-0.5, -0.78], 0.26, P.sand);
  bank(k, [-0.5, -0.78], [0.44, -0.82], 0.26, P.sand);
  k.at(0.1, 0, 0, 0, () => {
    lorry(k, 1.36, 0.34, [0.42, -0.24, -0.46], P.sand);
    for (const x of [0.24, -0.6]) feet(k, x, 0.25);
    // The radar face behind the cab, looking ahead over it.
    k.box(0.36, BED, 0, 0.14, 0.1, 0.24, P.sand);
    k.at(0.38, BED + 0.09, 0, 0, () => face(k, 0.32, 0.24, 0.25, P.sand));
  });
  k.cylinder(-0.1, BED, 0, 0.17, 0.04, P.bare, 18);
  const [x0, px, py] = [-0.1, -0.22, Y + 0.42];
  k.moving('yaw', [x0, 0, 0], [], () => {
    k.cylinder(x0, BED + 0.038, 0, 0.16, 0.03, P.dark, 18);
    k.box(x0 - 0.06, BED + 0.06, 0, 0.3, 0.06, 0.26, P.sand, { bevel: 0.012 });
    for (const s of [-1, 1]) k.extrudeAt(px, BED + 0.1, s * 0.1, [[-0.06, 0], [0.09, 0], [0.03, 0.2], [-0.03, 0.2]], 0.028, P.sand);
    light(k, KHORDAD_LIGHT, BED + 0.1);
  });
  k.gunPart = k.moving('gun', [px, py, 0], [1, x0, 0], () => {
    k.bar([px, py, -0.25], [px, py, 0.25], 0.022, P.dark, 8);
    k.bar([px + 0.42, py, -0.25], [px + 0.42, py, 0.25], 0.016, P.dark, 6);
    // From very far off the three are one white slab.
    if (k.level === 3) k.box(px + 0.2, py, 0, 0.92, 0.17, 0.5, P.white, { bottom: true });
    for (const z of [-0.21, 0, 0.21]) {
      k.box(px + 0.16, py + 0.005, z, 0.84, 0.03, 0.04, P.dark, { bottom: true });
      const y = py + 0.074;
      k.bar([px - 0.26, y, z], [px + 0.5, y, z], 0.042, P.white, 10);
      k.bar([px + 0.5, y, z], [px + 0.68, y, z], 0.042, P.white, 10, 0.004);
      k.bar([px - 0.262, y, z], [px - 0.26, y, z], 0.001, P.black, 10, 0.042);
      k.bar([px + 0.2, y, z], [px + 0.25, y, z], 0.0435, P.team, 10);
      // Fins at the tail and half way, crossed.
      for (const [fx, reach, long] of [[-0.22, 0.095, 0.1], [0.1, 0.078, 0.14]] as const)
        for (const a of [Math.PI / 4, -Math.PI / 4]) {
          const [fy, fz] = [Math.sin(a) * reach, Math.cos(a) * reach];
          k.poly([[px + fx - long / 2, y - fy, z - fz], [px + fx + long / 2, y - fy * 0.5, z - fz * 0.5], [px + fx + long / 2, y + fy * 0.5, z + fz * 0.5], [px + fx - long / 2, y + fy, z + fz]], P.pale);
        }
      k.muzzle([px + 0.7, y, z]);
    }
  });
  // Spare missiles on trestles.
  for (const z of [0.52, 0.66]) {
    k.bar([0.24, Y + 0.09, z], [0.72, Y + 0.09, z], 0.04, P.white, 10);
    k.bar([0.72, Y + 0.09, z], [0.86, Y + 0.09, z], 0.04, P.white, 10, 0.004);
  }
  for (const x of [0.34, 0.64]) k.box(x, Y, 0.59, 0.04, 0.056, 0.26, P.wood);
  crates(k, -0.36, 0.6, 0.1);
  k.fire([0, Y + 0.25, 0], 0.26);
}

/** By the nation whose own weapons they are; the Missile Emplacement stands for everybody else. */
export const BATTERY_MODELS = {
  usa: { build: patriot, aim: turning(0.66), light: PATRIOT_LIGHT },
  china: { build: hq9, aim: UPRIGHT, light: HQ9_LIGHT },
  united_kingdom: { build: skySabre, aim: UPRIGHT, light: SABRE_LIGHT },
  russia: { build: s400, aim: UPRIGHT, light: TRIUMF_LIGHT },
  iran: { build: khordad, aim: turning(0.4), light: KHORDAD_LIGHT },
} as const satisfies Readonly<Partial<Record<PlayableCountryId, Battery>>>;
export type BatteryNation = keyof typeof BATTERY_MODELS;
export const BATTERY_NATIONS = Object.keys(BATTERY_MODELS) as BatteryNation[];
export const hasBattery = (nation: string | null | undefined): nation is BatteryNation => !!nation && Object.hasOwn(BATTERY_MODELS, nation);
