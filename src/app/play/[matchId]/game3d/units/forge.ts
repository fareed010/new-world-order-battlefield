/** Unit models as plain arrays, so a worker can build them (forge.worker.ts): most of the time a match takes to load goes into these. */

import { BufferAttribute, BufferGeometry } from 'three';
import { buildModel } from './batch';
import type { Lod } from './kit';
import { modelOf, type ShapeId } from './models';

const LODS: readonly Lod[] = [0, 1, 2];

interface PlainAttribute {
  readonly array: BufferAttribute['array'];
  readonly itemSize: number;
  readonly normalized: boolean;
}
export interface Shape {
  readonly index: PlainAttribute | null;
  readonly attributes: Readonly<Record<string, PlainAttribute>>;
}
/** Per shape (models/index.ts), one geometry per level of detail. */
export type Forged = Readonly<Record<ShapeId, readonly Shape[]>>;

const plain = ({ array, itemSize, normalized }: PlainAttribute): PlainAttribute => ({ array, itemSize, normalized });

export function forge(shapes: readonly ShapeId[]): Forged {
  return Object.fromEntries(
    shapes.map((id) => [
      id,
      LODS.map((lod) => {
        const g = buildModel(modelOf(id), lod);
        return { index: g.index && plain(g.index), attributes: Object.fromEntries(Object.entries(g.attributes).map(([name, a]) => [name, plain(a as BufferAttribute)])) };
      }),
    ]),
  );
}

export function geometryOf({ index, attributes }: Shape): BufferGeometry {
  const g = new BufferGeometry();
  const attribute = (a: PlainAttribute) => new BufferAttribute(a.array, a.itemSize, a.normalized);
  for (const [name, a] of Object.entries(attributes)) g.setAttribute(name, attribute(a));
  if (index) g.setIndex(attribute(index));
  return g;
}
