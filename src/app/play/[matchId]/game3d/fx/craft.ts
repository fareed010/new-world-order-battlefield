/** The aircraft and missiles of the nations' own special weapons and calls for support (calls.ts). They point along +X. */

import { SphereGeometry, type BufferGeometry } from 'three';
import { flyer } from './flyers';
import { box, merge, paint, tube, wings } from './shapes';

/** How many of each may be in the air at once. */
export const CRAFT = { flyingWing: 4, heavyLift: 8, stealthJet: 8, deltaJet: 8, longJet: 8, glideBomb: 24, lowMissile: 32, steepMissile: 24, wedge: 32 } as const;
export type Craft = keyof typeof CRAFT;

const canopy = (x: number, y: number, long: number) => paint(new SphereGeometry(0.08, 12, 8).scale(long, 0.85, 0.8).translate(x, y, 0), 0x1b242b);
const twin = (z: number, parts: (z: number) => BufferGeometry[]) => [z, -z].flatMap(parts);

export function craft(kind: Craft): BufferGeometry {
  switch (kind) {
    // B-2: nothing but wing, its back edge a saw.
    case 'flyingWing':
      return merge([
        ...wings(0x2b2f33, 1.1, 0.22, 1.75, 1.0, 0.1, 0, 0.09),
        ...twin(0.42, (z) => [box(0x24282b, 0.5, 0.05, 0.4, -0.52, 0, z, z > 0 ? 0.75 : -0.75), box(0x1b1e21, 0.42, 0.09, 0.2, 0.02, 0.06, z * 0.8)]),
        paint(new SphereGeometry(0.2, 14, 8).scale(2.3, 0.62, 0.95).translate(0.1, 0.03, 0), 0x2f3438),
        box(0x0e1114, 0.09, 0.05, 0.2, 0.42, 0.1, 0),
      ]);
    // Four jets under a high swept wing, a tail like a T.
    case 'heavyLift':
      return merge([
        tube(0x8b9298, 0.27, 0.27, 1.6, 0, 0, 0, 14),
        tube(0x8b9298, 0.27, 0.07, 0.42, 1.0, -0.04, 0, 14),
        tube(0x838a90, 0.06, 0.27, 0.95, -1.27, 0.09, 0, 14),
        ...wings(0x7f868c, 0.62, 0.2, 1.65, 0.62, 0.3, 0.27, 0.05),
        box(0x7f868c, 0.42, 0.68, 0.045, -1.55, 0.5, 0, 0, 0.35),
        ...wings(0x7f868c, 0.32, 0.15, 0.62, 0.24, -1.72, 0.82, 0.035),
        box(0x20282d, 0.12, 0.09, 0.28, 0.98, 0.12, 0),
        ...[0.55, 1.0].flatMap((out) => twin(out, (z) => [tube(0x565d62, 0.085, 0.095, 0.36, 0.42 - out * 0.3, 0.13, z, 10)])),
      ]);
    // F-35: short and thick, two fins leaning out, one engine.
    case 'stealthJet':
      return merge([
        tube(0x646b70, 0.15, 0.13, 0.85, -0.1, 0, 0, 12),
        tube(0x5d6469, 0.13, 0.012, 0.52, 0.58, 0, 0, 12),
        canopy(0.4, 0.11, 2),
        ...wings(0x5f666b, 0.68, 0.24, 0.62, 0.34, -0.12, 0, 0.03),
        ...wings(0x5f666b, 0.36, 0.18, 0.4, 0.2, -0.62, 0),
        ...twin(0.15, (z) => [box(0x565d62, 0.32, 0.32, 0.02, -0.52, 0.2, z, 0, 0, z > 0 ? 0.42 : -0.42), box(0x4e555a, 0.42, 0.15, 0.12, 0.16, -0.03, z)]),
        tube(0x22262a, 0.1, 0.125, 0.14, -0.6, 0, 0, 12),
      ]);
    // Typhoon: a delta, two small wings beside the seat, one tall fin.
    case 'deltaJet':
      return merge([
        tube(0x8f989d, 0.11, 0.11, 1.05, -0.12, 0, 0, 12),
        tube(0x8f989d, 0.11, 0.01, 0.66, 0.74, 0, 0, 12),
        canopy(0.52, 0.09, 2.4),
        ...wings(0x868f95, 0.95, 0.12, 0.66, 0.72, -0.2, -0.02, 0.025),
        ...wings(0x868f95, 0.2, 0.08, 0.26, 0.16, 0.6, 0.04, 0.015),
        box(0x868f95, 0.46, 0.42, 0.022, -0.56, 0.25, 0, 0, 0.3),
        box(0x5c646a, 0.4, 0.1, 0.2, 0.14, -0.11, 0),
        ...twin(0.055, (z) => [tube(0x22262a, 0.05, 0.06, 0.14, -0.7, 0, z, 10)]),
      ]);
    // Su-34: long, a flat beak, small wings in front, a sting between its engines.
    case 'longJet':
      return merge([
        tube(0x5e7f92, 0.12, 0.13, 1.2, -0.05, 0.02, 0, 12),
        paint(new SphereGeometry(0.13, 12, 8).scale(3.2, 0.62, 1.05).translate(0.72, 0.01, 0), 0x5e7f92),
        canopy(0.56, 0.1, 1.7),
        ...wings(0x557587, 0.8, 0.2, 0.8, 0.5, -0.08, 0, 0.03),
        ...wings(0x557587, 0.2, 0.1, 0.3, 0.14, 0.44, 0.03, 0.015),
        ...wings(0x557587, 0.32, 0.15, 0.42, 0.22, -0.74, 0),
        ...twin(0.17, (z) => [box(0x4c6a7b, 0.36, 0.42, 0.022, -0.62, 0.23, z), tube(0x4a5860, 0.085, 0.085, 0.8, -0.38, -0.05, z * 0.75, 10), tube(0x1f2326, 0.075, 0.09, 0.12, -0.82, -0.05, z * 0.75, 10)]),
        tube(0x5e7f92, 0.02, 0.05, 0.4, -0.86, 0.02, 0, 8),
      ]);
    // A plain bomb with a pair of wings unfolded over it.
    case 'glideBomb':
      return merge([
        tube(0x4c5240, 0.05, 0.05, 0.24, 0, 0, 0, 12),
        tube(0x4c5240, 0.05, 0.008, 0.12, 0.18, 0, 0, 12),
        ...wings(0x9aa1a0, 0.075, 0.05, 0.3, 0.1, 0.04, 0.065, 0.012),
        ...wings(0x3b3f33, 0.07, 0.05, 0.1, 0.03, -0.13, 0, 0.01),
      ]);
    case 'lowMissile':
      return flyer('cruise', true);
    case 'steepMissile':
      return flyer('ballistic', true);
    case 'wedge':
      return flyer('drone', true);
  }
}
