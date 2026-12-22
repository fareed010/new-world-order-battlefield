/** Unexplored country at eye level is drawn from this alone: the land as it was when the match began, and its hollows. */

import assert from 'node:assert/strict';
import { DataUtils } from 'three';
import { farLand, LAND_PER_TILE } from '../farLand';

const SIZE = 24;
/** A valley along x = 12 between hills 2 tiles high. */
let dug = 0;
const valley = (x: number) => 1 - Math.cos(((x - 12) / 12) * Math.PI) - dug;
const land = farLand(SIZE, SIZE, valley);
const at = (x: number, z: number, part: 0 | 1) => DataUtils.fromHalfFloat(land.pixels[(Math.floor(z * LAND_PER_TILE) * SIZE * LAND_PER_TILE + Math.floor(x * LAND_PER_TILE)) * 2 + part]);

assert(Math.abs(at(6, 12, 0) - valley(6.25)) < 0.01, 'the heights are the land');
assert(at(12, 12, 1) > 0.1 && at(1, 12, 1) < 0, 'mist lies in the valley and not on the hills');
assert(land.low >= 0 && land.high <= 2 && land.high > 1.9, 'the span holds all of the land');
dug = 1;
assert(at(12, 12, 0) < 0.01 && at(12, 12, 0) >= 0, 'a crater dug during the match is no part of it');

console.log('unexplored land ok');
