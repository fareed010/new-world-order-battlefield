/** Aircraft: tandem-seat attack helicopter and vertical-landing strike jet. The origin is under the belly. */

import type { Kit, P3 } from '../kit';
import { cockpit } from './cabins';
import type { UnitModel } from './model';
import { beacon } from './parts';

/** Fuselage section: superellipse of half width w around height y, half heights up and down. */
function section(x: number, y: number, w: number, up: number, down: number, n = 20, square = 2.6): P3[] {
  return Array.from({ length: n }, (_, i): P3 => {
    const a = (i / n) * Math.PI * 2;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const e = 2 / square;
    return [x, y + Math.sign(s) * Math.abs(s) ** e * (s > 0 ? up : down), Math.sign(c) * Math.abs(c) ** e * w];
  });
}

const rings = (k: Kit, full: number) => (k.lod === 0 ? full : k.lod === 1 ? 10 : 6);

/** Guided missile on a rail, nose forward. */
function missile(k: Kit, p: P3, length: number, r: number): void {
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

export const attackHelicopter: UnitModel = {
  scale: 0.078,
  motion: 'helicopter',
  turret: [4.35, 0.75, 0],
  trunnion: [4.35, 0.62, 0],
  elevation: [-60, 12],
  lob: 0,
  recoil: 0.06,
  kick: 0.5,
  muzzles: [[1.6, 0.92, 2.3], [1.6, 0.92, -2.3]],
  eye: [2.3, 2.42, 0],
  eyeOn: 'hull',
  boom: [2.0, 0.7],
  stance: [3, 1.4],
  parked: [0.071, 0.13],
  swayY: 1.6,
  radius: 8.2,
  look: { blotch: 1.3, panel: 0.95, panelStrength: 0.6, dust: 0 },
  build(k) {
    const n = rings(k, 22);
    k.paint('camo');
    k.loft([
      section(5.3, 1.05, 0.06, 0.06, 0.06, n), section(5.1, 1.05, 0.3, 0.26, 0.28, n), section(4.6, 1.08, 0.44, 0.38, 0.42, n), section(3.4, 1.15, 0.52, 0.5, 0.55, n, 3.4),
      section(1.6, 1.28, 0.62, 0.8, 0.68, n, 3.4), section(0.2, 1.35, 0.7, 0.95, 0.72, n, 3.2), section(-1.6, 1.45, 0.62, 0.82, 0.62, n, 3), section(-2.9, 1.6, 0.4, 0.5, 0.42, n), section(-5.2, 1.85, 0.25, 0.3, 0.28, n), section(-7.6, 2.1, 0.17, 0.24, 0.2, n), section(-7.9, 2.12, 0.05, 0.1, 0.08, n),
    ], { smooth: true });
    // Engine nacelles with intakes and shrouded exhausts.
    k.both((s) => {
      k.paint('camo').loft([section(1.35, 2.02, 0.26, 0.28, 0.28, 14), section(1.2, 2.02, 0.34, 0.34, 0.34, 14), section(-0.6, 2.02, 0.36, 0.36, 0.36, 14), section(-1.7, 2.02, 0.28, 0.28, 0.28, 14)].map((r) => r.map(([x, y, z]): P3 => [x, y, z + s * 0.78])), { smooth: true });
      k.mid(() => {
        k.paint('dark').cyl(0.23, 0.03, 'x', 14, [1.36, 2.02, s * 0.78]);
        k.at([-1.75, 2.08, s * 0.9], () => {
          k.paint('rust').cyl(0.24, 0.7, 'x', 14, [-0.1, 0, 0], 0.27);
          k.paint('heat').cyl(0.2, 0.03, 'x', 14, [-0.46, 0, 0]);
        }, 0, s * 0.35, -0.2);
      });
    });
    // Mast fairing, gearbox hump.
    k.paint('camo').loft([section(1.2, 2.2, 0.22, 0.16, 0.2, 14), section(0.4, 2.3, 0.4, 0.34, 0.3, 14), section(-0.8, 2.28, 0.36, 0.3, 0.3, 14), section(-2.2, 2.1, 0.16, 0.12, 0.2, 14)], { smooth: true });
    // Stepped canopy: gunner in front, pilot behind and above.
    k.outside(() => {
    k.paint('glass');
    k.loft([section(4.25, 1.5, 0.2, 0.05, 0.1, 14, 3), section(3.6, 1.55, 0.42, 0.36, 0.2, 14, 3.4), section(2.75, 1.6, 0.46, 0.44, 0.2, 14, 3.4), section(2.6, 1.62, 0.47, 0.46, 0.2, 14, 3.4)]);
    k.loft([section(2.62, 1.8, 0.4, 0.24, 0.2, 14, 3.4), section(2.2, 1.85, 0.48, 0.56, 0.2, 14, 3.4), section(1.3, 1.85, 0.5, 0.62, 0.2, 14, 3.4), section(0.95, 1.9, 0.44, 0.42, 0.2, 14, 3.4)]);
    k.mid(() => {
      // Canopy frames.
      k.paint('base');
      const hoop = (x: number, y: number, w: number, up: number) => k.bar(section(x, y, w + 0.012, up + 0.012, 0, 24, 3.4).slice(0, 13), 0.028, 5);
      hoop(3.58, 1.55, 0.42, 0.36);
      hoop(2.72, 1.6, 0.46, 0.45);
      hoop(2.18, 1.85, 0.48, 0.56);
      hoop(1.3, 1.85, 0.5, 0.62);
      k.both((s) => k.bar([[4.2, 1.55, s * 0.18], [3.6, 1.62, s * 0.42], [2.6, 1.66, s * 0.475], [1.0, 1.95, s * 0.47]], 0.03, 5));
    });
    });
    cockpit(k, attackHelicopter.eye, attackHelicopter.scale, true);
    // Nose sensor turret.
    k.mid(() => {
      k.paint('base').cyl(0.2, 0.42, 'z', 16, [5.12, 1.02, 0]);
      k.box(0.22, 0.3, 0.5, 0.05, [5.1, 1.32, 0]);
      k.paint('glass').box(0.02, 0.16, 0.18, 0.01, [5.225, 1.34, 0.12]).box(0.02, 0.16, 0.12, 0.01, [5.225, 1.34, -0.13]);
      k.fine(() => k.paint('glass').cyl(0.08, 0.02, 'x', 12, [5.325, 1.02, 0.1]));
    });
    // Chin gun.
    k.on('turret', [4.35, 0.75, 0], () => k.paint('base').cyl(0.2, 0.22, 'y', 16, [4.35, 0.7, 0]));
    k.on('mount', [0, 0, 0], () => k.mid(() => k.paint('gun').box(0.5, 0.2, 0.2, 0.03, [4.3, 0.58, 0])));
    k.on('barrel', [0, 0, 0], () => {
      k.paint('gun').cyl(0.032, 1.3, 'x', 10, [5.05, 0.58, 0]);
      k.mid(() => k.pipe(0.05, 0.03, 0.18, 'x', 10, [5.72, 0.58, 0]));
    });
    // Stub wings and stores.
    k.both((s) => {
      k.paint('camo').loft([
        [[1.25, 1.18, s * 0.5], [1.05, 1.28, s * 0.5], [0.0, 1.24, s * 0.5], [0.0, 1.16, s * 0.5]],
        [[0.95, 1.02, s * 2.6], [0.8, 1.1, s * 2.6], [0.1, 1.08, s * 2.6], [0.1, 1.01, s * 2.6]],
      ]);
      k.mid(() => {
        // Rocket pod inboard, four missiles outboard.
        k.paint('base').box(0.7, 0.22, 0.1, 0.02, [0.55, 0.98, s * 1.35]).box(0.7, 0.2, 0.1, 0.02, [0.5, 0.92, s * 2.2]);
        k.paint('airDark').cyl(0.24, 1.75, 'x', 18, [0.75, 0.72, s * 1.35]);
        k.paint('dark').cyl(0.215, 0.02, 'x', 18, [1.635, 0.72, s * 1.35]);
        k.fine(() => {
          k.paint('steel');
          for (let i = 0; i < 7; i++) {
            const [a, d] = [(i / 6) * Math.PI * 2, i === 6 ? 0 : 0.135];
            k.lathe([[0.045, 0], [0.04, 0.04], [0.01, 0.1]], 'x', 8, [1.64, 0.72 + Math.sin(a) * d, s * 1.35 + Math.cos(a) * d]);
          }
        });
        k.paint('gun').box(0.9, 0.07, 0.42, 0.015, [0.55, 0.82, s * 2.2]);
        for (const [dy, dz] of [[-0.12, -0.14], [-0.12, 0.14], [0.13, -0.16], [0.13, 0.16]]) missile(k, [0.65, 0.82 + dy, s * 2.2 + dz], 1.6, 0.085);
      });
      // Main gear.
      k.on('chassis', [0, 0, 0], () => {
        k.paint('base').bar([[2.1, 0.95, s * 0.5], [1.85, 0.35, s * 0.95]], 0.07, 8);
        k.mid(() => k.paint('steel').bar([[2.3, 1.3, s * 0.55], [1.9, 0.4, s * 0.98]], 0.045, 8));
      });
      k.paint('rubber').cyl(0.32, 0.22, 'z', 18, [1.8, 0.32, s * 1.08]);
      k.paint('base').cyl(0.15, 0.24, 'z', 14, [1.8, 0.32, s * 1.08]);
      k.paint('team').box(1.1, 0.24, 0.02, 0, [-3.5, 1.7, s * 0.355]);
      k.mid(() => k.paint('teamLight').ellipsoid(0.07, 0.05, 0.05, [0.5, 1.06, s * 2.63], 8));
    });
    // Tail: fin, stabiliser, rotor.
    k.paint('camo').loft([
      [[-6.5, 2.2, 0.09], [-7.75, 2.2, 0.05], [-7.75, 2.2, -0.05], [-6.5, 2.2, -0.09]],
      [[-7.75, 3.75, 0.07], [-8.5, 3.75, 0.03], [-8.5, 3.75, -0.03], [-7.75, 3.75, -0.07]],
    ]);
    k.both((s) => k.plate([[-6.7, 2.05, 0], [-7.6, 2.05, 0], [-7.4, 2.0, s * 1.5], [-6.9, 2.0, s * 1.5]], 0.06));
    k.mid(() => {
      k.paint('base').bar([[-6.4, 1.95, 0], [-6.7, 0.9, 0]], 0.05, 6);
      k.paint('rubber').cyl(0.17, 0.12, 'z', 14, [-6.75, 0.78, 0]);
      k.paint('team').both((s) => k.at([-8.05, 3.2, s * 0.062], () => k.box(0.5, 0.6, 0.015, 0), 0, s * 0.03, 0));
    });
    k.on('rotorTail', [-8.0, 3.35, 0.3], () => {
      k.paint('gun').cyl(0.08, 0.3, 'z', 10, [-8.0, 3.35, 0.24]);
      for (let i = 0; i < 4; i++) k.at([-8.0, 3.35, 0.36], () => k.paint('dark').box(0.17, 1.2, 0.025, 0.005, [0, 0.72, 0]), 0, 0, (i * Math.PI) / 2);
      k.mid(() => k.paint('blur').cyl(1.32, 0.008, 'z', 28, [-8.0, 3.35, 0.36], 1.32, 0));
    }, 1.7);
    // Main rotor: hub, pitch links, drooping blades and the blur they leave.
    k.on('rotorMain', [0.1, 3.1, 0], () => {
      k.paint('gun').cyl(0.12, 0.9, 'y', 14, [0.1, 2.85, 0]);
      k.cyl(0.3, 0.14, 'y', 18, [0.1, 3.16, 0], 0.24);
      for (let i = 0; i < 4; i++)
        k.at([0.1, 3.18, 0], () => {
          k.paint('gun').box(0.9, 0.09, 0.15, 0.03, [0.55, 0, 0]);
          k.fine(() => k.bar([[0.3, -0.35, 0.12], [0.55, -0.02, 0.14]], 0.022, 6));
          k.paint('dark').loft([
            [[0.95, 0.03, -0.2], [0.95, 0.03, 0.16], [0.95, -0.02, 0.2], [0.95, -0.01, -0.22]],
            [[4.2, 0.0, -0.22], [4.2, 0.0, 0.16], [4.2, -0.035, 0.2], [4.2, -0.03, -0.24]],
            [[6.8, -0.09, -0.22], [6.8, -0.09, 0.14], [6.8, -0.12, 0.18], [6.8, -0.115, -0.24]],
            [[7.3, -0.12, -0.05], [7.3, -0.12, 0.16], [7.3, -0.14, 0.18], [7.3, -0.14, -0.06]],
          ]);
          k.mid(() => k.paint('yellow').box(0.16, 0.045, 0.42, 0, [6.7, -0.105, -0.02]));
        }, 0, (i * Math.PI) / 2, 0);
      k.outside(() => k.mid(() => k.paint('blur').cyl(7.2, 0.01, 'y', 40, [0.1, 3.1, 0], 7.2, 0)));
    }, 1);
    // Aerials, wire cutters, flare boxes.
    k.fine(() => {
      k.outside(() => k.paint('dark').bar([[3.1, 2.03, 0], [3.35, 2.35, 0]], 0.02));
      k.bar([[-3.2, 2.0, 0], [-3.4, 2.35, 0]], 0.015);
      k.box(0.3, 0.05, 0.12, 0.02, [-1.6, 2.32, 0]);
      k.both((s) => k.paint('base').box(0.45, 0.3, 0.1, 0.02, [-4.6, 1.72, s * 0.31]));
      k.paint('dark');
      for (let i = 0; i < 6; i++) k.both((s) => k.box(0.1, 0.09, 0.02, 0, [-4.75 + (i % 3) * 0.14, 1.66 + (i >> 1 & 1) * 0.12, s * 0.365]));
    });
    beacon(k, [-2.6, 2.02, 0], 1.6);
    k.at([1.0, 0.62, 0], () => k.paint('teamLight').ellipsoid(0.09, 0.06, 0.09, [0, 0, 0], 8));
  },
};

/** Flying surface with a sharp-edged section between root and tip chords (leading x, trailing x). */
function wing(k: Kit, root: { lead: number; trail: number; y: number; z: number; t: number }, tip: { lead: number; trail: number; y: number; z: number; t: number }): void {
  const ring = (r: typeof root): P3[] => {
    const c = r.lead - r.trail;
    return [[r.lead, r.y, r.z], [r.lead - c * 0.3, r.y + r.t, r.z], [r.lead - c * 0.65, r.y + r.t * 0.8, r.z], [r.trail, r.y, r.z], [r.lead - c * 0.65, r.y - r.t * 0.6, r.z], [r.lead - c * 0.3, r.y - r.t * 0.7, r.z]];
  };
  k.loft([ring(root), ring(tip)]);
}

export const talonVtol: UnitModel = {
  scale: 0.078,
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
      wing(k, { lead: -4.0, trail: -6.0, y: 1.76, z: s * 0.9, t: 0.09 }, { lead: -5.7, trail: -6.7, y: 1.74, z: s * 3.4, t: 0.03 });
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
      // Lift-fan door raised behind the cockpit, spine, refuelling panel.
      k.paint('air').at([2.35, 2.42, 0], () => k.box(1.15, 0.05, 1.0, 0.02, [-0.5, 0.0, 0]), 0, 0, -0.75);
      k.paint('dark').cyl(0.5, 0.03, 'y', 20, [1.75, 2.4, 0]);
      k.fine(() => {
        k.paint('steel');
        for (let i = 0; i < 12; i++) k.at([1.75, 2.42, 0], () => k.box(0.42, 0.02, 0.07, 0, [0.25, 0, 0]), 0.0, (i / 12) * Math.PI * 2, 0);
      });
      k.paint('airDark').box(1.4, 0.03, 0.5, 0.01, [-1.2, 2.34, 0]);
      // Targeting window under the nose.
      k.paint('glass').ellipsoid(0.3, 0.16, 0.2, [6.0, 1.27, 0], 10);
      k.paint('gun').bar([[7.8, 1.62, 0], [8.35, 1.62, 0]], 0.02, 6);
    });
    k.paint('team').box(0.9, 0.02, 0.8, 0, [-0.35, 2.46, 0]);
    beacon(k, [-2.2, 2.28, 0], 1.5);
  },
};
