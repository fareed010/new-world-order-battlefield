/**
 * What the player sees round them in first person: truck cabs, cockpits, bridges, the walker's cage and open hatches.
 * Only the occupant sees any of it (Kit.within). Everything is laid out from the eye at 0, 0, 0 in metres at the size of a
 * person, so one dashboard fits an ore hauler and a destroyer drawn at an eighth of its length.
 *
 * With the 58 degree lens the picture ends 0.55 m below the eye for each metre ahead, and 0.99 m to the side. The middle of it
 * must stay clear (`__checks__/units.ts`), so instruments sit between 0.33 and 0.55 down.
 */

import { HELM_TILT, type Instrument, type Kit, type P2, type P3, type PaintName } from '../kit';
import { machineGun } from './parts';

/** Tiles per metre inside every cab. */
const CAB_SCALE = 0.1;
/** Everything sits this much lower than written, in metres. */
const DROP = 0.03;

/** `room`: the corners of the cab, which the hull must not reach into. */
function around(k: Kit, eye: P3, scale: number, room: readonly [P3, P3] | null, fn: () => void): void {
  const s = CAB_SCALE / scale;
  k.within(() => k.at([eye[0], eye[1] - DROP * s, eye[2]], () => k.scaled([s, s, s], () => {
    if (room) k.hollow(...room);
    fn();
  })));
}

/** A round dial in a steel ring, facing back. */
function dial(k: Kit, kind: Instrument, c: P3, r = 0.06): void {
  k.paint('dark').cyl(r * 1.16, 0.03, 'x', 22, [c[0] + 0.017, c[1], c[2]]);
  k.instrument(kind, r * 2, r * 2, c);
  k.paint('gun').torus(r * 1.06, r * 0.1, 'x', [c[0] - 0.002, c[1], c[2]], 26);
}

/** A screen in a rugged frame with keys under it. */
function screen(k: Kit, kind: Instrument, w: number, h: number, c: P3): void {
  const [x, y, z] = c;
  k.paint('dark').box(0.05, h + 0.06, w + 0.05, 0.012, [x + 0.028, y - 0.008, z]);
  k.instrument(kind, w, h, c);
  k.paint('gun');
  k.both((s) => k.box(0.014, h + 0.05, 0.014, 0.004, [x - 0.002, y, z + s * (w / 2 + 0.012)]).box(0.014, 0.014, w + 0.04, 0.004, [x - 0.002, y + s * (h / 2 + 0.01), z]));
  const keys = Math.floor(w / 0.042);
  for (let i = 0; i < keys; i++) k.paint(i === 0 ? 'yellow' : 'steel').box(0.012, 0.012, 0.024, 0.003, [x, y - h / 2 - 0.026, z + (i - (keys - 1) / 2) * 0.042]);
}

/** Sleeve and gloved fist from an elbow to what the hand holds. */
function arm(k: Kit, elbow: P3, hand: P3, side: number): void {
  const at = (t: number, up = 0): P3 => [elbow[0] + (hand[0] - elbow[0]) * t, elbow[1] + (hand[1] - elbow[1]) * t + up, elbow[2] + (hand[2] - elbow[2]) * t];
  k.paint('cloth').bar([at(0), at(0.35, 0.008), at(0.6, 0.004), at(0.82)], 0.062, 14, 0.042);
  k.paint('webbing').bar([at(0.76), at(0.83)], 0.047, 14, 0.044);
  k.paint('boot2').bar([at(0.82), at(0.95)], 0.036, 12, 0.04);
  k.ellipsoid(0.046, 0.04, 0.042, hand, 14);
  // Fingers over the grip, thumb on the inside.
  for (let i = 0; i < 4; i++) k.bar([[hand[0] + 0.012, hand[1] + 0.03, hand[2] + (i - 1.5) * 0.021], [hand[0] + 0.046, hand[1] + 0.022, hand[2] + (i - 1.5) * 0.02], [hand[0] + 0.05, hand[1] - 0.012, hand[2] + (i - 1.5) * 0.019]], 0.0115, 7);
  k.bar([[hand[0] - 0.02, hand[1] + 0.026, hand[2] - side * 0.03], [hand[0] + 0.018, hand[1] + 0.036, hand[2] - side * 0.046]], 0.012, 7);
}

/** Steering wheel with the driver's hands on it; both turn with the vehicle. */
function wheel(k: Kit, c: P3, r: number, hands = true): void {
  k.on('hull', [0, 0, 0], () => k.paint('dark').bar([c, [c[0] + 0.3, c[1] - 0.3, c[2]]], 0.035, 10));
  // The pivot is in the model's own space: find where `c` lands there.
  const pivot = k.place(c);
  k.on('helm', pivot, () => {
    k.at(c, () => {
      k.paint('leather').torus(r, 0.017, 'y', [0, 0, 0], 40);
      k.paint('gun').cyl(0.05, 0.03, 'y', 16, [0, -0.005, 0]);
      for (const a of [0, Math.PI, Math.PI * 1.5]) k.bar([[0, -0.005, 0], [Math.sin(a + Math.PI / 2) * r, 0, Math.cos(a + Math.PI / 2) * r]], 0.011, 7);
    }, 0, 0, HELM_TILT);
    if (hands) k.both((s) => arm(k, [c[0] - 0.42, c[1] - 0.2, c[2] + s * 0.3], [c[0] + 0.045, c[1] + 0.075, c[2] + s * r * 0.93], s));
  }, 1.1);
}

/** Rows of switches and lamps on a panel facing up. */
function switches(k: Kit, x: number, y: number, z: number, along: number, across: number): void {
  for (let i = 0; i < along; i++)
    for (let j = 0; j < across; j++) {
      const p: P3 = [x + (i - (along - 1) / 2) * 0.055, y, z + (j - (across - 1) / 2) * 0.05];
      if ((i * 3 + j * 5) % 7 === 0) k.paint('yellow').cyl(0.012, 0.014, 'y', 10, p);
      else {
        k.paint('gun').cyl(0.011, 0.008, 'y', 8, p);
        k.paint('steel').bar([p, [p[0] + (j % 2 ? 0.009 : -0.009), p[1] + 0.024, p[2]]], 0.0035, 5);
      }
    }
}

/** Wall with a window in it, standing along x at z: panel below the sill, header, and posts at both ends. */
function sideWall(k: Kit, z: number, from: number, to: number, sill: number, top: number, floor: number, paint: PaintName = 'base'): void {
  const [mid, len] = [(from + to) / 2, to - from];
  const s = Math.sign(z);
  k.paint(paint).box(len, sill - floor, 0.06, 0.02, [mid, (sill + floor) / 2, z]);
  k.paint('dark').box(len, 0.04, 0.1, 0.015, [mid, sill, z - s * 0.01]);
  // The header stops at the raked screen post.
  const end = Math.min(to, 0.8);
  k.paint(paint).box(end - from, 0.1, 0.08, 0.02, [(from + end) / 2, top - 0.03, z]).box(0.09, top - sill, 0.07, 0.02, [from, (top + sill) / 2, z]);
  // Grab handle, latch, map pocket.
  k.paint('gun').bar([[mid + 0.2, sill - 0.1, z - s * 0.03], [mid + 0.2, sill - 0.1, z - s * 0.09], [mid - 0.12, sill - 0.1, z - s * 0.09], [mid - 0.12, sill - 0.1, z - s * 0.03]], 0.012, 8);
  k.paint('canvas').box(len * 0.5, 0.24, 0.04, 0.015, [mid, sill - 0.38, z - s * 0.05]);
}

/** Bulkhead behind the seat, with a slot of a window. */
function bulkhead(k: Kit, x: number, z0: number, z1: number, top: number, floor: number): void {
  const [mid, w] = [(z0 + z1) / 2, z1 - z0];
  k.paint('base').box(0.06, -0.12 - floor, w, 0.02, [x, (floor - 0.12) / 2, mid]).box(0.06, 0.22, w, 0.02, [x, top - 0.1, mid]);
  for (const z of [z0 + 0.12, mid, z1 - 0.12]) k.box(0.06, top + 0.12, 0.2, 0.01, [x, (top - 0.12) / 2, z]);
  k.paint('gun').cyl(0.055, 0.34, 'y', 14, [x + 0.09, floor + 0.5, z0 + 0.2]);
  k.paint('rust').cyl(0.058, 0.3, 'y', 14, [x + 0.09, floor + 0.5, z0 + 0.2]);
}

function seat(k: Kit, x: number, z: number, floor: number): void {
  k.paint('gun').box(0.36, 0.3, 0.36, 0.03, [x, floor + 0.15, z]);
  k.paint('canvas').box(0.5, 0.13, 0.5, 0.05, [x, floor + 0.36, z]);
  k.at([x - 0.27, floor + 0.75, z], () => k.box(0.12, 0.7, 0.48, 0.05).box(0.1, 0.2, 0.3, 0.04, [-0.01, 0.46, 0]), 0, 0, 0.12);
  k.paint('webbing').both((s) => k.at([x - 0.2, floor + 0.75, z + s * 0.12], () => k.box(0.012, 0.62, 0.045, 0.004), 0, 0, 0.12));
}

/** Cab of a truck, the driver on the left: `left` and `right` are the doors' distance from the eye. */
export function truckCab(k: Kit, eye: P3, scale: number, o: { left?: number; right?: number; load?: boolean } = {}): void {
  const [left, right, top, floor] = [o.left ?? 0.76, o.right ?? 1.7, 0.56, -1.2];
  const [mid, wide] = [(right - left) / 2, right + left];
  around(k, eye, scale, [[-0.69, floor, -left - 0.03], [1.36, top + 0.08, right + 0.03]], () => {
    // Dashboard: shelf under the glass, face, and a hooded binnacle in front of the driver.
    k.paint('dark').at([0, 0, mid], () => k.side([[1.3, -0.415], [0.86, -0.43], [0.8, -0.47], [0.84, -0.8], [1.3, -0.8]], wide / 2, 0.02));
    k.paint('base').at([0, 0, mid], () => k.side([[1.36, -0.4], [1.3, -0.4], [1.3, floor], [1.36, floor]], wide / 2, 0.01));
    k.paint('dark').side([[1.02, -0.3], [0.82, -0.285], [0.8, -0.295], [0.86, -0.32], [0.88, -0.46], [1.05, -0.44]], 0.29, 0.012);
    k.at([0.85, -0.375, 0], () => {
      k.paint('gun').box(0.02, 0.15, 0.55, 0.006, [0.02, 0, 0]);
      dial(k, 'speed', [0, 0.004, -0.17], 0.062);
      dial(k, o.load ? 'load' : 'ready', [0, 0.004, 0], 0.062);
      dial(k, 'hull', [0, 0.004, 0.17], 0.062);
      for (const z of [-0.085, 0.085]) k.paint('teamLight').cyl(0.009, 0.006, 'x', 10, [0.005, -0.04, z]);
    }, 0, 0, -0.28);
    k.at([0.86, -0.375, 0.47], () => {
      screen(k, 'radar', 0.24, 0.155, [0, 0, 0]);
      k.paint('gun').bar([[0.05, -0.05, 0], [0.12, -0.13, 0]], 0.02, 8);
    }, 0, -0.22, -0.28);
    dial(k, 'compass', [0.95, -0.36, 0.72], 0.05);
    k.at([0.83, -0.58, 0.55], () => {
      k.paint('gun').box(0.03, 0.14, 0.32, 0.01);
      k.paint('steel').both((s) => k.cyl(0.02, 0.03, 'x', 14, [-0.025, 0.02, s * 0.1]));
      k.paint('teamLight').box(0.006, 0.02, 0.08, 0, [-0.018, 0.02, 0]);
    });
    wheel(k, [0.58, -0.5, 0], 0.21);
    // Levers and engine cover between the seats.
    k.paint('base').box(1.3, 0.5, 0.42, 0.06, [0.15, floor + 0.25, 0.62]);
    k.paint('gun').bar([[0.42, -0.72, 0.5], [0.36, -0.5, 0.46]], 0.012, 8).bar([[0.5, -0.72, 0.66], [0.47, -0.55, 0.66]], 0.012, 8);
    k.paint('dark').ellipsoid(0.03, 0.035, 0.03, [0.36, -0.49, 0.46], 12).ellipsoid(0.024, 0.03, 0.024, [0.47, -0.54, 0.66], 12);
    seat(k, -0.1, 0, floor);
    if (right > 1.2) seat(k, -0.1, right - 0.48, floor);
    sideWall(k, -left, -0.62, 1.2, -0.42, top, floor);
    sideWall(k, right, -0.62, 1.2, -0.42, top, floor);
    bulkhead(k, -0.66, -left, right, top, floor);
    // Screen posts, header, visor, mirror and wipers.
    k.paint('base');
    for (const z of [-left, right]) k.bar([[1.16, -0.44, z], [0.72, top, z * 0.97]], 0.042, 8);
    if (right > 1.2) k.bar([[1.24, -0.44, 0.86], [0.8, top, 0.86]], 0.026, 8);
    k.box(0.1, 0.12, wide, 0.03, [0.76, top, mid]);
    k.paint('canvas').box(1.4, 0.05, wide, 0.02, [0.05, top + 0.06, mid]);
    k.paint('dark').at([0.66, top - 0.06, 0], () => k.box(0.03, 0.14, 0.5, 0.01), 0, 0, 0.9);
    k.bar([[1.2, -0.39, -0.35], [1.13, -0.27, 0.12]], 0.007, 5).bar([[1.17, -0.33, -0.5], [1.12, -0.25, -0.18]], 0.004, 4);
    k.box(1.9, 0.03, wide, 0, [0.3, floor, mid]);
  });
}

/** Cockpit of an aircraft: three screens under a glareshield, canopy hoops, stick and throttle. `flat`: a helicopter's flat panes. */
export function cockpit(k: Kit, eye: P3, scale: number, flat: boolean): void {
  around(k, eye, scale, [[-0.65, -1.18, -0.62], [1.24, 1, 0.62]], () => {
    k.paint('dark').side([[1.24, -0.375], [1.1, -0.335], [0.88, -0.305], [0.84, -0.315], [0.92, -0.345], [1.0, -0.6], [1.24, -0.6]], 0.5, 0.015);
    k.at([0.92, -0.425, 0], () => {
      k.paint('gun').box(0.02, 0.24, 1.0, 0.01, [0.03, -0.01, 0]);
      screen(k, 'horizon', 0.24, 0.155, [0, 0, 0]);
      screen(k, 'radar', 0.21, 0.155, [0, 0, -0.29]);
      screen(k, 'status', 0.18, 0.155, [0, 0, 0.27]);
      dial(k, 'compass', [0, 0, 0.425], 0.045);
      dial(k, 'altitude', [0, 0, -0.45], 0.04);
    }, 0, 0, -0.3);
    // Sight glass: posts and a rim, nothing in between.
    k.paint('gun').both((s) => k.bar([[0.93, -0.31, s * 0.1], [0.9, -0.15, s * 0.115]], 0.006, 6));
    k.bar([[0.9, -0.15, -0.115], [0.895, -0.135, -0.1], [0.895, -0.135, 0.1], [0.9, -0.15, 0.115]], 0.004, 5);
    k.paint('dark').box(0.12, 0.05, 0.2, 0.015, [0.98, -0.305, 0]);
    k.both((s) => {
      // Tub, side console, sill, canopy rail.
      k.paint(flat ? 'base' : 'airDark').box(1.7, 0.8, 0.05, 0.01, [0.2, -0.76, s * 0.6]);
      k.paint('dark').box(1.8, 0.05, 0.1, 0.02, [0.2, -0.36, s * 0.58]).box(1.1, 0.12, 0.24, 0.02, [0.15, -0.56, s * 0.45]);
      switches(k, 0.4, -0.495, s * 0.45, 8, 3);
      k.paint('base');
      if (flat) {
        k.bar([[0.98, -0.36, s * 0.61], [0.66, 0.44, s * 0.48], [-0.6, 0.52, s * 0.48]], 0.02, 8);
        k.bar([[-0.05, -0.36, s * 0.58], [-0.1, 0.5, s * 0.48]], 0.022, 8);
      }
    });
    if (flat) k.paint('base').bar([[0.66, 0.44, -0.48], [0.66, 0.44, 0.48]], 0.02, 8).bar([[-0.1, 0.5, -0.48], [-0.1, 0.5, 0.48]], 0.022, 8);
    else
      for (const x of [0.62, -0.5]) {
        const hoop = Array.from({ length: 19 }, (_, i): P3 => {
          const a = (i / 18) * Math.PI;
          return [x - Math.sin(a) * 0.12, -0.36 + Math.sin(a) * 0.92, Math.cos(a) * 0.6];
        });
        k.paint('airDark').bar(hoop, 0.022, 8);
      }
    // Mirrors on the frame.
    k.paint('dark').both((s) => k.at([0.8, 0.36, s * 0.3], () => k.box(0.02, 0.05, 0.15, 0.008), 0, s * 0.3, 0));
    k.paint('gun').bar([[0.42, -1.05, 0], [0.45, -0.66, 0]], 0.018, 8);
    k.paint('dark').bar([[0.45, -0.68, 0], [0.47, -0.52, 0]], 0.022, 10).box(0.05, 0.04, 0.06, 0.012, [0.48, -0.51, 0]);
    arm(k, [0.08, -0.72, 0.26], [0.45, -0.6, 0.0], 1);
    k.paint('gun').box(0.07, 0.05, 0.05, 0.012, [0.5, -0.46, -0.44]);
    arm(k, [0.06, -0.58, -0.4], [0.47, -0.45, -0.44], -1);
    k.paint('base').box(0.06, 1.0, 1.2, 0.02, [-0.62, -0.66, 0]);
    seat(k, -0.12, 0, -1.15);
    k.paint('dark').box(1.8, 0.03, 1.2, 0, [0.2, -1.16, 0]);
  });
}

/** Bridge of a vessel: a console under wide windows, `half` metres to each side. `open`: the wheel stand of a boat without walls or a roof. */
export function bridge(k: Kit, eye: P3, scale: number, half: number, open = false): void {
  const [top, floor] = [0.58, -1.25];
  around(k, eye, scale, [[-1.18, floor, -half], [1.34, top + 0.4, half]], () => {
    k.paint('navalDark').side([[1.26, -0.4], [1.1, -0.4], [0.86, -0.45], [0.82, -0.49], [0.88, -0.85], [1.0, floor], [1.26, floor]], half, 0.015);
    k.paint('naval').side([[1.34, -0.392], [1.24, -0.392], [1.24, floor], [1.34, floor]], half, 0.01);
    const post = (z: number, r = 0.03) => k.paint('naval').bar([[1.28, -0.39, z], [1.02, top, z]], r, 8);
    if (!open) {
      for (let z = 0.8; z < half - 0.1; z += 0.72) k.both((s) => post(s * z));
      k.both((s) => post(s * half, 0.05));
    }
    k.at([0.9, -0.385, -0.42], () => screen(k, 'radar', 0.26, 0.165, [0, 0, 0]), 0, 0.2, -0.32);
    k.at([0.9, -0.385, 0.42], () => screen(k, 'status', 0.24, 0.165, [0, 0, 0]), 0, -0.2, -0.32);
    // Binnacle between them, wheel below it.
    k.paint('brass').lathe([[0.1, -0.12], [0.09, -0.02], [0.05, 0.03], [0.01, 0.04]], 'y', 20, [1.05, -0.36, 0]);
    k.at([0.9, -0.385, 0], () => {
      k.paint('navalDark').box(0.06, 0.15, 0.42, 0.012, [0.035, 0, 0]);
      dial(k, 'speed', [0, 0.004, -0.135], 0.052);
      dial(k, 'compass', [0, 0.004, 0], 0.062);
      dial(k, 'hull', [0, 0.004, 0.135], 0.052);
    }, 0, 0, -0.32);
    wheel(k, [0.6, -0.53, 0], 0.19);
    k.both((s) => {
      switches(k, 0.95, -0.42, s * 0.72, 4, 5);
      k.paint('gun').box(0.1, 0.08, 0.1, 0.02, [0.78, -0.46, s * 0.3]);
      if (open) return;
      sideWall(k, s * half, -1.1, 1.2, -0.42, top, floor, 'naval');
      // Handset on its hook.
      k.paint('dark').bar([[0.98, top - 0.28, s * (half - 0.08)], [0.96, top - 0.14, s * (half - 0.08)]], 0.018, 8);
    });
    k.paint('deck').box(2.4, 0.03, half * 2, 0, [0.05, floor, 0]);
    if (open) return;
    // Aft wall with a door, deckhead with pipes and lamps.
    k.paint('naval').box(0.06, top - floor, half * 2, 0.02, [-1.15, (top + floor) / 2, 0]);
    k.paint('navalDark').box(0.04, 1.5, 0.62, 0.05, [-1.1, floor + 0.8, 0.1]);
    k.paint('steel').torus(0.09, 0.012, 'x', [-1.06, floor + 0.85, 0.1], 18);
    k.paint('naval').box(2.4, 0.05, half * 2, 0.01, [0.05, top + 0.05, 0]).box(0.12, 0.14, half * 2, 0.03, [1.04, top, 0]);
    k.both((s) => k.paint('white').bar([[1.0, top - 0.02, s * 0.3], [-1.1, top - 0.02, s * 0.3]], 0.025, 8));
  });
}

/** The walker's armoured cage: thick frame, screens, and a control stick in each hand. */
export function cage(k: Kit, eye: P3, scale: number): void {
  around(k, eye, scale, [[-0.73, -1.2, -0.81], [1.2, 0.9, 0.81]], () => {
    k.paint('dark').side([[1.2, -0.38], [0.92, -0.33], [0.87, -0.345], [0.95, -0.37], [1.0, -0.7], [1.2, -0.7]], 0.62, 0.015);
    k.at([0.93, -0.425, 0], () => {
      k.paint('gun').box(0.02, 0.22, 1.2, 0.01, [0.03, 0, 0]);
      screen(k, 'status', 0.25, 0.14, [0, 0, 0]);
      screen(k, 'radar', 0.22, 0.14, [0, 0, -0.42]);
      dial(k, 'compass', [0, 0, 0.36], 0.062);
      dial(k, 'ready', [0, 0, 0.5], 0.055);
    }, 0, 0, -0.3);
    k.both((s) => {
      // Riveted posts leaning in to the roof slot.
      const post: P2[] = [[1.12, -0.42], [1.0, -0.42], [0.58, 0.5], [0.7, 0.5]];
      k.at([0, 0, s * 0.7], () => {
        k.paint('base').side(post, 0.05, 0.012);
        k.paint('steel');
        for (let i = 0; i < 6; i++) k.cyl(0.011, 0.112, 'z', 8, [1.03 - i * 0.075, -0.33 + i * 0.16, 0]);
      });
      k.paint('yellow').at([0.98, -0.3, s * 0.645], () => k.box(0.012, 0.16, 0.02, 0.003), 0, 0, 0.43);
      k.paint('base').box(1.8, 0.8, 0.07, 0.02, [0.1, -0.76, s * 0.78]).box(1.6, 0.12, 0.09, 0.02, [-0.2, 0.5, s * 0.68]).box(0.12, 1.0, 0.08, 0.02, [-0.1, 0.05, s * 0.75]);
      k.paint('dark').box(1.0, 0.1, 0.22, 0.02, [0.2, -0.58, s * 0.6]);
      switches(k, 0.3, -0.52, s * 0.6, 8, 3);
      // Stick, guard, gloved hand.
      k.paint('gun').bar([[0.72, -0.72, s * 0.23], [0.76, -0.5, s * 0.23]], 0.02, 8);
      k.paint('dark').bar([[0.76, -0.5, s * 0.23], [0.78, -0.375, s * 0.23]], 0.021, 10);
      k.paint('teamLight').cyl(0.01, 0.012, 'y', 10, [0.785, -0.362, s * 0.23]);
      arm(k, [0.3, -0.72, s * 0.42], [0.765, -0.43, s * 0.23], s);
    });
    k.paint('base').box(0.14, 0.13, 1.5, 0.03, [0.62, 0.53, 0]).box(1.5, 0.05, 1.5, 0.01, [-0.1, 0.6, 0]);
    k.box(0.06, 1.8, 1.5, 0.02, [-0.7, -0.3, 0]);
    seat(k, -0.15, 0, -1.2);
    k.paint('dark').box(1.8, 0.03, 1.5, 0, [0.2, -1.2, 0]);
  });
}

/**
 * Head and shoulders out of an open hatch. Build it inside the turret so it turns with the gunner.
 * `gun`: the commander's machine gun on the ring in front; `extra`: a second screen instead.
 */
export function openHatch(k: Kit, eye: P3, scale: number, o: { gun?: boolean; extra?: boolean } = {}): void {
  around(k, eye, scale, null, () => {
    // Ring, padding and the lid behind.
    k.paint('base').torus(0.52, 0.03, 'y', [0, -0.42, 0], 26);
    k.paint('dark').torus(0.475, 0.035, 'y', [0, -0.43, 0], 26);
    k.paint('camo').at([-0.72, -0.2, 0], () => k.cyl(0.48, 0.06, 'y', 28).cyl(0.4, 0.04, 'y', 24, [0, 0.05, 0]), 0, 0, 1.25);
    // Vision blocks round the front of the ring.
    for (let i = 0; i < 5; i++)
      k.at([0, -0.45, 0], () => {
        k.paint('base').box(0.13, 0.11, 0.19, 0.018, [0.68, 0, 0]);
        k.paint('gun').box(0.1, 0.016, 0.16, 0.005, [0.68, 0.06, 0]);
        k.paint('glass').box(0.012, 0.05, 0.14, 0.003, [0.61, 0.018, 0]);
      }, 0, (2 - i) * 0.44, 0);
    // Tablet on a jointed arm.
    k.paint('gun').bar([[0.5, -0.42, -0.3], [0.7, -0.46, -0.42], [0.83, -0.4, -0.37]], 0.014, 8);
    k.at([0.8, -0.35, -0.38], () => screen(k, 'radar', 0.25, 0.165, [0, 0, 0]), 0, 0.3, -0.3);
    k.at([0.84, -0.365, -0.08], () => {
      k.paint('dark').box(0.06, 0.13, 0.27, 0.014, [0.03, 0, 0]);
      dial(k, 'ready', [-0.005, 0, -0.064], 0.05);
      dial(k, 'hull', [-0.005, 0, 0.064], 0.05);
    }, 0, 0, -0.3);
    if (o.extra) {
      k.at([0.82, -0.355, 0.33], () => screen(k, 'status', 0.24, 0.155, [0, 0, 0]), 0, -0.25, -0.3);
      k.paint('gun').bar([[0.5, -0.42, 0.3], [0.7, -0.46, 0.4], [0.86, -0.4, 0.33]], 0.014, 8);
      dial(k, 'compass', [0.9, -0.36, 0.56], 0.05);
    }
    if (o.gun) {
      machineGun(k, [0.92, -0.39, 0.46], 0.85);
      arm(k, [0.12, -0.7, 0.61], [0.6, -0.38, 0.52], 1);
      arm(k, [0.16, -0.7, 0.25], [0.6, -0.38, 0.39], -1);
      k.paint('brass');
      for (let i = 0; i < 7; i++) k.cyl(0.0085, 0.075, 'x', 7, [1.0, -0.355 + Math.sin(i * 0.4) * 0.012 - i * 0.004, 0.485 + i * 0.019], 0.005);
    }
  });
}

/** The gunner's hands on a ring-mounted gun and the panel beside it. Build it on the mount, so it rises with the gun. */
export function ringGun(k: Kit, eye: P3, scale: number): void {
  around(k, eye, scale, null, () => {
    k.at([0.76, -0.36, -0.3], () => screen(k, 'radar', 0.21, 0.15, [0, 0, 0]), 0, 0.3, -0.3);
    k.at([0.78, -0.36, 0.3], () => {
      k.paint('dark').box(0.06, 0.14, 0.26, 0.014, [0.03, 0, 0]);
      dial(k, 'ready', [-0.005, 0, -0.062], 0.052);
      dial(k, 'speed', [-0.005, 0, 0.062], 0.052);
    }, 0, -0.3, -0.3);
    k.paint('gun').bar([[0.74, -0.42, -0.3], [0.9, -0.46, 0], [0.76, -0.42, 0.3]], 0.012, 8);
    // Spade grips behind the receiver.
    k.both((s) => {
      k.paint('gun').bar([[0.62, -0.41, s * 0.075], [0.5, -0.4, s * 0.09], [0.5, -0.27, s * 0.09], [0.6, -0.27, s * 0.06]], 0.011, 8);
      arm(k, [0.1, -0.62, s * 0.3], [0.5, -0.335, s * 0.095], s);
    });
  });
}

/** Turret roof as its commander sees it: non-slip panels, bolts, lifting eyes, a cable. `x` runs from back to front. */
export function roofWear(k: Kit, x0: number, x1: number, y: number, half: number): void {
  k.within(() => {
    const [mid, len] = [(x0 + x1) / 2, x1 - x0];
    k.both((s) => {
      // Ribbed mats in worn paint, a gap between them.
      for (let i = 0; i < 3; i++) {
        const x = x0 + ((i + 0.5) / 3) * len;
        k.paint('camo').box(len * 0.29, 0.012, half * 0.56, 0.005, [x, y + 0.003, s * half * 0.52]);
        k.paint('base');
        for (let j = 0; j < 4; j++) k.box(len * 0.25, 0.008, 0.018, 0.003, [x, y + 0.012, s * half * (0.32 + j * 0.1)]);
      }
      k.paint('gun');
      for (let i = 0; i < 7; i++) k.cyl(0.02, 0.022, 'y', 6, [x0 + ((i + 0.5) / 7) * len, y + 0.01, s * half * 0.93], 0.02, 0);
      k.torus(0.06, 0.018, 'z', [x1 - 0.1, y + 0.05, s * half * 0.7], 12);
      k.paint('steel').bar([[x0, y + 0.02, s * half * 0.12], [mid, y + 0.02, s * half * 0.16], [x1, y + 0.02, s * half * 0.1]], 0.014, 6);
    });
  });
}
