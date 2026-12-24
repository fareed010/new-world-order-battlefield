/** What every tracked fighting vehicle is put together from: hull, skirts, gun, roof fittings and what armies bolt onto them. */

import type { Kit, P2, P3 } from '../kit';
import { headLamp, machineGun, sight, tailLamp, type RunningGear } from './parts';

/** Tiles per metre of ground vehicles: a main battle tank fills most of a tile. */
export const VEHICLE_SCALE = 0.108;
export const TANK_LOOK = { blotch: 1.05, panel: 1.35, panelStrength: 0.4, dust: 1.15 };

export interface HullPlan {
  length: number;
  width: number;
  /** Underside, sponson floor, deck. */
  belly: number;
  fender: number;
  deck: number;
  /** Length of the sloped front. */
  glacis: number;
  /** Height of the bow's edge over the sponson floor, and how far the plate under it runs back. */
  nose?: number;
  undercut?: number;
  gear: RunningGear;
}

/** Hull with skirts of plain plate, `skirts` metres deep. */
export function hull(k: Kit, h: HullPlan, skirts: number): void {
  tub(k, h);
  if (skirts > 0) plates(k, h, skirts);
}

/** The hull itself: belly, sloped front, deck, fenders, lamps and hooks. */
export function tub(k: Kit, h: HullPlan): void {
  const [f, r] = [h.length / 2, -h.length / 2];
  const inner = h.gear.z - h.gear.width / 2 - 0.05;
  k.paint('camo');
  // Tub between the tracks: belly, lower front plate, rear plate.
  const under = h.undercut ?? 0.95;
  k.side([[f - under, h.belly], [f - under * 0.126, h.fender - 0.12], [f, h.fender + 0.06], [f - 0.2, h.fender + 0.16], [r + 0.05, h.fender + 0.16], [r + 0.12, h.fender - 0.05], [r + 0.42, h.belly]], inner, 0.03);
  // Sponsons and deck.
  const nose = h.fender + (h.nose ?? 0.1);
  k.side([[f - 0.02, nose], [f - 0.1, nose + 0.1], [f - h.glacis, h.deck], [r + 0.1, h.deck], [r, h.deck - 0.12], [r + 0.06, h.fender + 0.02], [f - 0.35, h.fender + 0.02]], h.width / 2 - 0.12, 0.05);
  k.mid(() => {
    // Fenders, front mudguards.
    k.both((s) => {
      k.box(h.length - 0.75, 0.035, h.gear.width + 0.2, 0.01, [-0.1, h.fender + 0.02, s * h.gear.z]);
      k.at([f - 0.35, h.fender - 0.095, s * h.gear.z], () => k.box(0.42, 0.03, h.gear.width + 0.14, 0.01), 0, 0, -0.45);
      k.at([r + 0.12, h.fender - 0.1, s * h.gear.z], () => k.paint('rubber').box(0.02, 0.34, h.gear.width + 0.08, 0), 0, 0, -0.1);
      k.paint('camo');
    });
  });
  // Engine deck, lamps, hooks, lifting eyes.
  k.fine(() => {
    k.both((s) => {
      headLamp(k, [f - h.glacis * 0.28, h.deck - h.glacis * 0.02 - 0.18 + 0.05, s * (h.width / 2 - 0.42)], 0.085);
      k.paint('base').bar([[f - 0.28, h.deck - 0.4, s * (h.width / 2 - 0.6)], [f - 0.22, h.deck - 0.1, s * (h.width / 2 - 0.6)], [f - 0.22, h.deck - 0.1, s * (h.width / 2 - 0.24)], [f - 0.28, h.deck - 0.4, s * (h.width / 2 - 0.24)]], 0.016);
      tailLamp(k, [r - 0.01, h.deck - 0.28, s * (h.width / 2 - 0.35)]);
      k.paint('gun').torus(0.1, 0.03, 'z', [f - 0.02, h.fender + 0.02, s * inner * 0.7], 12);
      k.torus(0.1, 0.03, 'z', [r + 0.02, h.fender - 0.02, s * inner * 0.7], 12);
      k.box(0.14, 0.18, 0.1, 0.02, [f - 0.12, h.fender - 0.02, s * inner * 0.7]);
    });
  });
}

/** Skirts of plain plate in sections, thicker ahead; some are gone on a mauled tank. */
export function plates(k: Kit, h: HullPlan, skirts: number): void {
  const [f, r] = [h.length / 2, -h.length / 2];
  const n = k.lod === 0 ? 7 : k.lod === 1 ? 4 : 1;
  const [x0, x1] = [f - 0.5, r + 0.55];
  k.both((s) => {
    for (let i = 0; i < n; i++) {
      const len = (x0 - x1) / n;
      const x = x0 - (i + 0.5) * len;
      const thick = i < n * 0.4 ? 0.09 : 0.035;
      const plate = () => k.paint('camo').box(len - 0.025, skirts, thick, 0.015, [x, h.fender + 0.1 - skirts / 2, s * (h.width / 2 - 0.02)]);
      if (n > 1 && i % 3 === 1) k.loss(s > 0 ? 1 : 2, plate);
      else plate();
      k.fine(() => {
        k.paint('gun').both((t) => k.cyl(0.026, 0.03, 'z', 6, [x + t * len * 0.36, h.fender + 0.02, s * (h.width / 2 + thick / 2 - 0.01)]));
      });
    }
  });
}

/** The outline of a turret from its right half, front to back. */
export const plan = (half: readonly P2[]): P2[] => [half[0], ...half.map(([x, z]): P2 => [x, -z]), ...half.slice(1).reverse()];

/** A field of armour blocks `size` long, high and thick, standing upright along x and centred on `p`; `turn` as in Kit.at. */
export function bricks(k: Kit, p: P3, size: P3, cols: number, rows: number, turn: P3 = [0, 0, 0]): void {
  const [n, m] = k.lod === 0 ? [cols, rows] : k.lod === 1 ? [Math.ceil(cols / 2), 1] : [1, 1];
  const [w, h] = [size[0] / n, size[1] / m];
  k.at(p, () => {
    for (let i = 0; i < n; i++)
      for (let j = 0; j < m; j++) {
        const block = () => k.box(w - (k.lod === 2 ? 0 : 0.03), h - (k.lod === 2 ? 0 : 0.03), size[2], 0.02, [(i + 0.5) * w - size[0] / 2, (j + 0.5) * h - size[1] / 2, 0]);
        if (n > 1 && (i * 3 + j * 5) % 11 === 4) k.loss(p[2] > 0 ? 1 : 2, block);
        else block();
      }
  }, ...turn);
}

/** Bar armour: a fence of flat bars along the line, `h` high, on posts held `arm` off what is on the line's left; coarser and thicker the farther it is seen from. */
export function slats(k: Kit, line: readonly P3[], h: number, bars = 7, arm = 0): void {
  const n = k.lod === 0 ? bars : k.lod === 1 ? 4 : 2;
  k.paint('base');
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i], line[i + 1]];
    const flat = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const mid: P3 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    k.at(mid, () => {
      for (let j = 0; j < n; j++) k.box(flat, k.lod === 0 ? 0.034 : (h / n) * 0.45, 0.024, 0, [0, ((j + 0.5) / n) * h, 0]);
      k.fine(() => {
        const posts = Math.max(1, Math.round(flat / 0.42));
        for (let j = 0; j <= posts; j++) k.box(0.03, h, 0.03, 0, [(j / posts - 0.5) * flat, h / 2, -0.02]).box(0.03, h, 0.03, 0, [(j / posts - 0.5) * flat, h / 2, 0.02]);
        if (arm > 0) for (let j = 0; j < posts; j += 2) k.box(0.045, 0.045, arm, 0.008, [((j + 0.5) / posts - 0.5) * flat, h * 0.62, arm / 2]);
      });
    }, 0, -Math.atan2(b[2] - a[2], b[0] - a[0]), 0);
  }
}

/** A cast dome: an egg in plan, `ahead` and `astern` of its middle and `wide` to each side, rising `h` from `y`. */
export function dome(k: Kit, x: number, y: number, h: number, ahead: number, astern: number, wide: number): void {
  const n = k.lod === 0 ? 36 : k.lod === 1 ? 18 : 10;
  const rings = ([[0, 0.94], [0.14, 1], [0.38, 0.98], [0.62, 0.88], [0.82, 0.71], [0.94, 0.52], [1, 0.36]] as const).filter((_, i) => k.lod < 2 || i % 2 === 0);
  k.loft(rings.map(([up, out]) => Array.from({ length: n }, (_, i): P3 => {
    const a = (i / n) * Math.PI * 2;
    const c = Math.cos(a);
    return [x + c * (c > 0 ? ahead : astern) * out, y + up * h, Math.sin(a) * wide * out];
  })), { smooth: true });
}

/** The commander's cupola on a roof that lies lower than the ring round his hatch: he sees its wall round him. */
export function collar(k: Kit, eye: P3, roof: number, scale: number): void {
  const s = 0.1 / scale;
  const top = eye[1] - 0.47 * s;
  k.within(() => k.paint('camo').lathe([[0.62 * s, roof], [0.57 * s, top], [0.5 * s, top], [0.5 * s, roof]], 'y', 28, [eye[0], 0, eye[2]], true));
}

/** Big soft and hard loads crews tie on at the back: duffels, a box, a net. */
export function kitbags(k: Kit, p: P3, n: number, gap = 0.34): void {
  k.mid(() => {
    for (let i = 0; i < n; i++)
      k.at([p[0], p[1], p[2] + (i - (n - 1) / 2) * gap], () => {
        // Duffels stood on end, their necks tied.
        const [tall, r] = [0.42 + (i % 2) * 0.08, gap * 0.5];
        k.paint(i % 3 === 1 ? 'tan' : 'canvas').lathe([[r * 0.8, 0], [r, 0.05], [r * 1.05, tall * 0.4], [r * 0.95, tall * 0.8], [r * 0.45, tall * 0.96], [r * 0.3, tall], [r * 0.42, tall + 0.07]], 'y', 14);
        k.fine(() => k.paint('leather').torus(r * 0.36, 0.014, 'y', [0, tall, 0], 12).box(0.012, tall * 0.7, 0.04, 0, [-r * 1.03, tall * 0.42, 0]));
      }, 0.04 * (i % 3) - 0.04, i, 0.1 - 0.07 * (i % 3));
  });
}

interface CannonLook {
  /** Where the bore evacuator sits, as a share of the barrel, and its thickness in calibres. */
  evacuator?: number;
  bulge?: number;
  /** Thermal sleeve: none, straight sections clamped on, or cloth strapped round. */
  sleeve?: 'bare' | 'clamped' | 'wrapped';
  brake?: boolean;
}

/** Barrel along +X from `x0`: sleeve, bore evacuator, muzzle. */
export function cannon(k: Kit, x0: number, y: number, z: number, length: number, r: number, o: CannonLook = {}): void {
  const { evacuator = 0.52, bulge = 1.65, sleeve = 'clamped', brake = false } = o;
  const end = x0 + length;
  const thick = sleeve === 'wrapped' ? 1.35 : sleeve === 'bare' ? 0.9 : 1;
  k.on('barrel', [0, 0, 0], () => {
    k.paint('base');
    k.cyl(r * 1.25 * thick, length * 0.45, 'x', 16, [x0 + length * 0.225, y, z], r * 1.15 * thick);
    k.cyl(r * 1.05 * thick, length * 0.56 - 0.16, 'x', 16, [x0 + length * 0.72 - 0.08, y, z], r * 0.95 * (1 + (thick - 1) * 0.6));
    if (bulge > 1.8) k.far(() => k.cyl(r * bulge, 0.7, 'x', 8, [x0 + length * evacuator, y, z]));
    k.mid(() => {
      if (bulge > 1) k.lathe([[r * 1.1, -0.42], [r * bulge, -0.3], [r * bulge, 0.3], [r * 1.1, 0.42]], 'x', 16, [x0 + length * evacuator, y, z]);
      k.paint('gun');
      if (brake) {
        k.pipe(r * 1.75, r * 0.85, 0.24, 'x', 16, [end - 0.12, y, z]);
        k.pipe(r * 1.75, r * 0.85, 0.2, 'x', 16, [end - 0.48, y, z]);
        k.cyl(r * 1.05, 0.7, 'x', 12, [end - 0.36, y, z]);
      } else {
        k.pipe(r * 1.14, r * 0.8, 0.18, 'x', 18, [end - 0.09, y, z]);
        k.fine(() => k.box(0.08, 0.05, 0.05, 0.01, [end - 0.08, y + r * 1.25, z]));
      }
    });
    k.fine(() => {
      if (sleeve === 'clamped') {
        k.paint('gun');
        for (const t of [0.12, 0.3, 0.68, 0.82]) if (Math.abs(t - evacuator) * length > 0.45) k.torus(r * 1.2, 0.012, 'x', [x0 + length * t, y, z], 16);
      } else if (sleeve === 'wrapped') {
        k.paint('leather');
        for (let i = 0; i < 11; i++) {
          const t = 0.05 + i * 0.083;
          if (Math.abs(t - evacuator) * length > 0.4) k.torus(r * (1.62 - t * 0.35), 0.011, 'x', [x0 + length * t, y, z], 16);
        }
      }
    });
  });
}

/** Roof weapon station with its own sight. */
export function roofGun(k: Kit, p: P3): void {
  k.paint('base').cyl(0.2, 0.12, 'y', 14, [p[0], p[1] + 0.06, p[2]]);
  k.mid(() => {
    k.box(0.24, 0.26, 0.1, 0.02, [p[0], p[1] + 0.24, p[2] - 0.12]);
    k.box(0.24, 0.26, 0.1, 0.02, [p[0], p[1] + 0.24, p[2] + 0.12]);
    sight(k, [p[0] + 0.05, p[1] + 0.14, p[2] - 0.27], 0.26, 0.2, 0.17, 'base');
  });
  machineGun(k, [p[0] + 0.05, p[1] + 0.34, p[2]], 1.5);
}

/** Colour bars on the turret sides and roof, readable from the air and from afar. */
export function turretMarks(k: Kit, side: { x: number; y: number; z: number; len: number; tilt: number }, roof: P3, size: readonly [number, number]): void {
  k.paint('team');
  k.both((s) => k.at([side.x, side.y, s * side.z], () => k.box(side.len, 0.3, 0.012, 0), -s * side.tilt, 0, 0));
  // From the command view the roof bar is all there is to read, so the far model's is broader.
  k.box(size[0] * (k.lod === 2 ? 1.6 : 1), 0.012, size[1], 0, roof);
}
