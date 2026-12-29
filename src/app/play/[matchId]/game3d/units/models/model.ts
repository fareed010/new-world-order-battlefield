/** What a unit model is: how to build it, where its working parts are, and how it moves. Lengths in metres. */

import type { DataTexture } from 'three';
import { ARMIES, type Army } from '../armies';
import type { UnitMotion } from '../../contract';
import type { Kit, P3 } from '../kit';
import type { UnitLook } from '../shader';

export type Motion = UnitMotion;

/** Rows of the bone texture that hold each movement. */
export interface Clip {
  row: number;
  frames: number;
}
/** When a soldier in first person sees to the weapon: after so many bursts, so many seconds after the last, for so long. */
export interface Loading {
  every: number;
  after: number;
  seconds: number;
}
export interface Skeleton {
  bones: DataTexture;
  idle: Clip;
  walk: Clip;
  run: Clip;
  aim: Clip;
  fire: Clip;
  /** The wearer's own view of the weapon: held, fired, and loaded again. */
  hold?: Clip;
  shot?: Clip;
  reload?: Clip;
  loading?: Loading;
  /** The run bent low, in step with `run`. */
  dash?: Clip;
  /** From standing with the weapon up to one knee (half way) and, for whoever has a `prone`, on to the belly. */
  down?: Clip;
  kneel?: Clip;
  kneelShot?: Clip;
  prone?: Clip;
  proneShot?: Clip;
  /** How far kneeling and lying lower the muzzle, in metres. */
  sinks?: readonly [number, number];
  /** Going down for good: onto the back, onto the face, in a heap. */
  back?: Clip;
  front?: Clip;
  heap?: Clip;
  /** Metres covered by one cycle. */
  walkStride: number;
  runStride: number;
  /** Seconds the fire clip lasts. */
  fireSeconds: number;
}

export interface UnitModel {
  /** Tiles per metre. */
  scale: number;
  motion: Motion;
  /** Times as quick on the helm as others that move this way; absent = 1. */
  nimble?: number;
  /** Yaw axis of the turret; null when the whole unit turns to aim. */
  turret: P3 | null;
  /** Axis the gun elevates about (y and x count). */
  trunnion: P3;
  /** Barrel pitch limits in degrees. */
  elevation: readonly [number, number];
  /** Degrees a gun is raised for indirect fire at full range; 0 = direct fire. */
  lob: number;
  /** How far a shot throws the barrel back, and the hull rocks (degrees). */
  recoil: number;
  kick: number;
  muzzles: readonly P3[];
  eye: P3;
  /** What the eye turns with: the turret unless the driver sits in the hull. */
  eyeOn?: 'hull' | 'head';
  /** How far the aiming pose lowers the weapon below its place in front of a standing eye. */
  crouch?: number;
  /** Third-person camera distance and height, in tiles. */
  boom: readonly [number, number];
  /** Half the length and width that rest on the ground, for slopes. */
  stance: readonly [number, number];
  /** An aircraft on its wheels, tail down: radians nose up, and metres its origin sinks. */
  parked?: readonly [number, number];
  /** Height the hull sways about. */
  swayY: number;
  /** Bounding radius and height. */
  radius: number;
  look: UnitLook;
  /** Where the bow cuts and the screws churn, for wakes. */
  wake?: readonly P3[];
  skeleton?: Skeleton;
  /** The extent of the hull that others keep clear of, in metres: back, front, half the width. Without it the model is measured. */
  hull?: readonly [number, number, number];
  build(k: Kit): void;
}

/** One unit type as each army has it. An army's machine may differ in everything: shape, size, muzzle, eye, motion. */
export type ByArmy = Readonly<Record<Army, UnitModel>>;

const each = (of: (army: Army) => UnitModel): ByArmy => Object.fromEntries(ARMIES.map((army) => [army, of(army)])) as Record<Army, UnitModel>;

/** Every army has the same one. */
export const alike = (model: UnitModel): ByArmy => each(() => model);

/** Every army builds its own on the same measures: size, gun, seat and motion are `base`'s. */
export const builtBy = (base: Omit<UnitModel, 'build'>, builds: Readonly<Record<Army, UnitModel['build']>>): ByArmy => each((army) => ({ ...base, build: builds[army] }));
