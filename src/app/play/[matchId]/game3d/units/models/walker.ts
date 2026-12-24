/** Two-legged fighting machine: digitigrade legs under a slewing armoured cab with twin arc cannons. 4.3 m tall. */

import type { Kit, P2, P3 } from '../kit';
import { cage } from './cabins';
import type { UnitModel } from './model';
import { aerial, beacon, grille, hatch, headLamp, sight, smokeTubes } from './parts';
import { BONE, WALK_STEP, bakeSkeleton, type Figure, type Pose } from './skeleton';

const FIGURE: Figure = { hip: [0, 2.35, 0.72], knee: 1.3, ankle: 0.32, shoulder: [0, 3.2, 1.3], elbow: 2.7, wrist: 2.2, waist: 2.55, palm: 0, neck: [0, 3.3, 0], weapon: [0.4, 3.0, 0], kneeBend: -1 };

const on = (b: number) => (): readonly [number, number, number, number] => [b, 0, 0, 0];
const swing = (t: number, phase = 0) => Math.sin((t + phase) * Math.PI * 2);

function pose(o: { x: number; y: number; roll: number; pitch: number; right: P3; left: P3; toeR: number; toeL: number }): Pose {
  return {
    hips: [o.x, o.y, o.roll * 0.4],
    hipTurn: [0, o.pitch, o.roll],
    chest: [0, o.pitch * 0.6, o.roll * 0.5],
    head: [0, 0, 0],
    weapon: [0.4, 3, 0],
    weaponTurn: [0, 0, 0],
    gripR: [0.2, -0.2, 1.3],
    gripL: [0.2, -0.2, -1.3],
    footR: o.right,
    footL: o.left,
    toeR: o.toeR,
    toeL: o.toeL,
  };
}

const gait = (reach: number, lift: number) => (t: number): Pose => {
  const foot = (u: number, s: number): P3 => [WALK_STEP.x(u) * reach, 0.32 + WALK_STEP.y(u) * lift, s * 0.78];
  return pose({ x: 0, y: -0.2 + 0.06 * swing(2 * t, 0.2), roll: swing(t, 0.05) * 0.05, pitch: -0.05 + 0.02 * swing(2 * t), right: foot(t, 1), left: foot(t + 0.5, -1), toeR: WALK_STEP.toe(t) * 0.7, toeL: WALK_STEP.toe(t + 0.5) * 0.7 });
};
const stand = (t: number, kick = 0): Pose => pose({ x: -kick * 0.12, y: -0.18 + 0.015 * swing(t), roll: 0, pitch: kick * 0.05, right: [-0.15, 0.32, 0.88], left: [0.25, 0.32, -0.88], toeR: 0, toeL: 0 });

const skeleton = bakeSkeleton(
  FIGURE,
  {
    idle: { frames: 24, pose: (t) => stand(t) },
    walk: { frames: 32, pose: gait(2.0, 3.6) },
    run: { frames: 32, pose: gait(2.7, 5) },
    aim: { frames: 2, pose: () => stand(0) },
    fire: { frames: 16, pose: (t) => stand(0, Math.exp(-t * 6)) },
  },
  { walkStride: 4.4, runStride: 6.6, fireSeconds: 0.5 },
);

export const raijinWalker: UnitModel = {
  scale: 0.135,
  motion: 'walker',
  turret: [0, 2.6, 0],
  trunnion: [0.3, 3.05, 0],
  elevation: [-20, 55],
  lob: 0,
  recoil: 0.3,
  kick: 0,
  muzzles: [[3.0, 3.05, 1.42], [3.0, 3.05, -1.42]],
  eye: [1.62, 3.62, 0],
  boom: [1.9, 0.8],
  stance: [1, 0.9],
  swayY: 2.4,
  radius: 3.4,
  look: { blotch: 0.8, panel: 0.8, panelStrength: 0.6, dust: 0.9 },
  skeleton,
  build(k) {
    legs(k);
    k.bones(on(BONE.pelvis), 0, () => {
      k.paint('gun').cyl(0.55, 0.3, 'y', 24, [0, 2.5, 0]);
      k.paint('camo').box(0.95, 0.42, 1.05, 0.08, [0, 2.32, 0]);
      k.mid(() => k.paint('gun').cyl(0.24, 1.6, 'z', 18, [0, 2.35, 0]));
      k.fine(() => k.paint('yellow').both((s) => k.box(0.3, 0.05, 0.02, 0, [0.35, 2.3, s * 0.535])));
    });
    k.on('turret', [0, 2.6, 0], () => {
      cab(k);
      cage(k, raijinWalker.eye, raijinWalker.scale);
    });
    k.on('mount', [0, 0, 0], () => k.both((s) => {
      k.paint('camo').box(1.3, 0.62, 0.5, 0.09, [0.25, 3.05, s * 1.42]);
      k.mid(() => {
        k.paint('gun').cyl(0.27, 0.36, 'z', 18, [0.1, 3.05, s * 1.12]);
        k.paint('base').box(0.7, 0.16, 0.34, 0.04, [0.1, 3.42, s * 1.42]);
        k.fine(() => {
          k.paint('steel');
          for (let i = 0; i < 9; i++) k.torus(0.135, 0.022, 'x', [1.0 + i * 0.075, 3.05, s * 1.42], 16);
          k.paint('dark').bar([[-0.35, 3.1, s * 1.35], [-0.7, 3.0, s * 1.1], [-0.65, 2.85, s * 0.8]], 0.05, 8);
        });
      });
      k.paint('team').box(0.7, 0.24, 0.015, 0, [0.2, 3.08, s * 1.678]);
    }));
    k.on('barrel', [0, 0, 0], () => k.both((s) => {
      k.paint('gun').cyl(0.11, 2.15, 'x', 14, [1.775, 3.05, s * 1.42], 0.09);
      k.mid(() => {
        k.pipe(0.15, 0.08, 0.3, 'x', 14, [2.85, 3.05, s * 1.42]);
        // Coil prongs either side of the bore glow with the nation's light.
        k.paint('steel').box(0.7, 0.06, 0.05, 0.01, [2.35, 3.2, s * 1.42]).box(0.7, 0.06, 0.05, 0.01, [2.35, 2.9, s * 1.42]);
        k.paint('teamLight').cyl(0.115, 0.04, 'x', 14, [2.05, 3.05, s * 1.42]).cyl(0.112, 0.04, 'x', 14, [2.25, 3.05, s * 1.42]);
      });
    }));
  },
};

function cab(k: Kit): void {
  const low: P2[] = [[1.35, 0.35], [1.35, -0.35], [0.75, -0.8], [-0.9, -0.85], [-1.25, -0.55], [-1.25, 0.55], [-0.9, 0.85], [0.75, 0.8]];
  const mid: P2[] = [[1.75, 0.36], [1.75, -0.36], [0.95, -0.95], [-1.0, -0.98], [-1.4, -0.65], [-1.4, 0.65], [-1.0, 0.98], [0.95, 0.95]];
  const top: P2[] = [[0.75, 0.34], [0.75, -0.34], [0.35, -0.68], [-0.95, -0.72], [-1.25, -0.5], [-1.25, 0.5], [-0.95, 0.72], [0.35, 0.68]];
  k.paint('camo').stack([{ y: 2.66, ring: low }, { y: 3.15, ring: mid }, { y: 3.95, ring: top }], 0.05);
  k.mid(() => {
    k.paint('glass').plate([[1.52, 3.36, -0.3], [1.02, 3.76, -0.28], [1.02, 3.76, 0.28], [1.52, 3.36, 0.3]], 0.05);
    k.both((s) => k.plate([[1.38, 3.34, s * 0.52], [0.95, 3.7, s * 0.46], [0.62, 3.7, s * 0.74], [0.95, 3.34, s * 0.88]], 0.04));
    k.paint('camo').box(0.5, 0.16, 0.6, 0.04, [1.35, 2.98, 0]);
    // Power pack with cooling grilles.
    k.box(0.7, 0.85, 1.25, 0.08, [-1.5, 3.3, 0]);
    grille(k, [-1.5, 3.74, 0], 0.5, 1.0, 7);
    k.paint('rust').both((s) => k.cyl(0.1, 0.5, 'y', 12, [-1.7, 3.85, s * 0.42]));
    k.paint('heat').both((s) => k.cyl(0.075, 0.01, 'y', 12, [-1.7, 4.105, s * 0.42]));
  });
  hatch(k.paint('camo'), -0.35, 3.95, 0, 0.32, 5);
  sight(k, [0.35, 3.92, 0.42], 0.34, 0.26, 0.28);
  smokeTubes(k, [0.35, 3.75, 0.85], 1, 3);
  smokeTubes(k, [0.35, 3.75, -0.85], -1, 3);
  k.both((s) => headLamp(k, [1.62, 3.06, s * 0.42], 0.08));
  aerial(k, [-1.1, 3.95, 0.5], 1.8);
  aerial(k, [-1.1, 3.95, -0.5], 1.4);
  k.paint('team').box(0.34, 0.014, 1.2, 0, [-0.85, 3.957, 0]);
  beacon(k, [-1.35, 3.73, 0.45], 1.4);
}

function legs(k: Kit): void {
  k.both((s) => {
    const [thigh, shin, foot] = s > 0 ? [BONE.thighR, BONE.shinR, BONE.footR] : [BONE.thighL, BONE.shinL, BONE.footL];
    const z = FIGURE.hip[2] * s;
    const slab = (y0: number, y1: number, a: readonly [number, number], b: readonly [number, number], w: number, x = 0): P3[][] => [
      [[x - a[0], y0, z - w], [x + a[1], y0, z - w], [x + a[1], y0, z + w], [x - a[0], y0, z + w]],
      [[x - b[0], y1, z - w * 0.85], [x + b[1], y1, z - w * 0.85], [x + b[1], y1, z + w * 0.85], [x - b[0], y1, z + w * 0.85]],
    ];
    k.bones(on(thigh), 0, () => {
      k.paint('gun').cyl(0.32, 0.46, 'z', 22, [0, 2.35, z]);
      k.paint('camo').loft(slab(2.42, 1.4, [0.24, 0.34], [0.14, 0.24], 0.2));
      k.mid(() => {
        k.paint('steel').cyl(0.2, 0.06, 'z', 16, [0, 2.35, z + s * 0.24]);
        k.paint('steel').bar([[-0.3, 2.1, z], [-0.26, 1.45, z]], 0.055, 10);
        k.paint('camo').box(0.1, 0.62, 0.46, 0.03, [0.33, 1.98, z]);
      });
      k.paint('team').box(0.24, 0.3, 0.014, 0, [0.05, 1.98, z + s * 0.198]);
    });
    k.bones(on(shin), 0, () => {
      k.paint('gun').cyl(0.24, 0.44, 'z', 20, [0, 1.3, z]);
      k.paint('camo').loft(slab(1.42, 0.42, [0.2, 0.2], [0.12, 0.14], 0.17));
      k.mid(() => {
        k.paint('steel').bar([[0.24, 1.18, z + s * 0.08], [0.16, 0.42, z + s * 0.08]], 0.05, 10).bar([[0.24, 1.18, z - s * 0.08], [0.16, 0.42, z - s * 0.08]], 0.05, 10);
        k.paint('camo').box(0.12, 0.6, 0.4, 0.04, [-0.2, 0.98, z]);
        k.fine(() => k.paint('dark').bar([[-0.05, 1.45, z + s * 0.2], [0.05, 1.0, z + s * 0.22], [0.0, 0.4, z + s * 0.16]], 0.025, 6));
      });
    });
    k.bones(on(foot), 0, () => {
      k.paint('gun').cyl(0.17, 0.42, 'z', 18, [0, 0.32, z]);
      k.paint('camo').box(0.44, 0.2, 0.42, 0.05, [0, 0.2, z]);
      // Three splayed toes and a heel spur.
      for (const [a, l] of [[-0.42, 0.62], [0, 0.72], [0.42, 0.62]] as const)
        k.at([0.1, 0, z], () => {
          k.paint('camo').loft([[[0.0, 0.03, -0.11], [0.0, 0.03, 0.11], [0.0, 0.25, 0.09], [0.0, 0.25, -0.09]], [[l, 0.03, -0.09], [l, 0.03, 0.09], [l, 0.1, 0.07], [l, 0.1, -0.07]]]);
          k.mid(() => k.paint('steel').box(0.12, 0.09, 0.2, 0.02, [l, 0.045, 0]));
        }, 0, -a, 0);
      k.paint('camo').loft([[[-0.15, 0.03, z - 0.1], [-0.15, 0.03, z + 0.1], [-0.15, 0.22, z + 0.08], [-0.15, 0.22, z - 0.08]], [[-0.55, 0.03, z - 0.07], [-0.55, 0.03, z + 0.07], [-0.55, 0.09, z + 0.05], [-0.55, 0.09, z - 0.05]]]);
    });
  });
}
