/** How a soldier goes down: onto the back, onto the face, or in a heap. Each fall starts from the stance it was hit in. */

import { Euler, Quaternion, Vector3 } from 'three';
import type { P3 } from '../kit';
import type { ClipSpec, Pose } from './skeleton';

/** A pose with the hands where they are in the unit's space, not on the weapon. */
type Loose = Omit<Pose, 'gripR' | 'gripL' | 'loose'> & { handR: P3; handL: P3 };

function letGo({ handR, handL, ...p }: Loose): Pose {
  const [yaw, pitch, roll] = p.weaponTurn;
  const back = new Quaternion().setFromEuler(new Euler(roll, -yaw, pitch, 'YZX')).invert();
  const grip = (hand: P3): P3 => new Vector3(...hand).sub(new Vector3(...p.weapon)).applyQuaternion(back).toArray();
  return { ...p, gripR: grip(handR), gripL: grip(handL), limp: 1 };
}

const mix3 = (a: P3, b: P3, t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const limp = (p: Pose) => p.limp ?? 0;

/** Part of the way from one pose to another. */
export function between(a: Pose, b: Pose, t: number): Pose {
  return {
    hips: mix3(a.hips, b.hips, t),
    hipTurn: mix3(a.hipTurn, b.hipTurn, t),
    chest: mix3(a.chest, b.chest, t),
    head: mix3(a.head, b.head, t),
    weapon: mix3(a.weapon, b.weapon, t),
    weaponTurn: mix3(a.weaponTurn, b.weaponTurn, t),
    gripR: mix3(a.gripR, b.gripR, t),
    gripL: mix3(a.gripL, b.gripL, t),
    footR: mix3(a.footR, b.footR, t),
    footL: mix3(a.footL, b.footL, t),
    toeR: a.toeR + (b.toeR - a.toeR) * t,
    toeL: a.toeL + (b.toeL - a.toeL) * t,
    graspR: a.graspR ?? b.graspR,
    graspL: a.graspL ?? b.graspL,
    limp: limp(a) + (limp(b) - limp(a)) * t,
    elbows: (a.elbows ?? 0) + ((b.elbows ?? 0) - (a.elbows ?? 0)) * t,
  };
}

/** The knees give first, then the ground comes up fast. */
const GIVES = 0.42;

export function falls(hit: Pose, hip: number): Readonly<Record<'back' | 'front' | 'heap', ClipSpec>> {
  const fall = (going: Loose, lying: Loose): ClipSpec => {
    const [half, end] = [letGo(going), letGo(lying)];
    return {
      frames: 26,
      pose: (t) => {
        if (t < GIVES) return between(hit, half, Math.sin(((t / GIVES) * Math.PI) / 2));
        return between(half, end, Math.min(1, ((t - GIVES) / 0.46) ** 1.7));
      },
    };
  };
  return {
    back: fall(
      { hips: [-0.22, -0.4, 0.02], hipTurn: [0.2, 0.4, 0.05], chest: [0.3, 0.75, 0.1], head: [0.1, 0.35, 0.1], weapon: [0.3, 1.05, 0.3], weaponTurn: [-0.5, 0.8, 0.4], handR: [0.25, 1.05, 0.32], handL: [0.15, 1.35, -0.5], footR: [0.12, 0.1, 0.16], footL: [0.32, 0.16, -0.14], toeR: 0.2, toeL: 0.5 },
      { hips: [-0.45, 0.14 - hip, 0], hipTurn: [0.1, 1.5, 0.05], chest: [0.12, 1.54, 0.06], head: [0.1, 1.35, 0.5], weapon: [-0.35, 0.06, 0.78], weaponTurn: [0.6, 0, 1.45], handR: [-0.62, 0.07, 0.6], handL: [-1.1, 0.07, -0.72], footR: [0.42, 0.11, 0.2], footL: [0.22, 0.1, -0.26], toeR: 1.25, toeL: 0.5 },
    ),
    front: fall(
      { hips: [0.06, -0.48, 0], hipTurn: [0, -0.25, 0.05], chest: [-0.1, -0.6, 0.1], head: [0, -0.8, 0], weapon: [0.5, 0.7, 0.3], weaponTurn: [-0.5, -0.5, 0.6], handR: [0.45, 0.72, 0.3], handL: [0.5, 0.8, -0.3], footR: [-0.36, 0.13, 0.12], footL: [-0.28, 0.13, -0.13], toeR: -1.1, toeL: -1.1 },
      { hips: [0.42, 0.13 - hip, 0], hipTurn: [0.05, -1.5, 0.05], chest: [-0.05, -1.54, -0.05], head: [0, -1.35, 0.8], weapon: [1.15, 0.06, 0.55], weaponTurn: [-0.7, 0, 1.4], handR: [1.3, 0.06, 0.42], handL: [0.75, 0.07, -0.62], footR: [-0.44, 0.1, 0.13], footL: [-0.34, 0.1, -0.24], toeR: -1.35, toeL: -1.35 },
    ),
    heap: fall(
      { hips: [-0.02, -0.5, 0.06], hipTurn: [0.3, -0.1, 0.35], chest: [0.3, -0.35, 0.5], head: [0.2, -0.6, 0.4], weapon: [0.42, 0.6, 0.3], weaponTurn: [-0.8, -0.6, 0.6], handR: [0.4, 0.62, 0.32], handL: [0.25, 0.75, -0.05], footR: [-0.3, 0.13, 0.1], footL: [0.18, 0.1, -0.16], toeR: -1, toeL: 0 },
      { hips: [0, 0.17 - hip, 0.12], hipTurn: [0.25, -0.12, 1.45], chest: [0.15, -0.2, 1.5], head: [0.1, -0.35, 1.25], weapon: [0.62, 0.06, 0.3], weaponTurn: [-1.2, 0, 1.4], handR: [0.5, 0.06, 0.82], handL: [0.42, 0.12, 0.48], footR: [0.16, 0.08, -0.66], footL: [0.36, 0.12, -0.44], toeR: -0.5, toeL: -0.2 },
    ),
  };
}
