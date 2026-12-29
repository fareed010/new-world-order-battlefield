/**
 * Many copies of a two-level model standing on the ground. Copies are kept by map cell; whenever the camera
 * has moved, the ones it can see are packed into two instance buffers, near and far, the nearest cells first: a shadow map
 * of the ground before the eye then needs only the first of them.
 */

import {
  BufferAttribute,
  DynamicDrawUsage,
  Frustum,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Matrix4,
  Mesh,
  Sphere,
  Vector3,
  type BufferGeometry,
  type Material,
} from 'three';
import { copiesIn, reachOf } from '../casters';
import type { Frame } from '../contract';

const CELL = 8;
const FLOATS = 8;
/** Extra reach of a cell's bounds: tall crowns, and shadows thrown into view. */
const MARGIN = 3.5;
/** Copies of this share of the largest one's size are drawn close up as far off as that; smaller ones the nearer, the smaller they are. */
const LARGE = 0.6;
/** A copy that would be this many pixels across is not drawn. */
const SPECK_PX = 1.3;

/** Per copy: x, y, z, scale, yaw, look (kind-specific), time felled (-1 = standing), direction it fell. */
export class Placements {
  readonly data: number[] = [];

  add(x: number, y: number, z: number, scale: number, yaw: number, look: number): void {
    this.data.push(x, y, z, scale, yaw, look, -1, 0);
  }

  get count(): number {
    return this.data.length / FLOATS;
  }
}

/** The vertex shader's half of a placement. `placePoint` and `placeTurn` turn model space into world space. */
export const PLACE_GLSL = /* glsl */ `
attribute vec4 place;
attribute vec4 pose;
uniform vec2 uWind;
vec3 placeTurn(vec3 v) {
  float s = sin(pose.x);
  float c = cos(pose.x);
  v = vec3(c * v.x - s * v.z, v.y, s * v.x + c * v.z);
  if (pose.z >= 0.0) {
    // Falls over like a felled tree: slowly, then all at once, with a small bounce.
    float t = clamp((uTime - pose.z) / 0.75, 0.0, 1.0);
    float a = 1.47 * (t * t * (1.0 + 0.12 * sin(t * 3.1416) * step(0.7, t)));
    vec2 d = vec2(cos(pose.w), sin(pose.w));
    float along = dot(v.xz, d);
    float y = v.y * cos(a) - along * sin(a);
    along = along * cos(a) + v.y * sin(a);
    v = vec3(v.x + d.x * (along - dot(v.xz, d)), y, v.z + d.y * (along - dot(v.xz, d)));
  }
  return v;
}
`;

interface Level {
  mesh: Mesh<InstancedBufferGeometry, Material>;
  place: InstancedBufferAttribute;
  pose: InstancedBufferAttribute;
  count: number;
}

interface Joined {
  attributes: Record<string, BufferAttribute>;
  index: BufferAttribute;
  ranges: readonly { start: number; count: number }[];
  /** What each level throws a shadow with: something simpler than itself. */
  shadows: readonly { start: number; count: number }[];
}

/** Both models in one set of buffers, so a mesh can draw either by its range. */
function joined(a: BufferGeometry, b: BufferGeometry): Joined {
  const attributes: Record<string, BufferAttribute> = {};
  for (const [name, one] of Object.entries(a.attributes)) {
    const two = b.attributes[name];
    const array = new Float32Array((one.count + two.count) * one.itemSize);
    [one, two].forEach((from, k) => {
      for (let i = 0; i < from.count; i++) for (let c = 0; c < from.itemSize; c++) array[((k ? one.count : 0) + i) * from.itemSize + c] = from.getComponent(i, c);
    });
    attributes[name] = new BufferAttribute(array, one.itemSize);
  }
  const offset = a.attributes.position.count;
  const faces = (g: BufferGeometry, from: number) => Array.from({ length: (g.index ?? g.attributes.position).count }, (_, i) => (g.index ? g.index.getX(i) : i) + from);
  const [first, second] = [faces(a, 0), faces(b, offset)];
  // Half the leaves of a distant crown throw much the same shadow: every other pair of triangles.
  const sparse = second.filter((_, i) => Math.floor(i / 6) % 2 === 0);
  return {
    attributes,
    index: new BufferAttribute(new Uint32Array([...first, ...second, ...sparse]), 1),
    ranges: [
      { start: 0, count: first.length },
      { start: first.length, count: second.length },
    ],
    shadows: [
      { start: first.length, count: second.length },
      { start: first.length + second.length, count: sparse.length },
    ],
  };
}

/** How far a model's farthest corner is from its foot. */
function spanOf(g: BufferGeometry): number {
  const p = g.attributes.position;
  let far = 0;
  for (let i = 0; i < p.count; i++) far = Math.max(far, Math.hypot(p.getX(i), p.getY(i), p.getZ(i)));
  return far;
}

export class Scatter {
  readonly object = new Group();
  readonly count: number;
  private readonly data: Float32Array;
  /** Copies of cell c are [start[c], start[c + 1]). */
  private readonly start: Int32Array;
  private readonly spheres: Sphere[] = [];
  private readonly levels: Level[];
  private readonly across: number;
  private readonly hidden: Uint8Array;
  /** The cells in view, each as its distance in whole tiles times the number of cells, plus its own number. */
  private readonly inView: Float64Array;
  private stale = true;
  private seenFov = 0;
  /** Size of the largest copy, and how far the model reaches at size 1. */
  private largest = 0;
  private readonly reach: number;
  private readonly frustum = new Frustum();
  private readonly matrix = new Matrix4();
  private readonly seenFrom = new Vector3(Infinity, 0, 0);
  private readonly seenAlong = new Vector3();
  private readonly along = new Vector3();

  constructor(
    placements: Placements,
    private readonly mapW: number,
    private readonly mapH: number,
    models: readonly [BufferGeometry, BufferGeometry],
    material: Material,
    depthMaterial: Material,
    private readonly nearReach: number,
    private readonly farReach: number,
    /** Whether copies beyond `nearReach` throw shadows. */
    farShadows = true,
  ) {
    const { data, count } = placements;
    this.count = count;
    this.across = Math.ceil(mapW / CELL);
    const cells = this.across * Math.ceil(mapH / CELL);
    const cellOf = (k: number) => this.cellAt(data[k * FLOATS], data[k * FLOATS + 2]);
    this.start = new Int32Array(cells + 1);
    for (let k = 0; k < count; k++) {
      this.start[cellOf(k) + 1]++;
      this.largest = Math.max(this.largest, data[k * FLOATS + 3]);
    }
    this.reach = spanOf(models[1]);
    for (let c = 0; c < cells; c++) this.start[c + 1] += this.start[c];
    const next = this.start.slice();
    this.data = new Float32Array(data.length);
    for (let k = 0; k < count; k++) {
      const at = next[cellOf(k)]++;
      for (let f = 0; f < FLOATS; f++) this.data[at * FLOATS + f] = data[k * FLOATS + f];
    }
    this.hidden = new Uint8Array(count);
    this.inView = new Float64Array(cells);
    for (let c = 0; c < cells; c++) {
      let low = Infinity;
      let high = -Infinity;
      for (let k = this.start[c]; k < this.start[c + 1]; k++) {
        low = Math.min(low, this.data[k * FLOATS + 1]);
        high = Math.max(high, this.data[k * FLOATS + 1]);
      }
      const x = ((c % this.across) + 0.5) * CELL;
      const z = (Math.floor(c / this.across) + 0.5) * CELL;
      this.spheres.push(new Sphere(new Vector3(x, (low + high) / 2, z), Math.hypot(CELL / 2, CELL / 2, (high - low) / 2) + MARGIN));
    }
    const both = joined(models[0], models[1]);
    this.levels = models.map((model, level) => {
      const reach = reachOf(model);
      const geometry = new InstancedBufferGeometry();
      for (const [name, attribute] of Object.entries(both.attributes)) geometry.setAttribute(name, attribute);
      geometry.setIndex(both.index);
      geometry.setDrawRange(both.ranges[level].start, both.ranges[level].count);
      const place = new InstancedBufferAttribute(new Float32Array(Math.max(1, count) * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
      const pose = new InstancedBufferAttribute(new Float32Array(Math.max(1, count) * 4), 4).setUsage(DynamicDrawUsage) as InstancedBufferAttribute;
      geometry.setAttribute('place', place);
      geometry.setAttribute('pose', pose);
      geometry.instanceCount = 0;
      const mesh = new Mesh(geometry, material);
      mesh.customDepthMaterial = depthMaterial;
      mesh.frustumCulled = false;
      mesh.castShadow = level === 0 || farShadows;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      const drawn: Level = { mesh, place, pose, count: 0 };
      mesh.onBeforeShadow = (_renderer, _object, _camera, sun) => {
        const n = copiesIn(sun, place.array, drawn.count, reach);
        geometry.instanceCount = n;
        geometry.setDrawRange(both.shadows[level].start, n ? both.shadows[level].count : 0);
      };
      mesh.onAfterShadow = () => {
        geometry.instanceCount = drawn.count;
        geometry.setDrawRange(both.ranges[level].start, both.ranges[level].count);
      };
      this.object.add(mesh);
      return drawn;
    });
  }

  private cellAt(x: number, z: number): number {
    const cx = Math.min(this.across - 1, Math.max(0, Math.floor(x / CELL)));
    const cz = Math.min(Math.ceil(this.mapH / CELL) - 1, Math.max(0, Math.floor(z / CELL)));
    return cz * this.across + cx;
  }

  /** Remove every copy that touches a marked tile. */
  hideOn(cleared: Uint8Array): void {
    const reach = 0.3;
    const at = (x: number, z: number) => {
      const tx = Math.floor(x);
      const tz = Math.floor(z);
      return tx >= 0 && tz >= 0 && tx < this.mapW && tz < this.mapH && cleared[tz * this.mapW + tx] === 1;
    };
    for (let k = 0; k < this.count; k++) {
      if (this.hidden[k]) continue;
      const x = this.data[k * FLOATS];
      const z = this.data[k * FLOATS + 2];
      if (at(x - reach, z - reach) || at(x + reach, z - reach) || at(x - reach, z + reach) || at(x + reach, z + reach)) {
        this.hidden[k] = 1;
        this.stale = true;
      }
    }
  }

  /** Remove every copy within `radius` of a point. */
  clear(x: number, z: number, radius: number): void {
    for (let k = 0; k < this.count; k++) {
      if (Math.hypot(this.data[k * FLOATS] - x, this.data[k * FLOATS + 2] - z) > radius) continue;
      this.hidden[k] = 1;
      this.stale = true;
    }
  }

  /** Keep the copies in an area on the ground after it was levelled. `sunk` = how deep a copy of a given size sits. */
  settle(x0: number, z0: number, x1: number, z1: number, heightAt: (x: number, z: number) => number, sunk = 0): void {
    const { data, across } = this;
    const [first, last] = [this.cellAt(x0, z0), this.cellAt(x1, z1)];
    for (let row = first - (first % across); row <= last; row += across)
      for (let p = this.start[row + (first % across)] * FLOATS; p < this.start[row + (last % across) + 1] * FLOATS; p += FLOATS) {
        if (data[p] < x0 || data[p] > x1 || data[p + 2] < z0 || data[p + 2] > z1) continue;
        data[p + 1] = heightAt(data[p], data[p + 2]) - data[p + 3] * sunk;
        this.stale = true;
      }
  }

  /** Knock down every standing copy within `radius` of a point, away from it. */
  fell(x: number, z: number, radius: number, now: number): void {
    const cx0 = Math.max(0, Math.floor((x - radius) / CELL));
    const cx1 = Math.min(this.across - 1, Math.floor((x + radius) / CELL));
    const cz0 = Math.max(0, Math.floor((z - radius) / CELL));
    const cz1 = Math.min(Math.ceil(this.mapH / CELL) - 1, Math.floor((z + radius) / CELL));
    const { data } = this;
    for (let cz = cz0; cz <= cz1; cz++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        const c = cz * this.across + cx;
        for (let p = this.start[c] * FLOATS; p < this.start[c + 1] * FLOATS; p += FLOATS) {
          if (data[p + 6] >= 0) continue;
          const dx = data[p] - x;
          const dz = data[p + 2] - z;
          if (dx * dx + dz * dz > radius * radius) continue;
          data[p + 6] = now;
          data[p + 7] = Math.atan2(dz, dx);
          this.stale = true;
        }
      }
    }
  }

  update({ camera, viewH }: Frame): void {
    camera.getWorldDirection(this.along);
    if (!this.stale && this.seenFrom.distanceToSquared(camera.position) < 0.09 && this.along.dot(this.seenAlong) > 0.9998 && Math.abs(camera.fov - this.seenFov) < 0.5) return;
    this.stale = false;
    this.seenFrom.copy(camera.position);
    this.seenFov = camera.fov;
    this.seenAlong.copy(this.along);
    this.frustum.setFromProjectionMatrix(this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const { data, hidden, levels, inView } = this;
    const all = this.spheres.length;
    const eye = camera.position;
    let near = 0;
    let far = 0;
    const nearPlace = levels[0].place.array;
    const nearPose = levels[0].pose.array;
    const farPlace = levels[1].place.array;
    const farPose = levels[1].pose.array;
    const near2 = this.nearReach * this.nearReach;
    // Squares of what a copy's size is multiplied by: for how near it is drawn close up, and for how far off it is drawn at all.
    const close = 1 / (this.largest * LARGE) ** 2;
    const pxAtOne = viewH / (2 * Math.tan((camera.fov * Math.PI) / 360));
    const visible = ((2 * this.reach * pxAtOne) / SPECK_PX) ** 2;
    let cells = 0;
    for (let c = 0; c < all; c++) {
      if (this.start[c] === this.start[c + 1]) continue;
      const sphere = this.spheres[c];
      const off = sphere.center.distanceTo(eye);
      if (off - sphere.radius <= this.farReach && this.frustum.intersectsSphere(sphere)) inView[cells++] = Math.floor(off) * all + c;
    }
    inView.subarray(0, cells).sort();
    for (let i = 0; i < cells; i++) {
      const c = inView[i] % all;
      for (let k = this.start[c]; k < this.start[c + 1]; k++) {
        if (hidden[k]) continue;
        const p = k * FLOATS;
        const dx = data[p] - eye.x;
        const dy = data[p + 1] - eye.y;
        const dz = data[p + 2] - eye.z;
        const away2 = dx * dx + dy * dy + dz * dz;
        const size2 = data[p + 3] * data[p + 3];
        if (away2 > visible * size2) continue;
        const isNear = away2 < near2 * Math.min(1, close * size2);
        const at = (isNear ? near++ : far++) * 4;
        const place = isNear ? nearPlace : farPlace;
        const pose = isNear ? nearPose : farPose;
        for (let f = 0; f < 4; f++) {
          place[at + f] = data[p + f];
          pose[at + f] = data[p + 4 + f];
        }
      }
    }
    this.upload(levels[0], near);
    this.upload(levels[1], far);
  }

  private upload(level: Level, count: number): void {
    level.mesh.visible = count > 0;
    level.mesh.geometry.instanceCount = level.count = count;
    if (!count) return;
    for (const attribute of [level.place, level.pose]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, count * 4);
      attribute.needsUpdate = true;
    }
  }

  dispose(): void {
    for (const l of this.levels) l.mesh.geometry.dispose();
  }
}
