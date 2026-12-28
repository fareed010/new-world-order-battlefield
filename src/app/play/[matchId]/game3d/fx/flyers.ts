/** What flies in World Crisis, and what floats on its lanes: shapes that point along +X, near and far. */

import { CylinderGeometry, SphereGeometry, type BufferGeometry } from 'three';
import type { FlightKind } from '@/config/theatre';
import { box, merge, paint, tube, wings } from './shapes';

/** A missile standing on its fins: body, nose, four fins, bands. `l` long, `r` thick. */
function rocket(l: number, r: number, body: number, nose: number, sides: number): BufferGeometry[] {
  const fin = l * 0.13;
  return [
    tube(body, r, r, l * 0.7, -l * 0.15, 0, 0, sides),
    tube(nose, r, r * 0.1, l * 0.3, l * 0.35, 0, 0, sides),
    box(0x3a3f3c, fin, r * 4.6, r * 0.16, -l * 0.43, 0, 0),
    box(0x3a3f3c, fin, r * 0.16, r * 4.6, -l * 0.43, 0, 0),
  ];
}

const jet = (light: number, dark: number, sides: number): BufferGeometry[] => [
  tube(light, 0.075, 0.075, 0.62, -0.12, 0, 0, sides),
  tube(light, 0.075, 0.008, 0.42, 0.4, -0.005, 0, sides),
  ...wings(light, 0.5, 0.12, 0.4, 0.3, -0.12, 0, 0.018),
  ...wings(light, 0.24, 0.09, 0.24, 0.14, -0.42, 0.01, 0.014),
  box(dark, 0.2, 0.2, 0.014, -0.4, 0.13, 0.075, 0, 0, 0.35),
  box(dark, 0.2, 0.2, 0.014, -0.4, 0.13, -0.075, 0, 0, -0.35),
];

const NEAR: Readonly<Record<FlightKind, () => BufferGeometry[]>> = {
  drone: () => [
    ...wings(0xb9b4a2, 0.34, 0.07, 0.27, 0.24, -0.02, 0, 0.022),
    tube(0xc6c1ae, 0.035, 0.035, 0.34, -0.02, 0.004, 0, 10),
    tube(0x8b8778, 0.035, 0.006, 0.1, 0.2, 0.004, 0, 10),
    box(0x8b8778, 0.1, 0.1, 0.01, -0.27, 0.02, 0.27),
    box(0x8b8778, 0.1, 0.1, 0.01, -0.27, 0.02, -0.27),
    tube(0x2a2c2a, 0.028, 0.022, 0.06, -0.21, 0.004, 0, 8),
    box(0x1c1d1c, 0.008, 0.16, 0.016, -0.25, 0.004, 0, 0, 0, 0.7),
  ],
  cruise: () => [
    tube(0xaeb4b6, 0.032, 0.032, 0.46, -0.03, 0, 0, 12),
    tube(0x5e676c, 0.032, 0.006, 0.1, 0.25, 0, 0, 12),
    ...wings(0x99a1a4, 0.075, 0.05, 0.24, 0.05, 0.0, 0, 0.01),
    ...wings(0x7f878a, 0.05, 0.03, 0.09, 0.03, -0.23, 0, 0.008),
    box(0x7f878a, 0.055, 0.09, 0.008, -0.23, 0.05, 0),
    box(0x6b7376, 0.12, 0.03, 0.035, -0.1, -0.04, 0),
  ],
  ballistic: () => [...rocket(0.95, 0.055, 0xd3cfbe, 0x3c4038, 16), tube(0x23261f, 0.057, 0.057, 0.05, 0.1, 0, 0, 16), tube(0x23261f, 0.057, 0.057, 0.02, -0.2, 0, 0, 16), tube(0x2a2a28, 0.04, 0.05, 0.05, -0.49, 0, 0, 12)],
  hypersonic: () => [
    tube(0x4b5154, 0.09, 0.09, 0.5, -0.2, 0, 0, 14),
    tube(0x33383b, 0.09, 0.004, 0.75, 0.42, 0.012, 0, 14),
    ...wings(0x3b4144, 0.6, 0.12, 0.14, 0.4, -0.12, -0.01, 0.016),
    box(0x3b4144, 0.16, 0.15, 0.014, -0.38, 0.1, 0),
  ],
  recon_drone: () => [
    tube(0xb4bbbf, 0.04, 0.05, 0.62, -0.02, 0, 0, 12),
    paint(new SphereGeometry(0.066, 10, 8).scale(1.5, 1, 1).translate(0.3, 0.018, 0), 0xb4bbbf),
    ...wings(0xc2c9cc, 0.12, 0.05, 0.86, 0.04, 0.02, 0.03, 0.014),
    box(0x9aa2a6, 0.1, 0.16, 0.01, -0.3, 0.06, 0.08, 0, 0, 0.6),
    box(0x9aa2a6, 0.1, 0.16, 0.01, -0.3, 0.06, -0.08, 0, 0, -0.6),
    paint(new SphereGeometry(0.034, 8, 6).translate(0.27, -0.05, 0), 0x12171a),
  ],
  strike_jet: () => [
    ...jet(0x737c82, 0x656e74, 12),
    paint(new SphereGeometry(0.052, 10, 8).scale(2.5, 0.9, 0.8).translate(0.27, 0.06, 0), 0x18222a),
    box(0x59626a, 0.28, 0.085, 0.085, 0.06, -0.03, 0.095),
    box(0x59626a, 0.28, 0.085, 0.085, 0.06, -0.03, -0.095),
    tube(0x1f2326, 0.05, 0.056, 0.06, -0.45, 0, 0.04, 10),
    tube(0x1f2326, 0.05, 0.056, 0.06, -0.45, 0, -0.04, 10),
    ...[0.18, -0.18].map((z) => tube(0x4d5546, 0.022, 0.006, 0.22, -0.02, -0.045, z, 8)),
  ],
  fighter: () => [
    ...jet(0x8d969c, 0x7c858b, 12),
    paint(new SphereGeometry(0.05, 10, 8).scale(2.3, 0.95, 0.8).translate(0.29, 0.06, 0), 0x18222a),
    box(0x6b757c, 0.3, 0.07, 0.07, 0.04, -0.03, 0.085),
    box(0x6b757c, 0.3, 0.07, 0.07, 0.04, -0.03, -0.085),
    tube(0x1f2326, 0.052, 0.06, 0.07, -0.46, 0, 0, 10),
    ...[0.27, -0.27, 0.41, -0.41].map((z) => tube(0xe4e6e3, 0.012, 0.004, 0.2, -0.14 - Math.abs(z) * 0.4, -0.02, z, 6)),
  ],
  raid_helo: () => [
    paint(new SphereGeometry(0.11, 12, 9).scale(2.1, 0.95, 0.85), 0x353c34),
    tube(0x353c34, 0.07, 0.022, 0.5, -0.42, 0.03, 0, 10),
    paint(new SphereGeometry(0.075, 10, 7).scale(1.3, 0.9, 0.9).translate(0.16, 0.025, 0), 0x131b20),
    box(0x2b312a, 0.05, 0.19, 0.012, -0.66, 0.09, 0),
    box(0x2b312a, 0.06, 0.008, 0.2, -0.6, 0.03, 0),
    box(0x2b312a, 0.24, 0.07, 0.1, 0, 0.11, 0),
    box(0x20241f, 0.1, 0.022, 0.4, -0.02, -0.03, 0),
    tube(0x20241f, 0.024, 0.024, 0.18, 0, -0.05, 0.19, 8),
    tube(0x20241f, 0.024, 0.024, 0.18, 0, -0.05, -0.19, 8),
  ],
};

const flat = (hex: number) => [...wings(hex, 0.42, 0.12, 0.4, 0.28, -0.1, 0, 0.02), tube(hex, 0.07, 0.008, 1, 0.04, 0, 0, 4)];
/** From far off a shape of a few sides tells the kind as well. */
const FAR: Readonly<Record<FlightKind, () => BufferGeometry[]>> = {
  drone: () => [...wings(0xbdb8a6, 0.34, 0.07, 0.27, 0.24, -0.02, 0, 0.03)],
  cruise: () => [tube(0xa4abad, 0.032, 0.008, 0.56, 0, 0, 0, 4), ...wings(0x99a1a4, 0.075, 0.05, 0.24, 0.05, 0, 0, 0.012)],
  ballistic: () => [tube(0xcfcbbb, 0.055, 0.055, 0.7, -0.12, 0, 0, 5), tube(0x3c4038, 0.055, 0.006, 0.26, 0.36, 0, 0, 5)],
  hypersonic: () => [tube(0x3f4548, 0.09, 0.006, 1.1, 0.1, 0, 0, 5), ...wings(0x3b4144, 0.6, 0.12, 0.14, 0.4, -0.12, 0, 0.02)],
  recon_drone: () => [tube(0xb4bbbf, 0.05, 0.02, 0.66, 0, 0, 0, 4), ...wings(0xc2c9cc, 0.12, 0.05, 0.86, 0.04, 0.02, 0.03, 0.02)],
  strike_jet: () => flat(0x737c82),
  fighter: () => flat(0x8d969c),
  raid_helo: () => [paint(new SphereGeometry(0.11, 6, 4).scale(2.1, 0.95, 0.85), 0x353c34), tube(0x353c34, 0.06, 0.02, 0.5, -0.42, 0.03, 0, 4)],
};

export const flyer = (kind: FlightKind, near: boolean): BufferGeometry => merge((near ? NEAR : FAR)[kind]());

/** The blades over a helicopter; they turn on their own. */
export const rotor = (): BufferGeometry => merge([0, 1, 2, 3].map((i) => box(0x1b1e1b, 0.56, 0.007, 0.03, Math.cos((i * Math.PI) / 2) * 0.28, 0.17, -Math.sin((i * Math.PI) / 2) * 0.28, (i * Math.PI) / 2)));

// ---------------------------------------------------------------------------
// At sea
// ---------------------------------------------------------------------------

/** A ship's hull along +X: `l` long, `b` wide, its deck at `h`, drawn in to the bow. */
function hull(hex: number, deck: number, l: number, b: number, h: number): BufferGeometry[] {
  const g = new CylinderGeometry(1, 1, 1, 9, 1);
  const p = g.attributes.position;
  // Nine sides round the ship: a square stern, straight sides, a pointed bow.
  const rim = [[0.5, 0], [0.36, 0.36], [0.2, 0.5], [-0.46, 0.5], [-0.5, 0.42], [-0.5, -0.42], [-0.46, -0.5], [0.2, -0.5], [0.36, -0.36]];
  for (let i = 0; i < p.count; i++) {
    const [x, z] = [p.getX(i), p.getZ(i)];
    const top = p.getY(i) > 0;
    if (Math.hypot(x, z) < 0.5) p.setXYZ(i, 0, top ? h : -0.1, 0);
    else {
      const a = Math.round(((Math.atan2(z, x) + Math.PI * 2) % (Math.PI * 2)) / ((Math.PI * 2) / 9)) % 9;
      p.setXYZ(i, rim[a][0] * l * (top ? 1 : 0.94), top ? h : -0.1, rim[a][1] * b * (top ? 1 : 0.8));
    }
  }
  const flatHull = g.toNonIndexed();
  g.dispose();
  flatHull.computeVertexNormals();
  return [paint(flatHull, hex), box(deck, l * 0.78, 0.012, b * 0.92, -l * 0.08, h + 0.004, 0)];
}

export const tanker = (): BufferGeometry =>
  merge([
    ...hull(0x2c3436, 0x7d3b2c, 2.1, 0.36, 0.13),
    box(0xe6e6df, 0.2, 0.2, 0.3, -0.84, 0.23, 0),
    box(0x1d272d, 0.06, 0.05, 0.31, -0.74, 0.29, 0),
    box(0xe6e6df, 0.13, 0.03, 0.4, -0.8, 0.345, 0),
    tube(0xb4532f, 0.045, 0.045, 0.14, -0.95, 0.4, 0, 8),
    tube(0x9fa6a2, 0.016, 0.016, 1.4, 0.05, 0.17, 0.05, 6),
    tube(0x9fa6a2, 0.016, 0.016, 1.4, 0.05, 0.17, -0.05, 6),
    ...[-0.3, 0.05, 0.4].map((x) => box(0x9fa6a2, 0.03, 0.03, 0.3, x, 0.165, 0)),
    box(0xd9b13a, 0.02, 0.2, 0.02, 0.08, 0.24, 0.1),
    box(0xd9b13a, 0.02, 0.2, 0.02, 0.08, 0.24, -0.1),
    box(0xd8d8d0, 0.014, 0.18, 0.014, 0.84, 0.22, 0),
  ]);

export const freighter = (): BufferGeometry => {
  const parts = [
    ...hull(0x27466a, 0x5b6468, 2.2, 0.36, 0.14),
    box(0xe9e8e0, 0.16, 0.36, 0.32, -0.8, 0.32, 0),
    box(0x1d272d, 0.05, 0.05, 0.33, -0.73, 0.44, 0),
    box(0xc9c8c0, 0.1, 0.02, 0.42, -0.78, 0.51, 0),
    box(0xb4532f, 0.09, 0.16, 0.1, -0.95, 0.3, 0),
    box(0xd8d8d0, 0.014, 0.16, 0.014, 0.9, 0.22, 0),
  ];
  const colours = [0xa8452f, 0x2f6d8c, 0xc9a13b, 0x5d7a47, 0xb9b6ab, 0x7b3e57, 0x3d5f9c];
  for (let bay = 0; bay < 6; bay++)
    for (let row = 0; row < 3; row++) {
      const high = 1 + ((bay * 5 + row * 3) % 3);
      for (let level = 0; level < high; level++) parts.push(box(colours[(bay * 3 + row * 5 + level * 2) % 7], 0.2, 0.07, 0.095, -0.56 + bay * 0.225, 0.185 + level * 0.073, (row - 1) * 0.105));
    }
  return merge(parts);
};

/** A moored mine: a dark ball with horns, half out of the water. */
export const mine = (): BufferGeometry => {
  const parts = [paint(new SphereGeometry(0.1, 10, 8), 0x23272a), paint(new CylinderGeometry(0.103, 0.103, 0.016, 12), 0x6d2a20)];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    parts.push(box(0x3a4043, 0.02, 0.06, 0.02, Math.cos(a) * 0.075, 0.085, Math.sin(a) * 0.075));
  }
  return merge(parts);
};
