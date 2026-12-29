/** The shapes of a type, those together that differ in nothing but how they are built: they move, aim and die alike, so one stands for all. */

import { modelOf, shapesOf, type ShapeId } from '../models';
import type { UnitModel } from '../models/model';

const alike = (a: UnitModel, b: UnitModel): boolean => (Object.keys({ ...a, ...b }) as (keyof UnitModel)[]).every((k) => k === 'build' || a[k] === b[k]);

export function kindsOf(typeId: string): ShapeId[][] {
  const kinds: ShapeId[][] = [];
  for (const shape of shapesOf(typeId)) {
    const kind = kinds.find(([first]) => alike(modelOf(first), modelOf(shape)));
    if (kind) kind.push(shape);
    else kinds.push([shape]);
  }
  return kinds;
}
