/**
 * The patrol boat and the large warship of each army. From above they differ by what stands on them and how high: funnels, masts, decks for
 * a helicopter, two hulls (`__checks__/outlines.ts`). The origin is on the waterline. `hull` is the ship alone: foam and
 * other ships keep to it, and nothing hangs over the stern. The large ones are drawn at an eighth of their length, the River at a third.
 */

import type { Kit, P2, P3 } from '../kit';
import { bridge } from './cabins';
import type { UnitModel } from './model';
import { NAVAL_LOOK, rails, vessel, windows, type Station } from './naval';
import { aerial, beacon, grille, machineGun } from './parts';

/** A block with its front corners cut: front and back end, half width, foot and roof. */
interface Block {
  x1: number;
  x0: number;
  w: number;
  y0: number;
  y1: number;
  /** How much its front, back and sides lean in up to the roof. */
  lean?: readonly [number, number, number];
  /** Of the front corners, and of the back ones. */
  cut?: number;
  back?: number;
}

/** Its outline at a height. */
function outlineAt(b: Block, y: number): P2[] {
  const t = (y - b.y0) / (b.y1 - b.y0);
  const [front, aft, side] = b.lean ?? [0, 0, 0];
  const [x1, x0, w] = [b.x1 - front * t, b.x0 + aft * t, b.w - side * t];
  const [c, r] = [Math.min(b.cut ?? 0.001, w - 0.01), Math.min(b.back ?? 0.001, w - 0.01)];
  return [[x1, w - c], [x1, c - w], [x1 - c, -w], [x0 + r, -w], [x0, r - w], [x0, w - r], [x0 + r, w], [x1 - c, w]];
}

const block = (k: Kit, b: Block, bevel = 0.02) => k.stack([{ y: b.y0, ring: outlineAt(b, b.y0) }, { y: b.y1, ring: outlineAt(b, b.y1) }], bevel);

/** Bridge windows round the front of a block and along `side` of its flanks. */
function glaze(k: Kit, b: Block, y: number, h: number, panes: number, side: number): void {
  const [low, high] = [outlineAt(b, y), outlineAt(b, y + h)];
  const lean = high[0][0] - low[0][0];
  const at = ([x, z]: P2): P3 => [x, y, z];
  windows(k, [at(low[0]), at(low[1])], h, lean, panes);
  windows(k, [at(low[1]), at(low[2])], h, lean, panes);
  windows(k, [at(low[7]), at(low[0])], h, lean, panes);
  k.both((s) => windows(k, [[low[7][0], y, s * low[7][1]], [low[7][0] - side, y, s * low[7][1]]], h, 0, panes));
}

/** Lids of missile cells in a deck. */
function cells(k: Kit, [x, y, z]: P3, cols: number, rows: number, size = 0.2): void {
  k.paint('navalDark').box(cols * size + 0.1, 0.06, rows * size + 0.1, 0.015, [x, y, z]);
  k.fine(() => {
    k.paint('naval');
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) k.box(size * 0.8, 0.03, size * 0.8, 0.012, [x + (i - (cols - 1) / 2) * size, y + 0.04, z + (j - (rows - 1) / 2) * size]);
  });
}

/** Deck for a helicopter: a ring with an H in it, and the lines a pilot comes in along. */
function pad(k: Kit, x: number, y: number, r: number, w: number): void {
  k.mid(() => {
    k.paint('white').torus(r, 0.014, 'y', [x, y, 0], 30);
    k.both((s) => k.box(r * 3, 0.01, 0.03, 0, [x, y, s * w]).box(r * 0.7, 0.01, 0.06, 0, [x, y + 0.002, s * r * 0.28]));
    k.box(0.06, 0.01, r * 0.5, 0, [x, y + 0.002, 0]);
  });
}

/** Large gun on the foredeck under a cover of its own shape. */
function deckGun(k: Kit, [x, y, z]: P3, muzzle: P3, cover: () => void): void {
  k.on('turret', [x, y, z], () => {
    cover();
    k.paint('team').box(0.2, 0.012, 0.3, 0, [x - 0.2, y + 0.6, 0]);
  });
  k.on('barrel', [0, 0, 0], () => {
    const [from, to] = [x + 0.25, muzzle[0]];
    k.paint('navalDark').cyl(0.06, (to - from) * 0.4, 'x', 12, [from + (to - from) * 0.2, muzzle[1], 0], 0.045).cyl(0.036, (to - from) * 0.62, 'x', 10, [from + (to - from) * 0.69, muzzle[1], 0]);
  });
}

/** Barrel of a small gun on a mount steered from the bridge, its armour open at the back. */
function smallGun(k: Kit, [x, y]: P2, muzzle: P3, s: number): void {
  const up = muzzle[1] - y;
  k.on('turret', [x, y, 0], () => {
    k.paint('navalDark').cyl(0.55 * s, 0.25 * s, 'y', 20, [x, y + 0.1 * s, 0]);
    k.paint('naval').both((t) => k.box(1.2 * s, up + 0.25 * s, 0.16 * s, 0.03, [x, y + (up + 0.35 * s) / 2, t * 0.42 * s]));
    k.mid(() => k.paint('naval').box(0.5 * s, 0.4 * s, 0.4 * s, 0.05, [x - 0.1 * s, muzzle[1] + 0.3 * s, 0.66 * s]));
    k.paint('team').box(0.5 * s, 0.03, 0.8 * s, 0, [x - 0.2 * s, muzzle[1] + 0.32 * s, 0]);
  });
  k.on('mount', [0, 0, 0], () => k.paint('gun').box(1.3 * s, 0.4 * s, 0.78 * s, 0.06, [x + 0.1 * s, muzzle[1], 0]));
  k.on('barrel', [0, 0, 0], () => k.paint('gun').cyl(0.08 * s, muzzle[0] - x - 0.6 * s, 'x', 12, [(muzzle[0] + x + 0.6 * s) / 2, muzzle[1], 0], 0.055 * s));
}

/** Close-in gun: a white drum over its barrels. */
function closeIn(k: Kit, p: P3, faces: 1 | -1): void {
  k.at(p, () => {
    k.paint('naval').box(0.26, 0.14, 0.26, 0.02, [0, 0.07, 0]);
    k.paint('white').cyl(0.09, 0.28, 'y', 14, [0, 0.28, 0]).ellipsoid(0.09, 0.1, 0.09, [0, 0.42, 0], 12);
    k.paint('gun').cyl(0.026, 0.34, 'x', 8, [faces * 0.18, 0.24, 0]);
  });
}

/** Dome over a dish. */
const dome = (k: Kit, p: P3, r: number) => k.paint('white').ellipsoid(r, r * 1.12, r, p, 16).cyl(r * 0.6, r, 'y', 12, [p[0], p[1] - r, p[2]]);

/** Boat with a rubber rim, its bow forward. */
function dinghy(k: Kit, p: P3, s: number): void {
  k.at(p, () => k.scaled([s, s, s], () => {
    k.paint('dark').both((t) => k.bar([[-1.5, 0.3, t * 0.55], [0.8, 0.32, t * 0.55], [1.6, 0.45, 0]], 0.2, 8));
    k.paint('navalDark').box(2.4, 0.3, 0.9, 0.05, [-0.4, 0.16, 0]).box(0.4, 0.5, 0.4, 0.05, [-0.5, 0.5, 0]);
  }));
}

/** Staff at the stern that leans over the deck, not over the water; the owner's flag, his marks on the bows and what floats at night. */
function colours(k: Kit, stern: P3, h: number, bow: readonly [P3, P3, P3, P3]): void {
  const [x, y] = stern;
  k.mid(() => {
    k.paint('steel').bar([[x + 0.03 * h, y, 0], [x + 0.03 * h, y + h, 0]], h * 0.012, 5);
    k.paint('team').plate([[x + h * 0.05, y + h * 0.55, 0], [x + h * 0.05, y + h * 0.98, 0], [x + h * 0.8, y + h * 0.94, h * 0.05], [x + h * 0.75, y + h * 0.5, -h * 0.03]], h * 0.012);
  });
  k.both((s) => k.paint('team').plate(bow.map(([a, b, c]): P3 => [a, b, s * c]), 0.045));
}

// ---------------------------------------------------------------------------

const PATROL = {
  motion: 'ship',
  elevation: [-12, 65],
  lob: 0,
  recoil: 0.2,
  kick: 0.3,
  eyeOn: 'hull',
  boom: [3.1, 1.1],
  stance: [9, 2],
  swayY: 0.5,
  look: NAVAL_LOOK,
} as const satisfies Partial<UnitModel>;

const MARK_VI_EYE: P3 = [2.4, 5.0, 0];
const MARK_VI_SCALE = 0.078;
const MARK_VI: Station[] = [
  { x: 13, deck: 0.35, water: 0.03, top: 2.3 },
  { x: 11.4, deck: 1.5, water: 0.5, top: 2.2 },
  { x: 9, deck: 2.45, water: 1.3, top: 2.05 },
  { x: 5.5, deck: 3.0, water: 2.2, top: 1.9 },
  { x: 1.5, deck: 3.1, water: 2.65, top: 1.75 },
  { x: -4.6, deck: 3.1, water: 2.8, top: 1.6 },
  { x: -9, deck: 3.1, water: 2.8, top: 1.5 },
  { x: -13, deck: 3.0, water: 2.75, top: 1.4 },
];

/** A small gun that nobody aims. */
function fixedGun(k: Kit, x: number, y: number, faces: 1 | -1): void {
  k.at([x, y, 0], () => {
    k.paint('navalDark').cyl(0.55, 0.3, 'y', 18, [0, 0.12, 0]);
    k.paint('naval').box(1.1, 1.1, 0.95, 0.08, [0, 0.75, 0]);
    k.paint('gun').box(1.2, 0.36, 0.45, 0.05, [faces * 0.2, 1.3, 0]).cyl(0.07, 1.9, 'x', 10, [faces * 1.6, 1.3, 0]);
  });
}
/** Four square missile boxes behind the cabin, leaning up over it: where the middle of the block is, and which way it looks. */
const BOXES = { x: -6.4, y: 3.3, up: 0.62, long: 3.1, places: [[0.36, -0.62], [0.36, 0.62], [-0.36, -0.62], [-0.36, 0.62]] } as const;
const boxMouth = ([up, z]: readonly [number, number]): P3 => {
  const [c, s] = [Math.cos(BOXES.up), Math.sin(BOXES.up)];
  return [BOXES.x + (c * BOXES.long) / 2 - s * up, BOXES.y + (s * BOXES.long) / 2 + c * up, z];
};
function missileBoxes(k: Kit): void {
  k.paint('navalDark').box(2.2, 0.3, 2.3, 0.04, [BOXES.x, 1.62, 0]);
  k.both((s) => k.paint('naval').bar([[BOXES.x + 0.8, 1.7, s * 0.9], [BOXES.x + 0.9, 3.5, s * 0.9]], 0.12, 8).bar([[BOXES.x - 0.8, 1.7, s * 0.9], [BOXES.x - 0.9, 2.5, s * 0.9]], 0.12, 8));
  k.at([BOXES.x, BOXES.y, 0], () => {
    for (const [up, z] of BOXES.places) {
      k.paint('naval').box(BOXES.long, 0.68, 1.16, 0.05, [0, up, z]);
      k.mid(() => {
        for (const t of [-0.4, 0, 0.4]) k.paint('navalDark').box(0.1, 0.72, 1.2, 0.02, [BOXES.long * t, up, z]);
        k.paint('white').box(0.04, 0.54, 1.0, 0.02, [BOXES.long / 2, up, z]);
        k.fine(() => k.paint('navalDark').cyl(0.12, 0.05, 'x', 12, [BOXES.long / 2 + 0.02, up, z]));
      });
    }
    k.paint('team').box(0.6, 0.02, 2.36, 0, [0.6, 0.72, 0]);
  }, 0, 0, BOXES.up);
}

/** Mark VI: a cabin in steps, a gun before it and one behind, and a ramp in the stern for a dinghy; with missiles instead of guns to fight with where `missiles`. */
const patrolMarkVI = (missiles: boolean): UnitModel => ({
  ...PATROL,
  scale: MARK_VI_SCALE,
  ...(missiles
    ? { nimble: 1.4, turret: null, trunnion: [BOXES.x, BOXES.y, 0], recoil: 0, kick: 0.6, muzzles: BOXES.places.map(boxMouth) }
    : { turret: [8.0, 2.0, 0], trunnion: [8.0, 3.05, 0], muzzles: [[10.7, 3.05, 0]] }),
  eye: MARK_VI_EYE,
  radius: 13.5,
  wake: [[12.8, 0, 0], [-13, 0, 0]],
  hull: [-13, 13, 3.13],
  build(k) {
    vessel(k, MARK_VI, 1.2, 0.25, 0.14);
    bridge(k, MARK_VI_EYE, MARK_VI_SCALE, 1.5);
    rails(k, MARK_VI, 11.4, -13, 0.85, 0.025);
    const low: Block = { x1: 6.0, x0: -5.2, w: 2.45, y0: 1.6, y1: 3.4, lean: [1.1, 0.1, 0.2], cut: 1.0 };
    const high: Block = { x1: 4.3, x0: -2.4, w: 2.1, y0: 3.4, y1: 5.3, lean: [1.0, 0.7, 0.35], cut: 0.8 };
    k.paint('naval');
    block(k, low, 0.05);
    block(k, high, 0.05);
    glaze(k, high, 4.25, 0.65, 5, 3.4);
    k.both((s) => windows(k, [[3.2, 2.5, s * 2.36], [-0.6, 2.5, s * 2.36]], 0.42, 0, 3));
    k.mid(() => {
      k.paint('navalDark').box(0.05, 1.4, 0.8, 0.03, [-5.18, 2.4, 0]);
      grille(k, [-3.9, 3.42, 0], 1.6, 2.6, 9);
      // Arch with the radar, the ball of the sight and whips.
      k.paint('naval').both((s) => k.bar([[-1.2, 5.2, s * 1.4], [-1.7, 6.5, s * 1.0], [-1.7, 6.5, 0]], 0.12, 8));
      k.on('radar', [-1.7, 6.75, 0], () => k.paint('white').box(0.18, 0.2, 1.8, 0.04, [-1.7, 6.82, 0]), 0.045);
      k.paint('naval').cyl(0.1, 0.4, 'y', 10, [-1.7, 6.6, 0]).cyl(0.12, 0.8, 'y', 10, [0.6, 5.6, 0]);
      k.paint('white').ellipsoid(0.34, 0.36, 0.34, [0.6, 6.1, 0], 14).ellipsoid(0.36, 0.4, 0.36, [-0.4, 5.5, 1.0], 12);
      k.both((s) => {
        k.paint('naval').cyl(0.12, 0.9, 'y', 10, [-3.4, 3.8, s * 1.7]);
        machineGun(k, [-3.3, 4.4, s * 1.7], 2);
      });
    });
    aerial(k, [-1.7, 6.5, 0.9], 2.6);
    aerial(k, [-1.7, 6.5, -0.9], 2.6);
    if (missiles) {
      fixedGun(k, 8.0, 1.85, 1);
      missileBoxes(k);
    } else {
      smallGun(k, [8.0, 2.0], [10.7, 3.05, 0], 1);
      // The second gun looks astern.
      fixedGun(k, -7.2, 1.5, -1);
    }
    // Ramp down to the water between two side decks.
    k.paint('dark').box(4.0, 0.06, 2.7, 0, [-11.0, 1.44, 0]);
    k.paint('naval').both((s) => k.box(4.0, 0.7, 0.16, 0.03, [-11.0, 1.7, s * 1.45]));
    k.mid(() => dinghy(k, [-10.9, 1.45, 0], 1.0));
    colours(k, [-12.95, 1.4, 0], 2.4, [[8.6, 1.0, 2.1], [6.6, 0.95, 2.55], [6.4, 1.5, 2.8], [8.4, 1.6, 2.42]]);
    k.paint('team').box(1.5, 0.03, 2.2, 0, [1.6, 5.31, 0]);
    beacon(k, [-1.7, 6.95, 0], 3.2);
  },
});
export const markVI = patrolMarkVI(false);
/** In World Crisis it hunts ships with missiles. */
export const missileMarkVI = patrolMarkVI(true);

const SKI: Station[] = [
  { x: 21, deck: 0.12, water: 0.02, top: 3.4 },
  { x: 18, deck: 0.95, water: 0.45, top: 3.2 },
  { x: 13, deck: 1.45, water: 0.95, top: 3.0 },
  { x: 5, deck: 1.6, water: 1.2, top: 2.9 },
  { x: -8, deck: 1.6, water: 1.25, top: 2.9 },
  { x: -21, deck: 1.6, water: 1.25, top: 2.9 },
];
/** Two housings of four missiles each stand aft; their mouths look over the bridge. */
const HOUSE_022 = { x: -9.5, y: 5.6, z: 3.0, front: -4.4 } as const;
/** The four mouths of a housing, up and across from its middle. */
const MOUTHS_022 = [[0.52, -0.75], [0.52, 0.75], [-0.56, -0.75], [-0.56, 0.75]] as const;

/** Type 022: two narrow hulls that cut through the waves, a faceted deck across them, blue and grey blotches. */
export const type022: UnitModel = {
  ...PATROL,
  scale: 0.055,
  nimble: 1.3,
  turret: null,
  trunnion: [HOUSE_022.front, HOUSE_022.y, 0],
  recoil: 0,
  kick: 0.6,
  // From side to side in turn.
  muzzles: MOUTHS_022.flatMap(([y, z]) => [-1, 1].map((s): P3 => [HOUSE_022.front, HOUSE_022.y + y, s * HOUSE_022.z + z])),
  eye: [4.4, 7.6, 0],
  boom: [3.2, 1.2],
  radius: 21.5,
  look: { ...NAVAL_LOOK, blotch: 3 },
  wake: [[20.6, 0, 0], [-21, 0, 0]],
  hull: [-21, 21, 6.12],
  build(k) {
    bridge(k, type022.eye, type022.scale, 1.5);
    k.both((s) => k.at([0, 0, s * 4.5], () => vessel(k, SKI, 1.4, 0, 0.2)));
    // Wave-breaking deck between the hulls, its nose cut like a wedge.
    k.paint('naval').loft([[13.5, 2.4, 0.5], [9.5, 1.7, 1.7], [-20.4, 1.7, 1.7]].map(([x, y, h]): P3[] => [[x, y, 4.6], [x, y + h, 4.6], [x, y + h, -4.6], [x, y, -4.6]]));
    const house: Block = { x1: 9.8, x0: -3.4, w: 4.4, y0: 3.3, y1: 5.4, lean: [2.6, 0.2, 0.9], cut: 2.2 };
    const top: Block = { x1: 7.2, x0: -2.4, w: 3.1, y0: 5.4, y1: 8.5, lean: [2.0, 0.6, 0.8], cut: 1.4 };
    k.paint('naval');
    block(k, house, 0.06);
    k.outside(() => block(k, top, 0.06));
    glaze(k, top, 6.9, 0.8, 4, 3.2);
    k.both((s) => {
      // Housings: a slope in front, square behind; a lid on each missile.
      k.paint('naval').at([0, 0, s * HOUSE_022.z], () => k.side([[HOUSE_022.front, 4.3], [HOUSE_022.front - 0.2, 6.7], [-13.6, 6.7], [-15.6, 5.2], [-15.6, 3.3], [HOUSE_022.front - 0.6, 3.3]], 1.75, 0.08));
      for (const [y, z] of MOUTHS_022) k.paint('white').cyl(0.48, 0.08, 'x', 12, [HOUSE_022.front, HOUSE_022.y + y, s * HOUSE_022.z + z]).paint('navalDark').cyl(0.19, 0.12, 'x', 8, [HOUSE_022.front, HOUSE_022.y + y, s * HOUSE_022.z + z]);
      // Blotches of the sea's own colours.
      k.paint('navalDark').plate([[16.4, 3.17, s * 4.2], [12.0, 3.04, s * 5.6], [10.6, 3.02, s * 5.3], [13.4, 3.06, s * 3.6]], 0.06);
      k.plate([[-6.0, 6.72, s * 1.5], [-9.4, 6.72, s * 4.5], [-12.6, 6.72, s * 4.1], [-10.0, 6.72, s * 1.6]], 0.06);
      k.plate([[7.4, 1.1, s * 5.86], [2.0, 0.9, s * 5.86], [0.6, 2.6, s * 6.1], [5.0, 2.7, s * 6.1]], 0.05);
      k.paint('white').plate([[-15.8, 3.0, s * 2.9], [-17.4, 3.0, s * 5.7], [-20.4, 3.0, s * 5.6], [-18.6, 3.0, s * 3.0]], 0.06);
      k.plate([[-7.6, 0.9, s * 5.87], [-12.4, 0.9, s * 5.87], [-14.6, 2.6, s * 6.1], [-9.0, 2.7, s * 6.1]], 0.05);
      k.plate([[4.2, 3.0, s * 5.0], [1.0, 3.0, s * 5.95], [-2.4, 3.0, s * 5.9], [-0.4, 3.0, s * 4.6]], 0.06);
    });
    // Small gun on the nose of the deck.
    k.paint('naval').cyl(1.0, 0.7, 'y', 18, [11.3, 3.5, 0]);
    k.paint('naval').lathe([[0.95, 0], [0.95, 0.7], [0.6, 1.25], [0.02, 1.4]], 'y', 18, [11.3, 3.6, 0]);
    k.paint('gun').cyl(0.1, 3.0, 'x', 10, [13.2, 4.2, 0]);
    // Mast that leans back, all in flat faces.
    k.paint('naval').loft([[[0.8, 8.4, 1.1], [0.8, 8.4, -1.1], [-1.7, 8.4, -1.1], [-1.7, 8.4, 1.1]], [[-0.9, 11.2, 0.35], [-0.9, 11.2, -0.35], [-1.9, 11.2, -0.35], [-1.9, 11.2, 0.35]]]);
    k.mid(() => {
      k.paint('naval').box(0.3, 0.16, 3.4, 0.03, [-1.2, 9.6, 0]);
      k.on('radar', [-1.4, 11.3, 0], () => k.paint('white').box(0.3, 0.4, 2.4, 0.05, [-1.4, 11.39, 0]), 0.045);
      k.paint('white').ellipsoid(0.7, 0.8, 0.7, [2.6, 8.8, 0], 16);
      k.paint('dark').box(3.0, 0.08, 3.4, 0, [-18.4, 3.42, 0]);
      k.fine(() => k.both((s) => k.paint('dark').box(0.1, 1.3, 0.8, 0.02, [-3.38, 4.3, s * 1.6])));
    });
    aerial(k, [-1.3, 9.6, 1.5], 3.2);
    aerial(k, [-1.3, 9.6, -1.5], 3.2);
    colours(k, [-20.4, 3.4, 0], 3.4, [[17.0, 1.6, 5.35], [14.0, 1.5, 5.65], [13.8, 2.3, 5.78], [16.8, 2.4, 5.5]]);
    k.paint('team').box(2.0, 0.04, 3.0, 0, [1.6, 8.52, 0]);
    beacon(k, [-1.4, 11.55, 0], 4);
  },
};

const RIVER: Station[] = [
  { x: 14.6, deck: 0.15, water: 0.02, top: 2.5 },
  { x: 12.6, deck: 1.0, water: 0.35, top: 2.35 },
  { x: 9.4, deck: 1.8, water: 1.0, top: 2.15 },
  { x: 5.2, deck: 2.2, water: 1.75, top: 2.0 },
  { x: -1, deck: 2.25, water: 1.95, top: 1.95 },
  { x: -4.4, deck: 2.25, water: 1.95, top: 1.95 },
  { x: -4.6, deck: 2.25, water: 1.95, top: 1.35 },
  { x: -14.6, deck: 2.1, water: 1.85, top: 1.35 },
];

/** River class: the house stands well forward, a crane behind it, and the after half is one flat deck. */
export const river: UnitModel = {
  ...PATROL,
  scale: 0.09,
  turret: [9.6, 2.1, 0],
  trunnion: [9.6, 2.75, 0],
  muzzles: [[11.5, 2.75, 0]],
  eye: [5.4, 5.05, 0],
  boom: [3.4, 1.25],
  radius: 14.9,
  wake: [[14.3, 0, 0], [-14.6, 0, 0]],
  hull: [-14.6, 14.6, 2.27],
  build(k) {
    vessel(k, RIVER, 1.1, 0, 0.14);
    bridge(k, river.eye, river.scale, 1.5);
    rails(k, RIVER, 12.6, -14.6, 0.4, 0.016);
    const house: Block = { x1: 7.6, x0: -2.6, w: 2.0, y0: 1.9, y1: 3.9, lean: [0.5, 0.1, 0.12], cut: 0.7 };
    const wheel: Block = { x1: 7.0, x0: 2.4, w: 2.15, y0: 3.9, y1: 5.5, lean: [0.35, 0.3, 0.3], cut: 0.8 };
    k.paint('naval');
    block(k, house, 0.04);
    block(k, wheel, 0.04);
    glaze(k, wheel, 4.7, 0.42, 6, 2.6);
    // Black line of the paint and a mast like a tripod.
    k.paint('naval').loft([[[4.6, 5.45, 0.7], [4.6, 5.45, -0.7], [3.2, 5.45, -0.7], [3.2, 5.45, 0.7]], [[3.9, 8.1, 0.2], [3.9, 8.1, -0.2], [3.5, 8.1, -0.2], [3.5, 8.1, 0.2]]]);
    k.mid(() => {
      k.paint('dark').box(0.14, 0.1, 2.2, 0.02, [3.7, 7.2, 0]).box(0.12, 0.08, 1.4, 0.02, [3.7, 7.7, 0]);
      k.on('radar', [3.7, 8.15, 0], () => k.paint('white').box(0.16, 0.2, 1.5, 0.03, [3.7, 8.19, 0]), 0.045);
      k.both((s) => dome(k, [2.9, 5.95, s * 1.15], 0.4));
      k.fine(() => k.both((s) => {
        for (let i = 0; i < 5; i++) k.paint('dark').cyl(0.09, 0.03, 'z', 10, [5.4 - i * 1.3, 3.1, s * 1.96]);
        k.paint('navalDark').box(0.4, 0.75, 0.04, 0.02, [-1.6, 2.4, s * 2.0]);
      }));
      // Dinghies under the sides, white rafts.
      k.both((s) => {
        k.paint('white').cyl(0.2, 0.7, 'x', 14, [1.2, 4.1, s * 1.5]).cyl(0.2, 0.7, 'x', 14, [0.3, 4.1, s * 1.5]);
        dinghy(k, [-3.7, 1.96, s * 1.4], 0.62);
      });
    });
    // Broad funnel with a black cap.
    const funnel: Block = { x1: 0.9, x0: -2.0, w: 1.0, y0: 3.9, y1: 5.6, lean: [0.5, 0.1, 0.18], cut: 0.35, back: 0.35 };
    k.paint('naval');
    block(k, funnel, 0.04);
    k.paint('dark').stack([{ y: 5.6, ring: outlineAt(funnel, 5.6) }, { y: 5.85, ring: outlineAt(funnel, 5.75) }], 0.03);
    // Crane at the break of the deck, its arm laid along the side.
    k.paint('yellow').cyl(0.24, 1.9, 'y', 12, [-5.2, 2.3, 1.4]).bar([[-5.2, 3.2, 1.4], [-9.6, 2.9, 1.4]], 0.15, 8);
    k.mid(() => k.paint('steel').bar([[-9.5, 2.9, 1.4], [-9.5, 2.0, 1.4]], 0.03, 5));
    pad(k, -10.6, 1.375, 1.35, 1.75);
    smallGun(k, [9.6, 2.1], [11.5, 2.75, 0], 0.7);
    colours(k, [-14.55, 1.35, 0], 1.7, [[10.4, 1.2, 1.12], [8.4, 1.1, 1.56], [8.2, 1.7, 1.84], [10.2, 1.8, 1.5]]);
    k.paint('team').box(1.4, 0.02, 2.0, 0, [5.4, 5.515, 0]);
    k.paint('team').both((s) => k.box(0.9, 0.5, 0.03, 0, [-0.7, 4.9, s * 0.93]));
    beacon(k, [3.7, 8.28, 0], 2.4);
  },
};

const RAPTOR: Station[] = [
  { x: 8.4, deck: 1.05, water: 0.3, top: 1.55 },
  { x: 7.4, deck: 1.45, water: 0.75, top: 1.5 },
  { x: 5, deck: 1.85, water: 1.4, top: 1.42 },
  { x: 1.5, deck: 2.0, water: 1.7, top: 1.35 },
  { x: -3, deck: 2.0, water: 1.75, top: 1.3 },
  { x: -8.5, deck: 1.95, water: 1.75, top: 1.25 },
];

/** Raptor: a low wedge with a blunt bow that is let down as a ramp, painted in slanting patches. */
export const raptor: UnitModel = {
  ...PATROL,
  scale: 0.09,
  nimble: 1.5,
  turret: [-0.9, 3.75, 0],
  trunnion: [-0.9, 4.3, 0],
  muzzles: [[0.8, 4.3, 0]],
  eye: [2.0, 3.35, 0],
  boom: [2.6, 0.95],
  stance: [5.6, 1.4],
  radius: 8.9,
  wake: [[8.3, 0, 0], [-8.5, 0, 0]],
  hull: [-8.5, 8.6, 2.08],
  build(k) {
    vessel(k, RAPTOR, 0.8, 0, 0.12);
    bridge(k, raptor.eye, raptor.scale, 1.2);
    // Cabin in one slope from the bow to the wheel, armour to the sides.
    const cabin: Block = { x1: 5.2, x0: -4.2, w: 1.8, y0: 1.3, y1: 3.75, lean: [2.9, 0.3, 0.4], cut: 0.7 };
    k.outside(() => block(k.paint('naval'), cabin, 0.04));
    glaze(k, cabin, 2.95, 0.46, 5, 1.2);
    k.both((s) => {
      // Slanting patches, and a rubber fender along each side.
      k.outside(() => k.paint('canvas').plate([[2.4, 1.5, s * 1.79], [0.2, 1.5, s * 1.79], [-1.4, 3.1, s * 1.5], [0.6, 3.1, s * 1.5]], 0.05));
      k.paint('navalDark').plate([[-1.6, 1.5, s * 1.79], [-3.4, 1.5, s * 1.79], [-3.7, 3.1, s * 1.5], [-2.6, 3.1, s * 1.5]], 0.05);
      k.paint('canvas').plate([[4.6, 0.3, s * 1.55], [2.6, 0.3, s * 1.72], [1.0, 1.2, s * 1.98], [3.4, 1.2, s * 1.9]], 0.05);
      k.paint('navalDark').plate([[-3.0, 0.3, s * 1.83], [-5.0, 0.3, s * 1.83], [-6.6, 1.15, s * 1.97], [-4.2, 1.15, s * 1.99]], 0.05);
      k.paint('rubber').bar([[7.5, 1.45, s * 1.42], [5, 1.38, s * 1.86], [1.5, 1.3, s * 1.97], [-8.3, 1.2, s * 1.93]], 0.1, 6);
    });
    k.paint('rubber').bar([[7.5, 1.45, 1.42], [8.42, 1.5, 0.98], [8.42, 1.5, -0.98], [7.5, 1.45, -1.42]], 0.14, 8);
    k.paint('canvas').box(1.4, 0.03, 1.5, 0, [6.6, 1.54, 0]);
    k.paint('canvas').box(1.5, 0.03, 2.2, 0, [-2.9, 3.765, 0]);
    // Open well aft with benches, engine hatches, a dark opening in the cabin's back.
    k.paint('dark').box(0.05, 1.5, 1.6, 0.02, [-4.1, 2.1, 0]);
    k.paint('naval').both((s) => k.box(4.0, 0.5, 0.35, 0.04, [-6.3, 1.5, s * 1.55]));
    k.mid(() => {
      grille(k, [-7.2, 1.28, 0], 1.6, 2.0, 8);
      // Folding mast with radar and lamps, sight for the gun.
      k.paint('naval').both((s) => k.bar([[-2.6, 3.7, s * 1.0], [-3.2, 5.0, s * 0.7], [-3.2, 5.0, 0]], 0.07, 8));
      k.on('radar', [-3.2, 5.15, 0], () => k.paint('white').box(0.14, 0.14, 1.3, 0.03, [-3.2, 5.2, 0]), 0.045);
      k.paint('naval').cyl(0.06, 0.2, 'y', 8, [-3.2, 5.07, 0]);
      k.paint('white').ellipsoid(0.24, 0.26, 0.24, [-3.0, 3.95, 1.0], 12);
      k.paint('headLamp').cyl(0.1, 0.03, 'x', 12, [1.9, 3.7, 1.0]).cyl(0.1, 0.03, 'x', 12, [1.9, 3.7, -1.0]);
      k.both((s) => {
        k.paint('naval').cyl(0.07, 0.6, 'y', 8, [-4.9, 1.95, s * 1.55]);
        machineGun(k, [-4.8, 2.35, s * 1.55], 1.4);
      });
    });
    aerial(k, [-3.2, 5.0, 0.6], 1.8);
    aerial(k, [-3.2, 5.0, -0.6], 1.8);
    smallGun(k, [-0.9, 3.75], [0.8, 4.3, 0], 0.62);
    colours(k, [-8.45, 1.25, 0], 1.6, [[6.8, 0.8, 1.32], [5.6, 0.75, 1.55], [5.4, 1.15, 1.72], [6.6, 1.2, 1.53]]);
    k.paint('team').box(0.8, 0.03, 2.0, 0, [0.7, 3.765, 0]);
    beacon(k, [-3.2, 5.27, 0], 2);
  },
};

const SERAJ: Station[] = [
  { x: 5.7, deck: 0.08, water: 0.02, top: 1.2 },
  { x: 4.4, deck: 0.62, water: 0.22, top: 1.14 },
  { x: 2.4, deck: 1.1, water: 0.6, top: 1.05 },
  { x: 0, deck: 1.35, water: 0.95, top: 0.96 },
  { x: -3, deck: 1.4, water: 1.1, top: 0.88 },
  { x: -5.5, deck: 1.3, water: 1.05, top: 0.85 },
];
/** Eleven rockets on a frame behind the driver. */
const TUBES = [0, 1, 2].flatMap((row) => Array.from({ length: row === 2 ? 3 : 4 }, (_, i): P2 => [2.2 + row * 0.24, (i - (row === 2 ? 1 : 1.5)) * 0.26]));

/** Seraj: a racing boat, all bow, with a man at an open wheel and a rack of rockets behind his back. */
export const seraj: UnitModel = {
  ...PATROL,
  scale: 0.105,
  nimble: 1.8,
  turret: null,
  trunnion: [-2.2, 2.4, 0],
  elevation: [0, 45],
  recoil: 0,
  kick: 0.6,
  muzzles: TUBES.filter((_, i) => i % 3 === 0).map(([y, z]): P3 => [-1.42, y, z]),
  eye: [-0.3, 2.5, 0],
  boom: [2.4, 0.9],
  stance: [3.8, 1.1],
  radius: 6.2,
  wake: [[5.5, 0, 0], [-5.5, 0, 0]],
  hull: [-5.5, 5.7, 1.42],
  build(k) {
    vessel(k, SERAJ, 0.6, 0, 0.08);
    bridge(k, seraj.eye, seraj.scale, 0.95, true);
    // Long white foredeck with a ridge and a hatch.
    k.paint('white').loft([[4.9, 0.3, 1.18, 0.05], [2.4, 0.85, 1.08, 0.24], [0.9, 1.0, 1.0, 0.36], [0.5, 1.0, 0.98, 0.36]].map(([x, w, y, h]): P3[] => [[x, y, w], [x, y + h, w * 0.6], [x, y + h, -w * 0.6], [x, y, -w]]));
    k.mid(() => k.paint('navalDark').box(0.7, 0.04, 0.6, 0.01, [2.2, 1.35, 0]));
    // Cockpit: a well with a windscreen, two seats, wheel stand.
    k.paint('dark').box(3.0, 0.05, 1.9, 0, [-1.0, 0.96, 0]);
    k.paint('naval').both((s) => k.box(4.4, 0.42, 0.16, 0.04, [-1.7, 1.12, s * 1.12]));
    k.outside(() => {
      k.paint('glass').loft([[[0.75, 1.32, 0.85], [0.75, 1.32, -0.85], [0.7, 1.32, -0.85], [0.7, 1.32, 0.85]], [[0.2, 1.95, 0.7], [0.2, 1.95, -0.7], [0.15, 1.95, -0.7], [0.15, 1.95, 0.7]]]);
      k.mid(() => {
        k.paint('navalDark').box(0.5, 0.7, 1.1, 0.06, [0.1, 1.3, 0]);
        k.both((s) => k.paint('dark').box(0.5, 0.5, 0.5, 0.08, [-1.1, 1.22, s * 0.42]).box(0.14, 0.6, 0.5, 0.05, [-1.34, 1.6, s * 0.42]));
      });
    });
    // Rack: tubes on a frame that stands on the deck.
    k.paint('navalDark').both((s) => k.box(0.12, 1.4, 0.1, 0.02, [-1.9, 1.6, s * 0.6]).box(0.12, 1.3, 0.1, 0.02, [-3.0, 1.55, s * 0.6]).box(1.9, 0.08, 0.1, 0.02, [-2.45, 2.07, s * 0.6]));
    k.box(0.1, 0.08, 1.3, 0.02, [-1.9, 2.07, 0]).box(0.1, 0.08, 1.3, 0.02, [-3.0, 2.07, 0]);
    if (k.lod === 2) k.paint('airDark').box(2.0, 0.66, 1.05, 0.02, [-2.42, 2.42, 0]);
    k.mid(() => {
      for (const [y, z] of TUBES) {
        k.paint('airDark').cyl(0.12, 2.0, 'x', 10, [-2.42, y, z]);
        k.paint('dark').cyl(0.1, 0.01, 'x', 10, [-1.415, y, z]);
      }
      // Arch with a small radar.
      k.paint('white').both((s) => k.bar([[-3.5, 1.2, s * 1.05], [-3.7, 2.9, s * 0.8], [-3.7, 3.0, 0]], 0.06, 8)).cyl(0.26, 0.16, 'y', 16, [-3.7, 3.12, 0]);
      k.both((s) => k.paint('yellow').torus(0.2, 0.05, 'z', [-3.2, 1.05, s * 1.22], 14));
    });
    // Engine cover and two outboard drives.
    k.paint('white').box(1.5, 0.5, 1.7, 0.1, [-4.4, 1.08, 0]);
    k.mid(() => k.paint('dark').both((s) => k.box(0.2, 0.5, 0.35, 0.04, [-5.4, 0.7, s * 0.5])));
    aerial(k, [-3.7, 2.95, 0.6], 1.6);
    colours(k, [-5.45, 0.85, 0], 1.7, [[3.6, 0.5, 0.52], [2.4, 0.45, 0.77], [2.2, 0.8, 1.0], [3.5, 0.9, 0.72]]);
    k.paint('team').box(0.9, 0.03, 1.1, 0, [-4.4, 1.34, 0]);
    beacon(k, [-3.7, 3.18, 0], 1.5);
  },
};

// ---------------------------------------------------------------------------

const LARGE = {
  scale: 0.165,
  motion: 'ship',
  elevation: [-8, 60],
  lob: 24,
  recoil: 0.12,
  kick: 0.25,
  eyeOn: 'hull',
  boom: [4.4, 1.7],
  stance: [7, 0.9],
  swayY: 0.2,
  look: { blotch: 1.6, panel: 0.62, panelStrength: 0.4, dust: 0 },
} as const satisfies Partial<UnitModel>;

/** Anchors, capstans and bollards on the deck of a large ship. */
function deckGear(k: Kit, list: readonly Station[]): void {
  k.fine(() => {
    const [, a, b] = list;
    k.both((s) => {
      k.paint('gun').box(0.16, 0.16, 0.05, 0.02, [a.x, a.top * 0.66, s * (a.water + (a.deck - a.water) * 0.6)]);
      k.paint('gun').cyl(0.07, 0.12, 'y', 12, [(a.x + b.x) / 2, (a.top + b.top) / 2 + 0.05, s * 0.15]);
      for (const at of list.slice(2)) k.paint('navalDark').cyl(0.025, 0.08, 'y', 8, [at.x, at.top + 0.05, s * at.deck * 0.86]);
    });
  });
}

const BURKE: Station[] = [
  { x: 9.7, deck: 0.1, water: 0.02, top: 1.44 },
  { x: 8.3, deck: 0.68, water: 0.2, top: 1.3 },
  { x: 6.4, deck: 1.08, water: 0.52, top: 1.16 },
  { x: 4.0, deck: 1.28, water: 0.9, top: 1.04 },
  { x: 0.8, deck: 1.32, water: 1.1, top: 0.98 },
  { x: -5.6, deck: 1.3, water: 1.1, top: 0.94 },
  { x: -5.7, deck: 1.3, water: 1.1, top: 0.7 },
  { x: -9.7, deck: 1.14, water: 0.96, top: 0.7 },
];

/** Arleigh Burke: an eight-sided tower with a radar on each slanting face, a mast raked back, two pairs of funnels. */
export const burke: UnitModel = {
  ...LARGE,
  turret: [6.1, 1.16, 0],
  trunnion: [6.3, 1.5, 0],
  muzzles: [[7.95, 1.5, 0]],
  eye: [3.2, 3.02, 0],
  radius: 10,
  wake: [[9.4, 0, 0], [-9.7, 0, 0]],
  hull: [-9.7, 9.7, 1.33],
  build(k) {
    vessel(k, BURKE, 0.7, 0, 0.06);
    bridge(k, burke.eye, burke.scale, 1.7);
    rails(k, BURKE, 8.3, -9.7, 0.16, 0.007);
    deckGear(k, BURKE);
    deckGun(k, burke.turret!, burke.muzzles[0], () => {
      k.paint('naval');
      block(k, { x1: 6.65, x0: 5.65, w: 0.34, y0: 1.14, y1: 1.76, lean: [0.42, 0.1, 0.12], cut: 0.14, back: 0.08 });
    });
    k.mid(() => cells(k, [5.0, 1.12, 0], 3, 8, 0.19));
    const tower: Block = { x1: 4.4, x0: 0.9, w: 1.26, y0: 0.96, y1: 2.7, lean: [0.35, 0.2, 0.26], cut: 0.72, back: 0.6 };
    const wheelhouse: Block = { x1: 4.05, x0: 1.4, w: 1.16, y0: 2.7, y1: 3.3, lean: [0.14, 0.2, 0.14], cut: 0.5 };
    k.paint('naval');
    block(k, tower);
    block(k, wheelhouse);
    glaze(k, wheelhouse, 2.92, 0.2, 16, 0.7);
    // The four fixed radars.
    k.both((s) => {
      k.paint('navalDark').at([3.88, 1.95, s * 0.8], () => k.lathe([[0.4, -0.02], [0.4, 0.02], [0.02, 0.03]], 'x', 8), 0, -s * 0.785, 0.15);
      k.at([1.28, 1.95, s * 0.86], () => k.lathe([[0.36, 0.02], [0.36, -0.02], [0.02, -0.03]], 'x', 8), 0, s * 0.785, -0.1);
    });
    // Mast leaning back, three yards on it.
    k.paint('naval').bar([[2.3, 3.2, 0], [0.9, 5.6, 0]], 0.1, 8, 0.05);
    k.both((s) => k.bar([[1.5, 3.2, s * 0.45], [1.45, 4.6, 0]], 0.05, 6));
    k.mid(() => {
      for (const [x, y, w] of [[1.5, 4.5, 1.5], [1.25, 4.95, 1.1], [1.05, 5.3, 0.7]]) k.paint('naval').box(0.07, 0.05, w, 0.01, [x, y, 0]);
      k.on('radar', [1.9, 4.1, 0], () => k.paint('white').box(0.08, 0.1, 0.8, 0.02, [1.98, 4.14, 0]), 0.045);
      k.paint('naval').box(0.24, 0.05, 0.12, 0.01, [1.9, 4.05, 0]);
      k.both((s) => dome(k, [1.75, 3.5, s * 0.72], 0.15));
    });
    aerial(k, [0.95, 5.5, 0], 0.7);
    // Two funnels, each with a pair of black pipes.
    for (const x of [-0.25, -3.0]) {
      const funnel: Block = { x1: x + 0.75, x0: x - 0.75, w: 0.74, y0: 0.95, y1: 2.75, lean: [0.18, 0.1, 0.22], cut: 0.2, back: 0.2 };
      k.paint('naval');
      block(k, funnel);
      k.paint('dark').both((s) => k.box(0.95, 0.24, 0.34, 0.05, [x + 0.02, 2.84, s * 0.25]));
      k.mid(() => k.both((s) => k.paint('navalDark').box(0.8, 0.5, 0.04, 0.01, [x, 1.7, s * 0.66])));
    }
    k.mid(() => {
      k.both((s) => dinghy(k, [-1.6, 0.98, s * 0.95], 0.3));
      closeIn(k, [4.0, 2.7, 0], 1);
      // Dishes that light up targets, one before and two behind.
      for (const [x, y] of [[-1.62, 2.2], [-4.2, 2.36]]) {
        k.paint('naval').cyl(0.09, 0.4, 'y', 10, [x, y - 0.1, 0]);
        k.paint('white').cyl(0.24, 0.06, 'x', 18, [x + 0.05, y + 0.22, 0]);
      }
      k.paint('naval').box(1.2, 1.0, 0.9, 0.03, [-1.62, 1.44, 0]);
    });
    // Two hangars side by side, cells in the roof between them.
    k.paint('naval');
    block(k, { x1: -3.7, x0: -5.68, w: 1.24, y0: 0.93, y1: 2.0, lean: [0, 0, 0.1] });
    k.mid(() => {
      k.both((s) => k.paint('navalDark').box(0.03, 0.76, 0.66, 0.01, [-5.69, 1.12, s * 0.7]));
      cells(k, [-4.8, 2.02, 0], 6, 4, 0.19);
    });
    pad(k, -7.7, 0.725, 0.68, 0.84);
    colours(k, [-9.66, 0.7, 0], 0.85, [[7.6, 0.5, 0.52], [6.2, 0.46, 0.8], [6.1, 0.8, 0.96], [7.5, 0.86, 0.7]]);
    k.paint('team').box(1.3, 0.012, 0.9, 0, [2.6, 3.31, 0]);
    beacon(k, [2.0, 3.3, 0.4], 1);
  },
};

const RENHAI: Station[] = [
  { x: 11.0, deck: 0.1, water: 0.02, top: 1.5 },
  { x: 9.4, deck: 0.66, water: 0.22, top: 1.4 },
  { x: 7.2, deck: 1.08, water: 0.56, top: 1.3 },
  { x: 4.4, deck: 1.26, water: 0.92, top: 1.24 },
  { x: 0, deck: 1.3, water: 1.1, top: 1.2 },
  { x: -6.6, deck: 1.3, water: 1.1, top: 1.2 },
  { x: -6.7, deck: 1.3, water: 1.1, top: 0.95 },
  { x: -11.0, deck: 1.2, water: 1.0, top: 0.95 },
];

/** Type 055: the longest of them, closed and smooth, one mast grown out of the tower, a second house far aft. */
export const type055: UnitModel = {
  ...LARGE,
  scale: 0.15,
  turret: [7.4, 1.32, 0],
  trunnion: [7.6, 1.68, 0],
  muzzles: [[9.3, 1.68, 0]],
  eye: [4.0, 3.15, 0],
  boom: [4.7, 1.8],
  radius: 11.3,
  wake: [[10.7, 0, 0], [-11, 0, 0]],
  hull: [-11, 11, 1.31],
  build(k) {
    vessel(k, RENHAI, 0.75, 0, 0.06);
    bridge(k, type055.eye, type055.scale, 1.7);
    deckGear(k, RENHAI);
    deckGun(k, type055.turret!, type055.muzzles[0], () => {
      k.paint('naval');
      block(k, { x1: 8.0, x0: 6.85, w: 0.38, y0: 1.28, y1: 1.92, lean: [0.55, 0.25, 0.16], cut: 0.1, back: 0.1 });
    });
    k.mid(() => {
      cells(k, [6.0, 1.33, 0], 5, 9, 0.2);
      closeIn(k, [5.02, 1.5, 0], 1);
      k.paint('naval').box(0.5, 0.3, 0.6, 0.03, [5.02, 1.36, 0]);
    });
    // Tower as wide as the hull, with four flat radars, and the mast that grows out of it.
    const tower: Block = { x1: 4.95, x0: 1.2, w: 1.28, y0: 1.18, y1: 3.45, lean: [0.55, 0.25, 0.32], cut: 0.62, back: 0.5 };
    k.paint('naval');
    block(k, tower);
    glaze(k, tower, 3.05, 0.2, 16, 0.6);
    k.both((s) => {
      k.paint('navalDark').at([4.36, 2.2, s * 0.86], () => k.box(0.04, 0.8, 0.62, 0.01), 0, -s * 0.785, 0.22);
      k.at([1.55, 2.2, s * 0.92], () => k.box(0.04, 0.8, 0.56, 0.01), 0, s * 0.785, -0.12);
    });
    const mast: Block = { x1: 3.6, x0: 1.7, w: 0.72, y0: 3.45, y1: 5.3, lean: [0.75, 0.5, 0.48], cut: 0.3, back: 0.3 };
    k.paint('naval');
    block(k, mast);
    k.mid(() => {
      for (const y of [4.0, 4.55]) k.paint('navalDark').stack([{ y, ring: outlineAt(mast, y).map(([x, z]): P2 => [(x - 2.6) * 1.04 + 2.6, z * 1.05]) }, { y: y + 0.24, ring: outlineAt(mast, y + 0.24).map(([x, z]): P2 => [(x - 2.6) * 1.04 + 2.6, z * 1.05]) }], 0.01);
      k.paint('naval').cyl(0.06, 0.8, 'y', 10, [2.5, 5.65, 0], 0.03).box(0.05, 0.04, 0.6, 0.01, [2.5, 5.6, 0]);
      k.both((s) => dome(k, [4.1, 3.6, s * 0.6], 0.14));
    });
    // Funnel in one low block, then the long gap with boats behind doors.
    const funnel: Block = { x1: -0.4, x0: -3.0, w: 0.98, y0: 1.18, y1: 2.75, lean: [0.5, 0.3, 0.3], cut: 0.3, back: 0.3 };
    k.paint('naval');
    block(k, funnel);
    k.paint('dark').both((s) => k.box(1.3, 0.16, 0.42, 0.04, [-1.75, 2.79, s * 0.3]));
    k.mid(() => k.both((s) => k.paint('navalDark').box(1.5, 0.34, 0.03, 0.01, [-1.7, 0.94, s * 1.28])));
    // House aft: cells in front of it, a short mast on it, the hangar's two doors.
    k.mid(() => cells(k, [-3.75, 1.22, 0], 5, 9, 0.2));
    k.paint('naval');
    block(k, { x1: -4.4, x0: -6.7, w: 1.27, y0: 1.18, y1: 2.5, lean: [0.3, 0.05, 0.22], cut: 0.3 });
    block(k, { x1: -4.75, x0: -5.75, w: 0.42, y0: 2.5, y1: 3.4, lean: [0.35, 0.2, 0.22], cut: 0.15, back: 0.15 });
    k.mid(() => {
      k.both((s) => k.paint('navalDark').box(0.03, 0.9, 0.8, 0.01, [-6.69, 1.45, s * 0.56]));
      k.paint('white').box(0.5, 0.34, 0.8, 0.05, [-6.25, 2.62, 0]);
    });
    pad(k, -8.9, 0.975, 0.72, 0.88);
    colours(k, [-10.96, 0.95, 0], 0.85, [[8.6, 0.6, 0.5], [7.1, 0.55, 0.76], [7.0, 0.95, 0.94], [8.5, 1.0, 0.68]]);
    k.paint('team').box(0.9, 0.012, 1.1, 0, [-6.0, 2.795, 0]).box(0.5, 0.012, 1.0, 0, [3.95, 3.46, 0]);
    beacon(k, [1.6, 3.45, 0], 1);
  },
};

const DARING: Station[] = [
  { x: 9.5, deck: 0.14, water: 0.02, top: 1.5 },
  { x: 8.2, deck: 0.76, water: 0.22, top: 1.4 },
  { x: 6.2, deck: 1.2, water: 0.6, top: 1.3 },
  { x: 3.6, deck: 1.4, water: 1.0, top: 1.22 },
  { x: 0, deck: 1.42, water: 1.18, top: 1.2 },
  { x: -5.2, deck: 1.42, water: 1.18, top: 1.2 },
  { x: -5.3, deck: 1.42, water: 1.18, top: 0.92 },
  { x: -9.5, deck: 1.32, water: 1.1, top: 0.92 },
];

/** Type 45: a pyramid as tall as a tower with a ball on its top, and a broad black slab of a radar turning over the hangar. */
export const type45: UnitModel = {
  ...LARGE,
  turret: [6.3, 1.32, 0],
  trunnion: [6.5, 1.64, 0],
  muzzles: [[8.1, 1.64, 0]],
  eye: [3.15, 2.98, 0],
  radius: 9.8,
  wake: [[9.2, 0, 0], [-9.5, 0, 0]],
  hull: [-9.5, 9.5, 1.43],
  build(k) {
    vessel(k, DARING, 0.72, 0, 0.06);
    bridge(k, type45.eye, type45.scale, 1.8);
    deckGear(k, DARING);
    deckGun(k, type45.turret!, type45.muzzles[0], () => {
      k.paint('naval').loft([[6.95, 0.2, 1.3, 1.45], [6.55, 0.36, 1.28, 1.92], [5.75, 0.34, 1.28, 1.88]].map(([x, w, y0, y1]): P3[] => [[x, y0, w], [x, y1, w * 0.45], [x, y1, -w * 0.45], [x, y0, -w]]));
    });
    k.mid(() => cells(k, [5.0, 1.29, 0], 6, 6, 0.2));
    const house: Block = { x1: 4.1, x0: -0.4, w: 1.38, y0: 1.18, y1: 2.55, lean: [0.25, 0.1, 0.16], cut: 0.35 };
    const wheelhouse: Block = { x1: 3.95, x0: 1.2, w: 1.34, y0: 2.55, y1: 3.3, lean: [0.2, 0.2, 0.2], cut: 0.4 };
    k.paint('naval');
    block(k, house);
    block(k, wheelhouse);
    glaze(k, wheelhouse, 2.86, 0.22, 16, 0.9);
    // The pyramid and its ball.
    const mast: Block = { x1: 2.7, x0: 1.1, w: 0.74, y0: 3.3, y1: 5.7, lean: [0.52, 0.52, 0.46], cut: 0.12, back: 0.12 };
    k.paint('naval');
    block(k, mast);
    k.paint('white').ellipsoid(0.56, 0.56, 0.56, [1.9, 6.05, 0], 20);
    k.mid(() => {
      k.paint('navalDark').cyl(0.34, 0.1, 'y', 16, [1.9, 5.68, 0]);
      k.paint('naval').cyl(0.03, 0.5, 'y', 8, [1.9, 6.75, 0]);
      k.both((s) => {
        dome(k, [3.0, 3.48, s * 0.95], 0.17);
        k.paint('naval').box(0.06, 0.05, 0.7, 0.01, [1.9, 4.4, s * 0.8]);
      });
      closeIn(k, [-0.05, 2.55, 0.9], 1);
      closeIn(k, [-0.05, 2.55, -0.9], 1);
    });
    // Thin black pole before the funnel.
    k.paint('dark').cyl(0.09, 3.0, 'y', 10, [0.35, 4.0, 0], 0.04);
    k.mid(() => {
      for (const [y, w] of [[4.3, 1.3], [4.8, 0.9]]) k.paint('dark').box(0.06, 0.05, w, 0.01, [0.35, y, 0]);
    });
    const funnel: Block = { x1: -0.9, x0: -2.6, w: 0.72, y0: 1.18, y1: 3.2, lean: [0.35, 0.2, 0.2], cut: 0.2, back: 0.2 };
    k.paint('naval');
    block(k, funnel);
    k.paint('dark').stack([{ y: 3.2, ring: outlineAt(funnel, 3.2) }, { y: 3.44, ring: outlineAt(funnel, 3.3) }], 0.02);
    k.mid(() => k.both((s) => dinghy(k, [-1.7, 1.22, s * 1.06], 0.32)));
    // Hangar, and over it the long-range radar.
    k.paint('naval');
    block(k, { x1: -3.0, x0: -5.28, w: 1.38, y0: 1.18, y1: 2.65, lean: [0.3, 0.05, 0.2], cut: 0.3 });
    block(k, { x1: -3.35, x0: -4.2, w: 0.4, y0: 2.65, y1: 3.2, lean: [0.12, 0.12, 0.12], cut: 0.08, back: 0.08 });
    k.on('radar', [-3.78, 3.2, 0], () => k.paint('dark').loft([[[-3.62, 3.22, 1.0], [-3.72, 3.8, 1.0], [-3.86, 3.8, 1.0], [-3.86, 3.22, 1.0]], [[-3.62, 3.22, -1.0], [-3.72, 3.8, -1.0], [-3.86, 3.8, -1.0], [-3.86, 3.22, -1.0]]]), 0.02);
    k.mid(() => k.paint('navalDark').box(0.03, 1.0, 1.6, 0.01, [-5.27, 1.5, 0]));
    pad(k, -7.4, 0.945, 0.76, 0.98);
    colours(k, [-9.46, 0.92, 0], 0.85, [[7.5, 0.6, 0.6], [6.1, 0.55, 0.88], [6.0, 0.95, 1.08], [7.4, 1.0, 0.82]]);
    k.paint('team').box(0.8, 0.012, 1.2, 0, [-4.75, 2.66, 0]).box(0.6, 0.012, 1.0, 0, [3.3, 3.31, 0]);
    beacon(k, [1.9, 6.58, 0], 1);
  },
};

const GORSHKOV: Station[] = [
  { x: 8.5, deck: 0.08, water: 0.02, top: 1.36 },
  { x: 7.2, deck: 0.52, water: 0.16, top: 1.22 },
  { x: 5.4, deck: 0.88, water: 0.46, top: 1.08 },
  { x: 3.0, deck: 1.02, water: 0.76, top: 0.98 },
  { x: 0, deck: 1.05, water: 0.88, top: 0.94 },
  { x: -5.6, deck: 1.05, water: 0.88, top: 0.94 },
  { x: -5.7, deck: 1.05, water: 0.88, top: 0.72 },
  { x: -8.5, deck: 0.96, water: 0.8, top: 0.72 },
];

/** Admiral Gorshkov: sides that run from the water to the roof in one piece, a mast with a square head, a ball over the bridge. */
export const gorshkov: UnitModel = {
  ...LARGE,
  turret: [5.5, 1.1, 0],
  trunnion: [5.7, 1.42, 0],
  muzzles: [[7.3, 1.42, 0]],
  eye: [2.6, 2.5, 0],
  radius: 8.8,
  wake: [[8.2, 0, 0], [-8.5, 0, 0]],
  hull: [-8.5, 8.5, 1.06],
  build(k) {
    vessel(k, GORSHKOV, 0.65, 0, 0.06);
    bridge(k, gorshkov.eye, gorshkov.scale, 1.4);
    rails(k, GORSHKOV, 7.2, 3.0, 0.16, 0.007);
    deckGear(k, GORSHKOV);
    deckGun(k, gorshkov.turret!, gorshkov.muzzles[0], () => {
      k.paint('navalDark').cyl(0.4, 0.12, 'y', 20, [5.5, 1.1, 0]);
      k.paint('naval');
      block(k, { x1: 5.95, x0: 5.05, w: 0.3, y0: 1.12, y1: 1.7, lean: [0.35, 0.12, 0.15], cut: 0.12, back: 0.12 });
    });
    k.mid(() => {
      cells(k, [4.45, 1.05, 0], 4, 6, 0.2);
      k.paint('naval').box(0.7, 0.34, 1.3, 0.04, [3.55, 1.14, 0]);
      cells(k, [3.55, 1.33, 0], 3, 5, 0.2);
    });
    // Long house flush with the sides, the bridge on its front end.
    k.paint('naval');
    block(k, { x1: 3.1, x0: -5.66, w: 1.04, y0: 0.92, y1: 2.05, lean: [0.3, 0.05, 0.16], cut: 0.3 });
    const wheelhouse: Block = { x1: 2.95, x0: 0.4, w: 0.92, y0: 2.05, y1: 2.8, lean: [0.2, 0.25, 0.14], cut: 0.35 };
    block(k, wheelhouse);
    glaze(k, wheelhouse, 2.34, 0.2, 16, 0.7);
    k.paint('white').ellipsoid(0.36, 0.38, 0.36, [2.1, 3.08, 0], 18);
    // Mast: a pyramid, its head wider than its neck, four flat radars on it.
    const mast: Block = { x1: 1.35, x0: -0.35, w: 0.66, y0: 2.8, y1: 4.3, lean: [0.55, 0.45, 0.36], cut: 0.14, back: 0.14 };
    k.paint('naval');
    block(k, mast);
    k.box(0.95, 0.75, 0.85, 0.12, [0.42, 4.62, 0]);
    k.mid(() => {
      k.paint('navalDark').box(0.98, 0.46, 0.5, 0.01, [0.42, 4.62, 0]).box(0.5, 0.46, 0.88, 0.01, [0.42, 4.62, 0]);
      k.paint('naval').cyl(0.05, 1.0, 'y', 8, [0.42, 5.45, 0], 0.03).box(0.05, 0.04, 0.8, 0.01, [0.42, 5.3, 0]);
      k.both((s) => dome(k, [1.0, 2.96, s * 0.62], 0.14));
    });
    // Second, smaller mast with a turning radar, funnels at its feet.
    k.paint('naval');
    block(k, { x1: -1.0, x0: -1.9, w: 0.42, y0: 2.05, y1: 3.3, lean: [0.28, 0.22, 0.2], cut: 0.1, back: 0.1 });
    k.on('radar', [-1.42, 3.36, 0], () => k.paint('white').box(0.12, 0.34, 1.0, 0.03, [-1.42, 3.5, 0]), 0.045);
    k.paint('naval');
    block(k, { x1: -2.2, x0: -3.5, w: 0.6, y0: 2.05, y1: 2.7, lean: [0.2, 0.1, 0.12], cut: 0.15, back: 0.15 });
    k.paint('dark').both((s) => k.box(0.8, 0.12, 0.3, 0.03, [-2.85, 2.73, s * 0.22]));
    k.mid(() => {
      k.both((s) => {
        closeIn(k, [-4.6, 2.05, s * 0.62], 1);
        k.paint('navalDark').box(1.4, 0.42, 0.03, 0.01, [-2.6, 1.35, s * 1.0]);
      });
      k.paint('navalDark').box(0.03, 0.9, 1.1, 0.01, [-5.65, 1.3, 0]);
    });
    pad(k, -7.1, 0.745, 0.56, 0.7);
    colours(k, [-8.46, 0.72, 0], 0.8, [[6.6, 0.46, 0.4], [5.3, 0.42, 0.64], [5.2, 0.76, 0.78], [6.5, 0.82, 0.58]]);
    k.paint('team').box(0.9, 0.012, 1.0, 0, [-5.0, 2.06, 0]).box(0.4, 0.012, 0.9, 0, [1.6, 2.81, 0]);
    beacon(k, [0.42, 5.0, 0.25], 1);
  },
};

const MOUDGE: Station[] = [
  { x: 7.1, deck: 0.08, water: 0.02, top: 1.22 },
  { x: 6.0, deck: 0.42, water: 0.14, top: 1.1 },
  { x: 4.4, deck: 0.68, water: 0.38, top: 0.98 },
  { x: 2.4, deck: 0.78, water: 0.58, top: 0.9 },
  { x: -0.2, deck: 0.8, water: 0.68, top: 0.86 },
  { x: -3.0, deck: 0.8, water: 0.68, top: 0.86 },
  { x: -3.1, deck: 0.8, water: 0.68, top: 0.56 },
  { x: -7.1, deck: 0.72, water: 0.6, top: 0.56 },
];

/** Moudge: the smallest, slim, one funnel, missile boxes across the deck, and an open deck for a helicopter with no hangar. */
export const moudge: UnitModel = {
  ...LARGE,
  nimble: 1.2,
  turret: [4.3, 0.98, 0],
  trunnion: [4.4, 1.26, 0],
  muzzles: [[5.75, 1.26, 0]],
  eye: [1.75, 2.12, 0],
  boom: [3.8, 1.5],
  radius: 7.4,
  wake: [[6.8, 0, 0], [-7.1, 0, 0]],
  hull: [-7.1, 7.1, 0.81],
  build(k) {
    vessel(k, MOUDGE, 0.6, 0, 0.06);
    bridge(k, moudge.eye, moudge.scale, 1.05);
    rails(k, MOUDGE, 6.0, -7.1, 0.15, 0.007);
    deckGear(k, MOUDGE);
    // A gun under a round cover.
    deckGun(k, moudge.turret!, moudge.muzzles[0], () => {
      k.paint('naval').cyl(0.32, 0.2, 'y', 20, [4.3, 1.05, 0]).lathe([[0.32, 0], [0.32, 0.18], [0.24, 0.36], [0.1, 0.45], [0.01, 0.46]], 'y', 20, [4.3, 1.13, 0]);
    });
    const house: Block = { x1: 2.7, x0: -1.9, w: 0.76, y0: 0.84, y1: 1.72, lean: [0.2, 0.1, 0.06], cut: 0.25 };
    const wheelhouse: Block = { x1: 2.5, x0: 0.6, w: 0.74, y0: 1.72, y1: 2.42, lean: [0.25, 0.1, 0.1], cut: 0.25 };
    k.paint('naval');
    block(k, house);
    block(k, wheelhouse);
    glaze(k, wheelhouse, 2.02, 0.18, 16, 0.8);
    // Broad mast in facets, a thin one on top of it.
    k.paint('naval').stack([{ y: 2.42, ring: [[1.3, 0.3], [1.3, -0.3], [0.5, -0.3], [0.5, 0.3]] }, { y: 2.8, ring: [[1.5, 0.5], [1.5, -0.5], [0.3, -0.5], [0.3, 0.5]] }, { y: 3.6, ring: [[1.1, 0.24], [1.1, -0.24], [0.6, -0.24], [0.6, 0.24]] }], 0.02);
    k.paint('naval').cyl(0.06, 1.2, 'y', 8, [0.85, 4.15, 0], 0.03);
    k.mid(() => {
      for (const [y, w] of [[4.0, 0.9], [4.35, 0.6]]) k.paint('naval').box(0.05, 0.04, w, 0.01, [0.85, y, 0]);
      k.on('radar', [0.2, 2.5, 0], () => k.paint('white').box(0.08, 0.26, 0.7, 0.02, [0.2, 2.72, 0]), 0.045);
      k.paint('naval').cyl(0.05, 0.2, 'y', 8, [0.2, 2.5, 0]).box(0.4, 0.05, 0.3, 0.01, [0.4, 2.42, 0]);
      k.both((s) => dome(k, [1.8, 2.55, s * 0.42], 0.13));
    });
    const funnel: Block = { x1: -0.5, x0: -1.6, w: 0.44, y0: 1.72, y1: 2.5, lean: [0.3, 0.05, 0.08], cut: 0.12, back: 0.12 };
    k.paint('naval');
    block(k, funnel);
    k.paint('dark').stack([{ y: 2.5, ring: outlineAt(funnel, 2.5) }, { y: 2.66, ring: outlineAt(funnel, 2.55) }], 0.02);
    // Two pairs of missile boxes, one pair to each side.
    k.both((s) => k.at([-2.5 + s * 0.17, 1.02, 0], () => {
      k.paint('naval').both((t) => k.box(0.26, 0.26, 1.2, 0.02, [0, 0.16 + (t + 1) * 0.135, 0]));
      k.mid(() => k.paint('white').both((t) => k.box(0.2, 0.2, 0.02, 0.01, [0, 0.16 + (t + 1) * 0.135, s * 0.61])));
      k.paint('navalDark').box(0.2, 0.22, 0.9, 0.01, [0, -0.06, 0]);
    }));
    k.mid(() => {
      closeIn(k, [-1.72, 1.72, 0], -1);
    });
    pad(k, -5.2, 0.585, 0.54, 0.58);
    colours(k, [-7.06, 0.56, 0], 0.75, [[5.5, 0.42, 0.32], [4.3, 0.38, 0.5], [4.2, 0.7, 0.62], [5.4, 0.76, 0.48]]);
    k.paint('team').box(0.5, 0.012, 0.9, 0, [2.0, 2.43, 0]).box(0.05, 0.4, 0.8, 0, [-3.08, 0.84, 0]);
    beacon(k, [0.85, 4.7, 0], 0.9);
  },
};
