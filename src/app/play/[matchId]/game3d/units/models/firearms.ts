/** Small arms. The origin is the top of the rear grip, +X the muzzle; hands close where the drills in infantry.ts say. */

import type { Army } from '../armies';
import type { Kit, P2, P3, PaintName } from '../kit';
import { rigid } from './cloth';
import { BONE } from './skeleton';

/** The hinge of the legs under a missile tube that is fired from a stand. */
export const STAND_AT: P3 = [0.2, 0.03, 0];
/** Where the magazine of a rifle hangs that has it behind the grip. */
export const BEHIND = -0.135;

/** Height of the bore, and of the rail the sights sit on. */
const BORE = 0.044;
const RAIL = 0.082;

interface RifleSpec {
  /** Stock, grip and handguard; receiver. */
  furniture: PaintName;
  receiver: PaintName;
  /** 'body': the receiver runs back to the shoulder with the magazine in it. */
  stock: 'sliding' | 'folding' | 'body';
  /** Where the handguard ends, and whether it is an open tube with slots, ribbed, or two shells with a gas tube above. */
  guard: number;
  fore: 'slotted' | 'ribbed' | 'shells';
  muzzle: 'silencer' | 'brake' | 'cage' | 'flash';
  /** Bend of the magazine forward over its length, in metres, and how long it is. */
  magazine: { bend: number; long: number; paint: PaintName };
  sight: 'scope' | 'prism' | 'dot';
  /** Grip under the handguard. */
  under: 'stub' | 'legs' | 'none';
}

const RIFLES: Readonly<Record<Army, RifleSpec>> = {
  // M7: a long thick silencer and a sight nearly as long as the receiver.
  usa: { furniture: 'sand', receiver: 'sand', stock: 'sliding', guard: 0.4, fore: 'slotted', muzzle: 'silencer', magazine: { bend: 0.012, long: 0.15, paint: 'sand' }, sight: 'scope', under: 'none' },
  // L85A3: the magazine behind the grip.
  united_kingdom: { furniture: 'olive', receiver: 'phosphate', stock: 'body', guard: 0.43, fore: 'ribbed', muzzle: 'cage', magazine: { bend: 0.03, long: 0.17, paint: 'polymer' }, sight: 'prism', under: 'stub' },
  // AK-12.
  russia: { furniture: 'polymer', receiver: 'phosphate', stock: 'folding', guard: 0.38, fore: 'shells', muzzle: 'brake', magazine: { bend: 0.066, long: 0.21, paint: 'polymer' }, sight: 'dot', under: 'none' },
  // QBZ-191.
  china: { furniture: 'issue', receiver: 'issue', stock: 'sliding', guard: 0.42, fore: 'ribbed', muzzle: 'cage', magazine: { bend: 0.05, long: 0.19, paint: 'olive' }, sight: 'prism', under: 'none' },
  // Masaf-2: short straight magazine, tan all over.
  iran: { furniture: 'tan', receiver: 'tan', stock: 'sliding', guard: 0.47, fore: 'ribbed', muzzle: 'flash', magazine: { bend: 0.008, long: 0.12, paint: 'gun' }, sight: 'dot', under: 'legs' },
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
    // One body from the grip to the shoulder, deep where the magazine goes in, a rubber butt, a cheek piece in the furniture's colour. It would cut into the wearer's own eye.
    k.outside(() => {
      k.paint('phosphate').side([[-0.05, 0.074], [-0.27, 0.078], [-0.284, 0.066], [-0.286, -0.05], [-0.22, -0.056], [-0.175, -0.036], [-0.095, -0.036], [-0.085, -0.004], [-0.05, 0.0]], 0.0185, 0.005);
      k.paint(furniture).side([[-0.09, 0.084], [-0.235, 0.086], [-0.24, 0.04], [-0.1, 0.034]], 0.0205, 0.004);
      k.paint('polymer').box(0.014, 0.142, 0.038, 0.005, [-0.291, 0.012, 0]);
      k.fine(() => {
        k.paint('dark').box(0.06, 0.018, 0.002, 0.001, [-0.14, 0.022, 0.0195]);
        k.paint('steel').box(0.048, 0.012, 0.002, 0.001, [-0.142, 0.022, 0.0202]);
      });
    });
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
    k.paint('phosphate').pipe(0.022, 0.006, 0.19, 'x', 18, [end - 0.088, BORE, 0]);
    k.fine(() => {
      k.lathe([[0.012, 0], [0.0235, 0.004], [0.0235, 0.022], [0.022, 0.026]], 'x', 18, [end - 0.198, BORE, 0]);
      for (let i = 0; i < 5; i++) k.torus(0.022, 0.0022, 'x', [end - 0.15 + i * 0.03, BORE, 0], 18);
    });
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
  if (kind === 'scope') {
    // Short telescope under a square housing with its range finder on top; hollow for whoever looks through it.
    const c: P3 = [0.06, y + 0.04, 0];
    k.lathe([[0.0185, -0.095], [0.0225, -0.092], [0.0225, -0.06], [0.018, -0.05], [0.018, 0.03], [0.026, 0.05], [0.026, 0.1], [0.023, 0.102], ...(k.lod === 0 ? ([[0.021, 0.09], [0.0145, 0.02], [0.0165, -0.07], [0.0185, -0.095]] as const) : [])], 'x', 20, c, true);
    k.both((s) => k.box(0.085, 0.034, 0.008, 0.003, [0.06, y + 0.038, s * 0.0215]));
    k.box(0.085, 0.02, 0.05, 0.004, [0.06, y + 0.068, 0]).box(0.08, 0.02, 0.026, 0.004, [0.06, y + 0.01, 0]);
    k.fine(() => {
      k.outside(() => k.paint('lens').cyl(0.0205, 0.003, 'x', 16, [c[0] + 0.09, c[1], 0]).cyl(0.0165, 0.003, 'x', 16, [c[0] - 0.082, c[1], 0]));
      k.paint('glass').both((s) => k.cyl(0.0065, 0.003, 'x', 12, [0.1035, y + 0.068, s * 0.013]));
      k.paint('phosphate').cyl(0.0105, 0.013, 'y', 12, [0.045, y + 0.082, 0]).cyl(0.0105, 0.012, 'z', 12, [0.045, y + 0.04, 0.031]);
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
  } else {
    k.box(0.05, 0.03, 0.022, 0.004, [0.09, y + 0.012, 0]);
    k.lathe([[0.0225, -0.032], [0.0255, -0.03], [0.0255, 0.03], [0.0225, 0.032], ...(k.lod === 0 ? ([[0.0205, 0.028], [0.0205, -0.028], [0.0225, -0.032]] as const) : [])], 'x', 22, [0.09, y + 0.048, 0], true);
    k.fine(() => {
      k.outside(() => k.paint('lens').cyl(0.0205, 0.002, 'x', 18, [0.112, y + 0.048, 0]));
      k.paint('phosphate').cyl(0.008, 0.012, 'z', 12, [0.09, y + 0.048, 0.03]);
    });
  }
}

export function rifle(k: Kit, army: Army): void {
  const spec = RIFLES[army];
  if (k.lod === 2) return void k.paint(spec.receiver).box(0.86, 0.055, 0.035, 0, [0.16, 0.03, 0]);
  const old = spec.fore === 'shells';
  const behind = spec.stock === 'body';
  // Receiver: the lower with its magazine well, the upper as one flat-topped body, or a stamped box under a rounded cover.
  k.paint(spec.receiver);
  if (old) {
    k.side([[-0.068, 0.012], [-0.068, 0.05], [0.178, 0.052], [0.178, 0.014], [0.13, 0.002], [0.03, 0.002]], 0.0165, 0.003);
    k.paint('phosphate').loft([-0.066, 0.108].map((x): P3[] => [[x, 0.048, -0.0165], [x, 0.066, -0.015], [x, 0.079, -0.007], [x, 0.079, 0.007], [x, 0.066, 0.015], [x, 0.048, 0.0165]]));
    k.box(0.07, 0.03, 0.03, 0.005, [0.14, 0.062, 0]);
  } else {
    k.side([[-0.07, 0.03], [-0.07, 0.062], [-0.06, 0.074], [0.166, 0.074], [0.166, 0.018], [-0.05, 0.018]], 0.0168, 0.004);
    if (behind) k.side([[-0.066, 0.02], [0.166, 0.02], [0.15, 0.002], [0.0, -0.004], [-0.05, 0.004]], 0.0148, 0.004);
    else k.side([[-0.066, 0.02], [0.152, 0.02], [0.148, -0.034], [0.082, -0.04], [0.06, -0.006], [0.0, -0.004], [-0.05, 0.004]], 0.0148, 0.004);
  }
  stock(k, spec);
  handguard(k, spec);
  muzzle(k, spec.muzzle, spec.guard);
  pistolGrip(k, -0.016, spec.furniture);
  magazine(k, behind ? BEHIND : 0.112, old ? 0.004 : -0.03, spec.magazine);
  sight(k, spec.sight);
  k.fine(() => {
    if (old) rail(k, 0.055, 0.108, RAIL + 0.002);
    else rail(k, -0.058, spec.guard - 0.012, RAIL - 0.001);
    // Trigger and guard, ejection port with the bolt in it, forward assist, selector, pins, charging handle.
    k.paint('phosphate').bar([[0.058, -0.004, 0], [0.056, -0.032, 0], [0.012, -0.034, 0], [0.004, -0.012, 0]], 0.0032, 6);
    k.bar([[0.034, 0.0, 0], [0.036, -0.012, 0], [0.031, -0.024, 0]], 0.0028, 5);
    if (!behind) {
      k.paint('dark').box(0.066, 0.02, 0.002, 0.001, [0.102, 0.05, 0.0168]);
      k.paint('steel').box(0.052, 0.013, 0.002, 0.001, [0.1, 0.05, 0.0176]);
    }
    if (old) k.bar([[0.118, 0.056, 0.016], [0.122, 0.057, 0.04]], 0.0045, 8).paint('phosphate').at([0.0, 0.03, 0.018], () => k.box(0.095, 0.01, 0.003, 0.001), 0, 0, -0.12);
    else {
      if (!behind) k.paint('phosphate').cyl(0.0075, 0.018, 'x', 10, [0.036, 0.047, 0.02]).side([[-0.072, 0.064], [-0.086, 0.064], [-0.086, 0.074], [-0.072, 0.076]], 0.019, 0.003);
      k.paint('phosphate').bar([[-0.02, 0.008, 0.0165], [-0.036, 0.014, 0.0185]], 0.0035, 6);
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

/** L115A3: green stock with a hole for the thumb, long fluted barrel, a big telescope, two legs. */
export function marksmanRifle(k: Kit): void {
  k.paint('gun');
  if (k.lod === 2) return void k.box(1.25, 0.055, 0.035, 0, [0.3, 0.03, 0]);
  k.box(0.32, 0.065, 0.042, 0.01, [0.08, 0.03, 0]);
  k.paint('issue').box(0.36, 0.05, 0.05, 0.012, [0.4, 0.036, 0]);
  k.paint('gun').cyl(0.0125, 0.42, 'x', 10, [0.72, 0.045, 0]).cyl(0.024, 0.22, 'x', 12, [0.94, 0.045, 0]);
  k.paint('issue').box(0.27, 0.036, 0.036, 0.012, [-0.2, 0.045, 0]).box(0.05, 0.15, 0.042, 0.012, [-0.33, 0.0, 0]).box(0.2, 0.03, 0.034, 0.01, [-0.24, -0.05, 0]).box(0.14, 0.035, 0.032, 0.01, [-0.21, 0.078, 0]);
  k.fine(() => k.paint('polymer').box(0.02, 0.16, 0.046, 0.006, [-0.362, 0.0, 0]));
  k.paint('gun').at([-0.02, -0.045, 0], () => k.box(0.036, 0.1, 0.028, 0.01), 0, 0, -0.25);
  k.box(0.09, 0.1, 0.028, 0.006, [0.1, -0.035, 0]);
  // Telescope: eyepiece, tube, bell; hollow, with a lens at either end for everybody but its wearer.
  k.paint('polymer').lathe([[0.0225, -0.15], [0.0265, -0.147], [0.0265, -0.1], [0.0175, -0.085], [0.0175, 0.075], [0.031, 0.115], [0.031, 0.2], [0.028, 0.203], ...(k.lod === 0 ? ([[0.026, 0.19], [0.015, 0.06], [0.015, -0.06], [0.0225, -0.15]] as const) : [])], 'x', 22, [0.07, 0.122, 0], true);
  k.fine(() => {
    k.outside(() => k.paint('lens').cyl(0.027, 0.003, 'x', 18, [0.262, 0.122, 0]).cyl(0.0225, 0.003, 'x', 18, [-0.07, 0.122, 0]));
    k.paint('phosphate').box(0.026, 0.045, 0.026, 0.004, [0.01, 0.086, 0]).box(0.026, 0.045, 0.026, 0.004, [0.125, 0.086, 0]).torus(0.0185, 0.003, 'x', [0.01, 0.122, 0], 18).torus(0.0185, 0.003, 'x', [0.125, 0.122, 0], 18);
    k.paint('polymer').cyl(0.011, 0.02, 'y', 14, [0.07, 0.147, 0]).cyl(0.011, 0.02, 'z', 14, [0.07, 0.122, 0.025]);
    rail(k, -0.03, 0.2, 0.066);
    k.paint('phosphate').box(0.04, 0.03, 0.05, 0.005, [0.55, 0.004, 0]).both((s) => k.bar([[0.55, 0.0, s * 0.02], [0.57, -0.2, s * 0.085], [0.572, -0.235, s * 0.092]], 0.0075, 6).box(0.045, 0.012, 0.028, 0.004, [0.573, -0.238, s * 0.093]));
    k.bones(rigid(BONE.loose), 1, () => k.paint('steel').bar([[-0.02, 0.045, 0.02], [-0.03, 0.03, 0.06]], 0.006, 6).ellipsoid(0.011, 0.011, 0.011, [-0.03, 0.03, 0.064], 8));
  });
}

interface LauncherSpec {
  tube: PaintName;
  radius: number;
  /** Thick rings of foam at both ends, how much wider than the tube; or a lid. */
  ends: number;
  /** What the gunner looks through, on the left of the tube: a big square camera, a slim one, a flip-up frame, or the box of the stand. */
  sight: 'camera' | 'side' | 'frame' | 'stand';
  band: PaintName;
  /** Rests on three legs and is fired from one knee, his hands on the box under the tube. */
  stand?: Stand;
}
interface Stand {
  /** How far ahead, behind and to the side its three feet reach. */
  feet: readonly [ahead: number, behind: number, aside: number];
  /** Where the tube ends behind. */
  tail: number;
  /** Height of the block it turns on. */
  block: number;
}
const LAUNCHERS: Readonly<Record<Army, LauncherSpec>> = {
  usa: { tube: 'olive', radius: 0.068, ends: 0.042, sight: 'camera', band: 'dark' }, // Javelin
  united_kingdom: { tube: 'issue', radius: 0.078, ends: 0.02, sight: 'frame', band: 'olive' }, // NLAW
  russia: { tube: 'olive', radius: 0.07, ends: 0.008, sight: 'stand', band: 'phosphate', stand: { feet: [0.38, -0.34, 0.27], tail: -0.52, block: 0.1 } }, // Kornet
  china: { tube: 'issue', radius: 0.06, ends: 0.03, sight: 'side', band: 'stripe' }, // HJ-12
  iran: { tube: 'sand', radius: 0.09, ends: 0.006, sight: 'stand', band: 'gun', stand: { feet: [0.16, -0.16, 0.22], tail: -0.76, block: 0.22 } }, // Toophan
};
const TUBE = 0.12;

/** Missile in its tube: the muzzle is at x = 0.54, or 0.64 on a stand. */
export function launcher(k: Kit, army: Army): void {
  const { tube, radius: r, ends, sight: kind, band, stand } = LAUNCHERS[army];
  const [x0, x1] = stand ? [stand.tail, 0.64] : [-0.56, 0.54];
  const mid = (x0 + x1) / 2;
  if (stand) legs(k, r, stand);
  if (k.lod === 2) return void k.paint(tube).cyl(r + 0.013, x1 - x0, 'x', 12, [mid, TUBE, 0]);
  k.paint(tube).cyl(r, x1 - x0 - 0.02, 'x', 22, [mid, TUBE, 0]);
  for (const [x, way] of [[x0, 1], [x1, -1]] as const) {
    const wide = r + ends;
    k.paint(ends > 0.015 ? 'polymer' : 'dark').lathe([[r, 0.1], [wide, 0.085], [wide, 0.012], [wide - 0.012, 0], [0.004, 0.002]].map(([out, d]) => [out, d * way] as const), 'x', 22, [x, TUBE, 0]);
  }
  k.outside(() => {
    const z = -r - 0.01;
    if (kind === 'camera') {
      // As large as a car battery, two eyes in front, handles at its sides.
      k.paint('olive').box(0.2, 0.19, 0.15, 0.018, [0.12, 0.13, z - 0.08]);
      k.paint('dark').box(0.05, 0.07, 0.09, 0.012, [0.0, 0.16, z - 0.07]);
      k.fine(() => k.paint('lens').cyl(0.042, 0.006, 'x', 18, [0.222, 0.165, z - 0.075]).paint('glass').cyl(0.022, 0.006, 'x', 14, [0.222, 0.085, z - 0.1]));
    } else if (kind === 'side') {
      k.paint('dark').box(0.15, 0.1, 0.075, 0.012, [0.1, 0.16, z - 0.04]).cyl(0.027, 0.2, 'x', 16, [0.1, 0.225, z - 0.045]);
      k.fine(() => k.paint('lens').cyl(0.022, 0.004, 'x', 14, [0.201, 0.225, z - 0.045]));
    } else if (kind === 'frame') {
      k.paint('dark').box(0.1, 0.03, 0.05, 0.006, [0.1, TUBE + r + 0.008, -0.02]).bar([[0.13, TUBE + r + 0.02, -0.045], [0.13, TUBE + r + 0.075, -0.045], [0.13, TUBE + r + 0.075, 0.0], [0.13, TUBE + r + 0.02, 0.0]], 0.006, 6);
    }
  });
  if (kind === 'stand') {
    // The aiming box hangs below on the left, in front of his face when he kneels.
    k.paint('phosphate').box(0.24, 0.15, 0.11, 0.014, [0.13, -0.03, -r - 0.02]);
    k.outside(() => {
      k.paint('dark').box(0.07, 0.05, 0.05, 0.01, [-0.01, 0.02, -r - 0.03]);
      k.fine(() => k.paint('lens').cyl(0.034, 0.006, 'x', 18, [0.252, -0.01, -r - 0.02]).paint('glass').cyl(0.018, 0.006, 'x', 14, [0.252, -0.075, -r - 0.02]));
    });
  }
  // Up close the sight is an open frame on the tube.
  k.within(() => {
    k.paint('polymer').box(0.1, 0.022, 0.022, 0.004, [0.15, 0.15, -r - 0.008]).cyl(0.012, 0.05, 'x', 14, [0.13, 0.16, -r - 0.034]);
    k.torus(0.03, 0.005, 'x', [0.2, 0.19, -r - 0.038], 24);
    k.bar([[0.2, 0.16, -r - 0.038], [0.19, 0.145, -r - 0.018]], 0.007, 6);
  });
  for (const x of [0.012, 0.262]) k.at([x, 0.05, 0], () => pistolGrip(k, 0, 'polymer'));
  k.fine(() => {
    // Straps round the tube, a coloured ring, trigger housing.
    k.paint(band).cyl(r + 0.005, 0.05, 'x', 20, [-0.3, TUBE, 0]).cyl(r + 0.005, 0.05, 'x', 20, [0.36, TUBE, 0]);
    k.paint('stripe').cyl(r + 0.0015, 0.018, 'x', 20, [0.42, TUBE, 0]);
    k.paint('gun').box(0.36, 0.026, 0.03, 0.006, [0.12, TUBE - r - 0.004, 0]);
    k.bar([[0.055, 0.052, 0], [0.056, 0.022, 0], [0.03, 0.02, 0]], 0.0035, 6);
    if (stand) return;
    k.paint('webbing').bar([[0.4, 0.06, 0.03], [0.05, -0.12, 0.05], [-0.4, 0.06, 0.03]], 0.009, 5);
    // The missile that leaves, and the next one that comes up from the pack.
    k.bones(rigid(BONE.loose), 1, () => {
      k.paint('issue').lathe([[0.02, -0.34], [0.034, -0.14], [r - 0.014, -0.08], [r - 0.012, -0.03], [0.034, 0.03], [0.007, 0.06]], 'x', 18, [0.52, TUBE, 0]);
      k.paint('stripe').cyl(r - 0.011, 0.014, 'x', 18, [0.46, TUBE, 0]);
    });
  });
}

/** Three short legs with flat feet under the tube; they swing up against it when he moves. */
function legs(k: Kit, r: number, { feet: [ahead, behind, aside], block }: Stand): void {
  const [x, y] = STAND_AT;
  k.outside(() => {
    k.bones(rigid(BONE.loose), 1, () => {
      k.paint('phosphate');
      for (const [fx, fz] of [[ahead, 0], [behind, aside], [behind, -aside]] as const) {
        k.bar([[x, y - 0.03, fz * 0.12], [x + fx, y - 0.77, fz]], k.lod === 2 ? 0.026 : 0.016, k.lod === 0 ? 8 : 4);
        k.mid(() => k.box(0.09, 0.018, 0.07, 0.005, [x + fx, y - 0.775, fz]));
      }
      k.mid(() => k.cyl(block * 0.34, block, 'y', 14, [x, y - block / 2, 0]));
    });
    k.mid(() => k.paint('phosphate').box(0.12, TUBE - r - y + 0.02, 0.08, 0.008, [x, (TUBE - r + y) / 2, 0]));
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

/** QLU-11: a grenade launcher as long as a sniper's rifle, a fat barrel, a drum below, two legs under the muzzle. */
export function grenadeLauncher(k: Kit): void {
  k.paint('issue');
  if (k.lod === 2) return void k.box(1.3, 0.07, 0.045, 0, [0.32, 0.03, 0]).cyl(0.085, 0.07, 'z', 10, [0.13, -0.08, 0]);
  k.side([[-0.08, 0.075], [0.32, 0.075], [0.34, 0.06], [0.34, 0.01], [0.24, -0.006], [-0.06, -0.006]], 0.027, 0.006);
  k.box(0.26, 0.044, 0.04, 0.01, [-0.2, 0.042, 0]).box(0.04, 0.15, 0.046, 0.01, [-0.34, 0.0, 0]).at([-0.24, -0.02, 0], () => k.box(0.2, 0.026, 0.034, 0.008), 0, 0, 0.24);
  k.paint('polymer').box(0.022, 0.16, 0.05, 0.007, [-0.37, 0.0, 0]).box(0.15, 0.03, 0.036, 0.01, [-0.2, 0.078, 0]);
  // Barrel in a slotted jacket, a brake with two chambers at the end.
  k.paint('phosphate').cyl(0.024, 0.5, 'x', 16, [0.58, 0.042, 0]).cyl(0.034, 0.26, 'x', 16, [0.46, 0.042, 0]).pipe(0.036, 0.02, 0.13, 'x', 18, [0.89, 0.042, 0]);
  pistolGrip(k, -0.016, 'polymer');
  // The drum, its axis across; it comes away in the hand.
  k.bones(rigid(BONE.loose), 1, () => {
    k.paint('olive').cyl(0.088, 0.075, 'z', 26, [0.13, -0.09, 0]);
    k.paint('phosphate').box(0.075, 0.05, 0.05, 0.006, [0.13, -0.012, 0]);
    k.fine(() => {
      k.both((s) => k.paint('olive').torus(0.074, 0.006, 'z', [0.13, -0.09, s * 0.038], 26).paint('phosphate').cyl(0.022, 0.008, 'z', 14, [0.13, -0.09, s * 0.041]));
    });
  });
  // A square ballistic sight, open for its wearer.
  k.paint('polymer').both((s) => k.box(0.13, 0.05, 0.007, 0.003, [0.09, 0.137, s * 0.027])).box(0.13, 0.008, 0.06, 0.003, [0.09, 0.164, 0]).box(0.11, 0.032, 0.032, 0.005, [0.09, 0.095, 0]);
  k.fine(() => {
    k.outside(() => k.paint('lens').box(0.004, 0.044, 0.046, 0, [0.145, 0.137, 0]).paint('glass').box(0.004, 0.044, 0.046, 0, [0.035, 0.137, 0]));
    k.paint('dark');
    for (let i = 0; i < 4; i++) k.both((s) => k.box(0.035, 0.012, 0.003, 0.001, [0.37 + i * 0.055, 0.042, s * 0.034]));
    k.both((s) => k.box(0.02, 0.026, 0.004, 0.001, [0.87, 0.042, s * 0.0355]).box(0.02, 0.026, 0.004, 0.001, [0.915, 0.042, s * 0.0355]));
    k.paint('phosphate').bar([[0.058, -0.006, 0], [0.056, -0.034, 0], [0.012, -0.036, 0], [0.004, -0.012, 0]], 0.0034, 6).bar([[0.034, 0, 0], [0.036, -0.014, 0], [0.031, -0.026, 0]], 0.003, 5);
    k.box(0.05, 0.03, 0.05, 0.005, [0.6, 0.012, 0]).both((s) => k.bar([[0.6, 0.0, s * 0.022], [0.62, -0.22, s * 0.1], [0.622, -0.25, s * 0.106]], 0.0085, 6).box(0.05, 0.014, 0.03, 0.004, [0.623, -0.254, s * 0.107]));
    k.outside(() => k.paint('webbing').bar([[0.5, 0.01, -0.03], [0.24, -0.09, -0.06], [0.0, -0.14, -0.07], [-0.24, -0.03, -0.022]], 0.008, 5));
  });
}

/** What an FPV drone is flown with: a box with two sticks and an aerial. The origin is its middle, held at both sides. */
export function controller(k: Kit): void {
  k.paint('polymer').box(0.13, 0.05, 0.2, 0.012);
  k.mid(() => {
    k.paint('glass').box(0.035, 0.006, 0.09, 0, [-0.035, 0.027, 0]);
    k.paint('steel').both((s) => k.bar([[0.015, 0.024, s * 0.055], [0.022, 0.055, s * 0.055]], 0.006, 5));
  });
  k.paint('dark').bar([[0.06, 0.02, 0.05], [0.1, 0.2, 0.05]], 0.007, 5);
}
