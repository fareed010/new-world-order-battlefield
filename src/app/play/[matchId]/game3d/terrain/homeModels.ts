/** What stands in and between villages, built by a Mason from the looks of each country (living.ts). */

import type { Rgb } from './climate';
import type { Living } from './living';
import type { Coat, Mason } from './masonry';

type Dice = () => number;
const pick = <T>(list: readonly T[], roll: number): T => list[Math.min(list.length - 1, Math.floor(roll * list.length))];
const shade = (c: Rgb, k: number): Rgb => [c[0] * k, c[1] * k, c[2] * k];
const plain = (color: Rgb): Coat => ({ color, finish: 'plain' });

const STONE: Rgb = [0.23, 0.21, 0.18];
const TIMBER: Rgb = [0.12, 0.08, 0.05];
const IRON: Rgb = [0.12, 0.125, 0.13];
const DARK: Rgb = [0.02, 0.018, 0.016];

/** Boards along the edges of a roof: painted on houses of planks, weathered elsewhere. */
const fascia = (living: Living): Coat => plain(living.wall === 'planks' && !living.sheet ? [0.4, 0.385, 0.35] : shade(TIMBER, 1.05));

/** Ridge tiles, sooted and bleached more than the roof. */
const ridgeOf = ([r, g, b]: Rgb): Rgb => {
  const grey = (r + g + b) / 3;
  return [(r * 0.55 + grey * 0.45) * 0.72, (g * 0.55 + grey * 0.45) * 0.72, (b * 0.55 + grey * 0.45) * 0.72];
};

interface Shell {
  w: number;
  d: number;
  eave: number;
  cx?: number;
  cz?: number;
  windows: number;
  floors: number;
  wall: Rgb;
  roof: Rgb;
  /** Half its roof is gone and the rafters show. */
  ruined?: boolean;
  /** Boards along the edges of its roof, if not as on the houses. */
  fascia?: Coat;
}

/** Four walls on a plinth under a pitched or flat roof. */
function shell(m: Mason, living: Living, s: Shell): void {
  const { w, d, eave, cx = 0, cz = 0 } = s;
  const [x0, x1, z0, z1] = [cx - w / 2, cx + w / 2, cz - d / 2, cz + d / 2];
  const wall: Coat = { color: s.wall, finish: living.wall, floors: s.floors };
  m.block(cx, -0.35, cz, w + 0.03, 0.38, d + 0.03, { color: STONE, finish: 'stone' });
  const side = Math.max(1, Math.round((s.windows * d) / w));
  m.wall([x1, z1], [x0, z1], 0.02, eave, { ...wall, windows: s.windows, door: true });
  m.wall([x0, z0], [x1, z0], 0.02, eave, { ...wall, windows: s.windows });
  m.wall([x0, z1], [x0, z0], 0.02, eave, { ...wall, windows: side, gable: living.roof === 'gable' });
  m.wall([x1, z0], [x1, z1], 0.02, eave, { ...wall, windows: side, gable: living.roof === 'gable' });
  const cover: Coat = { color: s.roof, finish: living.sheet ? 'sheet' : 'tiles' };
  const edge = s.fascia ?? fascia(living);
  if (living.roof === 'flat') {
    m.polygon([[x0, eave - 0.03, z1], [x1, eave - 0.03, z1], [x1, eave - 0.03, z0], [x0, eave - 0.03, z0]], { color: shade(s.roof, 0.9), finish: 'plaster' });
    for (const [a, b, l, t] of [[cx, z1, w + 0.03, 0.045], [cx, z0, w + 0.03, 0.045], [x0, cz, 0.045, d], [x1, cz, 0.045, d]] as const) m.block(a, eave - 0.05, b, l, 0.1, t, { color: shade(s.wall, 1.05), finish: 'plaster' });
    return;
  }
  const rise = (d / 2) * living.pitch;
  const over = 0.06;
  const drop = over * living.pitch;
  const ridge = eave + rise;
  if (living.roof === 'hip') {
    // The eaves reach far out and turn up at the corners.
    const o = 0.11;
    const e = eave - o * living.pitch * 0.5;
    const r = (w - d) / 2 + 0.1;
    const [a, b, c, f] = [[x0 - o, e, z1 + o], [x1 + o, e, z1 + o], [x1 + o, e, z0 - o], [x0 - o, e, z0 - o]] as const;
    const [p, q] = [[cx - r, ridge, cz], [cx + r, ridge, cz]] as const;
    m.slab([a, b, q, p], 0.03, cover, edge);
    m.slab([c, f, p, q], 0.03, cover, edge);
    m.slab([b, c, q, q], 0.03, cover, edge);
    m.slab([f, a, p, p], 0.03, cover, edge);
    m.fine = true;
    m.block(cx, ridge - 0.02, cz, r * 2 + 0.08, 0.05, 0.05, plain(ridgeOf(s.roof)));
    m.fine = false;
    return;
  }
  for (const [x, way] of [[x0, 1], [x1, -1]] as const)
    m.polygon(way > 0 ? [[x, eave, z0], [x, eave, z1], [x, ridge, cz]] : [[x, eave, z1], [x, eave, z0], [x, ridge, cz]], { ...wall, windows: 0 }, [[0, eave], [d, eave], [d / 2, ridge]]);
  const [a, b] = [x0 - over, x1 + over];
  m.slab([[a, eave - drop, z1 + over], [b, eave - drop, z1 + over], [b, ridge, cz], [a, ridge, cz]], 0.022, cover, edge);
  if (s.ruined) {
    // Burnt out: what is left of the roof on one side, bare rafters on the rest.
    m.slab([[cx + w * 0.22, eave - drop, z0 - over], [a, eave - drop, z0 - over], [a, ridge, cz], [cx + w * 0.05, ridge, cz]], 0.022, cover, edge);
    m.polygon([[x0, 0.06, z1], [x1, 0.06, z1], [x1, 0.06, z0], [x0, 0.06, z0]], plain(DARK));
    for (let k = 0; k < 3; k++) {
      const x = cx + w * (0.24 + k * 0.1);
      m.slab([[x + 0.025, eave, z0 - over * 0.5], [x, eave, z0 - over * 0.5], [x, ridge - 0.02, cz], [x + 0.025, ridge - 0.02, cz]], 0.03, plain(DARK), plain(DARK));
    }
  } else m.slab([[b, eave - drop, z0 - over], [a, eave - drop, z0 - over], [a, ridge, cz], [b, ridge, cz]], 0.022, cover, edge);
  m.fine = true;
  m.block(cx, ridge - 0.014, cz, w + over * 2, 0.026, 0.04, plain(ridgeOf(s.roof)));
  m.fine = false;
}

interface Gable {
  cx: number;
  w: number;
  /** Its foot, its eaves and how far out its front stands. */
  low: number;
  eave: number;
  out: number;
}

/** A gable across the front of a house that is `front` deep to there: a wing from the ground up, or a dormer in the roof. */
function crossGable(m: Mason, living: Living, { eave, front, wall, roof }: { eave: number; front: number; wall: Coat; roof: Rgb }, g: Gable): void {
  const { pitch } = living;
  const [x0, x1] = [g.cx - g.w / 2, g.cx + g.w / 2];
  const ridge = g.eave + (g.w / 2) * pitch;
  /** Where the roof of the house is as high as `y`. */
  const meet = (y: number) => front - (y - eave) / pitch;
  // One window, in the middle of what shows of the wall.
  const middle = (Math.max(g.low, 0) + g.eave) / 2;
  const rows = (Math.max(0, Math.round(middle / 0.17 - 0.5)) + 0.5) / middle;
  const face = (points: readonly (readonly [number, number])[], windows: number) =>
    m.polygon(points.map(([x, y]) => [x, y, g.out] as const), wall, points.map(([x, y]) => [x - x0, y] as const), [windows / g.w, rows]);
  face([[x0, g.low], [x1, g.low], [x1, g.eave], [x0, g.eave]], 1);
  face([[x0, g.eave], [x1, g.eave], [g.cx, ridge]], 0);
  const blind = { ...wall, windows: 0 };
  m.wall([x0, meet(g.eave)], [x0, g.out], g.low, g.eave, blind);
  m.wall([x1, g.out], [x1, meet(g.eave)], g.low, g.eave, blind);
  if (g.low < 0.1) m.block(g.cx, -0.35, (front + g.out) / 2, g.w + 0.03, 0.38, g.out - front + 0.03, { color: STONE, finish: 'stone' });
  const cover: Coat = { color: roof, finish: living.sheet ? 'sheet' : 'tiles' };
  const edge = fascia(living);
  const over = 0.035;
  const [low, tip] = [g.eave - over * pitch, g.out + over];
  const [foot, top] = [meet(low) - 0.01, meet(ridge) - 0.01];
  m.slab([[x1 + over, low, tip], [x1 + over, low, foot], [g.cx, ridge, top], [g.cx, ridge, tip]], 0.02, cover, edge);
  m.slab([[x0 - over, low, foot], [x0 - over, low, tip], [g.cx, ridge, tip], [g.cx, ridge, top]], 0.02, cover, edge);
}

/** The timber frame of a house: sills, posts between the windows and braces at the corners. */
function frame(m: Mason, w: number, d: number, eave: number, floors: number, windows: number, color: Rgb): void {
  const coat = plain(color);
  const [thick, off] = [0.02, 0.005];
  for (const [length, across, turned] of [[w, d, false], [d, w, true]] as const)
    for (const side of [1, -1]) {
      const at = (u: number, y: number): readonly [number, number, number] => (turned ? [side * (across / 2 + off), y, -side * u] : [side * u, y, side * (across / 2 + off)]);
      const beam = (u0: number, y0: number, u1: number, y1: number) => {
        const l = Math.hypot(u1 - u0, y1 - y0);
        const [a, b] = [((y1 - y0) / l) * (thick / 2), ((u1 - u0) / l) * (thick / 2)];
        m.polygon([at(u0 + a, y0 - b), at(u1 + a, y1 - b), at(u1 - a, y1 + b), at(u0 - a, y0 + b)], coat);
      };
      const half = length / 2 - thick / 2;
      const bays = turned ? Math.max(1, Math.round((windows * d) / w)) : windows;
      for (let f = 0; f <= floors; f++) beam(-half, f ? (eave * f) / floors - thick / 2 : 0.04, half, f ? (eave * f) / floors - thick / 2 : 0.04);
      for (let k = 0; k <= bays; k++) beam(-half + (k / bays) * half * 2, 0.03, -half + (k / bays) * half * 2, eave);
      const foot = eave * (1 - 1 / floors);
      const lean = Math.min(0.06, length / bays / 2 - 0.05);
      if (lean > 0.02) for (const s of [1, -1]) beam(s * half, foot + 0.11, s * (half - lean), foot + 0.03);
    }
}

export function house(m: Mason, living: Living, roll: Dice): void {
  const flat = living.roof === 'flat';
  const tall = roll() < living.tall;
  // A cottage with a shed against its side, a long low house, or one in between.
  const build = roll();
  const cottage = build < 0.3;
  const long = build > 0.75 && !tall;
  const w = cottage ? 0.54 + roll() * 0.07 : long ? 0.84 + roll() * 0.04 : 0.68 + roll() * 0.14;
  const wing = !cottage && living.roof === 'gable' && roll() < 0.4;
  const d = flat ? 0.5 + roll() * 0.2 : (wing || long ? 0.42 : 0.46) + roll() * 0.1;
  const eave = (tall ? 0.6 : long ? 0.31 : 0.35) + roll() * 0.05;
  const windows = Math.max(2, Math.round(w / (0.19 + roll() * 0.05)));
  const wall = shade(pick(living.walls, roll()), 0.82 + roll() * 0.3);
  const roof = shade(pick(living.roofs, roll()), 0.8 + roll() * 0.45);
  const ruined = roll() < 0.16 && living.roof === 'gable';
  const floors = tall ? 2 : 1;
  shell(m, living, { w, d, eave, windows, floors, wall, roof, ruined });
  const accent = pick(living.accents, roll());
  const front = d / 2;
  /** Middle of a bay of the front, counted from its right end; the door is in bay 1. */
  const bay = (k: number) => w / 2 - ((k + 0.5) * w) / windows;
  const door = bay(1);
  const cover: Coat = { color: roof, finish: living.sheet ? 'sheet' : 'tiles' };
  const edge = fascia(living);
  const timbered = roll() < living.timber;
  if (cottage && roll() < 0.8) {
    const side = roll() < 0.5 ? -1 : 1;
    const [x, broad, deep, low] = [(side * w) / 2, 0.17, d * (0.55 + roll() * 0.35), 0.2 + roll() * 0.03];
    const z = -front + deep / 2 + 0.01;
    m.block(x + (side * broad) / 2, -0.3, z, broad, 0.3 + low, deep, { color: flat ? wall : shade(TIMBER, 1.5 + roll()), finish: flat ? living.wall : 'planks' });
    const [a, b] = side > 0 ? [z + deep / 2 + 0.02, z - deep / 2 - 0.02] : [z - deep / 2 - 0.02, z + deep / 2 + 0.02];
    if (!flat) m.slab([[x + side * (broad + 0.03), low - 0.01, a], [x + side * (broad + 0.03), low - 0.01, b], [x, low + 0.09, b], [x, low + 0.09, a]], 0.016, cover, edge);
  }
  if (flat) {
    // A room on the roof or a tower for the wind, a water tank, and beams through the wall.
    const catcher = roll() < living.windcatcher;
    if (catcher) {
      const [x, z] = [w * 0.27, -d * 0.22];
      m.block(x, eave - 0.03, z, 0.15, 0.46, 0.15, { color: wall, finish: 'plaster' });
      m.block(x, eave + 0.43, z, 0.18, 0.03, 0.18, { color: shade(wall, 1.1), finish: 'plaster' });
      m.fine = true;
      for (const k of [-0.045, 0, 0.045]) for (const s of [1, -1]) {
        m.block(x + k, eave + 0.23, z + s * 0.0755, 0.022, 0.17, 0.004, plain(DARK));
        m.block(x + s * 0.0755, eave + 0.23, z + k, 0.004, 0.17, 0.022, plain(DARK));
      }
      m.fine = false;
    } else if (roll() < 0.55) {
      const side = roll() < 0.5 ? -1 : 1;
      m.block(side * w * 0.22, eave - 0.03, -d * 0.18, w * 0.42, 0.24, d * 0.5, { color: wall, finish: 'plaster', windows: 1, floors: 1 });
    }
    m.fine = true;
    m.turned(-w * 0.3, d * 0.2, [[0.05, eave - 0.02], [0.05, eave + 0.1], [0, eave + 0.12]], 8, plain(roll() < 0.5 ? [0.05, 0.14, 0.26] : [0.4, 0.4, 0.38]));
    for (let k = 0; k < 6; k++) m.block(-w * 0.42 + (k * w * 0.84) / 5, eave - 0.085, front + 0.02, 0.018, 0.02, 0.06, plain(TIMBER));
    // An awning over the door.
    if (roll() < 0.4) m.slab([[door - 0.12, 0.25, front + 0.15], [door + 0.12, 0.25, front + 0.15], [door + 0.12, 0.29, front], [door - 0.12, 0.29, front]], 0.008, plain(shade(accent, 1.5)), plain(accent));
  } else {
    const ridge = eave + front * living.pitch;
    const coat: Coat = { color: wall, finish: living.wall };
    if (wing) crossGable(m, living, { eave, front, wall: coat, roof }, { cx: -w / 2 + 0.17, w: 0.3, low: 0.02, eave: eave - 0.001, out: front + 0.14 });
    else if (living.roof === 'gable' && living.pitch >= 0.7 && roll() < 0.5)
      for (const k of long || w > 0.72 ? [-0.26, 0.26] : [0]) crossGable(m, living, { eave, front, wall: coat, roof }, { cx: k * w, w: 0.15, low: eave, eave: eave + 0.125, out: front - 0.025 });
    if (living.roof === 'hip' && tall)
      // A skirt of roof between the floors.
      for (const s of [1, -1]) m.slab([[-s * (w / 2 + 0.05), eave * 0.5 - 0.05, s * (front + 0.1)], [s * (w / 2 + 0.05), eave * 0.5 - 0.05, s * (front + 0.1)], [s * (w / 2), eave * 0.5 + 0.015, s * front], [-s * (w / 2), eave * 0.5 + 0.015, s * front]], 0.016, cover, edge);
    if (living.roof === 'gable' && !(ruined && roll() < 0.5)) {
      const x = (wing || roll() < 0.5 ? 1 : -1) * w * (0.2 + roll() * 0.2);
      m.block(x, eave, -0.06, 0.075, ridge - eave + 0.1, 0.075, { color: living.wall === 'brick' ? [0.22, 0.09, 0.055] : STONE, finish: 'brick' });
      m.fine = true;
      m.block(x, ridge + 0.1, -0.06, 0.09, 0.018, 0.09, plain(shade(STONE, 0.8)));
    }
    m.fine = true;
    if (timbered) frame(m, w, d, eave, floors, windows, shade(TIMBER, 0.6));
    if (!wing && roll() < living.porch) {
      m.fine = false;
      const [y, out] = [Math.min(eave - 0.03, 0.31), front + 0.17];
      m.slab([[-w / 2, y - 0.06, out], [w / 2, y - 0.06, out], [w / 2, y + 0.01, front], [-w / 2, y + 0.01, front]], 0.014, cover, edge);
      m.fine = true;
      m.block(0, -0.2, front + 0.085, w, 0.225, 0.17, { color: shade(TIMBER, 1.6), finish: 'planks' });
      for (const x of [-0.47, -0.16, 0.16, 0.47]) m.block(x * w, 0, out - 0.02, 0.018, y - 0.06, 0.018, plain(accent));
    } else if (!timbered && roll() < 0.6) {
      // Shutters, folded back beside each window.
      const covered = (x: number) => wing && x < -w / 2 + 0.36;
      for (let f = 0; f < floors; f++)
        for (let k = 0; k < windows; k++) {
          if ((k === 1 && !f) || covered(bay(k))) continue;
          for (const s of [-1, 1]) m.block(bay(k) + s * 0.068, (eave * (f + 0.5)) / floors - 0.05, front + 0.006, 0.026, 0.124, 0.01, { color: accent, finish: 'plain' });
        }
    }
  }
  m.fine = true;
  // A painted door with a step before it, barrels, a wood pile.
  if (roll() < 0.6) m.block(door, 0, front + 0.004, 0.092, 0.23, 0.008, { color: accent, finish: 'door' });
  m.block(door, -0.1, front + 0.04, 0.13, 0.12, 0.08, { color: STONE, finish: 'stone' });
  if (roll() < 0.6) m.turned(w * 0.44, front + 0.05, [[0.028, -0.1], [0.033, 0.04], [0.028, 0.08], [0, 0.08]], 8, { color: pick([[0.05, 0.12, 0.2], [0.2, 0.08, 0.04], IRON] as const, roll()), finish: 'rust' });
  if (!cottage && w < 0.8 && roll() < 0.5) m.block(w / 2 + 0.05, -0.1, -d * 0.1, 0.08, 0.2, d * 0.5, { color: [0.2, 0.13, 0.075], finish: 'stone' });
}

export function barn(m: Mason, living: Living, roll: Dice): void {
  const wall = living.roof === 'flat' ? pick(living.walls, roll()) : shade(pick([[0.2, 0.13, 0.08], [0.17, 0.1, 0.06]] as const, roll()), 1);
  const look: Living = { ...living, wall: living.roof === 'flat' ? 'plaster' : 'planks', pitch: Math.max(0.7, living.pitch) };
  shell(m, look, { w: 0.84, d: 0.6, eave: 0.38, windows: 0, floors: 1, wall, roof: shade(pick(living.roofs, roll()), 0.8), fascia: plain(shade(TIMBER, 1.05)) });
  // Great doors, one of them open.
  m.polygon([[-0.13, 0, 0.305], [0.13, 0, 0.305], [0.13, 0.27, 0.305], [-0.13, 0.27, 0.305]], plain(DARK));
  m.fine = true;
  m.block(0.2, 0, 0.32, 0.14, 0.27, 0.015, { color: shade(wall, 0.7), finish: 'planks' });
  m.block(-0.14, 0, 0.38, 0.015, 0.27, 0.13, { color: shade(wall, 0.7), finish: 'planks' });
}

/** What the largest building of a village is. It fills its tile. */
export function landmark(m: Mason, living: Living, roll: Dice): void {
  const wall = pick(living.walls, roll() * 0.5);
  const roof = living.roofs[0];
  if (living.landmark === 'church') {
    shell(m, { ...living, pitch: 1.25 }, { w: 0.62, d: 0.42, eave: 0.46, cx: 0.13, windows: 3, floors: 1, wall, roof });
    m.block(-0.29, -0.3, 0, 0.27, 1.32, 0.27, { color: wall, finish: living.wall, windows: 1, floors: 3 });
    m.block(-0.29, 1.02, 0, 0.32, 0.03, 0.32, { color: STONE, finish: 'stone' });
    m.block(-0.29, 1.05, 0, 0.29, 0.62, 0.29, { color: shade(roof, 0.8), finish: 'tiles' }, 0.01);
    m.fine = true;
    m.block(-0.29, 1.64, 0, 0.012, 0.13, 0.012, plain(IRON));
    m.block(-0.29, 1.71, 0, 0.012, 0.012, 0.06, plain(IRON));
  } else if (living.landmark === 'mosque') {
    const cream: Rgb = [0.6, 0.52, 0.39];
    shell(m, { ...living, roof: 'flat' }, { w: 0.62, d: 0.6, eave: 0.42, cx: 0.12, windows: 3, floors: 1, wall: cream, roof: cream });
    const dome: (readonly [number, number])[] = Array.from({ length: 7 }, (_, k) => [0.22 * Math.cos((k / 6) * 1.5708) * (k === 1 ? 1.06 : 1), 0.5 + 0.27 * Math.sin((k / 6) * 1.5708)] as const);
    m.turned(0.12, 0, [[0.2, 0.38], [0.2, 0.5], ...dome], 18, { color: [0.055, 0.25, 0.27], finish: 'tiles' });
    m.turned(-0.34, 0.2, [[0.07, -0.3], [0.055, 1.05], [0.09, 1.09], [0.09, 1.16], [0.05, 1.17], [0.045, 1.33], [0.055, 1.35], [0, 1.5]], 12, { color: cream, finish: 'plaster' });
  } else if (living.landmark === 'shrine') {
    shell(m, { ...living, roof: 'hip', pitch: 0.7, wall: 'planks' }, { w: 0.72, d: 0.6, eave: 0.36, windows: 5, floors: 1, wall: [0.3, 0.055, 0.03], roof });
    shell(m, { ...living, roof: 'hip', pitch: 0.95, wall: 'planks' }, { w: 0.44, d: 0.34, eave: 0.74, windows: 3, floors: 2, wall: [0.26, 0.05, 0.03], roof });
  } else if (living.landmark === 'silo') {
    const steel: Coat = { color: [0.36, 0.37, 0.38], finish: 'sheet' };
    for (const [x, z, r, h] of [[-0.24, 0.12, 0.19, 0.95], [0.2, -0.1, 0.23, 0.72]] as const) m.turned(x, z, [[r, -0.3], [r, h], [r * 0.55, h + r * 0.4], [0, h + r * 0.58]], 16, steel);
    m.fine = true;
    m.block(-0.24, 0, 0.32, 0.03, 1, 0.015, plain(IRON));
    m.block(0.2, 0, 0.2, 0.16, 0.2, 0.16, { color: wall, finish: 'planks' });
  } else {
    // A tank on a trestle and a wind pump beside it.
    m.turned(-0.2, 0.05, [[0.2, 0.62], [0.2, 0.92], [0.21, 0.92], [0, 1.02]], 14, { color: [0.3, 0.28, 0.26], finish: 'sheet' });
    m.block(-0.2, 0.58, 0.05, 0.38, 0.04, 0.38, plain(TIMBER));
    for (const [x, z] of [[-0.35, -0.1], [-0.05, -0.1], [-0.35, 0.2], [-0.05, 0.2]]) m.block(x, -0.3, z, 0.035, 0.9, 0.035, plain(TIMBER));
    m.block(0.28, -0.2, -0.1, 0.22, 1.5, 0.22, { color: IRON, finish: 'wire' }, 0.12);
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      const at = (r: number, t: number): readonly [number, number, number] => [0.28 + Math.cos(a + t) * r, 1.34 + Math.sin(a + t) * r, 0.0];
      m.polygon([at(0.05, 0), at(0.21, -0.16), at(0.21, 0.2), at(0.05, 0.3)], { color: [0.4, 0.41, 0.42], finish: 'rust' });
    }
  }
}

/** Half a tile of field or yard boundary along x. */
export function bound(m: Mason, kind: Living['bounds'], length: number, roll: Dice): void {
  if (kind === 'wall') m.block(0, -0.12, 0, length + 0.02, 0.2 + roll() * 0.03, 0.05, { color: shade(STONE, 0.85 + roll() * 0.4), finish: 'stone' }, 0.96);
  else if (kind === 'mud') m.block(0, -0.12, 0, length + 0.02, 0.2 + roll() * 0.03, 0.042, { color: shade([0.36, 0.25, 0.155], 0.85 + roll() * 0.3), finish: 'plaster' }, 0.94);
  else {
    const wood: Rgb = shade([0.24, 0.2, 0.155], 0.7 + roll() * 0.5);
    m.block(-length / 2, -0.08, 0, 0.022, 0.23, 0.022, plain(wood));
    for (const y of [0.055, 0.11]) m.block(0, y + (roll() - 0.5) * 0.012, 0.012, length, 0.016, 0.009, plain(shade(wood, 1.15)));
  }
}

/** Round bales and stooks left on a harvested field. */
export function bale(m: Mason, roll: Dice): void {
  const [r, half, sides] = [0.085, 0.07, 14];
  const straw: Coat = { color: shade([0.46, 0.33, 0.12], 0.8 + roll() * 0.35), finish: 'straw' };
  const ring = (k: number, x: number): readonly [number, number, number] => [x, r * 0.96 + Math.sin((k / sides) * 6.2832) * r, Math.cos((k / sides) * 6.2832) * r];
  for (let k = 0; k < sides; k++) m.polygon([ring(k, half), ring(k + 1, half), ring(k + 1, -half), ring(k, -half)], straw, [[k * 0.04, 0.1], [k * 0.04 + 0.04, 0.1], [k * 0.04 + 0.04, 0], [k * 0.04, 0]]);
  for (const x of [half, -half]) m.polygon(Array.from({ length: sides }, (_, k) => ring(x > 0 ? sides - k : k, x)), { ...straw, color: shade(straw.color, 0.8) }, Array.from({ length: sides }, (_, k) => [Math.cos(k) * r, Math.sin(k) * r] as const));
}

export const POLE_HEIGHT = 0.95;
/** Where the wires hang, across the line. */
export const POLE_ARMS = [-0.13, 0.13] as const;
export function pole(m: Mason): void {
  m.turned(0, 0, [[0.021, -0.2], [0.014, POLE_HEIGHT + 0.03], [0, POLE_HEIGHT + 0.04]], 6, plain(TIMBER));
  m.block(0, POLE_HEIGHT - 0.045, 0, 0.022, 0.024, 0.32, plain(TIMBER));
  m.fine = true;
  for (const z of POLE_ARMS) m.turned(0, z, [[0.009, POLE_HEIGHT - 0.022], [0.011, POLE_HEIGHT + 0.012], [0, POLE_HEIGHT + 0.018]], 6, plain([0.3, 0.33, 0.33]));
}

/** A car or a lorry, burnt out or left behind. */
export function wreck(m: Mason, roll: Dice): void {
  const burnt = roll() < 0.6;
  const body: Coat = { color: burnt ? [0.1, 0.055, 0.035] : pick([[0.32, 0.32, 0.31], [0.05, 0.12, 0.22], [0.3, 0.05, 0.03], [0.35, 0.3, 0.16]] as const, roll()), finish: 'rust' };
  const dark = plain(DARK);
  const lorry = roll() < 0.35;
  const l = lorry ? 0.62 : 0.46;
  m.block(0, 0.045, 0, l, lorry ? 0.05 : 0.07, 0.2, body, 0.97);
  if (lorry) {
    m.block(l * 0.36, 0.095, 0, l * 0.25, 0.15, 0.2, body, 0.88);
    m.block(l * 0.36, 0.165, 0, l * 0.252, 0.05, 0.194, dark, 0.95);
    m.block(-l * 0.14, 0.095, 0.095, l * 0.68, 0.075, 0.01, body);
    m.block(-l * 0.14, 0.095, -0.095, l * 0.68, 0.06, 0.01, body);
    m.block(-l * 0.48, 0.095, 0, 0.01, 0.07, 0.19, body);
  } else {
    m.block(-0.02, 0.115, 0, l * 0.56, 0.07, 0.185, dark, 0.8);
    m.block(-0.02, 0.183, 0, l * 0.43, 0.012, 0.146, body);
  }
  m.fine = true;
  for (const x of [-l * 0.32, l * 0.33])
    for (const z of [-0.095, 0.095]) {
      const flat = roll() < 0.35;
      const r = flat ? 0.034 : 0.044;
      const ring = (k: number, o: number): readonly [number, number, number] => [x + Math.cos((k / 10) * 6.2832) * r, 0.042 + Math.sin((k / 10) * 6.2832) * r, z + o];
      for (let k = 0; k < 10; k++) m.polygon([ring(k, 0.018), ring(k, -0.018), ring(k + 1, -0.018), ring(k + 1, 0.018)], dark);
      for (const o of [0.018, -0.018]) m.polygon(Array.from({ length: 10 }, (_, k) => ring(o > 0 ? k : 10 - k, o)), plain(burnt ? [0.12, 0.07, 0.05] : [0.05, 0.05, 0.05]));
    }
}
