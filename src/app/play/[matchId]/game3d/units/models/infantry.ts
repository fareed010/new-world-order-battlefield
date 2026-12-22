/** Foot soldiers: one body, five kits. 1.8 m tall, facing +X, right hand on +Z. */

import type { Vector3 } from 'three';
import type { Kit, P3 } from '../kit';
import type { Loading, UnitModel } from './model';
import { falls } from './falls';
import { BONE, RUN_STEP, WALK_STEP, bakeSkeleton, type Figure, type Pose } from './skeleton';

/** Larger than life beside vehicles (0.108), so soldiers read from the command view. */
const SOLDIER_SCALE = 0.15;

const FIGURE: Figure = { hip: [0, 0.94, 0.095], knee: 0.51, ankle: 0.095, shoulder: [-0.01, 1.43, 0.195], elbow: 1.145, wrist: 0.885, waist: 1.04, palm: 0.05, neck: [0, 1.5, 0], weapon: [0.55, 1.2, 0], kneeBend: 1 };

type Weights = (p: Vector3) => readonly [number, number, number, number];
const rigid = (b: number): Weights => () => [b, 0, 0, 0];
/** Bone `a` above height y, `b` below it, blended over 2w. */
const joint = (a: number, b: number, y: number, w: number): Weights => (p) => [a, b, Math.min(1, Math.max(0, (y + w - p.y) / (2 * w))), 0];
/** A chain down a limb: three bones with two joints. */
const chain = (a: number, b: number, y1: number, w1: number, c: number, y2: number, w2: number): Weights => (p) => (p.y > (y1 + y2) / 2 ? joint(a, b, y1, w1)(p) : joint(b, c, y2, w2)(p));

interface Outfit {
  /** 1 = regular; thicker limbs and torso for the armoured guard. */
  bulk: number;
  helmet: 'combat' | 'boonie' | 'shield';
  pack: 'assault' | 'rockets' | 'tools' | 'ammo' | 'none';
  vest: 'carrier' | 'hivis' | 'plates' | 'cape';
  weapon: (k: Kit) => void;
}

const oval = (k: Kit, x: number, y: number, z: number, rx: number, rz: number, n: number, wrinkle = 0): P3[] =>
  Array.from({ length: k.lod === 0 ? n : k.lod === 1 ? 7 : 4 }, (_, i, ): P3 => {
    const a = (i / (k.lod === 0 ? n : k.lod === 1 ? 7 : 4)) * Math.PI * 2;
    const w = 1 + wrinkle * Math.sin(a * 3 + y * 90) * (k.lod === 0 ? 1 : 0);
    return [x + Math.sin(a) * rx * w, y, z + Math.cos(a) * rz * w];
  });

function body(k: Kit, o: Outfit): void {
  const b = o.bulk;
  const n = 16;
  // Legs.
  k.both((s) => {
    const [thigh, shin, foot] = s > 0 ? [BONE.thighR, BONE.shinR, BONE.footR] : [BONE.thighL, BONE.shinL, BONE.footL];
    const z = FIGURE.hip[2] * s;
    k.bones((p) => (p.y > 0.75 ? joint(BONE.pelvis, thigh, 0.9, 0.07)(p) : joint(thigh, shin, 0.51, 0.06)(p)), 0, () => {
      k.paint('cloth');
      const leg: [number, number, number, number][] = [
        [0.98, -0.005, 0.105, 0.09], [0.88, -0.005, 0.108, 0.098], [0.78, 0, 0.1, 0.092], [0.68, 0.003, 0.09, 0.083], [0.6, 0.006, 0.08, 0.074], [0.54, 0.008, 0.074, 0.068],
        [0.49, 0.004, 0.07, 0.066], [0.43, -0.008, 0.072, 0.066], [0.36, -0.016, 0.074, 0.067], [0.28, -0.012, 0.067, 0.062], [0.225, -0.004, 0.07, 0.066], [0.2, -0.002, 0.052, 0.05],
      ];
      k.loft(leg.filter((_, i) => k.lod === 0 || i % (k.lod === 1 ? 2 : 4) === 0 || i === leg.length - 1).map(([y, x, rx, rz], i) => oval(k, x, y, z, rx * b, rz * b, n, i > 1 ? 0.035 : 0)), { smooth: true });
      k.mid(() => {
        // Cargo pocket.
        k.box(0.13, 0.16, 0.035, 0.015, [0, 0.7, z + s * 0.09 * b]);
        k.paint('dark').box(0.05, 0.13, 0.11, 0.025, [0.075 * b, 0.51, z]);
      });
      k.fine(() => {
        k.paint('dark').both((t) => k.bar(oval(k, 0, 0.51 + t * 0.045, z, 0.077 * b, 0.071 * b, 12).slice(7).concat(oval(k, 0, 0.51 + t * 0.045, z, 0.077 * b, 0.071 * b, 12).slice(0, 1)), 0.007, 4));
      });
    });
    k.bones(joint(shin, foot, 0.13, 0.04), 0, () => {
      k.paint('boot').loft([0.25, 0.18, 0.12, 0.06].map((y) => oval(k, -0.004, y, z, 0.056 * b, 0.05 * b, 12)), { smooth: true });
      const sole = (x: number, w: number, top: number): P3[] => [[x, 0.0, z - w], [x, 0.0, z + w], [x, top * 0.55, z + w * 1.04], [x, top, z + w * 0.6], [x, top, z - w * 0.6], [x, top * 0.55, z - w * 1.04]];
      k.loft([sole(-0.095, 0.034, 0.075), sole(-0.06, 0.042, 0.13), sole(0.02, 0.043, 0.125), sole(0.09, 0.05, 0.085), sole(0.15, 0.047, 0.066), sole(0.185, 0.03, 0.045)], { smooth: true });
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
    const trunk: [number, number, number, number][] = [[0.84, 0, 0.1, 0.145], [0.92, 0, 0.115, 0.16], [1.0, 0, 0.108, 0.152], [1.08, 0, 0.108, 0.152], [1.18, 0.002, 0.118, 0.166], [1.3, 0.004, 0.124, 0.182], [1.4, 0, 0.112, 0.176], [1.46, -0.006, 0.085, 0.13], [1.5, -0.008, 0.06, 0.075]];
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
  k.bones(joint(BONE.head, BONE.chest, 1.51, 0.03), 1, () => k.paint('skin').loft([1.46, 1.5, 1.56, 1.6].map((y) => oval(k, 0.0, y, 0, 0.056, 0.055, 12)), { smooth: true }));
  k.bones(rigid(BONE.head), 1, () => head(k, o));
  });

  // Arms.
  k.both((s) => {
    const [arm, fore, hand] = s > 0 ? [BONE.armR, BONE.foreR, BONE.handR] : [BONE.armL, BONE.foreL, BONE.handL];
    const [x, z] = [FIGURE.shoulder[0], FIGURE.shoulder[2] * s];
    k.bones(chain(BONE.chest, arm, 1.45, 0.05, fore, 1.145, 0.045), 1, () => {
      k.paint('cloth');
      const sleeve: [number, number][] = [[1.475, 0.045], [1.45, 0.062], [1.4, 0.066], [1.33, 0.06], [1.25, 0.055], [1.19, 0.052], [1.145, 0.05], [1.1, 0.05], [1.03, 0.047], [0.96, 0.041], [0.92, 0.038], [0.9, 0.032]];
      k.loft(sleeve.filter((_, i) => k.lod === 0 || i % (k.lod === 1 ? 2 : 4) === 0 || i === sleeve.length - 1).map(([y, r], i) => oval(k, x, y, z - s * (y > 1.42 ? (y - 1.42) * 0.8 : 0), r * b, r * b, 14, i > 1 ? 0.045 : 0)), { smooth: true });
    });
    k.bones(rigid(arm), 1, () => {
      // Colour patch on the shoulder.
      k.paint('team').box(k.lod === 2 ? 0.13 : 0.095, k.lod === 2 ? 0.13 : 0.1, 0.014, 0.004, [x, 1.36, z + s * 0.062 * b]);
      if (o.vest === 'plates') k.paint('camo').ellipsoid(0.1, 0.1, 0.075, [x, 1.42, z + s * 0.03], 14, 0.3, 1);
    });
    k.bones(rigid(fore), 1, () => {
      k.mid(() => {
        if (o.vest === 'plates') k.paint('camo').box(0.1, 0.2, 0.1, 0.025, [x - 0.01, 1.02, z + s * 0.015]);
        else k.paint('dark').box(0.05, 0.09, 0.085, 0.022, [x - 0.045, 1.13, z]);
      });
      k.fine(() => s < 0 && k.paint('dark').box(0.05, 0.035, 0.03, 0.008, [x, 0.935, z + s * 0.034]));
    });
    k.bones(rigid(hand), 1, () => {
      // A gloved fist closed around a grip.
      k.paint('boot2').box(0.075, 0.09, 0.05, 0.02, [x + 0.005, 0.855, z]);
      k.mid(() => k.box(0.06, 0.05, 0.055, 0.02, [x + 0.032, 0.815, z]));
      k.fine(() => {
        for (let i = 0; i < 4; i++) k.box(0.05, 0.02, 0.018, 0.006, [x + 0.045, 0.845 - i * 0.021, z - s * 0.026]);
        k.bar([[x + 0.02, 0.88, z - s * 0.028], [x + 0.055, 0.86, z - s * 0.036]], 0.011, 6);
      });
    });
  });

  k.bones(rigid(BONE.weapon), 1, () => k.at(FIGURE.weapon, () => o.weapon(k)));
}

function vest(k: Kit, o: Outfit): void {
  const b = o.bulk;
  const front = 0.128 * b;
  if (o.vest === 'cape') {
    // Shaggy camouflage cape: strips in uneven rows.
    k.paint('cloth');
    const rows = k.lod === 0 ? 7 : k.lod === 1 ? 3 : 1;
    const around = k.lod === 0 ? 20 : k.lod === 1 ? 9 : 5;
    k.loft([1.5, 1.42, 1.25, 1.05].map((y, i) => oval(k, -0.03, y, 0, [0.07, 0.14, 0.165, 0.175][i], [0.09, 0.225, 0.23, 0.22][i], 18, 0.05)), { smooth: true });
    for (let r = 0; r < rows; r++)
      for (let i = 0; i < around; i++) {
        const a = Math.PI * 0.28 + ((i + (r % 2) * 0.5) / around) * Math.PI * 1.44;
        const seed = Math.sin(i * 12.9 + r * 78.2) * 43758.5;
        const j = seed - Math.floor(seed);
        const y = 1.46 - r * 0.065;
        const flare = 0.1 + Math.min(1, r / 2) * 0.09;
        k.at([Math.cos(a) * (flare + 0.02) - 0.02, y, Math.sin(a) * (flare + 0.06)], () => k.paint(j > 0.6 ? 'canvas' : 'cloth').box(0.012, 0.11 + j * 0.07, 0.035 + j * 0.02, 0, [0, -0.05, 0]), 0, -a, 0.25 + j * 0.4);
      }
    k.mid(() => k.paint('webbing').box(0.05, 0.12, 0.2, 0.015, [front + 0.005, 1.15, 0]));
    k.paint('team').at([-0.215, 1.3, 0], () => k.box(0.012, 0.14, 0.2, 0), 0, 0, 0.1);
    return;
  }
  const hivis = o.vest === 'hivis';
  const heavy = o.vest === 'plates';
  const plate = heavy ? 'camo' : hivis ? 'team' : 'webbing';
  // Front and back plates, cummerbund, shoulder straps.
  k.paint(plate);
  k.at([front, 1.27, 0], () => k.box(heavy ? 0.075 : 0.045, 0.29, 0.27 * b, 0.02), 0, 0, 0.06);
  k.at([-front, 1.27, 0], () => k.box(heavy ? 0.075 : 0.045, 0.31, 0.28 * b, 0.02));
  k.mid(() => {
    k.paint(hivis ? 'webbing' : plate === 'camo' ? 'webbing' : plate).loft([1.09, 1.1, 1.22, 1.23].map((y, i) => oval(k, 0.003, y, 0, (i % 3 ? 0.137 : 0.128) * b, (i % 3 ? 0.187 : 0.178) * b, 18)));
    k.both((s) => k.bar([[front - 0.02, 1.4, s * 0.085], [0.0, 1.475, s * 0.095], [-front + 0.02, 1.4, s * 0.085]], 0.022, 6));
    if (heavy) {
      // Layered abdomen and collar.
      k.paint('camo').box(0.06, 0.1, 0.24, 0.02, [front - 0.005, 1.08, 0]);
      k.loft([1.44, 1.45, 1.52, 1.53].map((y, i) => oval(k, -0.005, y, 0, (i % 3 ? 0.115 : 0.105), (i % 3 ? 0.135 : 0.125), 16)));
      k.box(0.05, 0.11, 0.08, 0.02, [0.04, 0.9, 0.17]).box(0.05, 0.11, 0.08, 0.02, [0.04, 0.9, -0.17]);
    }
  });
  k.mid(() => {
    if (!heavy) {
      // Three magazine pouches, radio, admin pouch, medical kit.
      k.paint('webbing');
      for (let i = 0; i < 3; i++) k.box(0.045, 0.13, 0.072, 0.012, [front + 0.04, 1.15, (i - 1) * 0.082]);
      k.fine(() => {
        k.paint('gun');
        for (let i = 0; i < 3; i++) k.box(0.028, 0.05, 0.058, 0.006, [front + 0.04, 1.22, (i - 1) * 0.082]);
        k.paint('webbing').box(0.03, 0.07, 0.12, 0.01, [front + 0.03, 1.33, 0.03]);
      });
      k.paint('dark').box(0.045, 0.15, 0.065, 0.012, [0.07, 1.19, -0.2 * b]);
      k.bar([[0.07, 1.26, -0.2 * b], [0.05, 1.5, -0.215 * b]], 0.005, 4);
      k.paint('webbing').box(0.09, 0.12, 0.05, 0.015, [-0.02, 1.15, 0.2 * b]);
    }
    k.fine(() => {
      if (hivis) {
        k.paint('white').box(0.006, 0.03, 0.26, 0, [front + 0.026, 1.36, 0]).box(0.006, 0.03, 0.27, 0, [-front - 0.024, 1.36, 0]);
      }
      // Sling, hose, chest light.
      k.paint('dark').bar([[front + 0.03, 1.4, -0.1], [front + 0.035, 1.28, 0.02], [0.08, 1.12, 0.17]], 0.009, 5);
      k.paint('tan').bar([[-0.1, 1.42, -0.09], [0.0, 1.5, -0.1], [0.1, 1.42, -0.09], [front + 0.03, 1.3, -0.07]], 0.009, 5);
    });
  });
  const back = -front - 0.03;
  if (o.pack === 'assault') {
    k.paint('canvas').box(0.13, 0.32, 0.25, 0.045, [back - 0.06, 1.27, 0]);
    k.mid(() => {
      k.box(0.06, 0.17, 0.19, 0.03, [back - 0.14, 1.21, 0]);
      k.fine(() => {
        k.paint('leather').both((s) => k.box(0.005, 0.3, 0.018, 0, [back - 0.128, 1.29, s * 0.085]));
        k.paint('webbing').both((s) => k.box(0.1, 0.13, 0.045, 0.015, [back - 0.05, 1.2, s * 0.14]));
      });
      k.paint('canvas').cyl(0.05, 0.3, 'z', 12, [back - 0.07, 1.46, 0]);
    });
    k.paint('team').box(0.012, 0.12, 0.17, 0, [back - (k.lod === 2 ? 0.13 : 0.173), 1.23, 0]);
    k.box(0.09, 0.012, 0.2, 0, [back - 0.06, k.lod === 2 ? 1.44 : 1.514, 0]);
  } else if (o.pack === 'rockets') {
    k.paint('canvas').box(0.12, 0.34, 0.25, 0.04, [back - 0.05, 1.24, 0]);
    k.both((s) => {
      k.paint('base').cyl(0.055, 0.72, 'y', 14, [back - 0.12, 1.32, s * 0.075]);
      k.mid(() => k.paint('dark').cyl(0.058, 0.05, 'y', 14, [back - 0.12, 1.67, s * 0.075]).cyl(0.058, 0.05, 'y', 14, [back - 0.12, 0.98, s * 0.075]));
      k.paint('team').cyl(0.057, 0.12, 'y', 12, [back - 0.12, 1.5, s * 0.075]);
    });
  } else if (o.pack === 'tools') {
    k.paint('yellow').box(0.15, 0.36, 0.28, 0.03, [back - 0.07, 1.25, 0]);
    k.mid(() => {
      k.paint('dark').box(0.02, 0.04, 0.28, 0.005, [back - 0.15, 1.33, 0]).box(0.02, 0.04, 0.28, 0.005, [back - 0.15, 1.16, 0]);
      k.paint('steel').cyl(0.018, 0.66, 'y', 8, [back - 0.08, 1.42, 0.16]).cyl(0.018, 0.6, 'y', 8, [back - 0.03, 1.4, 0.16]);
      k.box(0.05, 0.05, 0.05, 0.01, [back - 0.08, 1.76, 0.16]);
      k.paint('rust').torus(0.1, 0.018, 'z', [back - 0.07, 1.23, -0.165], 18);
      k.paint('wood').cyl(0.016, 0.7, 'y', 8, [back - 0.1, 1.42, -0.1]);
    });
  } else if (o.pack === 'ammo') {
    k.paint('camo').box(0.2, 0.44, 0.36, 0.04, [back - 0.1, 1.22, 0]);
    k.mid(() => {
      k.paint('gun').cyl(0.085, 0.38, 'y', 16, [back - 0.15, 1.22, -0.22]);
      k.paint('dark').box(0.05, 0.26, 0.26, 0.02, [back - 0.21, 1.22, 0]);
      // Feed chute round to the gun.
      k.paint('brass').bar([[back - 0.08, 1.02, 0.2], [-0.05, 0.92, 0.29], [0.16, 0.95, 0.3], [0.3, 1.03, 0.2]], 0.028, 8);
    });
    k.paint('team').box(0.012, 0.14, 0.28, 0, [back - (k.lod === 2 ? 0.205 : 0.24), 1.32, 0]);
    k.box(0.14, 0.012, 0.28, 0, [back - 0.1, 1.445, 0]);
  }
  k.mid(() => k.paint('teamLight').ellipsoid(0.016, 0.02, 0.016, [back + 0.0, 1.5, -0.1], 8));
}

function head(k: Kit, o: Outfit): void {
  const y = 1.635;
  k.mid(() => {
    k.paint('skin').ellipsoid(0.083, 0.115, 0.07, [0.012, y, 0], 18);
    k.fine(() => {
      k.loft([[[0.088, y + 0.02, -0.008], [0.088, y + 0.02, 0.008], [0.08, y + 0.03, 0]], [[0.112, y - 0.018, -0.013], [0.112, y - 0.018, 0.013], [0.092, y - 0.012, 0]], [[0.09, y - 0.03, -0.012], [0.09, y - 0.03, 0.012], [0.082, y - 0.024, 0]]], { smooth: true });
      k.box(0.03, 0.035, 0.055, 0.012, [0.072, y - 0.082, 0]);
      k.both((s) => k.ellipsoid(0.02, 0.032, 0.008, [-0.005, y, s * 0.072], 8));
    });
  });
  if (o.helmet === 'boonie') {
    k.paint('cloth').lathe([[0.205, -0.012], [0.21, -0.004], [0.12, 0.018], [0.108, 0.085], [0.095, 0.1], [0.01, 0.106]], 'y', 22, [0, y + 0.055, 0]);
    k.mid(() => k.paint('team').lathe([[0.121, 0.018], [0.119, 0.048], [0.112, 0.048], [0.114, 0.018]], 'y', 22, [0, y + 0.055, 0], true));
    k.mid(() => k.paint('cloth').ellipsoid(0.086, 0.07, 0.076, [0.012, y - 0.065, 0], 14, 0, 0.72));
    k.fine(() => {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        k.at([Math.cos(a) * 0.17, y + 0.045, Math.sin(a) * 0.17], () => k.paint(i % 3 ? 'cloth' : 'canvas').box(0.008, 0.07, 0.03, 0, [0, -0.03, 0]), 0, -a, 0.35);
      }
    });
    k.far(() => k.paint('team').box(0.13, 0.012, 0.13, 0, [0, y + 0.165, 0]));
    return;
  }
  const shield = o.helmet === 'shield';
  // Face covering up to the cheekbones.
  k.mid(() => k.paint(shield ? 'dark' : 'cloth').ellipsoid(0.089, 0.075, 0.077, [0.012, y - 0.055, 0], 16, 0, 0.66));
  k.paint(o.pack === 'tools' ? 'white' : 'cloth');
  if (k.lod === 2) return void k.ellipsoid(0.14, 0.15, 0.125, [0, y + 0.02, 0], 14).paint('team').box(0.2, 0.03, 0.15, 0, [0, y + 0.16, 0]);
  k.ellipsoid(shield ? 0.145 : 0.134, 0.115, shield ? 0.13 : 0.12, [-0.006, y + 0.05, 0], 22, 0.47, 1);
  // Lower sides over the ears, rim.
  k.fine(() => {
    k.both((s) => k.box(0.13, 0.085, 0.018, 0.008, [-0.045, y + 0.005, s * 0.108]));
    k.box(0.02, 0.09, 0.18, 0.008, [-0.12, y + 0.005, 0]);
  });
  // Stripe over the crown and band at the back.
  k.paint('team').scaled([1, 0.115 / 0.134, 1], () => k.arch(-0.006, (y + 0.05) / (0.115 / 0.134), shield ? 0.144 : 0.133, -0.042, 0.042, 42, 172, 0.004));
  k.paint('dark');
  k.both((s) => k.ellipsoid(0.038, 0.045, 0.022, [-0.01, y - 0.012, s * 0.09], 12));
  if (shield) {
    k.paint('glass').ellipsoid(0.125, 0.1, 0.11, [0.018, y - 0.01, 0], 18, 0.12, 0.7);
    k.fine(() => k.paint('camo').torus(0.128, 0.012, 'y', [0.0, y + 0.03, 0], 24));
  } else {
    // Ballistic glasses, night-vision mount, rails, counterweight, strap.
    k.paint('glass').box(0.035, 0.04, 0.132, 0.013, [0.08, y + 0.012, 0]);
    k.fine(() => {
      k.paint('dark').box(0.03, 0.035, 0.04, 0.006, [0.126, y + 0.085, 0]);
      k.both((s) => {
        k.box(0.11, 0.018, 0.012, 0.004, [0, y + 0.05, s * 0.119]);
        k.bar([[0.05, y - 0.005, s * 0.082], [0.06, y - 0.08, s * 0.055], [0.055, y - 0.112, 0]], 0.006, 4);
      });
      k.paint('webbing').box(0.03, 0.06, 0.09, 0.01, [-0.135, y + 0.02, 0]);
      if (o.pack !== 'tools') {
        k.paint('glass').at([0.098, y + 0.138, 0], () => k.box(0.03, 0.05, 0.13, 0.015), 0, 0, 0.75);
        k.paint('dark').at([-0.006, y + 0.118, 0], () => k.torus(0.107, 0.008, 'y', [0, 0, 0], 24), 0, 0, 0.12);
      } else headband(k, y);
    });
  }
}

function headband(k: Kit, y: number): void {
  k.paint('dark').torus(0.13, 0.008, 'y', [-0.004, y + 0.06, 0], 24);
  k.paint('headLamp').cyl(0.022, 0.03, 'x', 12, [0.135, y + 0.07, 0]);
}

// ---------------------------------------------------------------------------
// Weapons: the origin is the top of the rear grip, +X the muzzle
// ---------------------------------------------------------------------------

function rifle(k: Kit): void {
  k.paint('gun');
  if (k.lod === 2) return void k.box(0.82, 0.055, 0.035, 0, [0.14, 0.03, 0]);
  k.box(0.23, 0.06, 0.04, 0.008, [0.04, 0.035, 0]);
  k.box(0.25, 0.048, 0.046, 0.01, [0.27, 0.042, 0]);
  k.cyl(0.0095, 0.2, 'x', 8, [0.48, 0.042, 0]).cyl(0.014, 0.05, 'x', 8, [0.585, 0.042, 0]);
  k.cyl(0.016, 0.14, 'x', 10, [-0.13, 0.04, 0]);
  k.box(0.13, 0.095, 0.034, 0.012, [-0.215, 0.02, 0]);
  k.at([-0.015, -0.045, 0], () => k.box(0.036, 0.1, 0.028, 0.01), 0, 0, -0.3);
  k.bones(rigid(BONE.loose), 1, () => k.at([0.085, -0.06, 0], () => k.box(0.055, 0.15, 0.022, 0.006), 0, 0, 0.18));
  k.box(0.06, 0.02, 0.03, 0.006, [0.04, 0.08, 0]);
  k.fine(() => {
    k.paint('dark').box(0.3, 0.012, 0.022, 0.002, [0.13, 0.071, 0]);
    k.outside(() => {
      k.cyl(0.026, 0.085, 'x', 14, [0.045, 0.108, 0]);
      k.paint('glass').cyl(0.021, 0.004, 'x', 14, [0.09, 0.108, 0]);
    });
    // Its wearer looks through the tube.
    k.within(() => k.lathe([[0.022, -0.035], [0.026, -0.035], [0.026, 0.035], [0.022, 0.035], [0.022, -0.035]], 'x', 24, [0.045, 0.112, 0], true));
    k.paint('gun').at([0.24, -0.02, 0], () => k.box(0.026, 0.085, 0.024, 0.008), 0, 0, 0.12);
    k.box(0.06, 0.028, 0.024, 0.006, [0.33, 0.045, 0.034]).box(0.03, 0.05, 0.014, 0.003, [0.37, 0.085, 0]);
    k.torus(0.022, 0.004, 'z', [0.026, -0.008, 0], 12);
    k.bar([[-0.05, 0.05, 0.03], [-0.02, 0.05, 0.03]], 0.006, 5);
  });
}

function marksmanRifle(k: Kit): void {
  k.paint('gun');
  if (k.lod === 2) return void k.box(1.25, 0.055, 0.035, 0, [0.3, 0.03, 0]);
  k.box(0.32, 0.065, 0.042, 0.01, [0.08, 0.03, 0]);
  k.paint('camo').box(0.36, 0.05, 0.05, 0.012, [0.4, 0.036, 0]);
  k.paint('gun').cyl(0.0125, 0.42, 'x', 10, [0.72, 0.045, 0]).cyl(0.024, 0.22, 'x', 12, [0.94, 0.045, 0]);
  k.paint('camo').box(0.27, 0.05, 0.036, 0.012, [-0.2, 0.03, 0]).box(0.04, 0.12, 0.04, 0.012, [-0.33, 0.01, 0]).box(0.14, 0.035, 0.032, 0.01, [-0.21, 0.075, 0]);
  k.paint('gun').at([-0.02, -0.045, 0], () => k.box(0.036, 0.1, 0.028, 0.01), 0, 0, -0.25);
  k.box(0.08, 0.08, 0.026, 0.006, [0.1, -0.03, 0]);
  k.paint('dark').cyl(0.019, 0.26, 'x', 14, [0.07, 0.115, 0]).cyl(0.032, 0.09, 'x', 16, [0.22, 0.115, 0], 0.034).cyl(0.027, 0.06, 'x', 14, [-0.08, 0.115, 0]);
  k.fine(() => {
    k.paint('glass').cyl(0.028, 0.004, 'x', 14, [0.267, 0.115, 0]);
    k.paint('dark').box(0.03, 0.04, 0.03, 0.005, [0.01, 0.08, 0]).box(0.03, 0.04, 0.03, 0.005, [0.14, 0.08, 0]);
    k.cyl(0.014, 0.05, 'y', 10, [0.06, 0.145, 0]).cyl(0.014, 0.05, 'z', 10, [0.06, 0.115, 0.03]);
    k.both((s) => k.bar([[0.55, 0.01, s * 0.02], [0.36, -0.015, s * 0.04]], 0.008, 6));
    k.bones(rigid(BONE.loose), 1, () => k.paint('steel').bar([[-0.02, 0.045, 0.02], [-0.03, 0.03, 0.06]], 0.006, 6).ellipsoid(0.011, 0.011, 0.011, [-0.03, 0.03, 0.064], 8));
  });
}

function launcher(k: Kit): void {
  if (k.lod === 2) return void k.paint('base').cyl(0.075, 1.2, 'x', 12, [-0.06, 0.12, 0]);
  k.paint('base').cyl(0.062, 1.0, 'x', 18, [-0.03, 0.12, 0]);
  k.paint('dark').pipe(0.07, 0.056, 0.09, 'x', 18, [0.5, 0.12, 0]);
  k.lathe([[0.062, 0], [0.066, -0.05], [0.09, -0.16], [0.082, -0.16], [0.05, -0.04]], 'x', 18, [-0.52, 0.12, 0]);
  k.outside(() => k.paint('dark').box(0.2, 0.12, 0.09, 0.015, [0.08, 0.14, -0.1]).box(0.09, 0.05, 0.05, 0.01, [-0.05, 0.16, -0.1]));
  // Up close the sight is an open frame on the tube.
  k.within(() => {
    k.paint('dark').box(0.12, 0.03, 0.03, 0.006, [0.14, 0.15, -0.072]).box(0.05, 0.045, 0.04, 0.008, [0.1, 0.17, -0.1]);
    k.torus(0.03, 0.005, 'x', [0.2, 0.19, -0.1], 24).bar([[0.2, 0.16, -0.1], [0.19, 0.145, -0.08]], 0.007, 6);
  });
  k.paint('dark');
  k.at([0, -0.01, 0], () => k.box(0.034, 0.13, 0.03, 0.01), 0, 0, -0.2);
  k.at([0.25, -0.01, 0], () => k.box(0.034, 0.12, 0.03, 0.01), 0, 0, -0.1);
  k.fine(() => {
    k.outside(() => k.paint('glass').cyl(0.03, 0.006, 'x', 14, [0.183, 0.15, -0.1]));
    k.bones(rigid(BONE.loose), 1, () => {
      k.paint('base').lathe([[0.02, -0.3], [0.03, -0.12], [0.054, -0.06], [0.056, 0.0], [0.034, 0.12], [0.007, 0.17]], 'x', 18, [0.58, 0.12, 0]);
      k.paint('yellow').cyl(0.0565, 0.014, 'x', 18, [0.572, 0.12, 0]);
    });
    k.paint('webbing').cyl(0.066, 0.16, 'x', 16, [-0.24, 0.12, 0]);
    k.paint('yellow').cyl(0.0635, 0.02, 'x', 18, [0.36, 0.12, 0]);
    k.paint('gun').box(0.36, 0.02, 0.02, 0.004, [0.1, 0.055, 0]);
    k.paint('dark').bar([[0.4, 0.06, 0.03], [0.05, -0.12, 0.05], [-0.4, 0.06, 0.03]], 0.009, 5);
  });
}

/** Breaching bar: fork, shaft, adze and spike. */
function breachingBar(k: Kit): void {
  k.paint('steel').cyl(0.014, 0.78, 'x', 10, [0.22, 0.0, 0]);
  k.mid(() => {
    k.paint('steel').box(0.1, 0.012, 0.05, 0.004, [-0.2, 0.0, 0]).box(0.035, 0.11, 0.02, 0.005, [0.6, 0.05, 0]).box(0.02, 0.02, 0.09, 0.005, [0.6, 0.0, 0.05]);
    k.paint('yellow').cyl(0.018, 0.14, 'x', 10, [0.0, 0.0, 0]).cyl(0.018, 0.14, 'x', 10, [0.32, 0.0, 0]);
  });
}

/** Six-barrelled cannon carried at the hip. */
function rotaryCannon(k: Kit): void {
  k.paint('gun');
  if (k.lod === 2) return void k.cyl(0.07, 1.0, 'x', 8, [0.35, -0.02, 0]);
  k.box(0.34, 0.15, 0.15, 0.03, [0.06, -0.03, 0]);
  k.cyl(0.075, 0.12, 'x', 18, [0.28, -0.03, 0]);
  const barrels = k.lod === 0 ? 6 : 3;
  for (let i = 0; i < barrels; i++) {
    const a = (i / barrels) * Math.PI * 2;
    k.bones(rigid(BONE.loose), 1, () => k.cyl(0.0155, 0.58, 'x', 8, [0.6, -0.03 + Math.sin(a) * 0.045, Math.cos(a) * 0.045]));
  }
  k.bones(rigid(BONE.loose), 1, () => k.cyl(0.068, 0.03, 'x', 18, [0.56, -0.03, 0]).cyl(0.066, 0.04, 'x', 18, [0.84, -0.03, 0]));
  k.fine(() => {
    k.paint('base').box(0.22, 0.1, 0.1, 0.02, [0.04, -0.04, 0.11]);
    k.paint('gun').bar([[0.2, 0.05, 0], [0.2, 0.14, 0], [0.34, 0.14, 0], [0.34, 0.03, 0]], 0.014, 7);
    k.bar([[-0.1, 0.0, 0], [-0.2, 0.03, 0], [-0.2, -0.09, 0], [-0.1, -0.08, 0]], 0.014, 7);
    k.paint('brass').box(0.05, 0.05, 0.12, 0.01, [0.1, -0.04, 0.17]);
  });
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
  /** Weapon at rest, carried at the run, and aimed. */
  rest: Hold;
  carry: Hold;
  aim: Hold;
  /** Down on one knee to shoot. */
  kneels: boolean;
  /** Where the wearer sees it: rear grip in front of the eye (forward, up, right) and where it points. */
  view: Hold;
  loading?: Loading & { pose: (t: number) => Change };
  /** Radians the barrels turn in one burst. */
  spin?: number;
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

function skeleton(d: Drill): ReturnType<typeof bakeSkeleton> {
  const grips = { gripR: d.gripR, gripL: d.gripL };
  const gait = (step: typeof RUN_STEP, run: boolean) => (t: number): Pose => {
    const bob = run ? 0.035 * wave(2 * t, 0.12) - 0.05 : 0.018 * wave(2 * t, 0.2) - 0.02;
    const swing = wave(t, 0.2) * (run ? 0.24 : 0.12);
    const lean = run ? -0.26 : -0.08;
    return {
      hips: [run ? -0.03 : 0, bob, wave(t, 0.05) * 0.018],
      hipTurn: [swing * 0.7, lean * 0.35, wave(t, 0.05) * 0.05],
      chest: [-swing * 0.8, lean, -wave(t, 0.05) * 0.04],
      head: [0, run ? 0.02 : 0, 0],
      weapon: [d.carry.at[0] + (run ? 0.05 : 0) + wave(2 * t, 0.3) * 0.012, d.carry.at[1] + bob * 1.2 - (run ? 0.02 : 0) + wave(2 * t, 0.3) * 0.012, d.carry.at[2] - swing * 0.12],
      weaponTurn: [d.carry.turn[0] - swing * 0.4, d.carry.turn[1] + wave(2 * t) * 0.05, d.carry.turn[2]],
      ...grips,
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
      ...grips,
      footR: [-0.05, 0.095, 0.15],
      footL: [0.08, 0.095, -0.12],
      toeR: 0,
      toeL: 0,
    };
  };
  const aimed = (breath: number, kick: number): Pose => {
    const low = d.kneels ? -0.42 : -0.07;
    return {
      hips: [d.kneels ? -0.08 : -0.02, low, 0.01],
      hipTurn: [d.kneels ? 0.35 : 0.42, 0, 0],
      chest: [0.42, -0.1 + kick * 1.2, 0],
      head: [0.06, 0, 0.12],
      weapon: [d.aim.at[0] - kick, d.aim.at[1] + low + breath, d.aim.at[2]],
      weaponTurn: [d.aim.turn[0], d.aim.turn[1] + breath * 0.6 + kick * 0.9, d.aim.turn[2]],
      ...grips,
      footR: d.kneels ? [-0.46, 0.13, 0.13] : [-0.26, 0.1, 0.17],
      footL: d.kneels ? [0.3, 0.095, -0.13] : [0.24, 0.095, -0.12],
      toeR: d.kneels ? -1.0 : -0.12,
      toeL: 0,
    };
  };
  const held = (breath: number, kick: number, c: Change = {}): Pose => {
    const [at, turn] = [plus(plus(EYE, d.view.at), c.at ?? [0, 0, 0]), c.turn ?? [0, 0, 0]];
    return {
      hips: [0, -0.02, 0],
      hipTurn: [0.35, 0, 0],
      chest: [0.5, -0.16 + kick * 0.6, 0],
      head: [0, 0, 0],
      weapon: [at[0] - kick * 1.6, at[1] + breath + kick * 0.25, at[2] + breath * 0.6],
      weaponTurn: [d.view.turn[0] + turn[0] + kick * 0.25, d.view.turn[1] + turn[1] + breath * 0.8 + kick * 1.7, d.view.turn[2] + turn[2] - kick * 0.8],
      gripR: c.gripR ?? d.gripR,
      gripL: c.gripL ?? d.gripL,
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
      shot: { frames: 32, pose: (t) => held(0, burst(t), d.spent ? { loose: { by: POUCH } } : d.spin ? { loose: { by: [0, 0, 0], roll: t * d.spin } } : {}) },
      ...(loading ? { reload: { frames: 60, pose: (t: number) => held(0, 0, loading.pose(t)) } } : {}),
      ...falls(aimed(0, 0), FIGURE.hip[1]),
    },
    { walkStride: 1.5, runStride: 3.0, fireSeconds: d.fireSeconds },
  );
  return loading ? { ...baked, loading } : baked;
}

const RIFLE_DRILL: Drill = {
  gripR: [-0.02, -0.05, 0.01],
  gripL: [0.22, -0.02, -0.01],
  rest: { at: [0.2, 1.13, 0.1], turn: [-0.85, -0.55, 0.1] },
  carry: { at: [0.2, 1.14, 0.13], turn: [-0.95, 0.3, 0.1] },
  aim: { at: [0.235, 1.445, 0.1], turn: [0, 0, 0] },
  kneels: false,
  view: { at: [0.3, -0.18, 0.105], turn: [-0.05, 0.02, 0] },
  // Magazine out, down to the pouch, a full one in with a knock, hand back.
  loading: {
    every: 3,
    after: 1.15,
    seconds: 1.7,
    pose: (t) => {
      const tilt = during(t, 0, 0.16, 0.74, 0.95);
      const away = during(t, 0.24, 0.4, 0.46, 0.64);
      const hand = during(t, 0.04, 0.2, 0.68, 0.86);
      const knock = during(t, 0.62, 0.66, 0.67, 0.76);
      const by: P3 = [POUCH[0] * away, POUCH[1] * away, POUCH[2] * away];
      return { at: [0.03 * tilt, 0.075 * tilt + knock * 0.018, 0.02 * tilt], turn: [-0.18 * tilt, 0.3 * tilt + knock * 0.05, 0.75 * tilt], gripL: mix([0.22, -0.02, -0.01], plus([0.1, -0.12, 0], by), hand), loose: { by } };
    },
  },
  shots: 3,
  kick: 0.022,
  fireSeconds: 0.55,
};

function soldier(o: Outfit, d: Drill, muzzle: P3, eye: P3 = EYE): UnitModel {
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
    eye,
    eyeOn: 'head',
    crouch: d.kneels ? 0.42 : 0.07,
    boom: [0.85, 0.36],
    stance: [0.2, 0.15],
    swayY: 0,
    radius: 1.15,
    look: { blotch: 0.13, panel: 0.4, panelStrength: 0, dust: 0.42 },
    skeleton: skeleton(d),
    build: (k) => body(k, o),
  };
}

export const rifleman = soldier({ bulk: 1, helmet: 'combat', pack: 'assault', vest: 'carrier', weapon: rifle }, RIFLE_DRILL, [0.85, 1.42, 0.1]);

export const rocketTrooper = soldier(
  { bulk: 1, helmet: 'combat', pack: 'rockets', vest: 'carrier', weapon: launcher },
  {
    ...RIFLE_DRILL,
    gripR: [0, -0.05, 0],
    gripL: [0.25, -0.05, 0],
    rest: { at: [0.17, 1.33, 0.19], turn: [-0.08, 0.28, 0] },
    carry: { at: [0.18, 1.3, 0.2], turn: [-0.1, 0.22, 0] },
    aim: { at: [0.2, 1.42, 0.17], turn: [0, 0, 0] },
    kneels: true,
    view: { at: [0.31, -0.36, 0.16], turn: [-0.06, 0.03, 0] },
    spent: true,
    // A fresh rocket comes up from the pack, over the muzzle and down the tube.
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
        return { at: [-0.13 * tilt, 0.04 * tilt, -0.02 * tilt], turn: [-0.42 * tilt, 0.3 * tilt, -0.15 * tilt], gripL: mix([0.25, -0.05, 0], plus([0.56, 0.06, -0.02], by), hand), loose: { by } };
      },
    },
    shots: 1,
    kick: 0.05,
    fireSeconds: 0.7,
  },
  [0.74, 1.12, 0.17],
);

export const engineer = soldier({ bulk: 1, helmet: 'combat', pack: 'tools', vest: 'hivis', weapon: breachingBar }, { ...RIFLE_DRILL, loading: undefined, view: { at: [0.26, -0.26, 0.16], turn: [-0.5, 0.45, 0] }, gripR: [0, 0, 0], gripL: [0.32, 0, 0], rest: { at: [0.2, 1.0, 0.18], turn: [-1.0, 0.35, 0] }, carry: { at: [0.2, 1.05, 0.18], turn: [-1.0, 0.4, 0] } }, [0.6, 1.2, 0]);

export const jadeGuard: UnitModel = {
  ...soldier(
    { bulk: 1.16, helmet: 'shield', pack: 'ammo', vest: 'plates', weapon: rotaryCannon },
    {
      ...RIFLE_DRILL,
      gripR: [-0.19, -0.03, 0],
      gripL: [0.27, 0.13, 0],
      rest: { at: [0.2, 1.0, 0.24], turn: [-0.22, -0.32, 0] },
      carry: { at: [0.2, 1.02, 0.24], turn: [-0.2, -0.12, 0] },
      aim: { at: [0.18, 1.08, 0.22], turn: [0, 0, 0] },
      view: { at: [0.34, -0.23, 0.2], turn: [-0.05, 0.02, 0] },
      loading: { every: 1, after: 0.8, seconds: 1.2, pose: (t) => ({ loose: { by: [0, 0, 0], roll: (1 - (1 - t) ** 3) * 3 } }) },
      spin: Math.PI * 4,
      shots: 6,
      kick: 0.014,
      fireSeconds: 0.8,
    },
    [1.05, 1.0, 0.22],
  ),
  scale: SOLDIER_SCALE * 1.08,
};

export const highlandRanger = soldier(
  { bulk: 1, helmet: 'boonie', pack: 'none', vest: 'cape', weapon: marksmanRifle },
  { ...RIFLE_DRILL, gripL: [0.26, 0.005, 0], rest: { at: [0.17, 1.1, 0.13], turn: [-0.95, -0.35, 0.1] }, carry: { at: [0.17, 1.12, 0.14], turn: [-1.05, 0.35, 0.1] }, kneels: true, shots: 1, kick: 0.045, fireSeconds: 0.8,
    view: { at: [0.33, -0.21, 0.11], turn: [-0.045, 0.02, 0] },
    // Hand to the bolt, back, forward, and to the grip again.
    loading: {
      every: 1,
      after: 0.55,
      seconds: 1.05,
      pose: (t) => {
        const by: P3 = [-0.1 * during(t, 0.3, 0.46, 0.52, 0.68), 0, 0];
        const tilt = during(t, 0.05, 0.25, 0.7, 0.95);
        return { at: [0, -0.01 * tilt, 0], turn: [0.03 * tilt, 0.07 * tilt, -0.22 * tilt], gripR: mix([-0.02, -0.05, 0.01], plus([-0.03, 0.03, 0.065], by), during(t, 0.04, 0.26, 0.72, 0.94)), loose: { by } };
      },
    },
  },
  [1.28, 1.07, 0.1],
);
