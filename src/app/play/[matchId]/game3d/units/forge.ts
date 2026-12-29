/** Unit models as plain arrays, so a worker can build them (forge.worker.ts): most of the time a match takes to load goes into these. */

import { BufferAttribute, BufferGeometry } from 'three';
import { buildModel, type Outside } from './batch';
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
  /** Has a cab under a roof (Kit.build). */
  readonly roofed: boolean;
}
/** Per shape (models/index.ts), one geometry per level of detail. */
export type Forged = Readonly<Record<ShapeId, readonly Shape[]>>;

const plain = ({ array, itemSize, normalized }: PlainAttribute): PlainAttribute => ({ array, itemSize, normalized });

const shapeIn = (g: BufferGeometry): Shape => ({
  index: g.index && plain(g.index),
  attributes: Object.fromEntries(Object.entries(g.attributes).map(([name, a]) => [name, plain(a as BufferAttribute)])),
  roofed: g.userData.roofed === true,
});

export function forge(shapes: readonly ShapeId[]): Forged {
  return Object.fromEntries(
    shapes.map((id) => [
      id,
      LODS.map((lod) => shapeIn(buildModel(modelOf(id), lod))),
    ]),
  );
}

export interface InsideJob {
  readonly id: ShapeId;
  readonly outside: Outside;
}
/** The same shapes as whoever looks out of them sees them. In a worker (insides.worker.ts), while their first unit is on its way to the player. */
export function forgeInsides(jobs: readonly InsideJob[]): Shape[] {
  return jobs.map(({ id, outside }) => {
    const near = new BufferGeometry();
    near.setAttribute('position', new BufferAttribute(outside.position, 3));
    near.setAttribute('aSurf', new BufferAttribute(outside.surf, 4, true));
    return shapeIn(buildModel(modelOf(id), 0, true, near));
  });
}

export function geometryOf({ index, attributes, roofed }: Shape): BufferGeometry {
  const g = new BufferGeometry();
  g.userData.roofed = roofed;
  const attribute = (a: PlainAttribute) => new BufferAttribute(a.array, a.itemSize, a.normalized);
  for (const [name, a] of Object.entries(attributes)) g.setAttribute(name, attribute(a));
  if (index) g.setIndex(attribute(index));
  return g;
}
