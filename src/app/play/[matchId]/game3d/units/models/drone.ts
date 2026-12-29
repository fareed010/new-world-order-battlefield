/** The FPV drone: a bare frame with four rotors and a warhead slung under it. The origin is the middle of the frame. */

import type { P3 } from '../kit';
import type { UnitModel } from './model';

/** Rotors from the middle, along and across, in metres; their radius. They all but touch. */
const ARM = 0.2;
const ROTOR = 0.165;

/**
 * Six times as large as it is, or nobody would find it from above: still a third of a tank. Under 800 triangles, near or far,
 * as three nations have three of them in the air at once.
 */
export const fpvDrone: UnitModel = {
  scale: 0.62,
  motion: 'helicopter',
  nimble: 2.2,
  turret: null,
  trunnion: [0, 0, 0],
  elevation: [-30, 30],
  lob: 0,
  recoil: 0,
  kick: 0,
  muzzles: [[0.3, -0.05, 0]],
  eye: [0.17, 0.035, 0],
  eyeOn: 'hull',
  boom: [1.0, 0.35],
  stance: [0.2, 0.2],
  swayY: 0,
  radius: 0.4,
  look: { blotch: 1, panel: 1, panelStrength: 0, dust: 0 },
  build(k) {
    // Frame: two plates, the battery strapped on top in the nation's colour, a camera that looks up along its flight.
    k.paint('polymer').box(0.26, 0.025, 0.085, 0).box(0.2, 0.012, 0.07, 0, [0, 0.04, 0]);
    k.paint('team').box(0.17, 0.05, 0.075, 0.01, [-0.02, 0.072, 0]);
    k.outside(() => k.paint('dark').at([0.13, 0.03, 0], () => k.box(0.035, 0.045, 0.05, 0), 0, 0, 0.5));
    k.paint('polymer').at([0, 0, 0], () => k.box(ARM * 2.9, 0.018, 0.03, 0), 0, Math.PI / 4, 0).at([0, 0, 0], () => k.box(ARM * 2.9, 0.018, 0.03, 0), 0, -Math.PI / 4, 0);
    k.paint('dark').bar([[-0.12, 0.04, 0.02], [-0.19, 0.17, 0.03]], 0.006, 4);
    // Warhead: a shaped charge under the frame, its nose ahead.
    k.paint('olive').lathe([[0.006, 0.27], [0.022, 0.19], [0.05, 0.08], [0.052, -0.05], [0.026, -0.1], [0.026, -0.16]], 'x', 8, [0.03, -0.068, 0]);
    k.paint('yellow').cyl(0.0535, 0.018, 'x', 8, [0.03, -0.068, 0], 0.0535, 0);
    [-1, 1].forEach((x) =>
      [-1, 1].forEach((z) => {
        const hub: P3 = [x * ARM, 0.055, z * ARM];
        k.paint('steel').cyl(0.022, 0.05, 'y', 6, [hub[0], 0.025, hub[2]], 0.022, 0);
        k.on('rotorMain', hub, () => {
          k.paint('polymer').at(hub, () => k.box(ROTOR * 2, 0.006, 0.026, 0));
          k.paint('blur').cyl(ROTOR, 0.004, 'y', 12, hub, ROTOR, 0);
        }, x * z);
      }),
    );
    // What finds it from above: lamps at both ends of the frame.
    k.paint('teamLight').box(0.03, 0.02, 0.06, 0, [0.09, 0.108, 0]).box(0.03, 0.02, 0.06, 0, [-0.12, 0.108, 0]);
  },
};
