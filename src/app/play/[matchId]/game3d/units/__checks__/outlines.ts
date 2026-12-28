/**
 * Whose machine it is shows from above, by its outline and without its colours: the flat shape of every army's own build of a
 * type, at the size it is drawn and without its turning rotors, laid over those of the others. Run by units.ts.
 */

import assert from 'node:assert/strict';
import { ARMIES, type Army } from '../armies';
import { buildModel } from '../batch';
import { PART } from '../kit';
import { modelFor } from '../models';

/** Tiles to a cell: about two pixels at the usual height of the command view. */
const CELL = 0.03;
const SIDE = 140;
/** The types that differ in their whole shape, and the most two of them may share: cells of both over cells of either. */
const OWN = { attack_helicopter: 0.72 } as const;

/** What a model covers seen from straight above, nose to the right, about the middle of its length. */
function outline(typeId: string, army: Army): Uint8Array {
  const m = modelFor(typeId, army)!;
  const g = buildModel(m, 1);
  const { position, aInfo } = g.attributes;
  const index = g.index!;
  const still = (v: number) => aInfo.getX(v) !== PART.rotorMain && aInfo.getX(v) !== PART.rotorTail;
  let [back, front] = [Infinity, -Infinity];
  for (let v = 0; v < position.count; v++) if (still(v)) [back, front] = [Math.min(back, position.getX(v)), Math.max(front, position.getX(v))];
  const cells = new Uint8Array(SIDE * SIDE);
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
        if (u >= 0 && v >= 0 && u + v <= 1) cells[y * SIDE + x] = 1;
      }
  }
  g.dispose();
  return cells;
}

export function checkOutlines(): void {
  for (const [typeId, most] of Object.entries(OWN)) {
    const seen = ARMIES.map((army) => outline(typeId, army));
    let nearest = { share: 0, pair: '' };
    for (let a = 1; a < ARMIES.length; a++)
      for (let b = 0; b < a; b++) {
        let [both, either] = [0, 0];
        seen[a].forEach((v, i) => {
          both += v & seen[b][i];
          either += v | seen[b][i];
        });
        const pair = `${ARMIES[b]} and ${ARMIES[a]}`;
        const share = both / either;
        if (process.env.VERBOSE) console.log(`${typeId}: ${pair} share ${(share * 100).toFixed(0)}% of their outline`);
        assert.ok(share <= most, `${typeId}: seen from above, ${pair} have ${(share * 100).toFixed(0)}% of their outline in common (most ${most * 100}%): change the shape of one, not its colour`);
        if (share > nearest.share) nearest = { share, pair };
      }
    console.log(`outlines: ${typeId}: the most alike from above are ${nearest.pair}, ${(nearest.share * 100).toFixed(0)}% the same`);
  }
}
