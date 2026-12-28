/**
 * Whose machine it is shows from above, by its shape and without its colours: every army's own build of a type, at the size it is
 * drawn and without its turning rotors, laid over those of the others. Two share a place where both stand about as high there: ships
 * are long and narrow in every navy, and what tells them apart is what stands on them. Run by units.ts.
 */

import assert from 'node:assert/strict';
import { ARMIES, type Army } from '../armies';
import { buildModel } from '../batch';
import { PART } from '../kit';
import { modelFor } from '../models';

/** Tiles to a cell: about two pixels at the usual height of the command view. */
const CELL = 0.03;
const SIDE = 140;
/** Two roofs within this of each other, in tiles, look like one. */
const STEP = 0.07;
/** The types that differ in their whole shape, and the most two of them may share: cells of both over cells of either. */
const OWN = { attack_helicopter: 0.72, gunboat: 0.6, destroyer: 0.6, recon_buggy: 0.72, artillery: 0.6 } as const;
/** Rockets in one salvo of the real launcher, and as many tubes on the model; the gun has one, or its shell would be drawn as a salvo (`lookOf` in fx). */
const TUBES = { usa: 6, united_kingdom: 1, russia: 12, china: 10, iran: 4 } as const satisfies Record<Army, number>;

/** How high a model stands over each cell seen from straight above, nose to the right, about the middle of its length; -Infinity beside it. */
function relief(typeId: string, army: Army): Float32Array {
  const m = modelFor(typeId, army)!;
  const g = buildModel(m, 1);
  const { position, aInfo } = g.attributes;
  const index = g.index!;
  const still = (v: number) => aInfo.getX(v) !== PART.rotorMain && aInfo.getX(v) !== PART.rotorTail;
  let [back, front] = [Infinity, -Infinity];
  for (let v = 0; v < position.count; v++) if (still(v)) [back, front] = [Math.min(back, position.getX(v)), Math.max(front, position.getX(v))];
  const cells = new Float32Array(SIDE * SIDE).fill(-Infinity);
  const at = (v: number): readonly [number, number] => [((position.getX(v) - (back + front) / 2) * m.scale) / CELL + SIDE / 2, (position.getZ(v) * m.scale) / CELL + SIDE / 2];
  for (let i = 0; i < index.count; i += 3) {
    if (!still(index.getX(i))) continue;
    const [a, b, c] = [at(index.getX(i)), at(index.getX(i + 1)), at(index.getX(i + 2))];
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-6) continue;
    for (let y = Math.floor(Math.min(a[1], b[1], c[1])); y <= Math.max(a[1], b[1], c[1]); y++)
      for (let x = Math.floor(Math.min(a[0], b[0], c[0])); x <= Math.max(a[0], b[0], c[0]); x++) {
        const [px, py] = [x + 0.5, y + 0.5];
        const u = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area;
        const v = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area;
        if (u < 0 || v < 0 || u + v > 1) continue;
        const up = (position.getY(index.getX(i)) * u + position.getY(index.getX(i + 1)) * v + position.getY(index.getX(i + 2)) * (1 - u - v)) * m.scale;
        cells[y * SIDE + x] = Math.max(cells[y * SIDE + x], up);
      }
  }
  g.dispose();
  return cells;
}

/** Whoever has a launcher of his own keeps the shape of his army's long-range fire, and every tube of it can fire. */
function checkTubes(): void {
  for (const army of ARMIES) {
    const m = modelFor('artillery', army)!;
    const mouths = new Set(m.muzzles.map(([, y, z]) => `${y.toFixed(2)} ${z.toFixed(2)}`)).size;
    assert.equal(mouths, TUBES[army], `artillery@${army}: ${mouths} muzzles, and ${TUBES[army]} leave in one salvo of the real one`);
  }
  for (const [typeId, army] of [['volna_battery', 'russia'], ['zagros_battery', 'iran']] as const)
    assert.equal(modelFor(typeId, army), modelFor('artillery', army), `${typeId} is the long-range fire of ${army}: give it the same model`);
}

export function checkOutlines(): void {
  checkTubes();
  for (const [typeId, most] of Object.entries(OWN)) {
    const seen = ARMIES.map((army) => relief(typeId, army));
    let nearest = { share: 0, pair: '' };
    for (let a = 1; a < ARMIES.length; a++)
      for (let b = 0; b < a; b++) {
        let [both, either] = [0, 0];
        seen[a].forEach((v, i) => {
          const w = seen[b][i];
          if (v > -Infinity || w > -Infinity) either++;
          if (Math.abs(v - w) < STEP) both++;
        });
        const pair = `${ARMIES[b]} and ${ARMIES[a]}`;
        const share = both / either;
        if (process.env.VERBOSE) console.log(`${typeId}: ${pair} share ${(share * 100).toFixed(0)}% of their shape`);
        assert.ok(share <= most, `${typeId}: seen from above, ${pair} have ${(share * 100).toFixed(0)}% of their shape in common (most ${most * 100}%): change the shape of one, not its colour`);
        if (share > nearest.share) nearest = { share, pair };
      }
    console.log(`outlines: ${typeId}: the most alike from above are ${nearest.pair}, ${(nearest.share * 100).toFixed(0)}% the same`);
  }
}
