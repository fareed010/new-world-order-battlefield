/** The vertical-landing strike jet, and what aircraft are built from. The origin is under the belly. */

import type { Kit, P3 } from '../kit';
import { cockpit } from './cabins';
import type { UnitModel } from './model';
import { beacon } from './parts';

/** Fuselage section: superellipse of half width w around height y, half heights up and down. */
export function section(x: number, y: number, w: number, up: number, down: number, n = 20, square = 2.6): P3[] {
  return Array.from({ length: n }, (_, i): P3 => {
    const a = (i / n) * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const e = 2 / square;
    return [x, y + Math.sign(s) * Math.abs(s) ** e * (s > 0 ? up : down), Math.sign(c) * Math.abs(c) ** e * w];
  });
}

export const rings = (k: Kit, full: number) => (k.lod === 0 ? full : k.lod === 1 ? 10 : 6);

/** Guided missile on a rail, nose forward. */
export function missile(k: Kit, p: P3, length: number, r: number): void {
  k.mid(() => {
    k.paint('airDark').lathe([[0.01, length / 2], [r * 0.7, length / 2 - r * 1.1], [r, length / 2 - r * 2.4], [r, -length / 2]], 'x', 12, p);
    k.fine(() => {
      k.paint('yellow').cyl(r * 1.03, 0.05, 'x', 12, [p[0] + length * 0.2, p[1], p[2]], r * 1.03, 0);
      k.paint('airDark');
      for (let i = 0; i < 4; i++)
        k.at([p[0] - length * 0.42, p[1], p[2]], () => k.box(length * 0.12, r * 3.4, 0.012, 0), (i * Math.PI) / 4 + Math.PI / 4, 0, 0);
    });
  });
}

/** Flying surface with a sharp-edged section between root and tip chords (leading x, trailing x). */
function wing(k: Kit, root: { lead: number; trail: number; y: number; z: number; t: number }, tip: { lead: number; trail: number; y: number; z: number; t: number }): void {
  const ring = (r: typeof root): P3[] => {
    const c = r.lead - r.trail;
    return [[r.lead, r.y, r.z], [r.lead - c * 0.3, r.y + r.t, r.z], [r.lead - c * 0.65, r.y + r.t * 0.8, r.z], [r.trail, r.y, r.z], [r.lead - c * 0.65, r.y - r.t * 0.6, r.z], [r.lead - c * 0.3, r.y - r.t * 0.7, r.z]];
  };
  k.loft([ring(root), ring(tip)]);
}

const ribsOf = (k: Kit, list: readonly (readonly [number, number, number, number])[]) => k.loft(list.map(([x, y, w, up]) => section(x, y, w, up, 0.2, rings(k, 18), 2.4)), { smooth: true });

/** F-35B: one engine, fins that lean out, tailplanes that reach past the nozzle, and the lift fan's hump behind a short canopy. */
export const talonVtol: UnitModel = {
  scale: 0.092,
  motion: 'jet',
  turret: null,
  trunnion: [0, 1.6, 0],
  elevation: [-30, 30],
  lob: 0,
  recoil: 0,
  kick: 0.3,
  muzzles: [[1.5, 1.28, 2.6], [1.5, 1.28, -2.6]],
  eye: [4.7, 2.78, 0],
  eyeOn: 'hull',
  boom: [2.2, 0.75],
  stance: [3, 2],
  swayY: 1.6,
  radius: 8.0,
  look: { blotch: 1.6, panel: 1.0, panelStrength: 0.75, dust: 0 },
  build(k) {
    const n = rings(k, 24);
    k.paint('air');
    // Chined nose growing into a broad lifting body.
    const chine = (x: number, y: number, w: number, up: number, down: number, edge: number): P3[] =>
      Array.from({ length: n }, (_, i): P3 => {
        const a = (i / n) * Math.PI * 2;
        const [c, s] = [Math.cos(a), Math.sin(a)];
        const sharp = Math.abs(c) ** (1 + edge);
        return [x, y + (s > 0 ? up : down) * s * (1 - 0.12 * sharp), Math.sign(c) * w * Math.abs(c) ** (1 - edge * 0.35)];
      });
    k.loft([
      chine(7.9, 1.62, 0.02, 0.02, 0.02, 0.4), chine(7.2, 1.62, 0.26, 0.17, 0.2, 0.5), chine(6.0, 1.65, 0.55, 0.36, 0.4, 0.6), chine(4.4, 1.7, 0.85, 0.52, 0.6, 0.6),
      chine(2.6, 1.7, 1.25, 0.72, 0.72, 0.5), chine(0.4, 1.7, 1.65, 0.75, 0.75, 0.3), chine(-2.4, 1.7, 1.6, 0.62, 0.66, 0.25), chine(-4.6, 1.72, 1.1, 0.5, 0.5, 0.1), chine(-5.9, 1.75, 0.62, 0.52, 0.52, 0),
    ], { smooth: true });
    // The hump over the lift fan, which only this one of the three F-35s has.
    ribsOf(k, [[3.1, 2.1, 0.3, 0.3], [2.5, 2.1, 0.62, 0.5], [1.2, 2.1, 0.7, 0.53], [0.0, 2.1, 0.62, 0.46], [-1.8, 2.05, 0.36, 0.24], [-2.6, 2.0, 0.1, 0.12]]);
    // Nozzle petals.
    k.paint('gun').lathe([[0.62, 0.1], [0.6, -0.35], [0.48, -0.95], [0.42, -0.95], [0.5, -0.3]], 'x', 20, [-5.9, 1.75, 0], false);
    k.paint('heat').cyl(0.42, 0.04, 'x', 18, [-6.66, 1.75, 0]);
    k.fine(() => {
      k.paint('dark');
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2;
        k.bar([[-6.2, 1.75 + Math.sin(a) * 0.605, Math.cos(a) * 0.605], [-6.83, 1.75 + Math.sin(a) * 0.485, Math.cos(a) * 0.485]], 0.012, 4);
      }
    });
    k.both((s) => {
      // Diverterless intakes.
      k.paint('air').loft([
        [[3.7, 1.28, s * 0.8], [3.5, 1.32, s * 1.55], [3.35, 2.02, s * 1.5], [3.75, 2.12, s * 0.8]],
        [[1.6, 1.0, s * 0.7], [1.6, 1.05, s * 1.75], [1.6, 2.1, s * 1.7], [1.6, 2.3, s * 0.7]],
      ]);
      k.mid(() => k.paint('dark').plate([[3.72, 1.36, s * 0.88], [3.53, 1.39, s * 1.47], [3.4, 1.97, s * 1.43], [3.75, 2.04, s * 0.88]], 0.03));
      k.paint('air');
      wing(k, { lead: 2.0, trail: -3.1, y: 1.78, z: s * 1.45, t: 0.16 }, { lead: -1.35, trail: -2.75, y: 1.74, z: s * 5.5, t: 0.045 });
      wing(k, { lead: -4.3, trail: -6.9, y: 1.76, z: s * 0.85, t: 0.09 }, { lead: -5.9, trail: -7.3, y: 1.74, z: s * 3.35, t: 0.03 });
      // Canted fins.
      const fin = (h: number, lead: number, trail: number, z: number, t: number): P3[] => [[lead, h, s * z], [(lead + trail) / 2 + 0.2, h, s * (z + t)], [trail, h, s * z], [(lead + trail) / 2 + 0.2, h, s * (z - t)]];
      k.loft([fin(1.95, -3.2, -5.5, 1.1, 0.09), fin(4.1, -4.9, -6.05, 2.0, 0.03)]);
      k.mid(() => k.paint('team').plate([[-4.25, 3.0, s * 1.625], [-5.55, 3.0, s * 1.57], [-5.75, 3.45, s * 1.76], [-4.65, 3.45, s * 1.815]], 0.035));
      // Control surface gaps, lights.
      k.fine(() => {
        k.paint('dark');
        k.bar([[-2.35, 1.86, s * 1.6], [-2.35, 1.79, s * 4.9]], 0.012, 4);
        k.bar([[0.35, 1.89, s * 2.0], [-1.7, 1.79, s * 5.0]], 0.01, 4);
      });
      k.paint('team').plate([[-0.55, 1.88, s * 3.2], [-2.1, 1.865, s * 3.2], [-2.2, 1.84, s * 3.9], [-1.0, 1.85, s * 3.9]], 0.035);
      k.mid(() => k.paint('teamLight').ellipsoid(0.16, 0.05, 0.05, [-1.6, 1.74, s * 5.52], 8));
      // Under-wing stores.
      k.mid(() => {
        k.paint('air').box(0.9, 0.3, 0.1, 0.03, [-0.3, 1.52, s * 2.6]).box(0.7, 0.26, 0.09, 0.03, [-1.0, 1.55, s * 4.0]);
      });
      missile(k, [0.0, 1.28, s * 2.6], 2.9, 0.13);
      missile(k, [-0.8, 1.33, s * 4.0], 2.7, 0.085);
      // Closed gear bay doors: it is only ever seen in the air.
      k.fine(() => k.paint('dark').bar([[-0.4, 1.06, s * 0.95], [-1.7, 1.08, s * 0.95], [-1.7, 1.2, s * 1.35], [-0.4, 1.18, s * 1.35], [-0.4, 1.06, s * 0.95]], 0.01, 4));
    });
    // Canopy with frame.
    k.outside(() => k.paint('glass').loft([section(6.0, 1.95, 0.08, 0.04, 0.1, 14), section(5.4, 1.98, 0.34, 0.34, 0.2, 14), section(4.5, 2.05, 0.43, 0.55, 0.2, 14), section(3.5, 2.1, 0.42, 0.48, 0.2, 14), section(2.7, 2.15, 0.3, 0.24, 0.2, 14)], { smooth: true }));
    cockpit(k, talonVtol.eye, talonVtol.scale, false);
    k.mid(() => {
      k.outside(() => k.paint('airDark').bar(section(4.7, 2.03, 0.435, 0.54, 0, 24, 2.6).slice(0, 13), 0.025, 5));
      // Behind the seat the back swells over the lift fan; its door is shut in flight, as are the two halves of the inlet behind it.
      k.fine(() => {
        k.paint('dark');
        const over = (x: number, w: number, up: number) => k.bar(section(x, 2.1, w + 0.004, up + 0.004, 0, 24, 2.4).slice(2, 11), 0.012, 4);
        over(2.5, 0.62, 0.5);
        over(1.2, 0.7, 0.53);
        over(0.1, 0.628, 0.466);
        k.bar([[1.2, 2.632, 0], [0.1, 2.568, 0]], 0.012, 4);
      });
      k.paint('airDark').box(1.4, 0.03, 0.5, 0.01, [-1.2, 2.34, 0]);
      // Targeting window under the nose.
      k.paint('glass').ellipsoid(0.3, 0.16, 0.2, [6.0, 1.27, 0], 10);
      k.paint('gun').bar([[7.8, 1.62, 0], [8.35, 1.62, 0]], 0.02, 6);
    });
    k.paint('team').box(0.9, 0.04, 0.6, 0, [-0.7, 2.44, 0]);
    beacon(k, [-2.0, 2.24, 0], 1.5);
  },
};
