/** Draw order, run through weather.ts: whatever stands on the ground is drawn before it, and layers keep their place. */

import assert from 'node:assert/strict';
import { BoxGeometry, InstancedMesh, Mesh, MeshBasicMaterial } from 'three';
import { groundLast, type Drawn } from '../order';

const box = new BoxGeometry();
// The ground's material is the oldest, so three by itself would draw it first.
const soil = new MeshBasicMaterial();
const steel = new MeshBasicMaterial();
const drawn = (object: Mesh, z: number, renderOrder = 0): Drawn => ({ id: object.id, object, material: object.material as MeshBasicMaterial, groupOrder: 0, renderOrder, z });
const near = drawn(new Mesh(box, soil), 1);
const far = drawn(new Mesh(box, soil), 9);
const tanks = drawn(new InstancedMesh(box, steel, 4), 20);
const sky = drawn(new Mesh(box, steel), 0, -1000);

assert.deepEqual([far, near, tanks, sky].sort(groundLast), [sky, tanks, near, far], 'sky layer, then what stands on the ground, then the ground from near to far');
assert(near.material.id < tanks.material.id, 'the check would pass with the order three has by itself');
