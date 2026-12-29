/** Vessels of every army, the river monitor and the transport hovercraft, and what hulls are built from. The origin is on the waterline. */

import type { Kit, P2, P3 } from '../kit';
import { bridge } from './cabins';
import type { UnitModel } from './model';
import { aerial, basket, beacon, grille, hatch, machineGun, sight } from './parts';

export interface Station {
  x: number;
  /** Half width at the deck and at the waterline, deck height. */
  deck: number;
  water: number;
  top: number;
}

/** Hull from stations bow to stern: red below the waterline, grey above, with a deck inside a low bulwark. */
export function vessel(k: Kit, stations: readonly Station[], depth: number, bulwark: number, boot: number): void {
  const list = k.lod === 2 ? stations.filter((_, i) => i % 2 === 0 || i === stations.length - 1) : stations;
  const half = (s: Station, side: number, from: number, to: number): P3[] => {
    const at = (y: number): P3 => {
      const t = y / s.top;
      return [s.x, y, side * (y >= 0 ? s.water + (s.deck - s.water) * t ** 1.4 : s.water * (1 + (y / depth) * 0.75))];
    };
    return [at(from), at(to)];
  };
  const band = (from: (s: Station) => number, to: (s: Station) => number, paint: 'antifoul' | 'boot2' | 'naval') => {
    k.paint(paint).loft(
      list.map((s) => {
        const [l0, l1] = half(s, 1, from(s), to(s));
        const [r0, r1] = half(s, -1, from(s), to(s));
        const [l2, r2] = [half(s, 1, 0, (from(s) + to(s)) / 2)[1], half(s, -1, 0, (from(s) + to(s)) / 2)[1]];
        return [l0, l2, l1, r1, r2, r0];
      }),
    );
  };
  k.mid(() => band(() => -depth, () => -boot, 'antifoul'));
  band(() => -boot, () => boot, 'boot2');
  band(() => boot, (s) => s.top, 'naval');
  k.paint('deck').loft(list.map((s): P3[] => [[s.x - 0.02, s.top - 0.02, s.deck * 0.97], [s.x - 0.02, s.top + 0.02, s.deck * 0.97], [s.x - 0.02, s.top + 0.02, -s.deck * 0.97], [s.x - 0.02, s.top - 0.02, -s.deck * 0.97]]));
  if (bulwark > 0)
    k.mid(() => {
      k.paint('naval').both((side) => {
        for (let i = 0; i + 1 < list.length; i++) {
          const [a, b] = [list[i], list[i + 1]];
          k.plate([[a.x, a.top, side * a.deck], [b.x, b.top, side * b.deck], [b.x, b.top + bulwark, side * b.deck * 1.01], [a.x, a.top + bulwark, side * a.deck * 1.01]], bulwark * 0.12);
        }
      });
    });
}

/** Lifelines along the deck edge. */
export function rails(k: Kit, stations: readonly Station[], from: number, to: number, h: number, r: number): void {
  k.fine(() => {
    k.paint('naval');
    const list = stations.filter((s) => s.x <= from && s.x >= to);
    k.both((side) => {
      for (const y of [h * 0.5, h]) k.bar(list.map((s): P3 => [s.x, s.top + y, side * s.deck * 0.96]), r, 4);
      for (let i = 0; i + 1 < list.length; i++) {
        const [a, b] = [list[i], list[i + 1]];
        const n = Math.max(1, Math.round((a.x - b.x) / (h * 2)));
        for (let j = 0; j < n; j++) {
          const t = j / n;
          const [x, y, z] = [a.x + (b.x - a.x) * t, a.top + (b.top - a.top) * t, side * (a.deck + (b.deck - a.deck) * t) * 0.96];
          k.bar([[x, y, z], [x, y + h, z]], r, 4);
        }
      }
    });
  });
}

/** Strip of bridge windows round the front of a house: `at` gives its outline at a height. */
export function windows(k: Kit, line: readonly P3[], h: number, lean: number, panes: number): void {
  k.outside(() => k.mid(() => {
    k.paint('glass');
    for (let i = 0; i + 1 < line.length; i++) {
      const [a, b] = [line[i], line[i + 1]];
      const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
      const n = k.lod === 0 ? Math.max(1, Math.round((panes * len) / 4)) : 1;
      for (let j = 0; j < n; j++) {
        const at = (t: number, up: number): P3 => [a[0] + (b[0] - a[0]) * t + (up ? lean : 0), a[1] + up, a[2] + (b[2] - a[2]) * t];
        const [t0, t1] = [(j + 0.08) / n, (j + 0.92) / n];
        k.plate([at(t0, 0), at(t1, 0), at(t1, h), at(t0, h)], 0.06);
      }
    }
  }));
}

export const NAVAL_LOOK = { blotch: 2.2, panel: 2.2, panelStrength: 0.45, dust: 0 };

// ---------------------------------------------------------------------------

const MONITOR: Station[] = [
  { x: 12.5, deck: 1.4, water: 0.5, top: 1.5 },
  { x: 11.0, deck: 2.5, water: 1.6, top: 1.35 },
  { x: 8, deck: 3.3, water: 2.7, top: 1.2 },
  { x: 3, deck: 3.6, water: 3.2, top: 1.15 },
  { x: -5, deck: 3.6, water: 3.25, top: 1.1 },
  { x: -10, deck: 3.4, water: 3.1, top: 1.1 },
  { x: -12.5, deck: 3.1, water: 2.8, top: 1.15 },
];

export const riverMonitor: UnitModel = {
  motion: 'ship',
  lob: 0,
  boom: [3.1, 1.1],
  stance: [9, 2],
  swayY: 0.5,
  radius: 13.5,
  scale: 0.078,
  turret: [5.6, 1.6, 0],
  trunnion: [7.2, 2.75, 0],
  elevation: [-6, 60],
  recoil: 0.4,
  kick: 0.8,
  muzzles: [[13.1, 2.75, 0]],
  eye: [0.9, 5.05, 0],
  eyeOn: 'hull',
  look: { ...NAVAL_LOOK, blotch: 1.7 },
  wake: [[12.2, 0, 0], [-12.5, 0, 0]],
  build(k) {
    vessel(k, MONITOR, 1.0, 0.3, 0.14);
    bridge(k, riverMonitor.eye, riverMonitor.scale, 1.3);
    rails(k, MONITOR, 3, -12.5, 0.9, 0.025);
    // Armoured belt.
    k.paint('camo').both((s) => {
      for (let i = 0; i < (k.lod === 2 ? 1 : 6); i++) k.box(k.lod === 2 ? 14 : 2.25, 0.85, 0.16, 0.04, [k.lod === 2 ? -0.7 : 5.0 - i * 2.35, 0.75, s * 3.6]);
    });
    k.on('turret', [5.6, 1.6, 0], () => {
      k.paint('navalDark').cyl(1.9, 0.45, 'y', 28, [5.6, 1.4, 0]);
      const low: P2[] = [[8.1, 0.7], [8.1, -0.7], [6.8, -2.0], [4.3, -2.1], [2.9, -1.4], [2.9, 1.4], [4.3, 2.1], [6.8, 2.0]];
      const top: P2[] = [[7.0, 0.65], [7.0, -0.65], [6.2, -1.45], [4.4, -1.55], [3.2, -1.1], [3.2, 1.1], [4.4, 1.55], [6.2, 1.45]];
      k.paint('camo').stack([{ y: 1.62, ring: low }, { y: 2.3, ring: low }, { y: 3.35, ring: top }], 0.06);
      hatch(k, 5.0, 3.35, 0.75, 0.42, 7);
      hatch(k.paint('camo'), 5.0, 3.35, -0.75, 0.4, 3);
      k.mid(() => k.paint('gun').cyl(0.05, 0.4, 'y', 10, [5.3, 3.52, 0.75]));
      machineGun(k, [5.3, 3.95, 0.75], 2.1);
      sight(k, [6.3, 3.3, -0.6], 0.6, 0.45, 0.5);
      basket(k, [[3.2, 2.2, 1.5], [2.3, 2.2, 1.2], [2.3, 2.2, -1.2], [3.2, 2.2, -1.5]], 0.6);
      k.paint('team').box(0.5, 0.02, 2.2, 0, [3.95, 3.36, 0]);
    });
    k.on('mount', [0, 0, 0], () => k.paint('camo').box(1.0, 0.8, 1.2, 0.12, [7.7, 2.75, 0]).cyl(0.3, 0.8, 'x', 16, [8.5, 2.75, 0], 0.22));
    k.on('barrel', [0, 0, 0], () => {
      k.paint('base').cyl(0.17, 2.6, 'x', 14, [9.9, 2.75, 0], 0.15).cyl(0.13, 1.8, 'x', 14, [11.9, 2.75, 0]);
      k.mid(() => k.cyl(0.22, 0.8, 'x', 14, [10.9, 2.75, 0]).paint('gun').pipe(0.2, 0.1, 0.5, 'x', 14, [12.85, 2.75, 0]));
    });
    // Low armoured house and conning tower.
    const house: P2[] = [[1.6, 1.4], [1.6, -1.4], [0.6, -2.5], [-7.2, -2.6], [-7.8, -2.0], [-7.8, 2.0], [-7.2, 2.6], [0.6, 2.5]];
    k.paint('camo').stack([{ y: 1.1, ring: house }, { y: 2.2, ring: house }, { y: 3.0, ring: house.map(([x, z]): P2 => [x * 0.93 - 0.2, z * 0.85]) }], 0.06);
    const tower: P2[] = [[0.7, 0.9], [0.7, -0.9], [-0.1, -1.6], [-2.8, -1.6], [-2.8, 1.6], [-0.1, 1.6]];
    k.stack([{ y: 3.0, ring: tower }, { y: 4.1, ring: tower }, { y: 5.0, ring: tower.map(([x, z]): P2 => [x * 0.8 - 0.2, z * 0.86]) }], 0.06);
    windows(k, [[0.72, 4.15, -0.8], [0.72, 4.15, 0.8]], 0.45, -0.18, 5);
    k.both((s) => windows(k, [[0.6, 4.15, s * 1.0], [-0.1, 4.15, s * 1.62]], 0.45, -0.1, 5));
    k.both((s) => windows(k, [[-0.4, 4.15, s * 1.63], [-2.4, 4.15, s * 1.63]], 0.42, 0, 5));
    k.mid(() => {
      k.both((s) => {
        k.paint('navalDark').box(0.8, 1.1, 0.06, 0.03, [-3.2, 1.75, s * 2.57]);
        k.fine(() => {
          for (let i = 0; i < 5; i++) k.paint('dark').box(0.3, 0.14, 0.05, 0.01, [-1.0 - i * 1.3, 1.95, s * 2.58]);
          k.paint('yellow').torus(0.34, 0.08, 'z', [-6.4, 1.8, s * 2.63], 18);
        });
        k.paint('rust').cyl(0.22, 1.5, 'y', 14, [-6.6, 3.6, s * 1.2]);
        k.paint('camo').cyl(0.75, 0.6, 'y', 18, [-9.6, 1.4, s * 1.7]);
        machineGun(k, [-9.5, 2.15, s * 1.7], 2.2);
        k.paint('camo').plate([[-9.0, 1.8, s * 1.7 - 0.5], [-9.0, 1.8, s * 1.7 + 0.5], [-9.1, 2.6, s * 1.7 + 0.4], [-9.1, 2.6, s * 1.7 - 0.4]], 0.05);
      });
      grille(k, [-5.4, 3.02, 0], 1.8, 1.6, 9);
      k.paint('naval').cyl(0.12, 2.8, 'y', 10, [-2.0, 6.3, 0]);
      k.on('radar', [-2.0, 7.7, 0], () => k.paint('white').box(0.18, 0.2, 1.9, 0.04, [-2.0, 7.8, 0]), 0.045);
      k.paint('white').ellipsoid(0.34, 0.4, 0.34, [-2.5, 5.4, 0.9], 12);
      k.paint('steel').bar([[-12.2, 1.1, 0], [-12.9, 3.7, 0]], 0.04, 6);
      k.paint('team').plate([[-12.4, 2.4, 0], [-12.85, 3.65, 0], [-14.4, 3.5, 0.15], [-14.0, 2.25, -0.1]], 0.02);
    });
    aerial(k, [-2.4, 5.0, -1.0], 3.2);
    k.paint('team').box(1.6, 0.02, 2.2, 0, [-1.3, 5.02, 0]);
    k.both((s) => k.paint('team').box(1.8, 0.5, 0.03, 0, [-6.1, 1.62, s * 2.6]));
    beacon(k, [-2.0, 7.9, 0], 3.2);
  },
};

// ---------------------------------------------------------------------------

export const hoverTransport: UnitModel = {
  scale: 0.082,
  motion: 'hover',
  turret: null,
  trunnion: [0, 3, 0],
  elevation: [0, 0],
  lob: 0,
  recoil: 0,
  kick: 0,
  muzzles: [],
  eye: [5.2, 6.1, 4.6],
  eyeOn: 'hull',
  boom: [3.5, 1.35],
  stance: [10, 5.5],
  swayY: 1,
  radius: 14.5,
  look: { ...NAVAL_LOOK, panel: 1.9 },
  wake: [[12.5, 0, 0], [-12.5, 0, 0]],
  build(k) {
    bridge(k, hoverTransport.eye, hoverTransport.scale, 0.95);
    // Rubber skirt: bulged bag with finger segments.
    const plan = (g: number): P2[] => [[12.6 + g, 3.4], [12.6 + g, -3.4], [10.6 + g, -6.2 - g], [-11.4 - g, -6.4 - g], [-12.4 - g, -5.2], [-12.4 - g, 5.2], [-11.4 - g, 6.4 + g], [10.6 + g, 6.2 + g]];
    k.paint('rubber').loft([[-0.0, -0.5], [0.45, 0.15], [1.1, 0.35], [1.7, 0.05]].map(([y, g]) => plan(g).map(([x, z]): P3 => [x, y, z])), { smooth: true });
    k.fine(() => {
      const ring = plan(0.1);
      ring.forEach((a, i) => {
        const b = ring[(i + 1) % ring.length];
        const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.75);
        for (let j = 0; j < n; j++) {
          const t = (j + 0.5) / n;
          k.at([a[0] + (b[0] - a[0]) * t, 0.36, a[1] + (b[1] - a[1]) * t], () => k.ellipsoid(0.34, 0.46, 0.34, [0, 0, 0], 8));
        }
      });
    });
    k.paint('naval').stack([{ y: 1.6, ring: plan(-0.25) }, { y: 2.2, ring: plan(-0.4) }], 0.05);
    k.paint('deck').box(21.5, 0.06, 6.6, 0, [0.4, 2.22, 0]);
    // Side structures: cabins forward, engine rooms aft.
    k.both((s) => {
      const side = (x0: number, x1: number): P2[] => [[x0, s * 3.5], [x0 - 0.5, s * 6.0], [x1, s * 6.0], [x1, s * 3.5]];
      k.paint('naval').stack([{ y: 2.2, ring: side(8.6, -11.0) }, { y: 3.9, ring: side(8.2, -11.0).map(([x, z]): P2 => [x, z * 0.98]) }], 0.07);
      k.mid(() => {
        k.paint('navalDark');
        for (let i = 0; i < 6; i++) k.box(0.16, 1.5, 0.1, 0.02, [6.4 - i * 2.9, 3.0, s * 6.0]);
        k.fine(() => {
          for (let i = 0; i < 5; i++) k.paint('dark').box(1.2, 0.5, 0.05, 0.02, [-0.4 - i * 2.2, 3.3, s * 3.46]);
          k.paint('yellow').box(18, 0.1, 0.04, 0, [-1.4, 2.35, s * 3.47]);
        });
        // Lift fan intakes.
        k.paint('dark').cyl(0.95, 0.06, 'y', 22, [0.6, 3.95, s * 4.75]).cyl(0.95, 0.06, 'y', 22, [-2.6, 3.95, s * 4.75]);
        k.paint('naval').torus(1.0, 0.09, 'y', [0.6, 3.97, s * 4.75], 24).torus(1.0, 0.09, 'y', [-2.6, 3.97, s * 4.75], 24);
        k.fine(() => {
          for (const x of [0.6, -2.6]) for (let i = 0; i < 6; i++) k.at([x, 4.0, s * 4.75], () => k.paint('gun').box(1.8, 0.03, 0.08, 0), 0, (i / 6) * Math.PI, 0);
        });
        // Gas turbine exhaust, bow thruster.
        k.paint('rust').cyl(0.4, 0.8, 'y', 16, [-6.2, 4.2, s * 5.0]);
        k.paint('navalDark').cyl(0.7, 0.9, 'y', 18, [2.6, 4.3, s * 4.75]);
      });
      // Ducted propeller.
      const [px, py, pz] = [-10.6, 5.6, s * 3.9];
      k.paint('naval').lathe([[2.1, 0.8], [2.3, 0.75], [2.36, 0.2], [2.24, -0.9], [2.12, -0.9], [2.06, 0.0], [2.1, 0.8]], 'x', 32, [px, py, pz], true);
      k.on('hull', [0, 0, 0], () => k.paint('naval').box(1.3, 1.5, 0.35, 0.05, [px, 3.6, pz]));
      k.mid(() => {
        k.paint('navalDark').lathe([[0.02, 1.3], [0.32, 0.8], [0.4, 0.1], [0.3, -0.7], [0.02, -0.9]], 'x', 16, [px, py, pz]);
        k.paint('naval');
        for (let i = 0; i < 3; i++) k.at([px + 0.6, py, pz], () => k.box(0.12, 4.3, 0.1, 0.02), (i / 3) * Math.PI, 0, 0);
        // Rudders behind the duct.
        k.paint('team');
        for (const dz of [-0.9, 0.9]) k.box(0.9, 3.9, 0.09, 0.02, [px - 1.5, py, pz + dz]);
        k.paint('naval').both((t) => k.box(1.2, 0.09, 1.98, 0.02, [px - 1.35, py + t * 1.96, pz]));
      });
    });
    k.both((s) => {
      const [px, py, pz] = [-10.6, 5.6, s * 3.9];
      const blades = k.lod === 0 ? 6 : 4;
      k.paint('gun');
      for (let i = 0; i < blades; i++) k.at([px - 0.1, py, pz], () => k.at([0, 1.05, 0], () => k.box(0.08, 1.85, 0.34, 0.02), 0, 0.5, 0), (i / blades) * Math.PI * 2, 0, 0);
      k.mid(() => k.paint('blur').cyl(2.0, 0.01, 'x', 28, [px - 0.12, py, pz], 2.0, 0));
    });
    // Command cabin on the right, loadmaster's on the left.
    const cabin: P2[] = [[7.8, 3.7], [7.8, 5.5], [7.2, 5.9], [3.4, 5.9], [3.4, 3.7]];
    k.paint('naval').stack([{ y: 3.9, ring: cabin }, { y: 5.3, ring: cabin }, { y: 6.5, ring: cabin.map(([x, z]): P2 => [x > 5 ? x - 0.7 : x + 0.1, z < 4 ? z + 0.15 : z - 0.2]) }], 0.06);
    windows(k, [[7.72, 5.45, 3.85], [7.72, 5.45, 5.4]], 0.75, -0.42, 6);
    windows(k, [[6.9, 5.45, 5.93], [3.9, 5.45, 5.93]], 0.7, -0.05, 6);
    windows(k, [[6.9, 5.45, 3.67], [3.9, 5.45, 3.67]], 0.7, -0.05, 6);
    k.paint('naval').box(2.6, 1.6, 1.8, 0.1, [6.4, 4.7, -4.7]);
    windows(k, [[7.72, 4.75, -5.4], [7.72, 4.75, -4.0]], 0.55, 0, 6);
    k.mid(() => {
      k.paint('naval').cyl(0.1, 2.2, 'y', 10, [4.4, 7.5, 4.8]);
      k.on('radar', [4.4, 8.6, 4.8], () => k.paint('white').box(0.18, 0.2, 1.8, 0.04, [4.4, 8.7, 4.8]), 0.045);
      // Bow ramp raised, stern gate, tie-down marks.
      k.paint('navalDark').at([11.5, 2.9, 0], () => k.box(0.2, 1.9, 6.2, 0.04), 0, 0, -0.35);
      k.fine(() => {
        k.paint('naval');
        for (let i = 0; i < 6; i++) k.at([11.63, 2.9, -2.5 + i], () => k.box(0.12, 1.8, 0.12, 0.02), 0, 0, -0.35);
      });
      k.paint('navalDark').box(0.2, 1.3, 6.0, 0.04, [-11.6, 2.9, 0]);
      k.paint('yellow').both((s) => k.box(19, 0.02, 0.14, 0, [0.2, 2.26, s * 2.9]));
      k.fine(() => {
        k.paint('dark');
        for (let i = 0; i < 9; i++) for (let j = 0; j < 4; j++) k.box(0.22, 0.02, 0.22, 0, [8 - i * 2, 2.26, (j - 1.5) * 1.5]);
      });
      basket(k, [[7.8, 3.92, 3.75], [8.15, 3.92, 3.75], [8.15, 3.92, 5.45], [7.8, 3.92, 5.5]], 0.9);
    });
    aerial(k, [3.6, 6.5, 5.4], 3);
    k.both((s) => k.paint('team').box(3.2, 0.75, 0.05, 0, [-3.6, 3.15, s * 6.03]));
    k.outside(() => k.paint('team').box(2.4, 0.03, 1.3, 0, [5.0, 6.52, 4.8]));
    k.paint('team').box(3.0, 0.03, 1.6, 0, [-6.0, 3.93, -4.75]).box(1.2, 0.03, 1.6, 0, [-8.4, 3.93, 4.75]);
    beacon(k, [4.4, 8.8, 4.8], 3.2);
    beacon(k, [6.4, 5.5, -4.7], 2.6);
  },
};
