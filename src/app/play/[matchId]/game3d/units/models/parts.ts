/** Fittings shared by many models: running gear, hatches, machine guns, stowage, lamps, aerials. */

import { Matrix4, Vector3 } from 'three';
import type { Kit, P2, P3 } from '../kit';

export interface RunningGear {
  /** Front idler, rear sprocket: centre and radius. */
  idler: readonly [number, number, number];
  sprocket: readonly [number, number, number];
  /** Road wheels: front and rear centre x, how many, radius. */
  road: readonly [number, number, number, number];
  /** Track centre line from the middle, and its width. */
  z: number;
  width: number;
}

const LINK = 0.17;
const THICK = 0.075;

/** Closed track line around the wheels, running backwards along the ground, as (x, y, direction). */
function trackLine(g: RunningGear, links: number): { x: number; y: number; a: number }[] {
  const [front, rear, , r] = g.road;
  const circles: [number, number, number][] = [[g.idler[0], g.idler[1], g.idler[2]], [g.sprocket[0], g.sprocket[1], g.sprocket[2]], [front, r + THICK, r], [rear, r + THICK, r]];
  const pts: P2[] = [];
  for (const [x, y, rad] of circles) for (let i = 0; i < 40; i++) pts.push([x + Math.cos((i / 40) * Math.PI * 2) * (rad + THICK / 2), y + Math.sin((i / 40) * Math.PI * 2) * (rad + THICK / 2)]);
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: P2[]) => {
    const h: P2[] = [];
    for (const p of list) {
      while (h.length > 1 && (h[h.length - 1][0] - h[h.length - 2][0]) * (p[1] - h[h.length - 2][1]) - (h[h.length - 1][1] - h[h.length - 2][1]) * (p[0] - h[h.length - 2][0]) <= 0) h.pop();
      h.push(p);
    }
    return h.slice(0, -1);
  };
  const hull = [...half(pts), ...half([...pts].reverse())].reverse();
  // The top run hangs a little between its rollers.
  const line: P2[] = [];
  hull.forEach((p, i) => {
    const q = hull[(i + 1) % hull.length];
    line.push(p);
    const length = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (length < 1 || p[1] < g.idler[1]) return;
    for (let k = 1; k < 24; k++) line.push([p[0] + ((q[0] - p[0]) * k) / 24, p[1] + ((q[1] - p[1]) * k) / 24 - Math.abs(Math.sin((k / 24) * Math.PI * 3)) * 0.035]);
  });
  const lengths = line.map((p, i) => Math.hypot(line[(i + 1) % line.length][0] - p[0], line[(i + 1) % line.length][1] - p[1]));
  const total = lengths.reduce((a, b) => a + b, 0);
  const out: { x: number; y: number; a: number }[] = [];
  let [seg, before] = [0, 0];
  for (let i = 0; i < links; i++) {
    const s = (i / links) * total;
    while (before + lengths[seg] < s) before += lengths[seg++];
    const [p, q] = [line[seg], line[(seg + 1) % line.length]];
    const t = (s - before) / Math.max(lengths[seg], 1e-6);
    out.push({ x: p[0] + (q[0] - p[0]) * t, y: p[1] + (q[1] - p[1]) * t, a: Math.atan2(q[1] - p[1], q[0] - p[0]) });
  }
  return out;
}

/** Tracks, road wheels, idlers, sprockets and return rollers on both sides. */
export function runningGear(k: Kit, g: RunningGear): void {
  const [front, rear, count, r] = g.road;
  const guess = trackLine(g, 200);
  const length = guess.reduce((s, p, i) => s + Math.hypot(guess[(i + 1) % 200].x - p.x, guess[(i + 1) % 200].y - p.y), 0);
  const links = k.lod === 0 ? Math.round(length / LINK) : k.lod === 1 ? 34 : 14;
  const line = trackLine(g, links);
  k.both((side) => {
    const z = g.z * side;
    k.paint('track');
    if (k.lod === 0) {
      const frames = line.map((p) => new Matrix4().makeRotationZ(p.a).setPosition(p.x, p.y, z));
      const back = frames.map((m) => m.clone().invert());
      const q = new Vector3();
      frames.forEach((_, i) => {
        const next = frames[(i + 1) % links];
        const step = (p: Vector3): readonly [number, number, number, number] => {
          q.copy(p).applyMatrix4(back[i]).applyMatrix4(next);
          return [q.x - p.x, q.y - p.y, q.z - p.z, length / links];
        };
        k.rigged('track', step, () => {
          k.at([line[i].x, line[i].y, z], () => {
            // Running clockwise, the outside of the loop is on the left of its direction.
            k.box(LINK * 0.8, 0.035, g.width * 0.94, 0);
            k.as('rubber', () => k.both((s) => k.box(LINK * 0.62, 0.035, g.width * 0.42, 0, [0, 0.03, s * g.width * 0.235])));
            k.box(LINK * 1.02, 0.05, 0.05, 0, [LINK * 0.4, 0, side * g.width * 0.48]);
            k.box(0.05, 0.09, 0.05, 0, [0, -0.055, 0]);
          }, 0, 0, line[i].a);
        });
      });
    } else {
      const half = g.width / 2;
      const ring = (o: number): P3[] => line.map((p) => [p.x - Math.sin(p.a) * o, p.y + Math.cos(p.a) * o, 0]);
      const [outer, inner] = [ring(THICK / 2), ring(-THICK / 2)];
      const verts: P3[] = [];
      const faces: number[][] = [];
      const move = (o: P3[], s: number): P3[] => o.map(([x, y]) => [x, y, z + s * half]);
      verts.push(...move(outer, 1), ...move(outer, -1), ...move(inner, 1), ...move(inner, -1));
      for (let i = 0; i < links; i++) {
        const j = (i + 1) % links;
        faces.push([i, j, links + j, links + i], [2 * links + i, 3 * links + i, 3 * links + j, 2 * links + j], [i, 2 * links + i, 2 * links + j, j], [links + i, links + j, 3 * links + j, 3 * links + i]);
      }
      k.on('chassis', [0, 0, 0], () => k.mesh(verts, faces, [], 0.5));
    }
    const wheels = k.lod === 2 ? Math.ceil(count / 2) : count;
    for (let i = 0; i < wheels; i++) {
      const x = front + ((rear - front) * i) / (wheels - 1);
      roadWheel(k, x, r + THICK, z, k.lod === 2 ? r * 1.1 : r, g.width * 0.86, side);
    }
    roadWheel(k, g.idler[0], g.idler[1], z, g.idler[2], g.width * 0.7, side);
    sprocket(k, g.sprocket[0], g.sprocket[1], z, g.sprocket[2], g.width * 0.8, side);
    k.fine(() => {
      for (let i = 0; i < 3; i++) {
        const x = front + ((rear - front) * (i + 0.6)) / 3.2;
        k.on('wheel', [x, g.idler[1] + 0.2, z], () => k.paint('rubber').cyl(0.1, g.width * 0.6, 'z', 12, [x, g.idler[1] + 0.2, z]), 0.1);
      }
      // Swing arms.
      k.on('chassis', [0, 0, 0], () => {
        k.paint('dark');
        for (let i = 0; i < count; i++) {
          const x = front + ((rear - front) * i) / (count - 1);
          k.bar([[x, r + THICK, z - side * g.width * 0.42], [x + 0.38, r + 0.32, z - side * g.width * 0.5]], 0.06, 8);
        }
      });
    });
  });
}

/** Steel disc wheel with a rubber tyre, dished outwards on `side`. */
function roadWheel(k: Kit, x: number, y: number, z: number, r: number, w: number, side: number): void {
  k.on('wheel', [x, y, z], () => {
    if (k.lod === 2) return void k.paint('dark').cyl(r, w, 'z', 14, [x, y, z]);
    k.paint('rubber');
    if (k.lod === 0) k.both((s) => k.lathe([[r * 0.8, -w * 0.2], [r * 0.99, -w * 0.18], [r * 0.99, w * 0.18], [r * 0.8, w * 0.2]], 'z', 20, [x, y, z + s * w * 0.29], true));
    else k.cyl(r, w, 'z', 18, [x, y, z]);
    k.paint('base');
    const o = side * w;
    const c: P3 = [x, y, z];
    k.lathe([[0.02, side * w * 0.36], [r * 0.18, side * w * 0.36], [r * 0.24, side * w * 0.3], [r * 0.36, o * 0.26], [r * 0.7, o * 0.42], [r * 0.8, o * 0.5], [r * 0.84, o * 0.5], [r * 0.84, o * 0.1], [0.02, o * 0.1]], 'z', 20, c);
    k.fine(() => {
      k.paint('steel').cyl(r * 0.15, 0.05, 'z', 10, [x, y, z + o * 0.38]);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        k.cyl(0.018, 0.03, 'z', 5, [x + Math.cos(a) * r * 0.3, y + Math.sin(a) * r * 0.3, z + o * 0.3], 0.018, 0);
        k.as('dark', () => k.cyl(r * 0.085, 0.012, 'z', 7, [x + Math.cos(a + 0.4) * r * 0.54, y + Math.sin(a + 0.4) * r * 0.54, z + o * 0.355], r * 0.085, 0));
      }
    });
  }, r);
}

function sprocket(k: Kit, x: number, y: number, z: number, r: number, w: number, side: number): void {
  k.on('wheel', [x, y, z], () => {
    k.paint('track');
    if (k.lod > 0) return void k.cyl(r, w, 'z', 14, [x, y, z]);
    k.both((s) => {
      k.cyl(r * 0.92, 0.05, 'z', 22, [x, y, z + s * w * 0.42]);
      for (let i = 0; i < 11; i++) {
        const a = (i / 11) * Math.PI * 2;
        k.at([x + Math.cos(a) * r * 0.96, y + Math.sin(a) * r * 0.96, z + s * w * 0.42], () => k.box(0.12, 0.08, 0.05, 0.01), 0, 0, a);
      }
    });
    k.cyl(r * 0.6, w * 0.8, 'z', 16, [x, y, z]);
    k.paint('base').lathe([[r * 0.62, 0], [r * 0.62, side * w * 0.44], [r * 0.45, side * w * 0.56], [r * 0.2, side * w * 0.6], [0.01, side * w * 0.6]], 'z', 18, [x, y, z]);
  }, r);
}

/** Rubber-tyred wheel with lugs, rim and hub. The outside faces `side`. */
export function tyre(k: Kit, x: number, z: number, r: number, w: number, side: number, steers = false, y = r): void {
  k.on(steers ? 'steer' : 'wheel', [x, y, z], () => {
    const c: P3 = [x, y, z];
    const h = w / 2;
    k.paint('rubber');
    if (k.lod === 2) return void k.cyl(r, w, 'z', 14, c);
    k.lathe([[r * 0.58, -h * 0.8], [r * 0.8, -h], [r * 0.93, -h * 0.92], [r, -h * 0.68], [r, h * 0.68], [r * 0.93, h * 0.92], [r * 0.8, h], [r * 0.58, h * 0.8]], 'z', 26, c, true);
    k.fine(() => {
      const lugs = 22;
      for (let i = 0; i < lugs; i++)
        k.both((s) => {
          const a = ((i + (s > 0 ? 0 : 0.5)) / lugs) * Math.PI * 2;
          k.at([x + Math.cos(a) * r, y + Math.sin(a) * r, z + s * h * 0.42], () => k.box(r * 0.05, r * 0.13, h * 0.8, 0), 0.0, 0, a);
        });
    });
    const o = side * h;
    k.paint('base').lathe([[r * 0.6, 0], [r * 0.6, o * 0.78], [r * 0.56, o * 0.86], [r * 0.5, o * 0.8], [r * 0.44, o * 0.3], [r * 0.24, o * 0.42], [r * 0.2, o * 0.82], [0.01, o * 0.86]], 'z', 20, c);
    k.fine(() => {
      k.paint('steel');
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        k.cyl(r * 0.03, 0.05, 'z', 6, [x + Math.cos(a) * r * 0.33, y + Math.sin(a) * r * 0.33, z + o * 0.42], r * 0.03, 0);
      }
    });
  }, r);
}

/** Round crew hatch with a raised lid, handle and periscopes around it. */
export function hatch(k: Kit, x: number, y: number, z: number, r = 0.3, periscopes = 5): void {
  k.cyl(r, 0.07, 'y', 20, [x, y + 0.035, z]);
  k.fine(() => {
    k.cyl(r * 0.82, 0.05, 'y', 20, [x, y + 0.09, z]);
    k.as('steel', () => k.bar([[x - 0.09, y + 0.11, z], [x - 0.09, y + 0.16, z], [x + 0.09, y + 0.16, z], [x + 0.09, y + 0.11, z]], 0.012));
    k.as('dark', () => k.box(0.1, 0.05, 0.16, 0.01, [x - r * 1.02, y + 0.06, z]));
    for (let i = 0; i < periscopes; i++) {
      const a = ((i - (periscopes - 1) / 2) / Math.max(1, periscopes - 1)) * 2.6;
      k.at([x, y, z], () => {
        k.box(0.09, 0.1, 0.17, 0.015, [r + 0.05, 0.05, 0]);
        k.as('glass', () => k.box(0.012, 0.05, 0.13, 0, [r + 0.1, 0.06, 0]));
      }, 0, -a, 0);
    }
  });
}

/** Heavy machine gun on a pintle, pointing forward; the origin is its pivot. */
export function machineGun(k: Kit, p: P3, length = 1.5): void {
  k.at(p, () => {
    k.paint('gun');
    k.box(0.5, 0.13, 0.1, 0.015, [0.05, 0, 0]);
    k.cyl(0.02, length * 0.62, 'x', 8, [0.3 + length * 0.31, 0.02, 0]);
    k.mid(() => {
      k.cyl(0.035, 0.09, 'x', 8, [0.3 + length * 0.62, 0.02, 0]);
      k.cyl(0.034, 0.3, 'x', 10, [0.42, 0.02, 0]);
    });
    k.fine(() => {
      k.bar([[-0.2, 0.02, -0.07], [-0.34, 0.02, -0.07]], 0.014);
      k.bar([[-0.2, 0.02, 0.07], [-0.34, 0.02, 0.07]], 0.014);
      k.box(0.05, 0.05, 0.02, 0.004, [0.2, 0.09, 0]);
      k.paint('base').box(0.2, 0.18, 0.13, 0.015, [0.08, -0.05, 0.14]);
      k.as('brass', () => k.box(0.05, 0.04, 0.07, 0.01, [0.12, 0.05, 0.07]));
      k.paint('gun').bar([[0, -0.05, 0], [0, -0.28, 0]], 0.03);
    });
  });
}

/** Row of smoke grenade tubes fanned out on `side`. */
export function smokeTubes(k: Kit, p: P3, side: number, n = 4): void {
  k.mid(() =>
    k.at(p, () => {
      k.paint('base').box(0.12, 0.06, 0.12 * n, 0.01, [-0.08, -0.05, 0]);
      for (let i = 0; i < n; i++)
        k.at([0, 0, (i - (n - 1) / 2) * 0.115], () => {
          k.paint('gun').pipe(0.045, 0.034, 0.26, 'x', 10, [0.04, 0, 0]);
        }, 0, side * -0.28 - (i - (n - 1) / 2) * 0.09, 0.55);
    }),
  );
}

export function aerial(k: Kit, p: P3, h = 2.2): void {
  k.mid(() => {
    k.paint('dark').cyl(0.045, 0.16, 'y', 8, [p[0], p[1] + 0.08, p[2]], 0.03);
    k.bar([[p[0], p[1] + 0.1, p[2]], [p[0] - h * 0.03, p[1] + h * 0.55, p[2]], [p[0] - h * 0.11, p[1] + h, p[2]]], 0.012, 5, 0.006);
  });
}

/** Marking light on a short stalk, bright enough to tell sides apart at night. */
export function beacon(k: Kit, p: P3, near = 1): void {
  const size = k.lod === 2 ? near * 1.8 : near;
  k.mid(() => k.paint('dark').cyl(0.055 * size, 0.06 * size, 'y', 10, [p[0], p[1] + 0.03 * size, p[2]]));
  k.paint('teamLight').lathe([[0.05 * size, 0.06 * size], [0.05 * size, 0.12 * size], [0.03 * size, 0.16 * size], [0.005, 0.17 * size]], 'y', 10, p);
}

export function headLamp(k: Kit, p: P3, r = 0.09): void {
  k.mid(() => {
    k.paint('dark').cyl(r * 1.15, 0.1, 'x', 14, [p[0] - 0.03, p[1], p[2]]);
    k.paint('headLamp').cyl(r, 0.02, 'x', 14, [p[0] + 0.025, p[1], p[2]]);
  });
}

export function tailLamp(k: Kit, p: P3): void {
  k.mid(() => k.paint('tailLamp').box(0.03, 0.07, 0.16, 0.01, p));
}

export function jerryCan(k: Kit, p: P3, turn = 0): void {
  k.fine(() =>
    k.at(p, () => {
      k.box(0.16, 0.42, 0.33, 0.035, [0, 0.21, 0]);
      k.box(0.17, 0.2, 0.2, 0.01, [0, 0.21, 0]);
      k.bar([[0, 0.42, -0.1], [0, 0.48, -0.08], [0, 0.48, 0.06], [0, 0.42, 0.08]], 0.014);
    }, 0, turn, 0),
  );
}

/** Rolled tarpaulin or bedroll lying across z. */
export function roll(k: Kit, p: P3, length: number, r = 0.12): void {
  k.mid(() => {
    k.paint('canvas').lathe([[r * 0.7, -length / 2], [r, -length / 2 + 0.03], [r * 1.04, -length * 0.2], [r * 0.96, 0], [r * 1.05, length * 0.24], [r, length / 2 - 0.03], [r * 0.7, length / 2]], 'z', 12, p);
    k.fine(() => k.paint('leather').both((s) => k.torus(r * 1.03, 0.012, 'z', [p[0], p[1], p[2] + s * length * 0.27], 14)));
  });
}

export function backpack(k: Kit, p: P3, turn = 0): void {
  k.fine(() =>
    k.at(p, () => {
      k.paint('canvas').box(0.28, 0.42, 0.36, 0.08, [0, 0.21, 0]);
      k.box(0.12, 0.24, 0.26, 0.05, [0.17, 0.16, 0]);
      k.box(0.3, 0.1, 0.38, 0.04, [0, 0.42, 0]);
    }, 0, turn, 0),
  );
}

export function ammoBox(k: Kit, p: P3, turn = 0): void {
  k.fine(() => k.at(p, () => k.paint('base').box(0.32, 0.2, 0.16, 0.015, [0, 0.1, 0]).box(0.33, 0.03, 0.17, 0.01, [0, 0.2, 0]), 0, turn, 0));
}

/** Grille of slats over a dark well, lying flat. */
export function grille(k: Kit, p: P3, x: number, z: number, slats = 9): void {
  k.mid(() => {
    k.paint('dark').box(x, 0.02, z, 0, p);
    k.fine(() => {
      k.paint('base');
      for (let i = 0; i < slats; i++) k.at([p[0] - x / 2 + ((i + 0.5) * x) / slats, p[1] + 0.02, p[2]], () => k.box((x / slats) * 0.62, 0.012, z * 0.96, 0), 0, 0, 0.5);
      k.both((s) => k.box(x, 0.045, 0.04, 0.01, [p[0], p[1] + 0.012, p[2] + (s * z) / 2]));
      k.both((s) => k.box(0.04, 0.045, z, 0.01, [p[0] + (s * x) / 2, p[1] + 0.012, p[2]]));
    });
  });
}

/** Rail cage: posts between a lower and an upper rail along the points. */
export function basket(k: Kit, line: readonly P3[], h: number, rails = 3): void {
  k.fine(() => {
    k.paint('base');
    for (let r = 0; r < rails; r++) k.bar(line.map(([x, y, z]): P3 => [x, y + (h * r) / (rails - 1), z]), 0.016, 5);
    for (let i = 0; i + 1 < line.length; i++) {
      const [a, b] = [line[i], line[i + 1]];
      const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / 0.4));
      for (let j = 0; j <= n; j++) {
        const t = j / n;
        const p: P3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
        k.bar([p, [p[0], p[1] + h, p[2]]], 0.014, 5);
      }
    }
  });
}

/** Spare track links, tools and cable: what crews hang on armour. */
export function tools(k: Kit, p: P3, side: number): void {
  k.fine(() => {
    const [x, y, z] = p;
    k.paint('wood').bar([[x - 0.55, y, z], [x + 0.35, y, z]], 0.018, 6);
    k.paint('steel').box(0.24, 0.025, 0.2, 0.01, [x + 0.45, y, z]);
    k.paint('steel').bar([[x - 0.5, y, z - side * 0.16], [x + 0.6, y, z - side * 0.16]], 0.016, 6);
    k.paint('base').box(0.06, 0.05, 0.3, 0.01, [x - 0.2, y, z - side * 0.08]).box(0.06, 0.05, 0.3, 0.01, [x + 0.2, y, z - side * 0.08]);
  });
}

export function cable(k: Kit, points: readonly P3[], r = 0.022): void {
  k.fine(() => {
    k.paint('steel').bar(points, r, 6);
    for (const p of [points[0], points[points.length - 1]]) k.torus(0.06, 0.02, 'y', p, 10);
  });
}

/** The cab round a driver whose eye is at `p`: windscreen frame, dashboard and wheel, seen only from the seat. */
export function cockpit(k: Kit, p: P3, half = 0.72, wheel = true): void {
  k.within(() =>
    k.at(p, () => {
      k.paint('dark').box(0.34, 0.16, half * 2, 0.04, [0.78, -0.5, 0]);
      k.box(0.12, 0.09, 0.36, 0.03, [0.66, -0.41, wheel ? -0.02 : 0]);
      k.both((s) => {
        k.paint('base').bar([[0.98, -0.45, s * half], [0.6, 0.42, s * half * 0.92], [-0.6, 0.46, s * half * 0.92]], 0.035, 8);
        k.bar([[-0.35, -0.45, s * half], [-0.4, 0.45, s * half * 0.92]], 0.04, 8);
        k.paint('dark').box(1.2, 0.08, 0.1, 0.02, [0.25, -0.46, s * half]);
      });
      k.paint('base').bar([[0.6, 0.42, -half * 0.92], [0.6, 0.42, half * 0.92]], 0.035, 8);
      if (wheel) {
        k.paint('leather').at([0.5, -0.44, 0], () => k.torus(0.2, 0.016, 'y', [0, 0, 0], 22).bar([[-0.19, 0, 0], [0.19, 0, 0]], 0.012, 6).bar([[0, 0, -0.19], [0, 0, 0.19]], 0.012, 6), 0, 0, 0.5);
      }
      k.paint('glass').both((s) => k.cyl(0.05, 0.012, 'x', 12, [0.6, -0.41, s * 0.075]));
    }),
  );
}

/** A sensor head: armoured box with a glass face looking forward. */
export function sight(k: Kit, p: P3, x: number, y: number, z: number, paint: 'camo' | 'base' | 'naval' | 'air' = 'camo'): void {
  k.paint(paint).box(x, y, z, 0.03, [p[0], p[1] + y / 2, p[2]]);
  k.mid(() => k.paint('glass').box(0.02, y * 0.6, z * 0.68, 0.005, [p[0] + x / 2 + 0.003, p[1] + y * 0.55, p[2]]));
}
