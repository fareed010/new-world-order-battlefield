/** The first look from a seat (game/openLook.ts), run by test:relay: at the fight where it can be seen, past a building where it cannot. */

import assert from 'node:assert/strict';
import { Terrain } from '@/engine';
import { openLook } from '../openLook';

const W = 40;
const ground = () => ({ width: W, height: W, tiles: new Uint8Array(W * W).fill(Terrain.Grass), structureGrid: new Int32Array(W * W) });
const block = (g: ReturnType<typeof ground>, x0: number, z0: number, w: number, d: number) => {
  for (let z = z0; z < z0 + d; z++) for (let x = x0; x < x0 + w; x++) g.structureGrid[z * W + x] = 7;
};
const degrees = (yaw: number) => Math.round((yaw * 180) / Math.PI);

const field = ground();
assert.equal(degrees(openLook(field, 20.5, 20.5, 1, 30)), 57, 'open ground: straight at the fight');

// Iran, Seasoned, 12:27: an own building four tiles wide, two and a half tiles before the tank, and the fight behind it.
const yard = ground();
block(yard, 18, 23, 4, 3);
const past = degrees(openLook(yard, 20.5, 20.5, Math.PI / 2, 40));
assert.ok(Math.abs(past - 90) >= 40 && Math.abs(past - 90) <= 90, `a building in the way: looks ${past} degrees, not past its corner towards the fight at 90`);

// The enemy's building itself is what he wants to see.
assert.equal(degrees(openLook(yard, 20.5, 20.5, Math.PI / 2, 4)), 90, 'a target close by: looks at it');

// A corner at the back would push the camera onto the roof of the tank.
const back = ground();
block(back, 14, 20, 6, 6);
const turned = Math.abs(degrees(openLook(back, 20.5, 20.5, 0, 40)));
assert.ok(turned > 0 && turned <= 75, `the corner of a wall behind: turns ${turned} degrees to have room for the camera`);
console.log('first look: ok');
