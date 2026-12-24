/** Which instances a shadow map is given (casters.ts). */

import assert from 'node:assert/strict';
import { Matrix4, OrthographicCamera, Vector3 } from 'three';
import { castersIn } from '../../casters';

const sun = new OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
sun.position.set(30, 40, 20);
sun.lookAt(0, 0, 0);
sun.updateMatrixWorld();

/** Places across the map, in its own directions, with models one tile wide drawn twice as large. */
const count = (...across: number[]): number => {
  const right = new Vector3().setFromMatrixColumn(sun.matrixWorld, 0);
  const all = across.flatMap((d) => new Matrix4().makeScale(2, 2, 2).setPosition(right.clone().multiplyScalar(d)).elements);
  return castersIn(sun, all, across.length, () => 1);
};

export function checkCasters(): void {
  assert.equal(count(0, 5), 2, 'both stand in the map');
  assert.equal(count(0, 11.5), 2, 'one outside reaches into it');
  assert.equal(count(0, 12.5, -30), 1, 'the last ones are out of reach');
  assert.equal(count(40, 0, 40), 2, 'one behind the last in reach is left out');
  assert.equal(count(40, -40), 0, 'nobody is near');
}
