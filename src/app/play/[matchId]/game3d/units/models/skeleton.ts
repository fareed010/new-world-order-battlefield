/**
 * Two-legged figures: poses are written as where the hips, chest, weapon and feet are, limbs are solved to reach
 * them, and every frame of every clip is stored as bone matrices in a texture the vertex shader reads.
 */

import { DataTexture, Euler, FloatType, MathUtils, Matrix4, NearestFilter, Quaternion, RGBAFormat, Vector3 } from 'three';
import type { P3 } from '../kit';
import type { Clip, Skeleton } from './model';

export const BONE = { pelvis: 0, chest: 1, head: 2, armL: 3, foreL: 4, handL: 5, armR: 6, foreR: 7, handR: 8, thighL: 9, shinL: 10, footL: 11, thighR: 12, shinR: 13, footR: 14, weapon: 15, loose: 16 } as const;
const BONES = 17;

/** Joint places of a figure standing with its arms down, right side (left is mirrored). Metres. */
export interface Figure {
  hip: P3;
  knee: number;
  ankle: number;
  shoulder: P3;
  elbow: number;
  wrist: number;
  waist: number;
  /** Wrist to the middle of the closed hand. */
  palm: number;
  neck: P3;
  /** Where the weapon is modelled: its rear grip. */
  weapon: P3;
  /** -1: the lower leg folds the other way, like a bird's. */
  kneeBend: 1 | -1;
}

/** Radians: yaw to the right, pitch nose up, roll right side down. */
type Turn = readonly [yaw: number, pitch: number, roll: number];

/** How a hand closes on what it holds, in the weapon's own space: where the hand points from the wrist, and what its palm faces. */
export interface Grasp {
  points: P3;
  faces: P3;
}

export interface Pose {
  /** Hip centre moved from standing, and turned. */
  hips: P3;
  hipTurn: Turn;
  chest: Turn;
  head: Turn;
  /** Rear grip in the unit's space, and where the muzzle points. */
  weapon: P3;
  weaponTurn: Turn;
  /** Grips along the weapon, from its rear grip. */
  gripR: P3;
  gripL: P3;
  /** Without one, a hand goes on straight from its forearm. */
  graspR?: Grasp;
  graspL?: Grasp;
  /** How far the hands have let go: 0 = closed on the grips, 1 = limp. */
  limp?: number;
  /** The part of the weapon that comes away in the hand or turns (magazine, rocket, bolt, barrels): moved along the weapon, and rolled about its long axis at a height. */
  loose?: { by: P3; roll?: number; axisY?: number; /** Swung up about a hinge on the weapon, as legs are, and closed to this share of their spread. */ fold?: { at: P3; pitch: number; spread: number } };
  /** Ankles in the unit's space, and foot pitch. */
  footR: P3;
  footL: P3;
  toeR: number;
  toeL: number;
  /** 1 = the elbows reach for the ground instead of hanging beside the chest. */
  elbows?: number;
}

const rotation = ([yaw, pitch, roll]: Turn): Quaternion => new Quaternion().setFromEuler(new Euler(roll, -yaw, pitch, 'YZX'));

function rigid(at: Vector3, turn: Quaternion, bind: P3): Matrix4 {
  return new Matrix4().compose(at, turn, new Vector3(1, 1, 1)).multiply(new Matrix4().makeTranslation(-bind[0], -bind[1], -bind[2]));
}

/** Middle joint of a two-part limb from `a` towards `b`, bent towards `pole`. */
function bend(a: Vector3, b: Vector3, upper: number, lower: number, pole: Vector3): { mid: Vector3; end: Vector3; out: Vector3 } {
  const way = b.clone().sub(a);
  const d = MathUtils.clamp(way.length(), Math.abs(upper - lower) + 0.01, (upper + lower) * 0.998);
  way.normalize();
  const out = pole.clone().addScaledVector(way, -pole.dot(way)).normalize();
  const along = (upper * upper - lower * lower + d * d) / (2 * d);
  const off = Math.sqrt(Math.max(0, upper * upper - along * along));
  return { mid: a.clone().addScaledVector(way, along).addScaledVector(out, off), end: a.clone().addScaledVector(way, d), out };
}

/** Turn that takes a bone hanging down (-Y, front +X) to point from a to b with its front towards `front`. */
function along(a: Vector3, b: Vector3, front: Vector3): Quaternion {
  const y = a.clone().sub(b).normalize();
  const x = front.clone().addScaledVector(y, -front.dot(y)).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, new Vector3().crossVectors(x, y)));
}

const PROPPED = new Vector3();

/** Middle of what a closed hand holds, on a figure with its arms down: this far below the wrist, and in front of the palm. */
export const HELD = { below: 0.056, before: 0.036 } as const;

/** Turn of a hand that hangs down with its thumb ahead (right: palm to the left) into a grasp. */
function closed({ points, faces }: Grasp, right: boolean): Quaternion {
  const down = new Vector3(...points).normalize();
  const palm = new Vector3(...faces).addScaledVector(down, -down.dot(PROPPED.set(...faces))).normalize();
  const z = palm.multiplyScalar(right ? -1 : 1);
  const y = down.negate();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(new Vector3().crossVectors(y, z), y, z));
}

function solve(f: Figure, p: Pose): Matrix4[] {
  const out: Matrix4[] = [];
  const hipTurn = rotation(p.hipTurn);
  const hips = new Vector3(p.hips[0], f.hip[1] + p.hips[1], p.hips[2]);
  out[BONE.pelvis] = rigid(hips, hipTurn, [0, f.hip[1], 0]);
  const chestTurn = rotation(p.chest);
  const waist = new Vector3(0, f.waist, 0).applyMatrix4(out[BONE.pelvis]);
  out[BONE.chest] = rigid(waist, chestTurn, [0, f.waist, 0]);
  const neck = new Vector3(...f.neck).applyMatrix4(out[BONE.chest]);
  out[BONE.head] = rigid(neck, rotation(p.head), f.neck);
  const weaponTurn = rotation(p.weaponTurn);
  const weapon = new Vector3(...p.weapon);
  out[BONE.weapon] = rigid(weapon, weaponTurn, f.weapon);
  const { by, roll, axisY, fold } = p.loose ?? { by: [0, 0, 0] as P3, roll: 0, axisY: 0, fold: undefined };
  const axis = f.weapon[1] + (axisY ?? 0);
  out[BONE.loose] = out[BONE.weapon].clone().multiply(new Matrix4().makeTranslation(by[0], by[1] + axis, by[2] + f.weapon[2])).multiply(new Matrix4().makeRotationX(roll ?? 0)).multiply(new Matrix4().makeTranslation(0, -axis, -f.weapon[2]));
  if (fold) {
    const hinge = new Vector3(...fold.at).add(new Vector3(...f.weapon));
    out[BONE.loose].multiply(new Matrix4().makeTranslation(hinge)).multiply(new Matrix4().makeRotationZ(fold.pitch)).multiply(new Matrix4().makeScale(fold.spread, 1, fold.spread)).multiply(new Matrix4().makeTranslation(hinge.negate()));
  }
  for (const s of [1, -1] as const) {
    const right = s > 0;
    const shoulder = new Vector3(f.shoulder[0], f.shoulder[1], f.shoulder[2] * s).applyMatrix4(out[BONE.chest]);
    const grip = new Vector3(...(right ? p.gripR : p.gripL)).applyQuaternion(weaponTurn).add(weapon);
    const pole = new Vector3(-0.35, -1, s * 0.75).applyQuaternion(chestTurn).lerp(PROPPED.set(-0.15, -1, s * 0.45), p.elbows ?? 0);
    // The palm, not the wrist, closes on the grip.
    const target = grip.clone();
    const grasp = right ? p.graspR : p.graspL;
    const hand = grasp && weaponTurn.clone().multiply(closed(grasp, right));
    const limp = p.limp ?? 0;
    let arm = bend(shoulder, target, f.shoulder[1] - f.elbow, f.elbow - f.wrist, pole);
    if (hand) {
      target.add(new Vector3(0, HELD.below, s * HELD.before).applyQuaternion(hand));
      arm = bend(shoulder, target, f.shoulder[1] - f.elbow, f.elbow - f.wrist, pole);
    } else for (let i = 0; i < 4; i++) {
      target.copy(grip).addScaledVector(arm.end.clone().sub(arm.mid).normalize(), -f.palm);
      arm = bend(shoulder, target, f.shoulder[1] - f.elbow, f.elbow - f.wrist, pole);
    }
    const front = arm.out.clone().negate();
    const [u, l, h] = right ? [BONE.armR, BONE.foreR, BONE.handR] : [BONE.armL, BONE.foreL, BONE.handL];
    const z = f.shoulder[2] * s;
    out[u] = rigid(shoulder, along(shoulder, arm.mid, front), [f.shoulder[0], f.shoulder[1], z]);
    const fore = along(arm.mid, arm.end, front);
    out[l] = rigid(arm.mid, fore, [f.shoulder[0], f.elbow, z]);
    out[h] = rigid(arm.end, hand ? hand.slerp(fore, limp) : fore, [f.shoulder[0], f.wrist, z]);

    const hip = new Vector3(f.hip[0], f.hip[1], f.hip[2] * s).applyMatrix4(out[BONE.pelvis]);
    const ankle = new Vector3(...(right ? p.footR : p.footL));
    const knee = new Vector3(f.kneeBend, 0.1, s * 0.12).applyQuaternion(hipTurn);
    const leg = bend(hip, ankle, f.hip[1] - f.knee, f.knee - f.ankle, knee);
    const shin = leg.out.clone().multiplyScalar(f.kneeBend);
    const [t, c, b] = right ? [BONE.thighR, BONE.shinR, BONE.footR] : [BONE.thighL, BONE.shinL, BONE.footL];
    const hz = f.hip[2] * s;
    out[t] = rigid(hip, along(hip, leg.mid, shin), [f.hip[0], f.hip[1], hz]);
    out[c] = rigid(leg.mid, along(leg.mid, leg.end, shin), [f.hip[0], f.knee, hz]);
    out[b] = rigid(leg.end, rotation([p.hipTurn[0] * 0.5 + s * 0.12, right ? p.toeR : p.toeL, 0]), [f.hip[0], f.ankle, hz]);
  }
  return out;
}

export interface ClipSpec {
  frames: number;
  /** Pose at t in 0..1; cyclic clips meet at the ends. */
  pose: (t: number) => Pose;
}

/** Clips every figure has, and those only some have. */
const ALWAYS = ['idle', 'walk', 'run', 'aim', 'fire'] as const;
const EXTRA = ['hold', 'shot', 'reload', 'back', 'front', 'heap', 'dash', 'down', 'kneel', 'kneelShot', 'prone', 'proneShot'] as const;
/** These play through once instead of going round. */
const ONCE: ReadonlySet<string> = new Set(['fire', 'shot', 'reload', 'back', 'front', 'heap', 'down', 'kneelShot', 'proneShot']);

export function bakeSkeleton(
  figure: Figure,
  clips: Record<(typeof ALWAYS)[number], ClipSpec> & Partial<Record<(typeof EXTRA)[number], ClipSpec>>,
  pace: { walkStride: number; runStride: number; fireSeconds: number },
): Skeleton {
  const names = [...ALWAYS, ...EXTRA].filter((c) => clips[c]);
  const rows = names.reduce((n, c) => n + clips[c]!.frames, 0);
  const data = new Float32Array(rows * BONES * 3 * 4);
  const placed = {} as Record<(typeof names)[number], Clip>;
  let row = 0;
  for (const name of names) {
    const { frames, pose } = clips[name]!;
    placed[name] = { row, frames };
    for (let i = 0; i < frames; i++, row++)
      solve(figure, pose(i / (ONCE.has(name) ? frames - 1 : frames))).forEach((m, b) => {
        const e = m.elements;
        // Three rows of the matrix, a texel each.
        for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) data[(row * BONES * 3 + b * 3 + r) * 4 + c] = e[c * 4 + r];
      });
  }
  const bones = new DataTexture(data, BONES * 3, rows, RGBAFormat, FloatType);
  bones.minFilter = bones.magFilter = NearestFilter;
  bones.needsUpdate = true;
  return { bones, ...placed, ...pace };
}

/** Smooth closed curve through values given at rising times in 0..1. */
export function cycle(keys: readonly (readonly [number, number])[]): (t: number) => number {
  const n = keys.length;
  return (t) => {
    const u = ((t % 1) + 1) % 1;
    let i = n - 1;
    for (let k = 0; k < n; k++) if (keys[k][0] <= u) i = k;
    const at = (k: number): readonly [number, number] => {
      const w = Math.floor(k / n);
      const [time, value] = keys[((k % n) + n) % n];
      return [time + w, value];
    };
    const wrap = u < keys[0][0] ? -1 : 0;
    const [p0, p1, p2, p3] = [at(i - 1 + wrap * n), at(i + wrap * n), at(i + 1 + wrap * n), at(i + 2 + wrap * n)];
    const h = p2[0] - p1[0];
    const s = (u - p1[0]) / h;
    const [m1, m2] = [((p2[1] - p0[1]) / (p2[0] - p0[0])) * h, ((p3[1] - p1[1]) / (p3[0] - p1[0])) * h];
    const [s2, s3] = [s * s, s * s * s];
    return (2 * s3 - 3 * s2 + 1) * p1[1] + (s3 - 2 * s2 + s) * m1 + (3 * s2 - 2 * s3) * p2[1] + (s3 - s2) * m2;
  };
}

/** One foot's path over a gait cycle: forward, height and toe pitch. */
export interface Step {
  x: (t: number) => number;
  y: (t: number) => number;
  toe: (t: number) => number;
}

export const RUN_STEP: Step = {
  x: cycle([[0, 0.36], [0.16, 0.02], [0.34, -0.42], [0.48, -0.52], [0.64, -0.12], [0.8, 0.36], [0.92, 0.44]]),
  y: cycle([[0, 0.02], [0.16, 0], [0.34, 0.09], [0.48, 0.4], [0.64, 0.42], [0.8, 0.26], [0.92, 0.1]]),
  toe: cycle([[0, 0.2], [0.12, 0], [0.24, -0.15], [0.36, -0.85], [0.5, -1.25], [0.66, -0.7], [0.82, 0.05], [0.92, 0.25]]),
};

export const WALK_STEP: Step = {
  x: cycle([[0, 0.33], [0.3, 0], [0.58, -0.33], [0.7, -0.25], [0.84, 0.12], [0.95, 0.33]]),
  y: cycle([[0, 0.01], [0.3, 0], [0.55, 0.04], [0.68, 0.13], [0.82, 0.08], [0.94, 0.05]]),
  toe: cycle([[0, 0.28], [0.12, 0], [0.4, -0.05], [0.6, -0.7], [0.72, -0.5], [0.88, 0.15]]),
};
