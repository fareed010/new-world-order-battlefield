/** Foot soldiers: one body, five trades, a kit for each army (gear.ts, firearms.ts). 1.8 m tall, facing +X, right hand on +Z. */

import type { Vector3 } from 'three';
import { ARMIES, type Army } from '../armies';
import type { Kit, P3, PaintName } from '../kit';
import { builtBy, type ByArmy, type Loading, type UnitModel } from './model';
import { chain, joint, oval, rigid, wrap } from './cloth';
import { between, falls } from './falls';
import { BEHIND, STAND_AT, breachingBar, controller, grenadeLauncher, launcher, marksmanRifle, rifle } from './firearms';
import { STYLE, head, vest, type Outfit } from './gear';
import { BONE, HELD, RUN_STEP, WALK_STEP, bakeSkeleton, type Figure, type Grasp, type Pose } from './skeleton';

/** Larger than life beside vehicles (0.108), so soldiers read from the command view. */
const SOLDIER_SCALE = 0.15;

const FIGURE: Figure = { hip: [0, 0.94, 0.095], knee: 0.51, ankle: 0.095, shoulder: [-0.01, 1.43, 0.195], elbow: 1.145, wrist: 0.885, waist: 1.04, palm: 0.05, neck: [0, 1.5, 0], weapon: [0.55, 1.2, 0], kneeBend: 1 };

function body(k: Kit, o: Outfit): void {
  const b = o.bulk;
  const n = 16;
  const { gear, gloves, mask, knees } = STYLE[o.army];
  // Legs.
  k.both((s) => {
    const [thigh, shin, foot] = s > 0 ? [BONE.thighR, BONE.shinR, BONE.footR] : [BONE.thighL, BONE.shinL, BONE.footL];
    const z = FIGURE.hip[2] * s;
    k.bones((p) => (p.y > 0.75 ? joint(BONE.pelvis, thigh, 0.9, 0.07)(p) : joint(thigh, shin, 0.51, 0.06)(p)), 0, () => {
      k.paint('cloth');
      const leg: [number, number, number, number][] = [
        [0.98, -0.005, 0.108, 0.092], [0.88, -0.006, 0.116, 0.1], [0.78, -0.002, 0.108, 0.097], [0.68, 0.003, 0.098, 0.089], [0.6, 0.006, 0.086, 0.08], [0.54, 0.008, 0.078, 0.073],
        [0.49, 0.004, 0.074, 0.07], [0.43, -0.01, 0.078, 0.071], [0.36, -0.018, 0.083, 0.074], [0.29, -0.012, 0.081, 0.075], [0.235, -0.004, 0.077, 0.073], [0.205, -0.002, 0.055, 0.052],
      ];
      k.loft(leg.filter((_, i) => k.lod === 0 || i % (k.lod === 1 ? 2 : 4) === 0 || i === leg.length - 1).map(([y, x, rx, rz], i) => oval(k, x, y, z, rx * b, rz * b, n, i > 1 ? 0.035 : 0)), { smooth: true });
      k.mid(() => {
        // Cargo pocket.
        k.box(0.14, 0.17, 0.034, 0.014, [0, 0.7, z + s * 0.092 * b]);
        k.fine(() => k.box(0.15, 0.045, 0.012, 0.005, [0, 0.765, z + s * 0.112 * b]));
      });
    });
    // The pad sits on the shin, or it would fold with the knee.
    k.bones(rigid(shin), 0, () => k.mid(() => {
      k.paint(knees).ellipsoid(0.03, 0.062, 0.05, [0.079 * b, 0.487, z], 12);
      k.fine(() => {
        k.paint('webbing');
        wrap(k, 0.004, z, 0.4, 0.575, 0.076 * b, 0.072 * b, -72, 72, 0.012);
        k.paint('dark');
        wrap(k, 0.0, z, 0.405, 0.43, 0.08 * b, 0.073 * b, 60, 300, 0.005);
      });
    }));
    k.bones(joint(shin, foot, 0.13, 0.04), 0, () => {
      k.paint('boot').loft([0.25, 0.18, 0.12, 0.06].map((y) => oval(k, -0.004, y, z, 0.056 * b, 0.05 * b, 12)), { smooth: true });
      const sole = (x: number, w: number, top: number): P3[] => [[x, 0.0, z - w], [x, 0.0, z + w], [x, top * 0.55, z + w * 1.04], [x, top, z + w * 0.6], [x, top, z - w * 0.6], [x, top * 0.55, z - w * 1.04]];
      k.loft([sole(-0.09, 0.03, 0.1), sole(-0.066, 0.041, 0.135), sole(0.015, 0.042, 0.142), sole(0.06, 0.046, 0.108), sole(0.105, 0.05, 0.084), sole(0.15, 0.047, 0.07), sole(0.178, 0.034, 0.053)], { smooth: true });
      k.fine(() => {
        k.paint('dark').loft([[-0.1, 0.037], [0.09, 0.053], [0.15, 0.05], [0.19, 0.03]].map(([x, w]): P3[] => [[x, -0.002, z - w], [x, -0.002, z + w], [x, 0.022, z + w], [x, 0.022, z - w]]));
        k.paint('leather');
        for (let i = 0; i < 4; i++) k.bar([[0.05 - i * 0.012, 0.13 + i * 0.03, z - 0.03], [0.056 - i * 0.012, 0.135 + i * 0.03, z + 0.03]], 0.005, 4);
      });
    });
  });

  // Hips and torso. Whoever wears it sees arms and weapon only.
  k.outside(() => {
  const spine = joint(BONE.chest, BONE.pelvis, 1.04, 0.07);
  const lean = (p: Vector3) => Math.min(1, Math.max(0, (p.y - 0.98) / 0.2));
  k.bones(spine, lean, () => {
    k.paint('cloth');
    const trunk: [number, number, number, number][] = [[0.84, 0, 0.1, 0.145], [0.92, 0, 0.115, 0.16], [1.0, 0, 0.108, 0.152], [1.08, 0, 0.108, 0.152], [1.18, 0.002, 0.12, 0.168], [1.3, 0.004, 0.127, 0.19], [1.4, -0.002, 0.116, 0.192], [1.45, -0.01, 0.094, 0.165], [1.49, -0.014, 0.072, 0.108], [1.52, -0.012, 0.06, 0.068]];
    k.loft(trunk.filter((_, i) => k.lod < 2 || i % 2 === 0).map(([y, x, rx, rz]) => oval(k, x, y, 0, rx * b, rz * b, 18, 0.012)), { smooth: true });
    k.mid(() => {
      k.paint('webbing').loft([0.955, 0.965, 1.0, 1.01].map((y, i) => oval(k, 0, y, 0, (i % 3 ? 0.126 : 0.118) * b, (i % 3 ? 0.17 : 0.162) * b, 18)), { smooth: false });
      k.box(0.05, 0.11, 0.09, 0.015, [0.06, 0.95, -0.165 * b]).box(0.07, 0.12, 0.08, 0.018, [-0.09, 0.95, -0.15 * b]);
      k.box(0.05, 0.12, 0.12, 0.02, [-0.135 * b, 0.96, 0.03]);
      k.fine(() => {
        k.paint('steel').box(0.012, 0.035, 0.055, 0.004, [0.127 * b, 0.982, 0]);
        // Holster on the right.
        k.paint('dark').box(0.11, 0.15, 0.035, 0.015, [0.02, 0.89, 0.178 * b]).box(0.05, 0.08, 0.03, 0.008, [-0.02, 0.97, 0.18 * b]);
      });
    });
  });
  k.bones(rigid(BONE.chest), 1, () => vest(k, o));

  // Head.
  k.bones(joint(BONE.head, BONE.chest, 1.51, 0.03), 1, () => {
    // A scarf in loose folds, up into the mask: no bare neck.
    k.paint(o.helmet === 'shield' ? 'dark' : mask).loft([[1.455, 0.092, 0.102], [1.485, 0.1, 0.106], [1.51, 0.085, 0.086], [1.53, 0.089, 0.088], [1.555, 0.076, 0.072], [1.6, 0.066, 0.062]].filter((_, i) => k.lod === 0 || i % 2 === 1).map(([y, rx, rz]) => oval(k, 0.004, y, 0, rx, rz, 14, 0.05)), { smooth: true });
  });
  k.bones(rigid(BONE.head), 1, () => head(k, o));
  });

  // Arms.
  k.both((s) => {
    const [arm, fore, hand] = s > 0 ? [BONE.armR, BONE.foreR, BONE.handR] : [BONE.armL, BONE.foreL, BONE.handL];
    const [x, z] = [FIGURE.shoulder[0], FIGURE.shoulder[2] * s];
    k.bones(chain(BONE.chest, arm, 1.45, 0.05, fore, 1.145, 0.045), 1, () => {
      k.paint('cloth');
      const sleeve: [number, number][] = [[1.492, 0.03], [1.475, 0.058], [1.435, 0.075], [1.38, 0.075], [1.31, 0.069], [1.24, 0.063], [1.185, 0.06], [1.14, 0.057], [1.09, 0.058], [1.02, 0.054], [0.95, 0.045], [0.92, 0.042], [0.9, 0.034]];
      k.loft(sleeve.filter((_, i) => k.lod === 0 || i % (k.lod === 1 ? 2 : 4) === 0 || i === sleeve.length - 1).map(([y, r], i) => oval(k, x, y, z - s * (y > 1.42 ? (y - 1.42) * 0.8 : 0), r * b, r * b, 14, i > 1 ? 0.045 : 0)), { smooth: true });
    });
    k.bones(rigid(arm), 1, () => {
      // Colour patch on the shoulder.
      k.paint('team');
      if (k.lod === 2) k.box(0.13, 0.13, 0.014, 0, [x, 1.36, z + s * 0.066 * b]);
      else wrap(k, x, z, 1.305, 1.4, 0.07 * b, 0.07 * b, s * 90 - 38, s * 90 + 38, 0.007, 1.06);
      if (o.vest === 'plates') k.paint('camo').ellipsoid(0.1, 0.1, 0.075, [x, 1.42, z + s * 0.03], 14, 0.3, 1);
    });
    k.bones(rigid(fore), 1, () => {
      k.mid(() => {
        if (o.vest === 'plates') k.paint('camo').box(0.1, 0.2, 0.1, 0.025, [x - 0.01, 1.02, z + s * 0.015]);
        else k.paint(gear).ellipsoid(0.034, 0.062, 0.05, [x - 0.044, 1.115, z], 12);
        // The gauntlet of the glove, its strap, and a watch on the left wrist.
        k.fine(() => {
          k.paint(gloves).loft([[0.955, 0.04], [0.95, 0.0475], [0.925, 0.0455], [0.9, 0.039], [0.885, 0.034], [0.872, 0.034]].map(([y, r]) => oval(k, x, y, z, r, r * 0.92, 14, 0.02)), { smooth: true });
          k.paint('polymer').loft([[0.916, 0.0455], [0.915, 0.047], [0.9, 0.0425], [0.899, 0.041]].map(([y, r]) => oval(k, x, y, z, r, r * 0.92, 14)));
        });
      });
      k.fine(() => s < 0 && k.paint('polymer').loft([[0.972, 0.044], [0.971, 0.0475], [0.955, 0.0475], [0.954, 0.044]].map(([y, r]) => oval(k, x, y, z, r, r, 14))).box(0.034, 0.03, 0.012, 0.004, [x, 0.963, z + s * 0.05]).paint('glass').box(0.025, 0.021, 0.002, 0, [x, 0.963, z + s * 0.0565]));
    });
    k.bones(rigid(hand), 1, () => glove(k, x, z, s, gloves, s > 0 && o.pack !== 'tools' && o.pack !== 'ammo'));
  });

  k.bones(rigid(BONE.weapon), 1, () => k.at(FIGURE.weapon, () => o.weapon(k, o.army)));
}

/** A gloved hand closed round something that runs along X in front of its palm (HELD); with `trigger` the first finger lies straight. */
function glove(k: Kit, x: number, z: number, s: 1 | -1, paint: PaintName, trigger: boolean): void {
  const [cy, cz] = [FIGURE.wrist - HELD.below, z - s * HELD.before];
  k.paint(paint);
  if (k.lod > 0) return void k.box(0.085, 0.085, 0.034, 0, [x + 0.002, 0.846, z]).box(0.08, 0.034, 0.05, 0, [x + 0.004, cy - 0.026, cz]);
  // Back of the hand and palm, thicker at the heel and over the knuckles.
  k.loft([[0.892, 0.03, 0.022, 0], [0.876, 0.036, 0.021, 0], [0.852, 0.043, 0.0195, 0.002], [0.828, 0.0445, 0.0175, 0.003], [0.812, 0.042, 0.014, 0.002], [0.805, 0.036, 0.008, 0]].map(([y, rx, rz, out]) => oval(k, x + 0.001, y, z + s * out, rx, rz, 16)), { smooth: true });
  /** Points round what is held: 0 degrees is at the palm, 90 below, 180 on the far side. */
  const round = (r: number, from: number, to: number, at: number, n: number): P3[] =>
    Array.from({ length: n + 1 }, (_, i): P3 => {
      const a = ((from + ((to - from) * i) / n) * Math.PI) / 180;
      return [at, cy - Math.sin(a) * r, cz + s * Math.cos(a) * r];
    });
  for (let i = 0; i < 4; i++) {
    const at = x + 0.0325 - i * 0.0212;
    const thick = [0.0112, 0.0116, 0.0112, 0.0098][i];
    if (i === 0 && trigger) {
      k.bar([[at, cy + 0.004, z], [at + 0.001, cy - 0.024, z - s * 0.003], [at + 0.003, cy - 0.05, z - s * 0.012], [at + 0.003, cy - 0.068, z - s * 0.024]], thick, 9, thick * 0.82).ellipsoid(thick * 0.84, thick * 0.9, thick * 0.84, [at + 0.003, cy - 0.069, z - s * 0.025], 8);
      continue;
    }
    // The hand under a handguard leaves the rail on top of it free.
    const line = round(0.0345, 28, s > 0 ? 236 - i * 5 : 178 - i * 4, at, 9);
    k.bar(line, thick, 9, thick * 0.84);
    k.ellipsoid(thick * 0.86, thick * 0.86, thick * 0.86, line[line.length - 1], 8);
    // Seams at the joints.
    k.as('polymer', () => [2, 5].forEach((j) => k.bar([line[j], [0, 1, 2].map((c) => line[j][c] + (line[j + 1][c] - line[j][c]) * 0.12) as unknown as P3], thick * 1.05, 9)));
  }
  // Thumb over the top, its ball on the heel of the hand.
  k.ellipsoid(0.02, 0.026, 0.019, [x + 0.03, 0.868, z - s * 0.008], 10);
  const thumb: P3[] = s > 0
    ? [[x + 0.034, 0.872, z - 0.006], [x + 0.047, 0.862, z - 0.028], [x + 0.05, 0.846, z - 0.052], [x + 0.046, 0.828, z - 0.067]]
    : [[x + 0.03, 0.87, z + 0.008], [x + 0.05, 0.868, z + 0.024], [x + 0.072, 0.861, z + 0.036], [x + 0.088, 0.851, z + 0.044]];
  k.bar(thumb, 0.0138, 9, 0.0108).ellipsoid(0.011, 0.011, 0.011, thumb[3], 8);
  // A moulded guard over the knuckles and a patch on the back.
  k.paint('polymer');
  for (let i = 0; i < 4; i++) k.ellipsoid(0.0095, 0.0115, 0.007, [x + 0.0325 - i * 0.0212, 0.822, z + s * 0.0185], 8);
  k.box(0.05, 0.026, 0.006, 0.003, [x, 0.854, z + s * 0.0205]);
}

// ---------------------------------------------------------------------------
// Movement
// ---------------------------------------------------------------------------

interface Hold {
  at: P3;
  turn: readonly [number, number, number];
}
interface Drill {
  gripR: P3;
  gripL: P3;
  graspR: Grasp;
  graspL: Grasp;
  /** Weapon at rest, carried at the run, and aimed. */
  rest: Hold;
  carry: Hold;
  aim: Hold;
  /** Down on one knee to shoot. */
  kneels: boolean;
  /** Where the weapon is held lying on the belly; absent: this one stays on a knee. */
  prone?: Hold;
  /** Where the wearer sees it: rear grip in front of the eye (forward, up, right) and where it points. */
  view: Hold;
  /** Where his left hand is while he sees it, if the usual place is hidden from him by the weapon. */
  viewL?: { grip: P3; grasp: Grasp };
  loading?: Loading & { pose: (t: number) => Change };
  /** The loose part is the legs of a stand, folded up unless he shoots. */
  stand?: boolean;
  /** The shot leaves with the loose part. */
  spent?: boolean;
  /** Shots per burst, and how hard each kicks (metres). */
  shots: number;
  kick: number;
  fireSeconds: number;
}

/** What loading changes, in the weapon's own space: where it is held, the grips, and the loose part. */
interface Change {
  at?: P3;
  turn?: readonly [number, number, number];
  gripR?: P3;
  gripL?: P3;
  loose?: { by: P3; roll?: number };
}
const EYE: P3 = [0.12, 1.68, 0.03];
/** Far enough down to be out of the picture. */
const POUCH: P3 = [-0.3, -0.55, -0.12];

const step = (t: number, from: number, to: number) => {
  const u = Math.min(1, Math.max(0, (t - from) / (to - from)));
  return u * u * (3 - 2 * u);
};
/** There between b and c, away before a and after d. */
const during = (t: number, a: number, b: number, c: number, d: number) => step(t, a, b) * (1 - step(t, c, d));
const mix = (a: P3, b: P3, t: number): P3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const plus = (a: P3, b: P3): P3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

const wave = (t: number, phase = 0) => Math.sin((t + phase) * Math.PI * 2);

/** How far the hips sink to shoot standing and on a knee. */
const STAND = -0.07;
const KNEEL = -0.42;

function skeleton(d: Drill): ReturnType<typeof bakeSkeleton> {
  const grasps = { graspR: d.graspR, graspL: d.graspL };
  const grips = { gripR: d.gripR, gripL: d.gripL, ...grasps };
  const carried = d.stand ? { ...grips, loose: { by: [0, 0, 0] as P3, fold: { at: STAND_AT, pitch: -Math.PI / 2, spread: 0.22 } } } : grips;
  const gait = (step: typeof RUN_STEP, run: boolean, stoop = 0) => (t: number): Pose => {
    const bob = run ? 0.035 * wave(2 * t, 0.12) - 0.05 - stoop : 0.018 * wave(2 * t, 0.2) - 0.02;
    const swing = wave(t, 0.2) * (run ? 0.24 : 0.12);
    const lean = run ? -0.26 - stoop * 2.6 : -0.08;
    return {
      hips: [run ? -0.03 - stoop * 0.7 : 0, bob, wave(t, 0.05) * 0.018],
      hipTurn: [swing * 0.7, lean * 0.35, wave(t, 0.05) * 0.05],
      chest: [-swing * 0.8, lean, -wave(t, 0.05) * 0.04],
      head: [0, run ? 0.02 : 0, 0],
      weapon: [d.carry.at[0] + (run ? 0.05 + stoop * 0.7 : 0) + wave(2 * t, 0.3) * 0.012, d.carry.at[1] + bob * 1.2 - stoop * 0.35 - (run ? 0.02 : 0) + wave(2 * t, 0.3) * 0.012, d.carry.at[2] - swing * 0.12],
      weaponTurn: [d.carry.turn[0] - swing * 0.4, d.carry.turn[1] + wave(2 * t) * 0.05, d.carry.turn[2]],
      ...carried,
      footR: [step.x(t), 0.095 + step.y(t), 0.085],
      footL: [step.x(t + 0.5), 0.095 + step.y(t + 0.5), -0.085],
      toeR: step.toe(t),
      toeL: step.toe(t + 0.5),
    };
  };
  const idle = (t: number): Pose => {
    const breath = wave(2 * t) * 0.006;
    const shift = wave(t) * 0.02;
    return {
      hips: [0, -0.018 + Math.abs(shift) * -0.2, shift],
      hipTurn: [0.14, 0, shift * 1.2],
      chest: [0.12 + shift, -0.04 + breath, -shift * 0.8],
      head: [Math.sin(t * Math.PI * 2) * 0.32 + Math.sin(t * Math.PI * 4) * 0.12, -0.03, 0],
      weapon: [d.rest.at[0], d.rest.at[1] + breath * 1.5 - 0.015, d.rest.at[2] + shift],
      weaponTurn: [d.rest.turn[0], d.rest.turn[1] + breath, d.rest.turn[2]],
      ...carried,
      footR: [-0.05, 0.095, 0.15],
      footL: [0.08, 0.095, -0.12],
      toeR: 0,
      toeL: 0,
    };
  };
  const aimed = (breath: number, kick: number, kneels = d.kneels): Pose => {
    const low = kneels ? KNEEL : STAND;
    return {
      hips: [kneels ? -0.08 : -0.02, low, 0.01],
      hipTurn: [kneels ? 0.35 : 0.42, 0, 0],
      chest: [0.42, -0.1 + kick * 1.2, 0],
      head: [0.06, 0, 0.12],
      weapon: [d.aim.at[0] - kick, d.aim.at[1] + low + breath, d.aim.at[2]],
      weaponTurn: [d.aim.turn[0], d.aim.turn[1] + breath * 0.6 + kick * 0.9, d.aim.turn[2]],
      ...grips,
      footR: kneels ? [-0.46, 0.13, 0.13] : [-0.26, 0.1, 0.17],
      footL: kneels ? [0.3, 0.095, -0.13] : [0.24, 0.095, -0.12],
      toeR: kneels ? -1.0 : -0.12,
      toeL: 0,
    };
  };
  const lying = ({ at, turn }: Hold, breath: number, kick: number): Pose => ({
    hips: [-0.16 - kick * 0.4, 0.135 - FIGURE.hip[1], 0],
    hipTurn: [0.06, -1.5, 0],
    chest: [0.1, -1.17 + breath + kick * 0.5, 0],
    head: [0, 0.06, 0.1],
    weapon: [at[0] - kick, at[1] + breath, at[2]],
    weaponTurn: [turn[0], turn[1] + breath * 0.4 + kick * 0.6, turn[2]],
    ...grips,
    footR: [-0.95, 0.155, 0.27],
    footL: [-0.98, 0.155, -0.2],
    toeR: -1.3,
    toeL: -1.3,
    elbows: 1,
  });
  const { prone } = d;
  /** Knee first, then forward onto the elbows. */
  const goDown = (t: number): Pose => {
    const knee = aimed(0, 0, true);
    if (t <= 0.5 || !prone) return between(aimed(0, 0), knee, step(t, 0, 0.5));
    return between(knee, lying(prone, 0, 0), step(t, 0.5, 1));
  };
  const held = (breath: number, kick: number, c: Change = {}): Pose => {
    const [at, turn] = [plus(plus(EYE, d.view.at), c.at ?? [0, 0, 0]), c.turn ?? [0, 0, 0]];
    return {
      // Leaning into it with the left shoulder ahead, or the hand would not reach the handguard.
      hips: [0.1, -0.02, 0],
      hipTurn: [0.5, 0, 0],
      chest: [0.85, -0.3 + kick * 0.6, 0],
      head: [0, 0, 0],
      weapon: [at[0] - kick * 1.6, at[1] + breath + kick * 0.25, at[2] + breath * 0.6],
      weaponTurn: [d.view.turn[0] + turn[0] + kick * 0.25, d.view.turn[1] + turn[1] + breath * 0.8 + kick * 1.7, d.view.turn[2] + turn[2] - kick * 0.8],
      gripR: c.gripR ?? d.gripR,
      gripL: c.gripL ?? d.viewL?.grip ?? d.gripL,
      graspR: d.graspR,
      graspL: d.viewL?.grasp ?? d.graspL,
      ...(c.loose ? { loose: { ...c.loose, axisY: -0.03 } } : {}),
      footR: [-0.2, 0.1, 0.17],
      footL: [0.2, 0.095, -0.12],
      toeR: 0,
      toeL: 0,
    };
  };
  const burst = (t: number): number => {
    const u = t * (d.shots + 1);
    const since = u < d.shots ? u - Math.floor(u) : u - d.shots + 1;
    return d.kick * Math.exp(-since * 3.2) * (u < 0.02 ? 0.4 : 1);
  };
  const { loading } = d;
  const baked = bakeSkeleton(
    FIGURE,
    {
      idle: { frames: 40, pose: idle },
      walk: { frames: 24, pose: gait(WALK_STEP, false) },
      run: { frames: 32, pose: gait(RUN_STEP, true) },
      aim: { frames: 16, pose: (t) => aimed(wave(t) * 0.004, 0) },
      fire: {
        frames: 24,
        // Each shot snaps back and settles; the last one settles for longer.
        pose: (t) => aimed(0, burst(t)),
      },
      hold: { frames: 24, pose: (t) => held(wave(t) * 0.003, 0) },
      shot: { frames: 32, pose: (t) => held(0, burst(t), d.spent ? { loose: { by: POUCH } } : {}) },
      ...(loading ? { reload: { frames: 60, pose: (t: number) => held(0, 0, loading.pose(t)) } } : {}),
      ...falls(aimed(0, 0), FIGURE.hip[1]),
      dash: { frames: 32, pose: gait(RUN_STEP, true, 0.13) },
      down: { frames: prone ? 40 : 21, pose: (t) => goDown(prone ? t : t / 2) },
      kneel: { frames: 16, pose: (t) => aimed(wave(t) * 0.004, 0, true) },
      kneelShot: { frames: 24, pose: (t) => aimed(0, burst(t), true) },
      ...(prone ? { prone: { frames: 16, pose: (t: number) => lying(prone, wave(t) * 0.004, 0) }, proneShot: { frames: 24, pose: (t: number) => lying(prone, 0, burst(t)) } } : {}),
    },
    { walkStride: 1.5, runStride: 3.0, fireSeconds: d.fireSeconds },
  );
  const knee = d.kneels ? 0 : STAND - KNEEL;
  const sinks = [knee, prone ? d.aim.at[1] + (d.kneels ? KNEEL : STAND) - prone.at[1] : knee] as const;
  return { ...baked, sinks, ...(loading ? { loading } : {}) };
}

/** Round a pistol grip from behind; the left hand round an upright grip, and under a handguard. */
const TRIGGER: Grasp = { points: [0.93, -0.36, -0.05], faces: [0.05, 0, -1] };
const UPRIGHT: Grasp = { points: [0.93, -0.36, 0.05], faces: [0.05, 0, 1] };
const CRADLE: Grasp = { points: [0.2, 0.25, 0.94], faces: [-0.1, 0.96, -0.24] };
/** Both hands on a bar, palms up. */
const BAR_R: Grasp = { points: [0.25, 0.3, -0.9], faces: [0, 1, 0.3] };

/** Magazine out, down to the pouch, a full one in with a knock, hand back to `fore`. `x`: where along the weapon it hangs. */
function magazineOut(x: number, fore: P3 = [0.262, 0.036, -0.002]): NonNullable<Drill['loading']> {
  return {
    every: 3,
    after: 1.15,
    seconds: 1.7,
    pose: (t) => {
      const tilt = during(t, 0, 0.16, 0.74, 0.95);
      const away = during(t, 0.24, 0.4, 0.46, 0.64);
      const hand = during(t, 0.04, 0.2, 0.68, 0.86);
      const knock = during(t, 0.62, 0.66, 0.67, 0.76);
      const by: P3 = [POUCH[0] * away, POUCH[1] * away, POUCH[2] * away];
      return { at: [0.03 * tilt, 0.075 * tilt + knock * 0.018, 0.02 * tilt], turn: [-0.18 * tilt, 0.3 * tilt + knock * 0.05, 0.75 * tilt], gripL: mix(fore, plus([x, -0.13, 0], by), hand), loose: { by } };
    },
  };
}

const RIFLE_DRILL: Drill = {
  gripR: [-0.036, -0.046, 0],
  gripL: [0.262, 0.036, -0.002],
  graspR: TRIGGER,
  graspL: CRADLE,
  rest: { at: [0.2, 1.13, 0.1], turn: [-0.85, -0.55, 0.1] },
  carry: { at: [0.2, 1.14, 0.13], turn: [-0.95, 0.3, 0.1] },
  aim: { at: [0.235, 1.445, 0.1], turn: [0, 0, 0] },
  kneels: false,
  prone: { at: [0.56, 0.325, 0.09], turn: [0, 0.02, 0] },
  view: { at: [0.3, -0.18, 0.105], turn: [-0.05, 0.02, 0] },
  loading: magazineOut(0.125),
  shots: 3,
  kick: 0.022,
  fireSeconds: 0.55,
};

const wears = (o: Omit<Outfit, 'army'>, army: Army) => (k: Kit) => body(k, { ...o, army });

/** Every army has its own kit for the trade. */
const soldiers = (o: Omit<Outfit, 'army'>, d: Drill, muzzle: P3): ByArmy =>
  builtBy(bearing(d, muzzle), Object.fromEntries(ARMIES.map((a) => [a, wears(o, a)])) as Record<Army, UnitModel['build']>);

/** Only `army` fields them. */
const soldier = (o: Omit<Outfit, 'army'>, d: Drill, muzzle: P3, army: Army): UnitModel => ({ ...bearing(d, muzzle), build: wears(o, army) });

/** How anybody on foot stands, moves and holds his weapon. */
function bearing(d: Drill, muzzle: P3): Omit<UnitModel, 'build'> {
  return {
    scale: SOLDIER_SCALE,
    motion: 'foot',
    turret: null,
    trunnion: [0, 1.25, 0],
    elevation: [-50, 60],
    lob: 0,
    recoil: 0,
    kick: 0,
    muzzles: [muzzle],
    eye: EYE,
    eyeOn: 'head',
    crouch: d.kneels ? 0.42 : 0.07,
    boom: [0.85, 0.36],
    stance: [0.2, 0.15],
    swayY: 0,
    radius: 1.15,
    look: { blotch: 0.13, panel: 0.4, panelStrength: 0, dust: 0.42 },
    skeleton: skeleton(d),
  };
}

const RIFLEMAN = { bulk: 1, helmet: 'combat', pack: 'assault', vest: 'carrier', weapon: rifle } as const;
export const rifleman: ByArmy = {
  ...soldiers(RIFLEMAN, RIFLE_DRILL, [0.85, 1.42, 0.1]),
  // His magazine is behind the grip, under his arm.
  united_kingdom: soldier(RIFLEMAN, { ...RIFLE_DRILL, loading: magazineOut(BEHIND + 0.01) }, [0.85, 1.42, 0.1], 'united_kingdom'),
};

const MISSILES = { bulk: 1, helmet: 'combat', pack: 'rockets', vest: 'carrier', weapon: launcher } as const;
/** Under the tube in front of the sight, far enough to the left that he sees it. */
const UNDER_TUBE: P3 = [0.36, 0.05, -0.05];
/** From the shoulder, on one knee. */
const SHOULDER_DRILL: Drill = {
  ...RIFLE_DRILL,
  gripR: [-0.008, 0, 0],
  gripL: [0.242, 0, 0],
  graspL: UPRIGHT,
  rest: { at: [0.17, 1.33, 0.19], turn: [-0.08, 0.28, 0] },
  carry: { at: [0.18, 1.3, 0.2], turn: [-0.1, 0.22, 0] },
  aim: { at: [0.2, 1.42, 0.17], turn: [0, 0, 0] },
  kneels: true,
  prone: undefined,
  view: { at: [0.3, -0.31, 0.16], turn: [-0.06, 0.03, 0] },
  viewL: { grip: UNDER_TUBE, grasp: CRADLE },
  spent: true,
  // A fresh missile comes up from the pack, over the muzzle and down the tube.
  loading: {
    every: 1,
    after: 0.6,
    seconds: 1.3,
    pose: (t) => {
      const tilt = during(t, 0, 0.2, 0.8, 1);
      const down = 1 - step(t, 0.22, 0.52);
      const out = 1 - step(t, 0.56, 0.72);
      const by: P3 = [0.26 * out + (POUCH[0] - 0.1) * down, POUCH[1] * down, POUCH[2] * down - 0.02 * out];
      const hand = during(t, 0.02, 0.2, 0.76, 0.96);
      return { at: [-0.13 * tilt, 0.04 * tilt, -0.02 * tilt], turn: [-0.42 * tilt, 0.3 * tilt, -0.15 * tilt], gripL: mix(UNDER_TUBE, plus([0.56, 0.06, -0.02], by), hand), loose: { by } };
    },
  },
  shots: 1,
  kick: 0.05,
  fireSeconds: 0.7,
};
/** From a stand low before him: the whole tube is changed for a full one. */
const STAND_DRILL: Drill = {
  ...SHOULDER_DRILL,
  aim: { at: [0.3, 1.17, 0.13], turn: [0, 0, 0] },
  spent: undefined,
  stand: true,
  loading: {
    every: 1,
    after: 0.6,
    seconds: 1.3,
    pose: (t) => {
      const away = during(t, 0, 0.42, 0.5, 0.95);
      return { at: [-0.08 * away, -0.5 * away, 0.05 * away], turn: [-0.2 * away, -0.5 * away, 0.2 * away] };
    },
  },
};
const onStand = (army: Army): UnitModel => soldier(MISSILES, STAND_DRILL, [0.94, 0.87, 0.13], army);

export const rocketTrooper: ByArmy = { ...soldiers(MISSILES, SHOULDER_DRILL, [0.74, 1.12, 0.17]), russia: onStand('russia'), iran: onStand('iran') };

export const engineer = soldiers({ bulk: 1, helmet: 'combat', pack: 'tools', vest: 'hivis', weapon: breachingBar }, { ...RIFLE_DRILL, loading: undefined, prone: undefined, view: { at: [0.26, -0.26, 0.16], turn: [-0.5, 0.45, 0] }, gripR: [0, 0, 0], gripL: [0.32, 0, 0], graspR: BAR_R, rest: { at: [0.2, 1.0, 0.18], turn: [-1.0, 0.35, 0] }, carry: { at: [0.2, 1.05, 0.18], turn: [-1.0, 0.4, 0] } }, [0.6, 1.2, 0]);

/** A grenadier in heavy plate, on one knee behind a long launcher. */
export const jadeGuard: UnitModel = {
  ...soldier(
    { bulk: 1.16, helmet: 'shield', pack: 'ammo', vest: 'plates', weapon: grenadeLauncher },
    {
      ...RIFLE_DRILL,
      gripR: [-0.036, -0.046, 0],
      gripL: [0.3, 0.02, 0],
      rest: { at: [0.2, 1.1, 0.14], turn: [-0.9, -0.4, 0.1] },
      carry: { at: [0.2, 1.12, 0.15], turn: [-1.0, 0.32, 0.1] },
      aim: { at: [0.26, 1.44, 0.12], turn: [0, 0, 0] },
      kneels: true,
      prone: undefined,
      view: { at: [0.34, -0.21, 0.12], turn: [-0.045, 0.02, 0] },
      loading: { ...magazineOut(0.13, [0.3, 0.02, 0]), every: 5 },
      shots: 1,
      kick: 0.04,
      fireSeconds: 0.7,
    },
    [1.21, 1.06, 0.12],
    'china',
  ),
  scale: SOLDIER_SCALE * 1.08,
};

export const highlandRanger = soldier(
  { bulk: 1, helmet: 'boonie', pack: 'none', vest: 'cape', weapon: marksmanRifle },
  { ...RIFLE_DRILL, gripR: [-0.032, -0.05, 0], gripL: [0.3, 0.02, 0], rest: { at: [0.17, 1.1, 0.13], turn: [-0.95, -0.35, 0.1] }, carry: { at: [0.17, 1.12, 0.14], turn: [-1.05, 0.35, 0.1] }, kneels: true, shots: 1, kick: 0.045, fireSeconds: 0.8,
    view: { at: [0.33, -0.21, 0.11], turn: [-0.045, 0.02, 0] },
    // Hand to the bolt, back, forward, and to the grip again.
    loading: {
      every: 1,
      after: 0.55,
      seconds: 1.05,
      pose: (t) => {
        const by: P3 = [-0.1 * during(t, 0.3, 0.46, 0.52, 0.68), 0, 0];
        const tilt = during(t, 0.05, 0.25, 0.7, 0.95);
        return { at: [0, -0.01 * tilt, 0], turn: [0.03 * tilt, 0.07 * tilt, -0.22 * tilt], gripR: mix([-0.032, -0.05, 0], plus([-0.03, 0.03, 0.065], by), during(t, 0.04, 0.26, 0.72, 0.94)), loose: { by } };
      },
    },
  },
  [1.28, 1.07, 0.1],
  'united_kingdom',
);

/** Both hands on the sides of a box held level before him. */
const BOX_R: Grasp = { points: [0.95, 0.2, -0.25], faces: [0.05, 0.1, -1] };
const BOX_L: Grasp = { points: [0.95, 0.2, 0.25], faces: [0.05, 0.1, 1] };
/** Flies with his hands at his belt and his eyes behind the goggles, down on one knee. */
export const droneTeam = soldiers(
  { bulk: 1, helmet: 'goggles', pack: 'drones', vest: 'carrier', weapon: controller },
  {
    ...RIFLE_DRILL,
    gripR: [0, 0, 0.115],
    gripL: [0, 0, -0.115],
    graspR: BOX_R,
    graspL: BOX_L,
    rest: { at: [0.3, 1.1, 0], turn: [0, -0.1, 0] },
    carry: { at: [0.29, 1.12, 0], turn: [0, 0.1, 0] },
    aim: { at: [0.33, 1.17, 0], turn: [0, 0.12, 0] },
    kneels: true,
    prone: undefined,
    view: { at: [0.47, -0.17, 0], turn: [0, 0.35, 0] },
    loading: undefined,
    shots: 1,
    kick: 0,
    fireSeconds: 0.5,
  },
  [0.45, 1.0, 0],
);
