/** Paints and repeated fittings the structure models are assembled from. */

import { Color } from 'three';
import { FITTED, STENCIL_ROWS, surface, type Kit, type P3, type Stencil, type Surface } from './kit';

export const PAINT = {
  concrete: surface('concrete', '#a7a299'),
  concreteDark: surface('concrete', '#77746d'),
  panel: surface('panel', '#aaa596', { role: 'walls' }),
  panelDark: surface('panel', '#78786f'),
  plaster: surface('plaster', '#c9c4b6', { role: 'walls' }),
  whiteWall: surface('plaster', '#dcdad2'),
  /** Smooth precast sills, lintels and door frames. */
  cast: surface('plaster', '#a5a095'),
  white: surface('paint', '#dcdad2'),
  brick: surface('brick', '#8a5a45'),
  slab: surface('concrete', '#9a958a', { kind: 'ground', role: 'ground' }),
  asphalt: surface('asphalt', '#4b4b4a', { kind: 'ground' }),
  gravel: surface('gravel', '#8a857a'),
  roof: surface('gravel', '#77746c', { role: 'roof' }),
  steel: surface('corrugated', '#a3a8a8', { role: 'cladding' }),
  /** Slats of a roller door: ribs that lie level. */
  shutter: surface('corrugated', '#b4b7b3', { turned: true }),
  steelBlue: surface('corrugated', '#6f7f88', { role: 'cladding' }),
  steelTan: surface('corrugated', '#a4977b', { role: 'cladding' }),
  steelOlive: surface('corrugated', '#6b6f55', { role: 'field' }),
  steelRoof: surface('corrugated', '#7c8284', { role: 'roof' }),
  grey: surface('paint', '#7c8183'),
  dark: surface('paint', '#33373a'),
  black: surface('paint', '#191b1c'),
  /** The inside of a hall seen through its open door: a box as big as the door, drawn by the shader. */
  hall: surface('flat', '#1c1e1f', { kind: 'hall' }),
  pale: surface('paint', '#c6c8c4'),
  /** The same without scratches, for small curved ends. */
  enamel: surface('flat', '#c6c8c4'),
  olive: surface('paint', '#5a6045', { role: 'field' }),
  sand: surface('paint', '#a59572', { role: 'field' }),
  yellow: surface('paint', '#c4921b'),
  red: surface('paint', '#a52a1e'),
  green: surface('paint', '#2f7a4c'),
  galvanised: surface('paint', '#9ba1a3', { kind: 'metal' }),
  bare: surface('paint', '#6d7274', { kind: 'metal' }),
  plate: surface('plate', '#7a746c'),
  tread: surface('tread', '#6c6f72'),
  rust: surface('rust', '#6b3d22'),
  copper: surface('rust', '#7a5a3a'),
  bag: surface('fabric', '#94845f', { role: 'field' }),
  bagDark: surface('fabric', '#7d6f52', { role: 'field' }),
  canvas: surface('fabric', '#6f7254', { role: 'field' }),
  wood: surface('planks', '#9a7648'),
  scaffoldBoard: surface('planks', '#8c7f69'),
  glass: surface('flat', '#1b2a33', { kind: 'glass' }),
  lamp: surface('flat', '#ffdca6', { kind: 'lamp' }),
  beacon: surface('flat', '#ff2a14', { kind: 'beacon' }),
  fence: surface('flat', '#8d9294', { kind: 'fence' }),
  team: surface('paint', '#ffffff', { team: true }),
  teamCloth: surface('flat', '#ffffff', { team: true }),
  mark: surface('decal', '#d9d6cb', { kind: 'decal' }),
  markYellow: surface('decal', '#d2a11f', { kind: 'decal' }),
  markBlack: surface('decal', '#17181a', { kind: 'decal' }),
  markGreen: surface('decal', '#2c8a52', { kind: 'decal' }),
  line: surface('flat', '#cfccc0', { kind: 'ground' }),
  orange: surface('paint', '#d9601a'),
  navy: surface('paint', '#27303f'),
  skin: surface('flat', '#a8745a'),
  ore: surface('rust', '#c08a3a'),
  amber: surface('flat', '#ff9a1c', { kind: 'beacon' }),
  revetment: surface('concrete', '#8b8578'),
  // Inside a workshop, under its own lights.
  bayWall: surface('panel', '#a8a69c', { kind: 'bay' }),
  bayFloor: surface('concrete', '#8f8c84', { kind: 'bay' }),
  bayDark: surface('paint', '#4a4f50', { kind: 'bay' }),
  primer: surface('paint', '#7d5a45', { kind: 'bay' }),
  bayLamp: surface('flat', '#fff2d8', { kind: 'bay' }),
  weld: surface('flat', '#bfe0ff', { kind: 'weld' }),
  // The nation's own finishes, for its roofs and towers (nations.ts).
  ownWall: surface('plaster', '#a0a0a0', { role: 'walls' }),
  ownCladding: surface('panel', '#a0a0a0', { role: 'cladding' }),
  ownRoof: surface('corrugated', '#a0a0a0', { role: 'roof' }),
  ownTrim: surface('paint', '#a0a0a0', { role: 'trim' }),
  lineYellow: surface('flat', '#c7981d', { kind: 'ground' }),
} as const;
export type PaintName = keyof typeof PAINT;
const P = PAINT;

/** Top of the foundation slab: where every model stands. */
export const PAD = 0.045;
/** How far foundations reach below the highest ground under them. */
const FOOTING = 5;

/** Foundation: a slab on a deep footing, so sloping ground never shows a gap. */
export function pad(k: Kit, w: number, d: number, top: Surface = P.slab): void {
  const [x, z] = [w - 0.04, d - 0.04];
  k.box(0, -FOOTING, 0, x, FOOTING + PAD, z, P.concreteDark, { bevel: 0.015, top });
  // Joints in the slab, and a kerb.
  k.detail(() => {
    for (let i = 1; i < w; i++) k.box(i - w / 2, PAD, 0, 0.008, 0.0015, z - 0.05, P.dark);
    for (let i = 1; i < d; i++) k.box(0, PAD, i - d / 2, x - 0.05, 0.0015, 0.008, P.dark);
  });
}

/** Painted rectangle on the ground. */
export function line(k: Kit, x: number, z: number, w: number, d: number, m: Surface = P.line, y = PAD): void {
  const h = y + 0.006;
  k.poly([[x - w / 2, h, z + d / 2], [x + w / 2, h, z + d / 2], [x + w / 2, h, z - d / 2], [x - w / 2, h, z - d / 2]], m);
}

/** A stencil laid on any plane: `o` is its lower left corner, `right` and `up` its edges. */
export function stencil(k: Kit, name: Stencil, o: P3, right: P3, up: P3, m: Surface = P.mark, u0 = 0, u1 = 1): void {
  const row = STENCIL_ROWS.indexOf(name);
  const v0 = (row + 0.97) / STENCIL_ROWS.length;
  const v1 = (row + 0.03) / STENCIL_ROWS.length;
  const add = (a: P3, b: P3): P3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  k.poly([o, add(o, right), add(add(o, right), up), add(o, up)], m, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
}

/** Hazard stripes along the ground or a wall face: black band with yellow bars. */
export function hazardGround(k: Kit, x: number, z: number, w: number, d: number): void {
  line(k, x, z, w, d, P.black);
  const y = PAD + 0.012;
  if (w >= d) stencil(k, 'hazard', [x - w / 2, y, z + d / 2], [w, 0, 0], [0, 0, -d], P.markYellow, 0, w / d / 8);
  else stencil(k, 'hazard', [x + w / 2, y, z + d / 2], [0, 0, -d], [-w, 0, 0], P.markYellow, 0, d / w / 8);
}

// ---------------------------------------------------------------------------
// Walls. These build on a face in the current space: x along the wall, y up, the wall plane at z = 0
// facing +Z. Use `k.at(x, y, z, yaw)` to put the face where it belongs.
// ---------------------------------------------------------------------------

/** Run `build` once for each side of a w x d block centred on (x, z): facing +Z, -X, -Z, +X. */
export function sides(k: Kit, x: number, z: number, w: number, d: number, build: (length: number, side: number) => void): void {
  for (let i = 0; i < 4; i++) {
    const yaw = (i * Math.PI) / 2;
    const out = i % 2 === 0 ? d / 2 : w / 2;
    // Yaw turns clockwise from above, so the face normal goes +Z, -X, -Z, +X.
    k.at(x - Math.sin(yaw) * out, 0, z + Math.cos(yaw) * out, yaw, () => build(i % 2 === 0 ? w : d, i));
  }
}

/** What the window shader (material.ts) reads as a colour: the opening's size and its panes. */
const opening = (w: number, h: number, panes: number): Surface => ({ ...surface('flat', '#000000', { kind: 'window' }), tint: new Color(w / 2, h / 2, panes / 16) });

/**
 * Glazed opening. Its reveal, frame, panes and the room behind them are drawn by the shader on one flat
 * rectangle, as deep as they would be; only the sill and the lintel stand out of the wall.
 */
export function window3(k: Kit, x: number, y: number, w: number, h: number, panes = 2): void {
  if (k.level > FITTED) return k.poly([[x - w / 2, y, 0.008], [x + w / 2, y, 0.008], [x + w / 2, y + h, 0.008], [x - w / 2, y + h, 0.008]], P.glass);
  const [t, z] = [0.012, 0.005];
  k.poly([[x - w / 2, y, z], [x + w / 2, y, z], [x + w / 2, y + h, z], [x - w / 2, y + h, z]], opening(w, h, panes), [[0, 0], [1, 0], [1, 1], [0, 1]]);
  k.detail(() => {
    k.box(x, y - t, 0.011, w + 2.4 * t, t, 0.022, P.cast, { bottom: true });
    k.box(x, y + h, 0.005, w + 2.4 * t, t, 0.01, P.cast, { bottom: true });
    for (const s of [-1, 1]) k.box(x + (s * (w + t * 0.7)) / 2, y, 0.004, t * 0.7, h, 0.008, P.cast);
  });
}

/** A row of equal windows centred on x. */
export function windows(k: Kit, x: number, y: number, length: number, n: number, w: number, h: number, panes = 2): void {
  // From afar a row runs together into one band, a little lower for the wall between.
  if (k.level === 3) return window3(k, x, y + h * 0.12, length * (1 - 1 / n) + w, h * 0.76);
  for (let i = 0; i < n; i++) window3(k, x + ((i + 0.5) / n - 0.5) * length, y, w, h, panes);
}

/** Steel personnel door with a step, canopy and lamp. */
export function door(k: Kit, x: number, y = PAD, m: Surface = P.team): void {
  // Proud of the plinth, which runs on behind it.
  k.box(x, y, 0.01, 0.12, 0.2, 0.02, m);
  k.box(x, y + 0.225, 0.045, 0.19, 0.012, 0.09, P.dark);
  k.detail(() => {
    // The leaf sits deep in its frame: dark gap all round, a pressed panel, kick plate, hinges and a lever.
    for (const s of [-1, 1]) {
      k.box(x + s * 0.068, y, 0.019, 0.016, 0.216, 0.038, P.cast);
      k.box(x + s * 0.0585, y, 0.0205, 0.003, 0.2, 0.002, P.black);
    }
    k.box(x, y + 0.2, 0.019, 0.152, 0.018, 0.038, P.cast, { bottom: true });
    k.box(x, y + 0.197, 0.0205, 0.12, 0.003, 0.002, P.black);
    k.box(x, y + 0.004, 0.0205, 0.108, 0.03, 0.002, P.galvanised);
    k.box(x, y + 0.045, 0.0205, 0.08, 0.055, 0.003, m);
    for (const h of [0.03, 0.1, 0.17]) k.box(x - 0.054, y + h, 0.022, 0.008, 0.016, 0.005, P.dark);
    k.box(x + 0.046, y + 0.092, 0.0215, 0.01, 0.026, 0.004, P.dark);
    k.box(x + 0.038, y + 0.104, 0.027, 0.026, 0.005, 0.005, P.galvanised);
    k.box(x, y, 0.04, 0.18, 0.014, 0.08, P.concrete);
    k.box(x, y + 0.12, 0.021, 0.06, 0.05, 0.004, P.glass);
    k.box(x, y + 0.2, 0.05, 0.05, 0.014, 0.03, P.lamp);
  });
}

/**
 * Big roll-up door in a portal. `works`: opens with the structure's door value onto a dark wall; `through`: the
 * same onto a room the model has behind it; `raised`: stands open onto such a room.
 */
export function rollDoor(k: Kit, x: number, w: number, h: number, mode: 'works' | 'through' | 'raised' = 'works'): void {
  const y = PAD;
  const t = 0.05;
  const m = P.shutter;
  if (mode === 'works') k.box(x, y, 0.004, w, h, 0.01, P.black);
  if (mode === 'raised') k.box(x, y + h * 0.84, 0.014, w, h * 0.16, 0.012, m, { bottom: true });
  else k.moving('roll', [x, y + h, 0], [0.92], () => {
    k.box(x, y, 0.014, w, h, 0.012, m, { bottom: true });
    k.box(x, y + 0.004, 0.02, w - 0.01, 0.026, 0.016, P.dark, { bottom: true });
  });
  k.box(x - w / 2 - t / 2, y, 0.02, t, h + t, 0.05, P.dark);
  k.box(x + w / 2 + t / 2, y, 0.02, t, h + t, 0.05, P.dark);
  k.box(x, y + h, 0.02, w, t, 0.06, P.team);
  k.detail(() => {
    for (const s of [-1, 1]) {
      k.bar([x + s * (w / 2 + 0.05), y, 0.1], [x + s * (w / 2 + 0.05), y + 0.1, 0.1], 0.016, P.yellow, 8);
      k.box(x + s * w * 0.3, y + h + t, 0.06, 0.07, 0.035, 0.06, P.dark);
      k.box(x + s * w * 0.3, y + h + t - 0.004, 0.065, 0.055, 0.006, 0.05, P.lamp);
    }
  });
}

/** Wall sign: a board with stencilled words. */
export function sign(k: Kit, name: Stencil, x: number, y: number, w: number, board: Surface = P.yellow, ink: Surface = P.markBlack): void {
  const h = w / 6;
  k.box(x, y, 0.008, w, h, 0.012, board);
  stencil(k, name, [x - w / 2, y, 0.0165], [w, 0, 0], [0, h, 0], ink);
}

/** Two-digit bay number painted on a wall. */
export function digits(k: Kit, text: string, x: number, y: number, h: number, m: Surface = P.mark): void {
  const w = h * 0.72;
  [...text].forEach((c, i) => {
    const d = Number(c);
    stencil(k, 'digits', [x + (i - text.length / 2) * w, y, 0.004], [w, 0, 0], [0, h, 0], m, d / 10 + 0.012, (d + 1) / 10 - 0.012);
  });
}

// ---------------------------------------------------------------------------
// Roofs
// ---------------------------------------------------------------------------

/** Flat-roofed block with a parapet and gravel roof. Returns the roof height. */
export function block(k: Kit, x: number, z: number, w: number, h: number, d: number, m: Surface, trim: Surface = P.dark, y = PAD): number {
  k.box(x, y, z, w, h, d, m, { top: P.roof });
  const t = 0.03;
  const top = y + h;
  const painted = trim.team || trim === PAINT.green;
  const cap = painted ? P.concrete : trim;
  for (const s of [-1, 1]) {
    k.box(x, top - 0.01, z + s * (d / 2 - t / 2 + 0.006), w + 0.012, 0.05, t, cap, { bottom: true });
    k.box(x + s * (w / 2 - t / 2 + 0.006), top - 0.01, z, t, 0.05, d - 2 * t, cap, { bottom: true });
  }
  if (painted) sides(k, x, z, w, d, (len) => k.box(0, top - 0.05, 0.005, len + 0.01, 0.03, 0.01, trim, { bottom: true }));
  return top;
}

export function hvac(k: Kit, x: number, y: number, z: number, s = 0.16): void {
  k.onRoof(() => {
    k.box(x, y, z, s * 1.3, s * 0.7, s, P.pale, { bevel: 0.008 });
    k.cylinder(x + s * 0.28, y + s * 0.7, z, s * 0.3, 0.02, P.dark, 12);
    k.detail(() => {
      k.moving('spin', [x + s * 0.28, y + s * 0.7 + 0.022, z], [1, 9], () => {
        for (let i = 0; i < 3; i++) k.at(x + s * 0.28, y + s * 0.7 + 0.02, z, (i * Math.PI * 2) / 3, () => k.box(s * 0.13, 0, 0, s * 0.25, 0.005, s * 0.1, P.galvanised));
      });
      for (let i = 0; i < 4; i++) k.box(x - s * 0.3, y + s * (0.12 + i * 0.13), z + s / 2, s * 0.5, s * 0.05, 0.01, P.dark);
    });
  });
}

/** As hvac without its own moving part: for models that are short of them. */
export function roofUnit(k: Kit, x: number, y: number, z: number, s = 0.14): void {
  k.onRoof(() => {
    k.box(x, y, z, s * 1.4, s * 0.65, s, P.pale, { bevel: 0.008 });
    k.detail(() => {
      k.cylinder(x, y + s * 0.65, z, s * 0.34, 0.016, P.dark, 10);
      for (let i = 0; i < 4; i++) k.box(x, y + s * (0.1 + i * 0.12), z + s / 2, s, s * 0.05, 0.01, P.dark);
    });
  });
}

export function vent(k: Kit, x: number, y: number, z: number, r = 0.035, h = 0.09): void {
  k.onRoof(() => {
    k.lathe(x, z, [[r, y], [r, y + h], [r, y + h], [r * 1.7, y + h], [r * 1.7, y + h], [0, y + h + r * 1.1]], P.galvanised, 10);
  });
}

// ---------------------------------------------------------------------------
// Site furniture
// ---------------------------------------------------------------------------

export function flagPole(k: Kit, x: number, z: number, y = PAD, h = 0.95): void {
  k.box(x, y, z, 0.09, 0.03, 0.09, P.concrete);
  k.bar([x, y, z], [x, y + h, z], 0.01, P.pale, 6, 0.006);
  k.detail(() => k.cylinder(x, y + h, z, 0.012, 0.016, P.yellow, 6));
  const [w, fh] = [0.36, 0.21];
  const y1 = y + h - 0.02;
  k.moving('flag', [x + 0.008, y1, z], [], () => {
    const n = 8;
    for (let i = 0; i < n; i++) {
      const [a, b] = [x + 0.008 + (w * i) / n, x + 0.008 + (w * (i + 1)) / n];
      k.poly([[a, y1 - fh, z], [b, y1 - fh, z], [b, y1, z], [a, y1, z]], P.teamCloth);
    }
  });
}

/** Chain-link fence with posts and barbed top along a path. */
export function fence(k: Kit, path: readonly (readonly [number, number])[], y = PAD, h = 0.24): void {
  for (let i = 0; i + 1 < path.length; i++) {
    const [ax, az] = path[i];
    const [bx, bz] = path[i + 1];
    k.poly([[ax, y, az], [bx, y, bz], [bx, y + h, bz], [ax, y + h, az]], P.fence);
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.round(len / 0.28));
    k.detail(() => {
      for (let j = 0; j <= n; j++) {
        const [x, z] = [ax + ((bx - ax) * j) / n, az + ((bz - az) * j) / n];
        k.bar([x, y, z], [x, y + h + 0.03, z], 0.008, P.galvanised);
      }
      k.bar([ax, y + h, az], [bx, y + h, bz], 0.005, P.galvanised);
      k.bar([ax, y + h + 0.028, az], [bx, y + h + 0.028, bz], 0.003, P.dark);
    });
  }
}

/** Guard rail along a path at height y. */
export function rail(k: Kit, path: readonly P3[], h = 0.1, m: Surface = P.yellow): void {
  k.detail(() => {
    for (let i = 0; i + 1 < path.length; i++) {
      const [a, b] = [path[i], path[i + 1]];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const n = Math.max(1, Math.round(len / 0.16));
      for (const t of [0.5, 1]) k.bar([a[0], a[1] + h * t, a[2]], [b[0], b[1] + h * t, b[2]], 0.004, m);
      for (let j = 0; j <= n; j++) {
        const f = j / n;
        const p: P3 = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
        k.bar(p, [p[0], p[1] + h, p[2]], 0.004, m);
      }
    }
  });
}

/** Rail round a rectangle. */
export function railRing(k: Kit, x: number, y: number, z: number, w: number, d: number, h = 0.1, m: Surface = P.yellow): void {
  const [a, b, c, e] = [x - w / 2, x + w / 2, z - d / 2, z + d / 2];
  rail(k, [[a, y, c], [b, y, c], [b, y, e], [a, y, e], [a, y, c]], h, m);
}

/** Vertical ladder on the wall face at z = 0. */
export function ladder(k: Kit, x: number, y0: number, y1: number): void {
  k.detail(() => {
    for (const s of [-1, 1]) k.bar([x + s * 0.025, y0, 0.03], [x + s * 0.025, y1, 0.03], 0.004, P.yellow);
    for (const y of [y0 + 0.06, y1 - 0.08]) k.box(x, y, 0.014, 0.05, 0.008, 0.03, P.yellow, { bottom: true });
    for (let y = y0 + 0.03; y < y1; y += 0.04) k.bar([x - 0.025, y, 0.03], [x + 0.025, y, 0.03], 0.003, P.yellow);
  });
}

/** Zig-zag flight of steps climbing along +X. */
export function stair(k: Kit, x: number, y: number, z: number, run: number, rise: number, width = 0.12): void {
  const n = Math.max(3, Math.round(rise / 0.035));
  k.detail(() => {
    for (let i = 0; i < n; i++) k.box(x + (run * (i + 0.5)) / n, y + (rise * (i + 1)) / n - 0.008, z, run / n + 0.004, 0.008, width, P.tread, { bottom: true });
  });
  for (const s of [-1, 1]) k.bar([x, y, z + (s * width) / 2], [x + run, y + rise, z + (s * width) / 2], 0.01, P.dark);
  for (const s of [-1, 1]) rail(k, [[x, y, z + (s * width) / 2], [x + run, y + rise, z + (s * width) / 2]], 0.1);
}

/** Lamp mast with a cross head, and the light it throws. */
export function floodlight(k: Kit, x: number, z: number, h = 0.8, yaw = 0, y = PAD, power = 1): void {
  k.box(x, y, z, 0.07, 0.04, 0.07, P.concrete);
  k.bar([x, y, z], [x, y + h, z], 0.012, P.galvanised, 6, 0.008);
  k.at(x, y + h, z, yaw, () => {
    k.box(0, 0, 0, 0.2, 0.012, 0.012, P.galvanised);
    for (const s of [-1, 1]) {
      k.box(s * 0.065, -0.005, 0.015, 0.08, 0.05, 0.03, P.dark);
      k.box(s * 0.065, 0, 0.032, 0.066, 0.04, 0.004, P.lamp);
    }
    k.lamp([0, 0, 0.12], power);
  });
}

/** Glazed operator's cab with a frame, centred on (x, z) with its floor at y. */
export function cab(k: Kit, x: number, y: number, z: number, w: number, h: number, d: number, m: Surface = P.yellow): void {
  const t = Math.min(w, d) * 0.12;
  k.box(x, y, z, w, h * 0.34, d, m, { bottom: true });
  k.box(x, y + h * 0.34, z, w - t, h * 0.6, d - t, P.glass);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(x + (sx * (w - t)) / 2, y + h * 0.34, z + (sz * (d - t)) / 2, t, h * 0.6, t, m);
  k.box(x, y + h * 0.92, z, w * 1.08, h * 0.1, d * 1.08, m, { bottom: true });
}

/** Steel lamp under an eave, on the wall face at z = 0. */
export function wallLamp(k: Kit, x: number, y: number, power = 0.6): void {
  k.box(x, y, 0.03, 0.07, 0.03, 0.06, P.dark);
  k.box(x, y - 0.005, 0.035, 0.055, 0.006, 0.045, P.lamp);
  k.lamp([x, y - 0.04, 0.12], power);
}

/** Staggered sandbag wall along a path. */
export function sandbags(k: Kit, path: readonly (readonly [number, number])[], rows = 3, y = PAD): void {
  const [len, high, deep] = [0.12, 0.045, 0.075];
  for (let i = 0; i + 1 < path.length; i++) {
    const [ax, az] = path[i];
    const [bx, bz] = path[i + 1];
    const run = Math.hypot(bx - ax, bz - az);
    const yaw = Math.atan2(bz - az, bx - ax);
    const n = Math.max(1, Math.round(run / len));
    if (k.level === 3) {
      k.at((ax + bx) / 2, y, (az + bz) / 2, yaw, () => k.box(0, 0, 0, run + deep, rows * high, deep * 1.2, P.bag));
      continue;
    }
    for (let r = 0; r < rows; r++) {
      for (let j = 0; j < n; j++) {
        const f = (j + 0.5 + (r % 2 ? 0.24 : -0.24)) / n;
        const wob = Math.sin(i * 7.1 + r * 3.3 + j * 5.7);
        k.at(ax + (bx - ax) * f, y + r * high * 0.9, az + (bz - az) * f, yaw + wob * 0.09, () =>
          k.pillow(0, 0, wob * 0.004, run / n + 0.014, high * 1.12, deep + wob * 0.008, wob > 0.3 ? P.bagDark : P.bag),
        );
      }
    }
  }
}

/** Vertical storage tank with a domed top, stair hoops and a team band. */
export function tank(k: Kit, x: number, z: number, r: number, h: number, m: Surface = P.pale, y = PAD): void {
  k.cylinder(x, y, z, r * 1.06, 0.03, P.concrete, 20);
  k.lathe(x, z, [[r, y + 0.03], [r, y + h], [r, y + h], [r * 0.6, y + h + r * 0.17], [0, y + h + r * 0.22]], m, 20);
  k.lathe(x, z, [[r * 1.012, y + h * 0.68], [r * 1.012, y + h * 0.82]], P.team, 20);
  k.detail(() => {
    for (const f of [0.34, 0.99]) k.lathe(x, z, [[r * 1.02, y + h * f - 0.01], [r * 1.02, y + h * f]], P.dark, 20);
    k.cylinder(x, y + h + r * 0.2, z, 0.025, 0.03, P.dark, 8);
    const n = 12;
    for (let i = 0; i < n; i++) {
      const [a, b] = [i * 0.22 + 0.4, (i + 1) * 0.22 + 0.4];
      const rr = r + 0.03;
      const [ya, yb] = [y + (h * i) / n, y + (h * (i + 1)) / n];
      k.bar([x + Math.cos(a) * rr, ya, z + Math.sin(a) * rr], [x + Math.cos(b) * rr, yb, z + Math.sin(b) * rr], 0.009, P.yellow);
      k.bar([x + Math.cos(a) * rr, ya + 0.09, z + Math.sin(a) * rr], [x + Math.cos(b) * rr, yb + 0.09, z + Math.sin(b) * rr], 0.004, P.yellow);
    }
  });
}

/** 20-foot style steel box. */
export function container(k: Kit, x: number, z: number, yaw: number, m: Surface, y = PAD): void {
  k.at(x, y, z, yaw, () => {
    k.box(0, 0.01, 0, 0.42, 0.19, 0.18, m);
    k.detail(() => {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(sx * 0.206, 0, sz * 0.086, 0.016, 0.21, 0.016, P.dark);
      for (const s of [-0.055, -0.02, 0.02, 0.055]) k.bar([0.216, 0.02, s], [0.216, 0.18, s], 0.004, P.galvanised);
    });
  });
}

export function crates(k: Kit, x: number, z: number, yaw = 0, y = PAD): void {
  k.at(x, y, z, yaw, () => {
    k.box(0, 0, 0, 0.13, 0.08, 0.1, P.wood);
    k.box(0.15, 0, 0.01, 0.12, 0.07, 0.1, P.olive);
    k.box(0.05, 0.08, 0, 0.12, 0.06, 0.08, P.olive);
  });
}

/** Oil drums. */
export function drums(k: Kit, x: number, z: number, n = 4, m: Surface = P.rust, y = PAD): void {
  for (let i = 0; i < n; i++) k.cylinder(x + (i % 2) * 0.072, y, z + Math.floor(i / 2) * 0.072, 0.032, 0.1, i % 3 === 1 ? P.team : m, 10);
}

/** Parabolic dish opening along +X with feed horn, at the origin of the current space. */
export function dish(k: Kit, r: number, m: Surface = P.pale, tilt = 0.35): void {
  const c = Math.cos(tilt);
  const s = Math.sin(tilt);
  // Local (along axis, radius) to space.
  const at = (along: number, rad: number, ang: number): P3 => {
    const y = Math.cos(ang) * rad;
    return [along * c - y * s, along * s + y * c, Math.sin(ang) * rad];
  };
  const rings = 4;
  const n = 18;
  const depth = (f: number) => (f * f - 1) * r * 0.32;
  for (let j = 0; j < rings; j++) {
    const [f0, f1] = [j / rings, (j + 1) / rings];
    for (let i = 0; i < n; i++) {
      const [a0, a1] = [(i / n) * Math.PI * 2, ((i + 1) / n) * Math.PI * 2];
      const quad = [at(depth(f0), f0 * r, a0), at(depth(f1), f1 * r, a0), at(depth(f1), f1 * r, a1), at(depth(f0), f0 * r, a1)];
      if (j === 0) quad.shift();
      k.poly(quad, m);
      k.poly([...quad].reverse().map((p): P3 => [p[0] - 0.008 * c, p[1] - 0.008 * s, p[2]]), P.grey);
    }
  }
  for (let i = 0; i < 3; i++) k.bar(at(0, r * 0.96, (i * Math.PI * 2) / 3), at(r * 0.5, 0, 0), 0.006, P.dark);
  k.bar(at(r * 0.42, 0, 0), at(r * 0.56, 0, 0), 0.026, P.dark, 8);
  k.bar(at(-r * 0.34, 0, 0), at(-r * 0.62, 0, 0), r * 0.2, P.grey, 8, r * 0.1);
}

/** Square lattice mast tapering from w0 to w1. */
export function lattice(k: Kit, x: number, y: number, z: number, h: number, w0: number, w1: number, bays: number, m: Surface = P.galvanised, thick = 0.012): void {
  const corner = (f: number, i: number): P3 => {
    const w = (w0 + (w1 - w0) * f) / 2;
    return [x + (i === 0 || i === 3 ? -w : w), y + h * f, z + (i < 2 ? -w : w)];
  };
  for (let i = 0; i < 4; i++) k.bar(corner(0, i), corner(1, i), thick, m);
  for (let b = 0; b < bays; b++) {
    const [f0, f1] = [b / bays, (b + 1) / bays];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      k.bar(corner(f1, i), corner(f1, j), thick * 0.6, m);
      if (b % 2) k.bar(corner(f0, i), corner(f1, j), thick * 0.55, m);
      else k.bar(corner(f0, j), corner(f1, i), thick * 0.55, m);
    }
  }
}

/** Whip antennas on a roof. */
export function antennas(k: Kit, x: number, y: number, z: number, n = 3): void {
  k.onRoof(() => {
    k.detail(() => {
      for (let i = 0; i < n; i++) {
        const h = 0.35 - (i % 3) * 0.09;
        k.bar([x + i * 0.07, y, z], [x + i * 0.07, y + h, z], 0.006, P.galvanised, 4, 0.002);
        k.box(x + i * 0.07, y, z, 0.03, 0.025, 0.03, P.dark);
      }
    });
  });
}

/** Concrete road barrier along X. */
export function barrier(k: Kit, x: number, z: number, yaw: number, len = 0.3, m: Surface = P.concrete, y = PAD): void {
  k.at(x, y, z, yaw, () => k.extrude([[-0.045, 0], [0.045, 0], [0.018, 0.045], [0.012, 0.11], [-0.012, 0.11], [-0.018, 0.045]], -len / 2, len / 2, m));
}
