/** What soldiers wear over their uniform: vests, packs and helmets, a set for each army. */

import type { Army } from '../armies';
import type { Kit, P3, PaintName } from '../kit';
import { oval, wrap } from './cloth';

export interface Outfit {
  army: Army;
  /** 1 = regular; thicker limbs and torso for the armoured guard. */
  bulk: number;
  helmet: 'combat' | 'boonie' | 'shield' | 'goggles';
  pack: 'assault' | 'rockets' | 'tools' | 'ammo' | 'drones' | 'none';
  vest: 'carrier' | 'hivis' | 'plates' | 'cape';
  weapon: (k: Kit, army: Army) => void;
}

/** What tells the armies' infantry apart, besides camouflage and rifle. */
interface Style {
  /** Straps, pouches and plate cover; gloves; what covers neck and face. */
  gear: PaintName;
  gloves: PaintName;
  mask: PaintName;
  lens: PaintName;
  knees: PaintName;
}
export const STYLE: Readonly<Record<Army, Style>> = {
  usa: { gear: 'tan', gloves: 'gloveTan', mask: 'gloveTan', lens: 'glass', knees: 'tan' },
  united_kingdom: { gear: 'webbing', gloves: 'glove', mask: 'webbing', lens: 'lens', knees: 'webbing' },
  russia: { gear: 'olive', gloves: 'boot2', mask: 'dark', lens: 'lens', knees: 'dark' },
  china: { gear: 'webbing', gloves: 'boot2', mask: 'dark', lens: 'glass', knees: 'olive' },
  iran: { gear: 'leather', gloves: 'glove', mask: 'scarf', lens: 'glass', knees: 'webbing' },
};

export function vest(k: Kit, o: Outfit): void {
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
  const { gear } = STYLE[o.army];
  const plate = heavy ? 'camo' : hivis ? 'team' : o.army === 'russia' || o.army === 'china' ? 'cloth' : gear;
  // Front and back plates, cummerbund, shoulder straps.
  k.paint(plate);
  wrap(k, 0.004, 0, 1.11, 1.425, 0.128 * b, 0.19 * b, -50, 50, heavy ? 0.045 : 0.026, 0.95);
  wrap(k, 0.004, 0, 1.11, 1.44, 0.128 * b, 0.19 * b, 128, 232, heavy ? 0.045 : 0.026, 0.95);
  k.mid(() => {
    k.paint(hivis ? 'webbing' : plate === 'camo' ? 'webbing' : plate).loft([1.09, 1.1, 1.22, 1.23].map((y, i) => oval(k, 0.003, y, 0, (i % 3 ? 0.137 : 0.128) * b, (i % 3 ? 0.187 : 0.178) * b, 18)));
    k.both((s) => k.loft(([[front + 0.004, 1.37], [front - 0.018, 1.45], [0.045, 1.497], [-0.045, 1.5], [-front + 0.004, 1.455], [-front - 0.012, 1.38]] as const).map(([x, y], i): P3[] => {
      const [ox, oy] = [(i - 2.5) * -0.006, i === 0 || i === 5 ? 0.004 : 0.014];
      return [[x, y, s * 0.1 - 0.03], [x, y, s * 0.1 + 0.03], [x + ox, y + oy, s * 0.1 + 0.03], [x + ox, y + oy, s * 0.1 - 0.03]];
    }), { smooth: true }));
    if (heavy) {
      // Layered abdomen and collar.
      k.paint('camo').box(0.06, 0.1, 0.24, 0.02, [front - 0.005, 1.08, 0]);
      k.loft([1.44, 1.45, 1.52, 1.53].map((y, i) => oval(k, -0.005, y, 0, (i % 3 ? 0.115 : 0.105), (i % 3 ? 0.135 : 0.125), 16)));
      k.box(0.05, 0.11, 0.08, 0.02, [0.04, 0.9, 0.17]).box(0.05, 0.11, 0.08, 0.02, [0.04, 0.9, -0.17]);
    }
  });
  k.mid(() => {
    if (!heavy) {
      // Magazine pouches, radio, admin pouch, medical kit.
      pouches(k, o.army, front);
      k.paint(gear);
      k.fine(() => {
        k.box(0.03, 0.075, 0.13, 0.01, [front + 0.036, 1.32, 0.02]);
        for (let i = 0; i < 2; i++) wrap(k, 0.004, 0, 1.262 + i * 0.13, 1.272 + i * 0.13, 0.153 * b, 0.215 * b, -46, 46, 0.004);
      });
      k.paint('dark').box(0.045, 0.15, 0.065, 0.012, [0.07, 1.19, -0.2 * b]);
      k.bar([[0.07, 1.26, -0.2 * b], [0.05, 1.5, -0.215 * b]], 0.005, 4);
      k.paint(gear).box(0.09, 0.12, 0.05, 0.015, [-0.02, 1.15, 0.2 * b]);
      if (!hivis) over(k, o.army, b);
    }
    k.fine(() => {
      if (hivis) {
        k.paint('white').box(0.006, 0.03, 0.26, 0, [front + 0.026, 1.36, 0]).box(0.006, 0.03, 0.27, 0, [-front - 0.024, 1.36, 0]);
      }
      // Sling, hose, chest light.
      k.paint('dark').bar([[front + 0.02, 1.42, -0.12], [front + 0.047, 1.38, -0.05], [front + 0.06, 1.28, 0.05], [0.13, 1.15, 0.165]], 0.009, 5);
      k.paint('tan').bar([[-0.1, 1.42, -0.09], [0.0, 1.5, -0.1], [0.1, 1.42, -0.09]], 0.009, 5);
    });
  });
  const back = -front - 0.03;
  if (o.pack === 'assault') {
    PACKS[o.army](k, back);
  } else if (o.pack === 'rockets') {
    k.paint('canvas').box(0.12, 0.34, 0.25, 0.04, [back - 0.05, 1.24, 0]);
    k.both((s) => {
      // On his left a second missile for the tube; on his right the long thin tube against aircraft, over his shoulder.
      const [r, long, y] = s < 0 ? [0.062, 0.7, 1.31] : [0.038, 1.02, 1.39];
      const z = s * 0.078;
      k.paint(s < 0 ? 'issue' : 'olive').cyl(r, long, 'y', 14, [back - 0.12, y, z]);
      k.mid(() => {
        k.paint('dark');
        for (const e of [-1, 1]) k.cyl(r + 0.007, 0.05, 'y', 14, [back - 0.12, y + e * (long / 2 - 0.02), z]);
        if (s > 0) k.box(0.05, 0.2, 0.05, 0.01, [back - 0.17, 1.62, z]);
      });
      k.paint('team').cyl(r + 0.003, 0.12, 'y', 12, [back - 0.12, 1.5, z]);
    });
  } else if (o.pack === 'tools') {
    k.paint('stripe').box(0.15, 0.36, 0.28, 0.03, [back - 0.07, 1.25, 0]);
    k.mid(() => {
      k.paint('dark').box(0.02, 0.04, 0.28, 0.005, [back - 0.15, 1.33, 0]).box(0.02, 0.04, 0.28, 0.005, [back - 0.15, 1.16, 0]);
      k.paint('steel').cyl(0.018, 0.66, 'y', 8, [back - 0.08, 1.42, 0.16]).cyl(0.018, 0.6, 'y', 8, [back - 0.03, 1.4, 0.16]);
      k.box(0.05, 0.05, 0.05, 0.01, [back - 0.08, 1.76, 0.16]);
      k.paint('rust').torus(0.1, 0.018, 'z', [back - 0.07, 1.23, -0.165], 18);
      k.paint('wood').cyl(0.016, 0.7, 'y', 8, [back - 0.1, 1.42, -0.1]);
    });
  } else if (o.pack === 'drones') {
    // A hard case for the drones, and an aerial that stands over everybody.
    k.paint('dark').box(0.2, 0.46, 0.4, 0.03, [back - 0.11, 1.22, 0]);
    k.paint('steel').bar([[back - 0.1, 1.42, 0.15], [back - 0.13, 2.25, 0.15]], 0.012, 5);
    k.paint('team').box(0.012, 0.16, 0.3, 0, [back - 0.216, 1.3, 0]).box(0.16, 0.012, 0.3, 0, [back - 0.11, 1.457, 0]);
    k.paint('teamLight').ellipsoid(0.035, 0.035, 0.035, [back - 0.13, 2.27, 0.15], 6);
    k.mid(() => {
      k.paint('steel').both((s) => k.box(0.03, 0.05, 0.05, 0.006, [back - 0.215, 1.12, s * 0.12]));
      // A folded drone strapped to the top.
      k.paint('polymer').at([back - 0.11, 1.5, -0.04], () => k.box(0.05, 0.025, 0.34, 0, [0, 0, 0]).box(0.12, 0.04, 0.07, 0.01));
    });
  } else if (o.pack === 'ammo') {
    k.paint('camo').box(0.2, 0.44, 0.36, 0.04, [back - 0.1, 1.22, 0]);
    k.mid(() => {
      // Full drums at both sides, and a strap across.
      k.both((s) => k.paint('olive').cyl(0.088, 0.075, 'z', 20, [back - 0.1, 1.14, s * 0.22]).paint('phosphate').cyl(0.024, 0.09, 'z', 12, [back - 0.1, 1.14, s * 0.22]));
      k.paint('dark').box(0.05, 0.26, 0.26, 0.02, [back - 0.21, 1.22, 0]);
    });
    k.paint('team').box(0.012, 0.14, 0.28, 0, [back - (k.lod === 2 ? 0.205 : 0.24), 1.32, 0]);
    k.box(0.14, 0.012, 0.28, 0, [back - 0.1, 1.445, 0]);
  }
  k.mid(() => k.paint('teamLight').ellipsoid(0.016, 0.02, 0.016, [back + 0.0, 1.5, -0.1], 8));
}

/** Magazine pouches across the front. */
function pouches(k: Kit, army: Army, front: number): void {
  k.paint(STYLE[army].gear);
  if (army === 'iran') {
    // Three long pouches for curved magazines, low on a harness with crossed straps.
    for (let i = 0; i < 3; i++) k.at([front + 0.046 - Math.abs(i - 1) * 0.014, 1.125, (i - 1) * 0.092], () => k.box(0.05, 0.21, 0.08, 0.014).box(0.056, 0.07, 0.084, 0.012, [0.002, 0.075, 0]), 0, (1 - i) * 0.26, 0.06);
    k.fine(() => k.both((s) => k.bar([[front + 0.02, 1.2, s * 0.13], [front + 0.032, 1.32, s * 0.02], [front - 0.01, 1.45, -s * 0.1]], 0.011, 5)));
    return;
  }
  const n = army === 'russia' ? 4 : 3;
  const [w, h] = n === 4 ? [0.06, 0.165] : [0.074, 0.14];
  for (let i = 0; i < n; i++) {
    const at = i - (n - 1) / 2;
    k.at([front + 0.042 - Math.abs(at) * 0.012, 1.155, at * (w + 0.01)], () => k.box(0.042, h, w, 0.012).box(0.05, 0.035, w + 0.004, 0.01, [0.001, h / 2 - 0.008, 0]), 0, -at * 0.24, 0);
  }
  if (army === 'china') k.fine(() => {
    // Rows of webbing over a smooth plate.
    for (let i = 0; i < 4; i++) wrap(k, 0.004, 0, 1.25 + i * 0.038, 1.264 + i * 0.038, front + 0.025, 0.21, -40, 40, 0.004);
  });
}

/** What else an army wears over its vest. */
function over(k: Kit, army: Army, b: number): void {
  if (army === 'united_kingdom') {
    // The tails of a smock hang below the vest, with pouches on the belt round the hips.
    k.paint('cloth').loft([[1.1, 0.122, 0.17], [1.0, 0.134, 0.18], [0.9, 0.146, 0.192], [0.82, 0.152, 0.197], [0.822, 0.142, 0.187]].map(([y, rx, rz]) => oval(k, -0.004, y, 0, rx * b, rz * b, 18, 0.035)), { smooth: true });
    k.paint('webbing').both((s) => k.box(0.12, 0.13, 0.055, 0.018, [-0.02, 0.96, s * 0.205]).box(0.06, 0.13, 0.1, 0.018, [-0.15, 0.96, s * 0.075]));
  } else if (army === 'russia') {
    // High collar, shoulder caps and a flap over the groin.
    k.paint('cloth').loft([1.45, 1.46, 1.545, 1.555].map((y, i) => oval(k, -0.012, y, 0, i % 3 ? 0.118 : 0.108, i % 3 ? 0.134 : 0.124, 16)));
    k.loft([[0.02, 1.08, 0.13], [0.03, 1.0, 0.12], [0.028, 0.88, 0.075], [0.022, 0.84, 0.03]].map(([x, y, w]): P3[] => [[0.108 + x, y, -w], [0.124 + x, y, -w * 0.96], [0.124 + x, y, w * 0.96], [0.108 + x, y, w]]), { smooth: true });
    k.fine(() => k.paint('olive').both((s) => k.cyl(0.021, 0.075, 'y', 10, [0.15, 1.3, s * 0.12]).cyl(0.021, 0.075, 'y', 10, [0.142, 1.3, s * 0.165])));
  } else if (army === 'china') {
    k.paint('cloth').both((s) => k.at([-0.006, 1.468, s * 0.192], () => k.box(0.15, 0.022, 0.1, 0.01).box(0.13, 0.02, 0.05, 0.008, [0, -0.03, s * 0.06]), s * 0.5, 0, 0));
  } else if (army === 'usa') {
    k.fine(() => {
      k.paint('polymer').box(0.02, 0.11, 0.055, 0.006, [0.165, 1.35, -0.075]).paint('tan').box(0.03, 0.05, 0.03, 0.006, [0.158, 1.36, 0.1]);
      k.both((s) => k.cyl(0.016, 0.1, 'y', 10, [0.02, 1.18, s * 0.21]));
    });
  }
}

/** The pack of a rifleman; `back` is the back of his vest. A patch in the player's colour goes on each, behind and on top. */
const PACKS: Readonly<Record<Army, (k: Kit, back: number) => void>> = {
  usa(k, back) {
    // Low and square, a hydration bladder's hose, a rolled mat under it.
    k.paint('tan').box(0.12, 0.34, 0.27, 0.035, [back - 0.055, 1.28, 0]);
    k.mid(() => {
      k.box(0.05, 0.12, 0.21, 0.02, [back - 0.135, 1.19, 0]).box(0.05, 0.1, 0.21, 0.02, [back - 0.13, 1.35, 0]);
      k.fine(() => {
        for (let i = 0; i < 4; i++) k.box(0.004, 0.012, 0.25, 0.001, [back - 0.118, 1.15 + i * 0.075, 0]);
        k.paint('webbing').both((s) => k.box(0.1, 0.18, 0.05, 0.015, [back - 0.05, 1.21, s * 0.15]));
      });
    });
    patch(k, back - 0.165, 1.35, [0.075, 0.13], back - 0.055, 1.452);
  },
  united_kingdom(k, back) {
    // A tall bergen with full side pouches, a lid and a mat strapped across the top.
    k.paint('canvas').box(0.17, 0.42, 0.26, 0.05, [back - 0.08, 1.29, 0]);
    k.box(0.12, 0.27, 0.09, 0.03, [back - 0.075, 1.21, 0.165]).box(0.12, 0.27, 0.09, 0.03, [back - 0.075, 1.21, -0.165]);
    k.mid(() => {
      k.box(0.18, 0.07, 0.28, 0.025, [back - 0.082, 1.5, 0]);
      k.paint('olive').cyl(0.052, 0.4, 'z', 12, [back - 0.08, 1.575, 0]);
      k.fine(() => k.paint('leather').both((s) => k.box(0.004, 0.32, 0.018, 0, [back - 0.167, 1.32, s * 0.075]).torus(0.054, 0.006, 'z', [back - 0.08, 1.575, s * 0.12], 12)));
    });
    patch(k, back - 0.17, 1.33, [0.12, 0.12], back - 0.08, k.lod === 2 ? 1.505 : 1.627);
  },
  russia(k, back) {
    // A round sack, a mess tin on it, and a folded spade.
    k.paint('canvas').ellipsoid(0.115, 0.21, 0.155, [back - 0.07, 1.27, 0], 14);
    k.mid(() => {
      k.paint('olive').cyl(0.062, 0.07, 'x', 14, [back - 0.2, 1.21, 0]);
      k.fine(() => {
        k.paint('leather').bar([[back - 0.02, 1.47, 0.05], [back - 0.15, 1.4, 0.05], [back - 0.18, 1.25, 0.055]], 0.007, 5).bar([[back - 0.02, 1.47, -0.05], [back - 0.15, 1.4, -0.05], [back - 0.18, 1.25, -0.055]], 0.007, 5);
        k.paint('walnut').cyl(0.013, 0.36, 'y', 8, [back - 0.07, 1.16, 0.17]).paint('phosphate').box(0.02, 0.17, 0.12, 0.008, [back - 0.07, 1.03, 0.175]);
      });
    });
    patch(k, back - 0.181, 1.36, [0.09, 0.13], back - 0.07, 1.483);
  },
  china(k, back) {
    // A hard-edged frame pack with a radio in its lid and the aerial beside it.
    k.paint('camo').box(0.16, 0.4, 0.3, 0.02, [back - 0.075, 1.29, 0]);
    k.mid(() => {
      k.paint('olive').box(0.12, 0.085, 0.26, 0.012, [back - 0.075, 1.53, 0]);
      k.paint('dark').bar([[back - 0.03, 1.55, 0.115], [back - 0.05, 1.86, 0.12], [back - 0.09, 2.08, 0.125]], 0.0055, 5, 0.003);
      k.fine(() => {
        k.paint('phosphate').both((s) => k.bar([[back - 0.16, 1.08, s * 0.13], [back - 0.165, 1.5, s * 0.13]], 0.009, 6));
        k.paint('webbing').box(0.05, 0.16, 0.2, 0.015, [back - 0.175, 1.18, 0]);
      });
    });
    patch(k, back - 0.158, 1.38, [0.11, 0.17], back - 0.075, k.lod === 2 ? 1.492 : 1.576);
  },
  iran(k, back) {
    // A small pack with a blanket rolled round it like a horseshoe.
    k.paint('canvas').box(0.11, 0.25, 0.22, 0.04, [back - 0.05, 1.24, 0]);
    k.paint('scarf').bar([[back - 0.06, 1.08, 0.165], [back - 0.075, 1.3, 0.168], [back - 0.075, 1.42, 0.11], [back - 0.075, 1.455, 0], [back - 0.075, 1.42, -0.11], [back - 0.075, 1.3, -0.168], [back - 0.06, 1.08, -0.165]], 0.048, 10);
    k.fine(() => {
      k.paint('leather').torus(0.051, 0.007, 'z', [back - 0.075, 1.455, 0], 12);
      k.paint('olive').ellipsoid(0.05, 0.075, 0.07, [back - 0.09, 1.03, 0.09], 12);
    });
    patch(k, back - 0.107, 1.25, [0.11, 0.13], back - 0.075, 1.506);
  },
};

/** Player's colour behind the pack at (x, y), `size` high and wide, and on top of it. */
function patch(k: Kit, x: number, y: number, size: readonly [number, number], topX: number, topY: number): void {
  k.paint('team').box(0.012, size[0], size[1], 0, [x, y, 0]);
  k.box(0.09, 0.012, 0.2, 0, [topX, topY, 0]);
}

export function head(k: Kit, o: Outfit): void {
  const y = 1.635;
  const shield = o.helmet === 'shield';
  const { mask, lens } = shield ? STYLE.china : STYLE[o.army];
  // A knitted mask over everything but the eyes, and those behind a lens.
  k.mid(() => {
    k.paint(mask).ellipsoid(0.09, 0.122, 0.077, [0.008, y, 0], 18);
    if (shield) return;
    k.fine(() => k.ellipsoid(0.034, 0.04, 0.042, [0.064, y - 0.064, 0], 12).loft([[0.105, 0.018, 0.008], [0.119, -0.018, 0.017], [0.106, -0.036, 0.02]].map(([x, up, w]): P3[] => [[x - 0.03, y + up, -w * 1.5], [x, y + up, -w * 0.5], [x, y + up, w * 0.5], [x - 0.03, y + up, w * 1.5]]), { smooth: true }));
    k.paint('dark');
    wrap(k, 0.008, 0, y - 0.013, y + 0.047, 0.088, 0.079, -80, 80, 0.012);
    k.paint(lens);
    wrap(k, 0.008, 0, y - 0.006, y + 0.04, 0.097, 0.086, -62, 62, 0.009);
  });
  if (o.helmet === 'goggles') {
    // A cap, and a box over the eyes that shows what the drone sees. It is all he sees.
    k.paint('cloth').ellipsoid(0.112, 0.1, 0.1, [-0.008, y + 0.055, 0], 14);
    k.paint('dark').box(0.11, 0.105, 0.185, 0.018, [0.125, y + 0.008, 0]).box(0.24, 0.03, 0.205, 0, [0, y + 0.012, 0]);
    k.paint('team').box(0.17, 0.012, 0.17, 0, [-0.01, y + 0.152, 0]);
    k.mid(() => {
      k.paint('teamLight').box(0.006, 0.014, 0.12, 0, [0.182, y + 0.036, 0]);
      k.paint('dark').both((s) => k.bar([[0.12, y + 0.055, s * 0.08], [0.11, y + 0.17, s * 0.1]], 0.007, 5));
    });
    return;
  }
  if (o.helmet === 'boonie') {
    k.paint('cloth').lathe([[0.205, -0.012], [0.21, -0.004], [0.12, 0.018], [0.108, 0.085], [0.095, 0.1], [0.01, 0.106]], 'y', 22, [0, y + 0.055, 0]);
    k.mid(() => k.paint('team').lathe([[0.121, 0.018], [0.119, 0.048], [0.112, 0.048], [0.114, 0.018]], 'y', 22, [0, y + 0.055, 0], true));
    k.fine(() => {
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        k.at([Math.cos(a) * 0.17, y + 0.045, Math.sin(a) * 0.17], () => k.paint(i % 3 ? 'cloth' : 'canvas').box(0.008, 0.07, 0.03, 0, [0, -0.03, 0]), 0, -a, 0.35);
      }
    });
    k.far(() => k.paint('team').box(0.13, 0.012, 0.13, 0, [0, y + 0.165, 0]));
    return;
  }
  const shell = o.pack === 'tools' ? 'white' : 'cloth';
  k.paint(shell);
  if (k.lod === 2) return void k.ellipsoid(0.14, 0.15, 0.125, [0, y + 0.02, 0], 14).paint('team').box(0.2, 0.03, 0.15, 0, [0, y + 0.16, 0]);
  if (!shield) return combatHelmet(k, o, y, shell);
  const [long, wide] = [0.146, 0.13];
  dome(k, y, long, wide, -0.03, 78);
  colours(k, y, long, wide);
  k.paint('dark');
  k.both((s) => k.ellipsoid(0.034, 0.042, 0.02, [0.0, y - 0.018, s * 0.088], 12));
  k.paint('glass').ellipsoid(0.128, 0.105, 0.112, [0.018, y - 0.012, 0], 18, 0.12, 0.7);
  k.fine(() => k.paint('camo').torus(0.13, 0.012, 'y', [0.0, y + 0.03, 0], 24));
}

/** Half a helmet and the skirt that comes down from `ears` degrees off the front, `low` below the middle of the head. `flare` > 0: its rim stands out. */
function dome(k: Kit, y: number, long: number, wide: number, low: number, ears: number, flare = 0): void {
  k.ellipsoid(long, 0.118, wide, [-0.006, y + 0.05, 0], 22, 0.47, 1);
  wrap(k, -0.006, 0, y + low, y + 0.052, long - 0.008 + flare, wide - 0.008 + flare, ears, 360 - ears, 0.01, 0.98 - flare / long);
}

/** An elastic band round the shell and a stripe over the crown, in the player's colour. */
function colours(k: Kit, y: number, long: number, wide: number): void {
  k.paint('team');
  wrap(k, -0.006, 0, y + 0.066, y + 0.09, long - 0.003, wide - 0.003, 0, 360, 0.004, 0.965);
  k.scaled([1, 0.118 / long, 1], () => k.arch(-0.006, (y + 0.05) / (0.118 / long), long - 0.002, -0.026, 0.026, 30, 150, 0.004));
}

/** A cord or rim round the shell's edge, which drops behind the ears. */
function rim(k: Kit, y: number, long: number, wide: number, low: number, from: number, r = 0.005): void {
  k.bar(Array.from({ length: 25 }, (_, i): P3 => {
    const a = (i / 24) * Math.PI * 2;
    const back = Math.min(1, Math.max(0, (Math.cos((from * Math.PI) / 180) + 0.12 - Math.cos(a)) / 0.24));
    return [-0.006 + Math.cos(a) * (long - 0.001), y + 0.042 + back * (low - 0.041), Math.sin(a) * (wide - 0.001)];
  }), r, 5);
}

function combatHelmet(k: Kit, o: Outfit, y: number, shell: PaintName): void {
  const builder = o.pack === 'tools';
  const strap = () => {
    k.paint('dark').both((s) => k.bar([[0.03, y, s * 0.092], [0.055, y - 0.08, s * 0.062], [0.075, y - 0.106, 0]], 0.006, 5));
    k.bar([[0.02, y - 0.03, -0.1], [0.07, y - 0.055, -0.085], [0.108, y - 0.062, -0.035]], 0.0045, 5).ellipsoid(0.012, 0.009, 0.014, [0.112, y - 0.062, -0.026], 8);
  };
  /** The mount for night-vision tubes on the brow, and rails over the ears. */
  const mount = (wide: number) => {
    k.paint('dark').at([0.122, y + 0.095, 0], () => k.box(0.016, 0.045, 0.042, 0.005), 0, 0, 0.45);
    k.both((s) => k.box(0.09, 0.016, 0.01, 0.003, [0, y + 0.045, s * (wide - 0.001)]));
  };
  switch (o.army) {
    case 'usa': {
      // Cut high over big ear cups, night-vision tubes swung up on the brow.
      const [long, wide] = [0.137, 0.119];
      dome(k, y, long, wide, -0.012, 128);
      colours(k, y, long, wide);
      k.paint('sand').both((s) => k.ellipsoid(0.042, 0.05, 0.03, [-0.002, y - 0.01, s * 0.092], 14).box(0.05, 0.012, 0.012, 0.004, [0.0, y + 0.046, s * 0.118]));
      k.fine(() => {
        k.paint('dark');
        rim(k, y, long, wide, -0.012, 128);
        strap();
        mount(wide);
        if (builder) return headband(k, y);
        k.both((s) => k.at([0.128, y + 0.148, s * 0.03], () => k.cyl(0.0165, 0.065, 'x', 12).cyl(0.02, 0.02, 'x', 12, [0.03, 0, 0]), 0, 0, 0.5));
        k.paint('webbing').box(0.03, 0.055, 0.075, 0.01, [-long, y + 0.05, 0]);
      });
      return;
    }
    case 'united_kingdom': {
      // A netted cover stuck with strips of hessian, goggles strapped over it.
      const [long, wide] = [0.142, 0.126];
      dome(k, y, long, wide, -0.03, 84, 0.004);
      colours(k, y, long, wide);
      k.paint('dark').both((s) => k.ellipsoid(0.034, 0.042, 0.02, [0.0, y - 0.018, s * 0.088], 12));
      k.fine(() => {
        rim(k, y, long + 0.003, wide + 0.003, -0.03, 84, 0.007);
        strap();
        if (builder) return headband(k, y);
        for (let i = 0; i < 38; i++) {
          const [a, up] = [i * 2.39996, 0.12 + 0.72 * ((i * 0.618) % 1)];
          const c = Math.cos(up * 1.45);
          k.at([-0.006 + Math.cos(a) * long * c, y + 0.05 + Math.sin(up * 1.45) * 0.118, Math.sin(a) * wide * c], () => k.paint(i % 3 === 0 ? 'canvas' : i % 3 === 1 ? 'olive' : 'cloth').box(0.012, 0.03 + (i % 4) * 0.006, 0.02, 0.003, [0.002, -0.008, 0]), 0, -a, 0.35 + up);
        }
        k.paint('dark');
        wrap(k, -0.002, 0, y + 0.078, y + 0.112, long - 0.008, wide - 0.012, -58, 58, 0.018, 0.93);
        k.paint('lens');
        wrap(k, 0.002, 0, y + 0.083, y + 0.107, long + 0.007, wide + 0.002, -46, 46, 0.006, 0.94);
      });
      return;
    }
    case 'russia': {
      // Round and deep, a cloth cover drawn tight, flaps over the ears, a hood behind.
      const [long, wide] = [0.145, 0.13];
      dome(k, y, long, wide, -0.05, 66);
      colours(k, y, long, wide);
      k.paint(shell).both((s) => k.ellipsoid(0.05, 0.062, 0.022, [-0.004, y - 0.018, s * 0.103], 12));
      k.fine(() => {
        k.paint('olive');
        rim(k, y, long + 0.001, wide + 0.001, -0.05, 66, 0.006);
        strap();
        if (builder) return headband(k, y);
        k.paint('olive').bar(Array.from({ length: 13 }, (_, i): P3 => {
          const a = ((i / 12) * 1.3 - 0.65) * Math.PI;
          return [-0.006 - Math.cos(a) * (long + 0.002), y + 0.02, Math.sin(a) * (wide + 0.002)];
        }), 0.0055, 5);
        k.paint('dark').at([0.132, y + 0.09, 0], () => k.box(0.012, 0.03, 0.034, 0.004), 0, 0, 0.42);
      });
      return;
    }
    case 'china': {
      // A pronounced brow, sides that flare over the ears, a camera and a light on the rails.
      const [long, wide] = [0.14, 0.122];
      dome(k, y, long, wide, -0.034, 72, 0.012);
      wrap(k, -0.006, 0, y + 0.04, y + 0.07, long + 0.012, wide - 0.002, -52, 52, 0.007, 0.9);
      colours(k, y, long, wide);
      k.paint('dark').both((s) => k.ellipsoid(0.034, 0.04, 0.02, [0.0, y - 0.02, s * 0.088], 12));
      k.fine(() => {
        rim(k, y, long + 0.012, wide + 0.01, -0.034, 72);
        strap();
        if (builder) return headband(k, y);
        mount(wide + 0.004);
        k.paint('polymer').box(0.075, 0.03, 0.026, 0.006, [0.03, y + 0.065, 0.132]).paint('glass').cyl(0.011, 0.004, 'x', 12, [0.069, y + 0.065, 0.132]);
        k.paint('polymer').cyl(0.012, 0.055, 'x', 12, [0.035, y + 0.06, -0.13]);
      });
      return;
    }
    case 'iran': {
      // An older, deeper pot under a string net, and a chequered scarf round neck and shoulders.
      const [long, wide] = [0.148, 0.128];
      dome(k, y, long, wide, -0.02, 60, 0.009);
      colours(k, y, long, wide);
      k.paint('scarf').loft([[1.42, 0.12, 0.165], [1.455, 0.128, 0.158], [1.49, 0.122, 0.13], [1.525, 0.11, 0.112], [1.555, 0.092, 0.09]].map(([up, rx, rz], i) => oval(k, 0.004 + (i % 2) * 0.006, up, 0, rx, rz, 16, 0.07)), { smooth: true });
      k.fine(() => {
        k.at([0.12, 1.395, 0.045], () => k.box(0.018, 0.13, 0.09, 0.007), 0.2, 0.1, 0.12);
        k.paint('olive');
        rim(k, y, long + 0.009, wide + 0.009, -0.02, 60, 0.006);
        strap();
        if (builder) return headband(k, y);
        k.paint('webbing');
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI;
          k.bar(Array.from({ length: 9 }, (_, j): P3 => {
            const t = (j / 8) * Math.PI;
            return [-0.006 + Math.cos(t) * Math.cos(a) * (long + 0.002), y + 0.052 + Math.sin(t) * 0.12, Math.cos(t) * Math.sin(a) * (wide + 0.002)];
          }), 0.0028, 4);
        }
        k.torus(0.1, 0.0028, 'y', [-0.006, y + 0.127, 0], 24);
      });
      return;
    }
  }
}

function headband(k: Kit, y: number): void {
  k.paint('dark').torus(0.13, 0.008, 'y', [-0.004, y + 0.06, 0], 24);
  k.paint('headLamp').cyl(0.022, 0.03, 'x', 12, [0.135, y + 0.07, 0]);
}

