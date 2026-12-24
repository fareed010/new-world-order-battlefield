/** Small arms. The origin is the top of the rear grip, +X the muzzle; hands close where the drills in infantry.ts say. */

import type { Army } from '../armies';
import type { Kit, P2, P3, PaintName } from '../kit';
import { rigid } from './cloth';
import { BONE } from './skeleton';

/** Height of the bore, and of the rail the sights sit on. */
const BORE = 0.044;
const RAIL = 0.082;

interface RifleSpec {
  /** Stock, grip and handguard; receiver. */
  furniture: PaintName;
  receiver: PaintName;
  stock: 'sliding' | 'folding' | 'solid';
  /** Where the handguard ends, and whether it is an open tube with slots, ribbed, or two shells with a gas tube above. */
  guard: number;
  fore: 'slotted' | 'ribbed' | 'shells';
  muzzle: 'silencer' | 'brake' | 'cage' | 'flash';
  /** Bend of the magazine forward over its length, in metres, and how long it is. */
  magazine: { bend: number; long: number; paint: PaintName };
  sight: 'window' | 'prism' | 'dot' | 'iron';
  /** Grip under the handguard. */
  under: 'stub' | 'legs' | 'none';
}

const RIFLES: Readonly<Record<Army, RifleSpec>> = {
  usa: { furniture: 'sand', receiver: 'sand', stock: 'sliding', guard: 0.45, fore: 'slotted', muzzle: 'silencer', magazine: { bend: 0.02, long: 0.17, paint: 'sand' }, sight: 'window', under: 'none' },
  united_kingdom: { furniture: 'olive', receiver: 'phosphate', stock: 'sliding', guard: 0.47, fore: 'ribbed', muzzle: 'cage', magazine: { bend: 0.016, long: 0.17, paint: 'polymer' }, sight: 'prism', under: 'legs' },
  russia: { furniture: 'polymer', receiver: 'phosphate', stock: 'folding', guard: 0.38, fore: 'shells', muzzle: 'brake', magazine: { bend: 0.058, long: 0.2, paint: 'polymer' }, sight: 'dot', under: 'none' },
  china: { furniture: 'polymer', receiver: 'polymer', stock: 'sliding', guard: 0.42, fore: 'ribbed', muzzle: 'cage', magazine: { bend: 0.045, long: 0.18, paint: 'olive' }, sight: 'prism', under: 'stub' },
  iran: { furniture: 'walnut', receiver: 'phosphate', stock: 'solid', guard: 0.4, fore: 'shells', muzzle: 'flash', magazine: { bend: 0.05, long: 0.19, paint: 'gun' }, sight: 'iron', under: 'none' },
};

/** Flat-sided tube along X with cut corners: half height `h`, half width `w`. */
const octagon = (x: number, y: number, h: number, w: number): P3[] => {
  const c = 0.42;
  return ([[1, c], [c, 1], [-c, 1], [-1, c], [-1, -c], [-c, -1], [c, -1], [1, -c]] as const).map(([u, v]) => [x, y + u * h, v * w]);
};

/** Cross-cut rail from `a` to `b` on top at height `y`. */
function rail(k: Kit, a: number, b: number, y: number): void {
  k.paint('phosphate').box(b - a, 0.006, 0.016, 0.001, [(a + b) / 2, y - 0.005, 0]);
  const n = Math.round((b - a) / 0.0115);
  for (let i = 0; i < n; i++) k.box(0.0062, 0.007, 0.021, 0.0012, [a + ((i + 0.5) * (b - a)) / n, y, 0]);
}

/** A pistol grip whose top is at (x, 0), leaning back, with finger swells. */
function pistolGrip(k: Kit, x: number, paint: PaintName): void {
  k.paint(paint);
  const n = k.lod === 0 ? 12 : 6;
  const ring = (t: number, rx: number, rz: number): P3[] => Array.from({ length: n }, (_, i): P3 => {
    const a = (i / n) * Math.PI * 2;
    return [x - 0.036 * t + Math.cos(a) * rx, -0.108 * t + 0.008, Math.sin(a) * rz];
  });
  k.loft([ring(0, 0.021, 0.014), ring(0.15, 0.019, 0.0135), ring(0.35, 0.021, 0.015), ring(0.5, 0.0185, 0.0145), ring(0.72, 0.0205, 0.015), ring(0.94, 0.022, 0.0155), ring(1, 0.018, 0.012)], { smooth: true });
}

/** Curved magazine hanging from (x, y): the part that comes away in the hand. */
function magazine(k: Kit, x: number, y: number, { bend, long, paint }: RifleSpec['magazine']): void {
  const n = k.lod === 0 ? 7 : 2;
  const at = (t: number): P2 => [x + bend * t * t, y - long * t];
  const ring = (t: number, w: number, d: number): P3[] => {
    const [cx, cy] = at(t);
    const lean = Math.atan2(2 * bend * t, long);
    const [c, s] = [Math.cos(lean), Math.sin(lean)];
    return ([[1, 0.6], [0.8, 1], [-0.8, 1], [-1, 0.6], [-1, -0.6], [-0.8, -1], [0.8, -1], [1, -0.6]] as const).map(([u, v]) => [cx + u * d * c, cy + u * d * s, v * w]);
  };
  k.bones(rigid(BONE.loose), 1, () => {
    k.paint(paint).loft(Array.from({ length: n + 1 }, (_, i) => ring(i / n, 0.0115, 0.029)));
    k.fine(() => {
      // Pressed ribs, and a foot plate.
      for (let i = 1; i < 6; i++) k.loft([ring(i / 7, 0.0132, 0.027), ring(i / 7 + 0.05, 0.0132, 0.027)]);
      k.paint('polymer').loft([ring(0.975, 0.0145, 0.033), ring(1.05, 0.0145, 0.033)]);
    });
  });
}

function stock(k: Kit, { stock: kind, furniture }: RifleSpec): void {
  if (kind === 'sliding') {
    k.paint('phosphate').cyl(0.0155, 0.2, 'x', 14, [-0.155, BORE - 0.002, 0]);
    k.paint(furniture).side([[-0.125, 0.064], [-0.268, 0.066], [-0.28, 0.05], [-0.284, -0.062], [-0.262, -0.07], [-0.222, -0.012], [-0.135, 0.012]], 0.0165, 0.006);
    k.fine(() => {
      k.paint('polymer').box(0.012, 0.13, 0.036, 0.005, [-0.287, -0.002, 0]);
      k.both((s) => k.box(0.075, 0.009, 0.004, 0.0015, [-0.2, 0.043, s * 0.0175]));
      k.paint('phosphate').torus(0.021, 0.004, 'x', [-0.066, BORE, 0], 16);
    });
  } else if (kind === 'folding') {
    // A skeleton of two struts and a butt plate.
    k.paint('phosphate').box(0.03, 0.05, 0.026, 0.005, [-0.075, 0.03, 0]);
    k.paint(furniture).side([[-0.085, 0.055], [-0.27, 0.052], [-0.28, 0.036], [-0.105, 0.032]], 0.012, 0.004).side([[-0.095, 0.03], [-0.27, -0.03], [-0.275, -0.052], [-0.1, 0.008]], 0.011, 0.004);
    k.paint('polymer').side([[-0.262, 0.056], [-0.29, 0.05], [-0.294, -0.07], [-0.268, -0.066]], 0.016, 0.005);
  } else {
    k.paint(furniture).side([[-0.06, 0.058], [-0.13, 0.05], [-0.285, 0.03], [-0.29, -0.09], [-0.27, -0.094], [-0.15, -0.022], [-0.065, 0.004]], 0.0165, 0.008);
    k.fine(() => k.paint('phosphate').side([[-0.284, 0.034], [-0.294, 0.032], [-0.299, -0.094], [-0.286, -0.098]], 0.0175, 0.003));
  }
}

function handguard(k: Kit, { fore, guard, furniture }: RifleSpec): void {
  const from = 0.165;
  if (fore === 'shells') {
    const [a, b] = [from + 0.012, guard];
    k.paint(furniture).loft([octagon(a, BORE - 0.012, 0.022, 0.019), octagon(a + 0.03, BORE - 0.012, 0.025, 0.0225), octagon(b - 0.03, BORE - 0.012, 0.024, 0.0215), octagon(b, BORE - 0.012, 0.019, 0.018)]);
    // Gas tube and its cover above the barrel.
    k.paint(furniture).loft([octagon(a + 0.01, BORE + 0.024, 0.0115, 0.0145), octagon(b - 0.012, BORE + 0.024, 0.0115, 0.0145)]);
    k.paint('phosphate').cyl(0.0085, 0.07, 'x', 10, [b + 0.02, BORE + 0.024, 0]);
    k.fine(() => {
      k.box(0.03, 0.05, 0.022, 0.005, [b + 0.05, BORE + 0.012, 0]);
      k.box(0.014, 0.04, 0.026, 0.004, [b + 0.002, BORE + 0.004, 0]);
      k.paint('dark');
      for (let i = 0; i < 3; i++) k.both((s) => k.box(0.03, 0.007, 0.002, 0.001, [a + 0.055 + i * 0.048, BORE + 0.026, s * 0.0145]));
      k.both((s) => k.box(b - a - 0.05, 0.003, 0.002, 0, [(a + b) / 2, BORE - 0.012, s * 0.0222]));
    });
    return;
  }
  k.paint(furniture).loft([octagon(from, BORE, 0.026, 0.0215), octagon(from + 0.012, BORE, 0.029, 0.024), octagon(guard - 0.008, BORE, 0.028, 0.0235), octagon(guard, BORE, 0.025, 0.021)]);
  k.fine(() => {
    k.paint('dark').cyl(0.017, 0.004, 'x', 12, [guard + 0.0005, BORE, 0]);
    const n = Math.floor((guard - from - 0.03) / 0.046);
    for (let i = 0; i < n; i++) {
      const x = from + 0.04 + i * 0.046;
      if (fore === 'slotted') {
        k.paint('dark').both((s) => k.box(0.032, 0.0075, 0.003, 0.0015, [x, BORE, s * 0.0235]).box(0.032, 0.003, 0.006, 0.0015, [x, BORE - 0.0285, s * 0.004]));
        k.both((s) => k.at([x, BORE - 0.021, s * 0.0168], () => k.box(0.032, 0.006, 0.0028, 0.0012), s * 0.78, 0, 0));
      } else {
        k.paint(furniture);
        for (let j = 0; j < 3; j++) k.loft([octagon(x - 0.015 + j * 0.0145, BORE, 0.0302, 0.0252), octagon(x - 0.0085 + j * 0.0145, BORE, 0.0302, 0.0252)]);
      }
    }
    k.paint('steel').both((s) => k.cyl(0.0035, 0.004, 'z', 6, [from + 0.01, BORE - 0.012, s * 0.0235]));
  });
}

function muzzle(k: Kit, kind: RifleSpec['muzzle'], from: number): void {
  const end = 0.612;
  k.paint('phosphate').cyl(0.0098, end - from, 'x', 12, [(from + end) / 2, BORE, 0]);
  if (kind === 'silencer') {
    k.paint('sand').pipe(0.0195, 0.006, 0.15, 'x', 18, [end - 0.068, BORE, 0]);
    k.fine(() => k.paint('phosphate').lathe([[0.012, 0], [0.021, 0.004], [0.021, 0.016], [0.0195, 0.02]], 'x', 18, [end - 0.158, BORE, 0]));
  } else if (kind === 'brake') {
    k.pipe(0.0155, 0.0065, 0.06, 'x', 14, [end - 0.024, BORE, 0]);
    k.fine(() => k.paint('dark').both((s) => k.box(0.012, 0.014, 0.004, 0.001, [end - 0.012, BORE, s * 0.0145]).box(0.012, 0.014, 0.004, 0.001, [end - 0.034, BORE, s * 0.0145])));
  } else {
    k.pipe(kind === 'cage' ? 0.0135 : 0.0125, 0.006, 0.05, 'x', 12, [end - 0.02, BORE, 0]);
    k.fine(() => {
      k.paint('dark');
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        k.at([end - 0.016, BORE, 0], () => k.box(0.026, 0.003, 0.0045, 0.001, [0, 0.0127, 0]), a, 0, 0);
      }
    });
  }
  // Front sight.
  if (kind !== 'silencer') k.fine(() => k.paint('phosphate').box(0.014, 0.036, 0.008, 0.003, [end - 0.075, BORE + 0.024, 0]).torus(0.0095, 0.002, 'x', [end - 0.075, BORE + 0.048, 0], 14).cyl(0.0012, 0.014, 'y', 5, [end - 0.075, BORE + 0.046, 0]));
}

function sight(k: Kit, kind: RifleSpec['sight']): void {
  const y = RAIL + 0.004;
  k.paint('polymer');
  if (kind === 'window') {
    k.box(0.082, 0.02, 0.034, 0.005, [0.055, y + 0.01, 0]);
    // The hood is an open frame: its wearer looks through it.
    k.both((s) => k.box(0.05, 0.036, 0.0035, 0.0015, [0.07, y + 0.036, s * 0.0168]));
    k.box(0.05, 0.0035, 0.036, 0.0015, [0.07, y + 0.055, 0]);
    k.fine(() => {
      k.outside(() => k.paint('glass').box(0.002, 0.036, 0.032, 0, [0.09, y + 0.04, 0]));
      k.paint('phosphate').cyl(0.007, 0.006, 'z', 10, [0.036, y + 0.012, 0.0195]).box(0.03, 0.01, 0.006, 0.002, [0.06, y + 0.002, -0.019]);
      k.paint('polymer').both((s) => k.cyl(0.0032, 0.004, 'x', 8, [0.0135, y + 0.012, s * 0.009]));
    });
  } else if (kind === 'prism') {
    const c: P3 = [0.05, y + 0.036, 0];
    k.lathe([[0.0175, -0.075], [0.0205, -0.072], [0.0205, -0.048], [0.0165, -0.04], [0.0165, 0.02], [0.0225, 0.036], [0.0225, 0.072], [0.0195, 0.074], ...(k.lod === 0 ? ([[0.0175, 0.06], [0.0135, 0.0], [0.0155, -0.06], [0.0175, -0.075]] as const) : [])], 'x', 20, c, true);
    k.box(0.07, 0.02, 0.022, 0.004, [0.05, y + 0.01, 0]);
    k.fine(() => {
      k.outside(() => k.paint('lens').cyl(0.0175, 0.003, 'x', 16, [c[0] + 0.062, c[1], 0]).cyl(0.0155, 0.003, 'x', 16, [c[0] - 0.062, c[1], 0]));
      k.paint('polymer').cyl(0.0085, 0.013, 'y', 12, [0.045, c[1] + 0.02, 0]).cyl(0.0085, 0.013, 'z', 12, [0.045, c[1], 0.02]);
      k.paint('tailLamp').box(0.05, 0.003, 0.004, 0.001, [0.045, c[1] + 0.0165, 0.006]);
    });
  } else if (kind === 'dot') {
    k.box(0.05, 0.03, 0.022, 0.004, [0.09, y + 0.012, 0]);
    k.lathe([[0.0225, -0.032], [0.0255, -0.03], [0.0255, 0.03], [0.0225, 0.032], ...(k.lod === 0 ? ([[0.0205, 0.028], [0.0205, -0.028], [0.0225, -0.032]] as const) : [])], 'x', 22, [0.09, y + 0.048, 0], true);
    k.fine(() => {
      k.outside(() => k.paint('lens').cyl(0.0205, 0.002, 'x', 18, [0.112, y + 0.048, 0]));
      k.paint('phosphate').cyl(0.008, 0.012, 'z', 12, [0.09, y + 0.048, 0.03]);
    });
  } else {
    k.fine(() => {
      k.paint('phosphate').side([[0.115, RAIL - 0.002], [0.17, RAIL - 0.002], [0.165, RAIL + 0.01], [0.125, RAIL + 0.02], [0.115, RAIL + 0.018]], 0.008, 0.002);
      k.both((s) => k.box(0.006, 0.012, 0.004, 0.001, [0.12, RAIL + 0.022, s * 0.006]));
    });
  }
}

export function rifle(k: Kit, army: Army): void {
  const spec = RIFLES[army];
  if (k.lod === 2) return void k.paint(spec.receiver).box(0.86, 0.055, 0.035, 0, [0.16, 0.03, 0]);
  const old = spec.fore === 'shells';
  // Receiver: the lower with its magazine well, the upper as one flat-topped body, or a stamped box under a rounded cover.
  k.paint(spec.receiver);
  if (old) {
    k.side([[-0.068, 0.012], [-0.068, 0.05], [0.178, 0.052], [0.178, 0.014], [0.13, 0.002], [0.03, 0.002]], 0.0165, 0.003);
    k.paint('phosphate').loft([-0.066, 0.108].map((x): P3[] => [[x, 0.048, -0.0165], [x, 0.066, -0.015], [x, 0.079, -0.007], [x, 0.079, 0.007], [x, 0.066, 0.015], [x, 0.048, 0.0165]]));
    k.box(0.07, 0.03, 0.03, 0.005, [0.14, 0.062, 0]);
  } else {
    k.side([[-0.07, 0.03], [-0.07, 0.062], [-0.06, 0.074], [0.166, 0.074], [0.166, 0.018], [-0.05, 0.018]], 0.0168, 0.004);
    k.side([[-0.066, 0.02], [0.152, 0.02], [0.148, -0.034], [0.082, -0.04], [0.06, -0.006], [0.0, -0.004], [-0.05, 0.004]], 0.0148, 0.004);
  }
  stock(k, spec);
  handguard(k, spec);
  muzzle(k, spec.muzzle, spec.guard);
  pistolGrip(k, -0.016, spec.furniture);
  magazine(k, 0.112, old ? 0.004 : -0.03, spec.magazine);
  sight(k, spec.sight);
  k.fine(() => {
    if (old) rail(k, 0.055, 0.108, RAIL + 0.002);
    else rail(k, -0.058, spec.guard - 0.012, RAIL - 0.001);
    // Trigger and guard, ejection port with the bolt in it, forward assist, selector, pins, charging handle.
    k.paint('phosphate').bar([[0.058, -0.004, 0], [0.056, -0.032, 0], [0.012, -0.034, 0], [0.004, -0.012, 0]], 0.0032, 6);
    k.bar([[0.034, 0.0, 0], [0.036, -0.012, 0], [0.031, -0.024, 0]], 0.0028, 5);
    k.paint('dark').box(0.066, 0.02, 0.002, 0.001, [0.102, 0.05, 0.0168]);
    k.paint('steel').box(0.052, 0.013, 0.002, 0.001, [0.1, 0.05, 0.0176]);
    if (old) k.bar([[0.118, 0.056, 0.016], [0.122, 0.057, 0.04]], 0.0045, 8).paint('phosphate').at([0.0, 0.03, 0.018], () => k.box(0.095, 0.01, 0.003, 0.001), 0, 0, -0.12);
    else {
      k.paint('phosphate').cyl(0.0075, 0.018, 'x', 10, [0.036, 0.047, 0.02]).side([[-0.072, 0.064], [-0.086, 0.064], [-0.086, 0.074], [-0.072, 0.076]], 0.019, 0.003);
      k.bar([[-0.02, 0.008, 0.0165], [-0.036, 0.014, 0.0185]], 0.0035, 6);
    }
    for (const [x, y] of [[-0.04, 0.012], [0.134, 0.012], [0.03, 0.01]] as const) k.both((s) => k.cyl(0.0036, 0.003, 'z', 8, [x, y, s * (old ? 0.0165 : 0.0152)]));
    // Sling: from the handguard round to the stock. Its wearer has it round his neck.
    k.outside(() => k.paint('webbing').bar([[spec.guard - 0.05, 0.012, -0.022], [0.24, -0.07, -0.05], [0.05, -0.13, -0.066], [-0.12, -0.09, -0.05], [-0.24, -0.02, -0.018]], 0.0065, 5));
    if (spec.under === 'stub') k.paint('polymer').lathe([[0.014, 0], [0.013, -0.02], [0.0155, -0.045], [0.012, -0.052]], 'y', 12, [spec.guard - 0.045, BORE - 0.028, 0]);
    if (spec.under === 'legs') k.paint('phosphate').both((s) => k.bar([[spec.guard - 0.015, BORE - 0.034, s * 0.012], [spec.guard - 0.13, BORE - 0.042, s * 0.02]], 0.0048, 6)).box(0.022, 0.012, 0.034, 0.003, [spec.guard - 0.014, BORE - 0.032, 0]);
    // Aiming light on the far side, its switch on the rail.
    if (!old) k.paint('polymer').box(0.05, 0.02, 0.022, 0.004, [spec.guard - 0.06, BORE + 0.004, 0.034]).paint('headLamp').cyl(0.0075, 0.002, 'x', 12, [spec.guard - 0.034, BORE + 0.004, 0.034]);
  });
}

export function marksmanRifle(k: Kit): void {
  k.paint('gun');
  if (k.lod === 2) return void k.box(1.25, 0.055, 0.035, 0, [0.3, 0.03, 0]);
  k.box(0.32, 0.065, 0.042, 0.01, [0.08, 0.03, 0]);
  k.paint('issue').box(0.36, 0.05, 0.05, 0.012, [0.4, 0.036, 0]);
  k.paint('gun').cyl(0.0125, 0.42, 'x', 10, [0.72, 0.045, 0]).cyl(0.024, 0.22, 'x', 12, [0.94, 0.045, 0]);
  k.paint('issue').box(0.27, 0.05, 0.036, 0.012, [-0.2, 0.03, 0]).box(0.04, 0.12, 0.04, 0.012, [-0.33, 0.01, 0]).box(0.14, 0.035, 0.032, 0.01, [-0.21, 0.075, 0]);
  k.paint('gun').at([-0.02, -0.045, 0], () => k.box(0.036, 0.1, 0.028, 0.01), 0, 0, -0.25);
  k.box(0.08, 0.08, 0.026, 0.006, [0.1, -0.03, 0]);
  // Telescope: eyepiece, tube, bell; hollow, with a lens at either end for everybody but its wearer.
  k.paint('polymer').lathe([[0.0225, -0.15], [0.0265, -0.147], [0.0265, -0.1], [0.0175, -0.085], [0.0175, 0.075], [0.031, 0.115], [0.031, 0.2], [0.028, 0.203], ...(k.lod === 0 ? ([[0.026, 0.19], [0.015, 0.06], [0.015, -0.06], [0.0225, -0.15]] as const) : [])], 'x', 22, [0.07, 0.122, 0], true);
  k.fine(() => {
    k.outside(() => k.paint('lens').cyl(0.027, 0.003, 'x', 18, [0.262, 0.122, 0]).cyl(0.0225, 0.003, 'x', 18, [-0.07, 0.122, 0]));
    k.paint('phosphate').box(0.026, 0.045, 0.026, 0.004, [0.01, 0.086, 0]).box(0.026, 0.045, 0.026, 0.004, [0.125, 0.086, 0]).torus(0.0185, 0.003, 'x', [0.01, 0.122, 0], 18).torus(0.0185, 0.003, 'x', [0.125, 0.122, 0], 18);
    k.paint('polymer').cyl(0.011, 0.02, 'y', 14, [0.07, 0.147, 0]).cyl(0.011, 0.02, 'z', 14, [0.07, 0.122, 0.025]);
    rail(k, -0.03, 0.2, 0.066);
    k.both((s) => k.bar([[0.55, 0.01, s * 0.02], [0.36, -0.015, s * 0.04]], 0.008, 6));
    k.bones(rigid(BONE.loose), 1, () => k.paint('steel').bar([[-0.02, 0.045, 0.02], [-0.03, 0.03, 0.06]], 0.006, 6).ellipsoid(0.011, 0.011, 0.011, [-0.03, 0.03, 0.064], 8));
  });
}

interface LauncherSpec {
  tube: PaintName;
  radius: number;
  rear: 'cone' | 'flare' | 'capped';
  /** A round that sits in the muzzle with its warhead out in front, or one that stays within a wide tube. */
  round: 'proud' | 'within';
  sight: 'box' | 'open' | 'drum';
  collar: PaintName;
}
const LAUNCHERS: Readonly<Record<Army, LauncherSpec>> = {
  usa: { tube: 'olive', radius: 0.064, rear: 'flare', round: 'within', sight: 'box', collar: 'stripe' },
  united_kingdom: { tube: 'issue', radius: 0.074, rear: 'capped', round: 'within', sight: 'box', collar: 'dark' },
  russia: { tube: 'phosphate', radius: 0.047, rear: 'cone', round: 'proud', sight: 'open', collar: 'polymer' },
  china: { tube: 'issue', radius: 0.058, rear: 'cone', round: 'proud', sight: 'drum', collar: 'stripe' },
  iran: { tube: 'olive', radius: 0.047, rear: 'cone', round: 'proud', sight: 'open', collar: 'walnut' },
};
const TUBE = 0.12;

/** Shoulder launcher: its muzzle is at x = 0.54, its round comes away from there. */
export function launcher(k: Kit, army: Army): void {
  const { tube, radius: r, rear, round, sight: kind, collar } = LAUNCHERS[army];
  if (k.lod === 2) return void k.paint(tube).cyl(r + 0.013, 1.2, 'x', 12, [-0.06, TUBE, 0]);
  k.paint(tube).cyl(r, 1.0, 'x', 20, [-0.03, TUBE, 0]);
  k.paint('dark').pipe(r + 0.008, r - 0.006, 0.09, 'x', 20, [0.5, TUBE, 0]);
  if (rear === 'cone') k.lathe([[r, 0], [r + 0.004, -0.05], [r + 0.03, -0.16], [r + 0.022, -0.16], [r - 0.012, -0.04]], 'x', 20, [-0.52, TUBE, 0]);
  else if (rear === 'flare') k.paint(tube).lathe([[r, 0.04], [r + 0.022, 0], [r + 0.022, -0.07], [r + 0.012, -0.08], [r - 0.01, -0.02]], 'x', 20, [-0.52, TUBE, 0]);
  else {
    k.paint('dark').cyl(r + 0.022, 0.075, 'x', 8, [-0.53, TUBE, 0]).cyl(r + 0.022, 0.055, 'x', 8, [0.4, TUBE, 0]);
    k.fine(() => k.paint(tube).box(0.62, 0.02, 0.03, 0.006, [-0.06, TUBE + r + 0.008, 0]));
  }
  k.outside(() => {
    k.paint('dark');
    if (kind === 'box') k.box(0.22, 0.13, 0.095, 0.016, [0.08, 0.15, -r - 0.04]).box(0.09, 0.055, 0.055, 0.012, [-0.06, 0.17, -r - 0.04]);
    else if (kind === 'drum') k.box(0.12, 0.09, 0.07, 0.012, [0.09, 0.17, -r - 0.03]).cyl(0.024, 0.2, 'x', 14, [0.07, 0.2, -r - 0.035]);
    else k.cyl(0.019, 0.17, 'x', 14, [0.06, 0.2, -r - 0.022]).cyl(0.026, 0.05, 'x', 14, [0.15, 0.2, -r - 0.022]);
  });
  // Up close the sight is an open frame on the tube.
  k.within(() => {
    k.paint('polymer').box(0.1, 0.022, 0.022, 0.004, [0.15, 0.15, -r - 0.008]).cyl(0.012, 0.05, 'x', 14, [0.13, 0.16, -r - 0.034]);
    if (kind === 'open') k.bar([[0.2, 0.15, -r - 0.034], [0.2, 0.215, -r - 0.034]], 0.004, 6).bar([[0.2, 0.215, -r - 0.054], [0.2, 0.215, -r - 0.014], [0.2, 0.18, -r - 0.014], [0.2, 0.18, -r - 0.054], [0.2, 0.215, -r - 0.054]], 0.0035, 6);
    else k.torus(0.03, 0.005, 'x', [0.2, 0.19, -r - 0.038], 24);
    k.bar([[0.2, 0.16, -r - 0.038], [0.19, 0.145, -r - 0.018]], 0.007, 6);
  });
  for (const x of [0.012, 0.262]) k.at([x, 0.05, 0], () => pistolGrip(k, 0, 'polymer'));
  k.fine(() => {
    k.outside(() => k.paint('glass').cyl(0.03, 0.006, 'x', 14, [0.193, 0.15, -r - 0.04]));
    k.bones(rigid(BONE.loose), 1, () => {
      if (round === 'proud') {
        // Booster in the tube, warhead before it, a long nose.
        k.paint('phosphate').cyl(0.02, 0.22, 'x', 14, [0.47, TUBE, 0]);
        k.paint(army === 'china' ? 'olive' : 'issue').lathe([[0.021, 0], [0.028, 0.03], [0.052, 0.09], [0.054, 0.13], [0.03, 0.24], [0.014, 0.29], [0.011, 0.32], [0.004, 0.33]], 'x', 20, [0.54, TUBE, 0]);
        k.paint('stripe').cyl(0.0548, 0.012, 'x', 20, [0.662, TUBE, 0]);
      } else {
        k.paint('issue').lathe([[0.02, -0.3], [0.03, -0.12], [0.054, -0.06], [0.056, 0.0], [0.034, 0.12], [0.007, 0.17]], 'x', 18, [0.58, TUBE, 0]);
        k.paint('stripe').cyl(0.0565, 0.014, 'x', 18, [0.572, TUBE, 0]);
      }
    });
    // Heat guard, trigger housing, a coloured ring, the sling.
    k.paint(collar === 'stripe' ? 'webbing' : collar).cyl(r + 0.006, 0.22, 'x', 18, [-0.24, TUBE, 0]);
    k.paint('phosphate').torus(r + 0.004, 0.005, 'x', [-0.34, TUBE, 0], 20).torus(r + 0.004, 0.005, 'x', [-0.14, TUBE, 0], 20);
    if (collar === 'stripe') k.paint('stripe').cyl(r + 0.0015, 0.02, 'x', 18, [0.36, TUBE, 0]);
    k.paint('gun').box(0.36, 0.026, 0.026, 0.006, [0.12, TUBE - r - 0.004, 0]);
    k.bar([[0.055, 0.052, 0], [0.056, 0.022, 0], [0.03, 0.02, 0]], 0.0035, 6);
    k.paint('webbing').bar([[0.4, 0.06, 0.03], [0.05, -0.12, 0.05], [-0.4, 0.06, 0.03]], 0.009, 5);
  });
}

/** Breaching bar: fork, shaft, adze and spike. */
export function breachingBar(k: Kit): void {
  k.paint('steel').cyl(0.014, 0.78, 'x', 10, [0.22, 0.0, 0]);
  k.mid(() => {
    k.paint('steel').box(0.1, 0.012, 0.05, 0.004, [-0.2, 0.0, 0]).box(0.035, 0.11, 0.02, 0.005, [0.6, 0.05, 0]).box(0.02, 0.02, 0.09, 0.005, [0.6, 0.0, 0.05]);
    k.paint('stripe').cyl(0.018, 0.14, 'x', 10, [0.0, 0.0, 0]).cyl(0.018, 0.14, 'x', 10, [0.32, 0.0, 0]);
  });
}

/** Six-barrelled cannon carried at the hip. */
export function rotaryCannon(k: Kit): void {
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
    k.paint('issue').box(0.22, 0.1, 0.1, 0.02, [0.04, -0.04, 0.11]);
    k.paint('gun').bar([[0.2, 0.05, 0], [0.2, 0.14, 0], [0.34, 0.14, 0], [0.34, 0.03, 0]], 0.014, 7);
    // Upright grip for the left hand.
    k.bar([[0.25, -0.09, 0], [0.25, -0.2, 0]], 0.014, 8);
    k.bar([[-0.1, 0.0, 0], [-0.2, 0.03, 0], [-0.2, -0.09, 0], [-0.1, -0.08, 0]], 0.014, 7);
    k.paint('brass').box(0.05, 0.05, 0.12, 0.01, [0.1, -0.04, 0.17]);
  });
}

