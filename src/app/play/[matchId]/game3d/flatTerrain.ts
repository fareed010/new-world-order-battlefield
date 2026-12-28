/** Level ground at height 0: what everything stands on until the terrain module is loaded, or without it. */

import { Group, type Vector3 } from 'three';
import type { RayHit, Terrain } from './contract';

export class FlatTerrain implements Terrain {
  readonly object = new Group();
  readonly waterLevel = 0;
  readonly moved = [];

  constructor(
    private readonly width: number,
    private readonly height: number,
  ) {}

  heightAt(): number {
    return 0;
  }

  normalAt(_x: number, _z: number, out: Vector3): Vector3 {
    return out.set(0, 1, 0);
  }

  raycast(origin: Readonly<Vector3>, direction: Readonly<Vector3>, out: RayHit, maxDistance = Infinity): boolean {
    if (direction.y === 0) return false;
    const distance = -origin.y / direction.y;
    if (distance < 0 || distance > maxDistance) return false;
    const x = origin.x + direction.x * distance;
    const z = origin.z + direction.z * distance;
    if (x < 0 || z < 0 || x > this.width || z > this.height) return false;
    out.x = x;
    out.y = 0;
    out.z = z;
    out.distance = distance;
    return true;
  }

  moving(): boolean {
    return false;
  }

  update(): void {}
  dispose(): void {}
}
