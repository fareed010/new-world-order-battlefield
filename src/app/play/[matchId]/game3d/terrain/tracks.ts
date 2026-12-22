/** Wheel ruts: through every ford, where the river can be crossed, and out of every ore field towards the bases. */

import { BufferGeometry, Mesh, MeshStandardMaterial, Vector2 } from 'three';
import { Terrain as Tile } from '@/engine';
import type { Heightfield } from './heightfield';
import { smoothstep } from './noise';
import { NODE_UV_GLSL, NOISE_GLSL, TILE_GLSL, floats, patchMaterial, patchShader, type SharedUniforms } from './shading';

const HALF_LENGTH = 2.7;
const HALF_WIDTH = 0.42;
const ROWS = 22;
const COLUMNS = 4;
/** How far a haul road runs beyond its ore field, and the length of one stretch of it, in tiles. */
const ROAD = 7;
const STEP = 0.2;

/** Roads the haulers have worn: through each ore field and out of it towards the nearest bases. */
export function haulRoads(field: Heightfield, blocked: (x: number, z: number) => boolean): { x: number; z: number }[][] {
  const { width, height, tiles, spawns } = field.grid;
  const roads: { x: number; z: number }[][] = [];
  const done = new Uint8Array(tiles.length);
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] !== Tile.Ore || done[i]) continue;
    // One field: every ore tile that touches another.
    const patch = [i];
    done[i] = 1;
    for (let k = 0; k < patch.length; k++) {
      const [x, z] = [patch[k] % width, Math.floor(patch[k] / width)];
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const j = (z + dz) * width + x + dx;
        if (x + dx < 0 || z + dz < 0 || x + dx >= width || z + dz >= height || done[j] || tiles[j] !== Tile.Ore) continue;
        done[j] = 1;
        patch.push(j);
      }
    }
    if (patch.length < 8) continue;
    let [cx, cz] = [0, 0];
    for (const p of patch) {
      cx += (p % width) + 0.5;
      cz += Math.floor(p / width) + 0.5;
    }
    cx /= patch.length;
    cz /= patch.length;
    const size = Math.sqrt(patch.length / Math.PI);
    const near = [...spawns].sort((a, b) => Math.hypot(a.x - cx, a.y - cz) - Math.hypot(b.x - cx, b.y - cz)).slice(0, 2);
    const headings = near.length ? near.map((s) => Math.atan2(s.y + 0.5 - cz, s.x + 0.5 - cx)) : [cx];
    if (headings.length > 1 && Math.abs(Math.atan2(Math.sin(headings[0] - headings[1]), Math.cos(headings[0] - headings[1]))) < 0.7) headings.pop();
    for (const heading of headings) {
      let best: { x: number; z: number }[] = [];
      // Straight for the base, or the least turn away from it that is open.
      for (const turn of [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.6, -1.6]) {
        const line: { x: number; z: number }[] = [];
        for (let d = -size * 0.75; d < size + ROAD; d += STEP) {
          const a = heading + turn * smoothstep(0, size, d);
          const sway = 0.55 * Math.sin(d * 0.55 + cx) + 0.2 * Math.sin(d * 1.3 + cz);
          const [x, z] = [cx + Math.cos(a) * d - Math.sin(a) * sway, cz + Math.sin(a) * d + Math.cos(a) * sway];
          // Crags lean out over the tiles beside them.
          if (blocked(x, z) || blocked(x - 0.8, z) || blocked(x + 0.8, z) || blocked(x, z - 0.8) || blocked(x, z + 0.8)) {
            if (d > 0) break;
            line.length = 0;
            continue;
          }
          line.push({ x, z });
        }
        if (line.length > best.length * 1.25) best = line;
      }
      if (best.length * STEP > 3) roads.push(best);
    }
  }
  return roads;
}

export class Tracks {
  readonly object: Mesh<BufferGeometry, MeshStandardMaterial>;

  constructor(field: Heightfield, shared: SharedUniforms, built: Uint8Array) {
    const { width, height, tiles } = field.grid;
    const position: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    const blocked = (x: number, z: number) => {
      const [tx, tz] = [Math.floor(x), Math.floor(z)];
      if (tx < 0 || tz < 0 || tx >= width || tz >= height) return true;
      const t = tiles[tz * width + tx];
      return t === Tile.Water || t === Tile.River || t === Tile.Rock || built[tz * width + tx] === 1;
    };
    /** A road along a line of points; it fades out at both ends. */
    const pave = (line: readonly { x: number; z: number }[], bend: (v: number) => number) => {
      const start = position.length / 3;
      const length = [0];
      for (let j = 1; j < line.length; j++) length.push(length[j - 1] + Math.hypot(line[j].x - line[j - 1].x, line[j].z - line[j - 1].z));
      const all = length[length.length - 1];
      line.forEach((p, j) => {
        const from = line[Math.max(0, j - 1)];
        const to = line[Math.min(line.length - 1, j + 1)];
        const l = Math.hypot(to.x - from.x, to.z - from.z) || 1;
        for (let i = 0; i <= COLUMNS; i++) {
          const u = ((i / COLUMNS) * 2 - 1) * HALF_WIDTH;
          const off = u + bend(length[j]);
          position.push(p.x - ((to.z - from.z) / l) * off, 0, p.z + ((to.x - from.x) / l) * off);
          uv.push(u, Math.min(length[j], all - length[j]));
        }
        if (!j) return;
        for (let i = 0; i < COLUMNS; i++) {
          const b = start + j * (COLUMNS + 1) + i;
          const a = b - COLUMNS - 1;
          index.push(a, a + 1, b, b, a + 1, b + 1);
        }
      });
    };
    for (const c of field.crossings) {
      // As far as the ground is open on each side.
      const reach = [-1, 1].map((side) => {
        // The river's own corner tiles do not count: the track leaves between them.
        let d = 1.1;
        while (d < HALF_LENGTH && !blocked(c.x + c.dx * side * d, c.z + c.dz * side * d)) d += 0.1;
        return d;
      });
      const line = Array.from({ length: ROWS + 1 }, (_, j) => -reach[0] + ((reach[0] + reach[1]) * j) / ROWS).map((v) => ({ x: c.x + c.dx * v, z: c.z + c.dz * v }));
      pave(line, (v) => 0.12 * Math.sin((v - reach[0]) * 1.3 + c.x));
    }
    for (const road of haulRoads(field, blocked)) pave(road, () => 0);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', floats(position, 3));
    geometry.setAttribute('normal', floats(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    geometry.setAttribute('rut', floats(uv, 2));
    geometry.setIndex(index);
    const material = new MeshStandardMaterial({ roughness: 0.9, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 });
    patchMaterial(material, 'tracks', (shader) =>
      patchShader(shader, { ...shared, uNodes: { value: new Vector2(field.nx, field.nz) } }, {
        vertexHead: `attribute vec2 rut;\nvarying vec2 vRut;\nvarying vec2 vAt;\nuniform sampler2D uHeights;\nuniform vec2 uNodes;\n${TILE_GLSL}\n${NODE_UV_GLSL}`,
        vertex: { begin_vertex: 'vec3 transformed = vec3(position.x, texture2D(uHeights, nodeUv(position.xz, uNodes)).r + 0.015, position.z);\nvRut = rut;\nvAt = position.xz;' },
        fragmentHead: `varying vec2 vRut;\nvarying vec2 vAt;\n${TILE_GLSL}\n${NOISE_GLSL}`,
        fragment: {
          map_fragment: /* glsl */ `
            vec4 tileInfo = tileData(vAt);
            float rough = vnoise(vAt * 5.0) * 0.6 + vnoise(vAt * 17.0) * 0.4;
            float across = abs(abs(vRut.x + (vnoise(vAt * 1.7) - 0.5) * 0.06) - 0.17);
            float wheel = smoothstep(0.1, 0.035, across + (rough - 0.5) * 0.05);
            float worn = smoothstep(0.42, 0.2, abs(vRut.x) + (rough - 0.5) * 0.22);
            float ends = smoothstep(0.0, 1.1, vRut.y + (rough - 0.5) * 0.5);
            diffuseColor.rgb = mix(vec3(0.2, 0.145, 0.085), vec3(0.085, 0.058, 0.034), wheel) * (0.75 + 0.5 * rough);
            // Tread marks, and rain standing in the deepest ruts.
            float tread = smoothstep(0.25, 0.5, abs(fract(vRut.y * 34.0 + abs(vRut.x) * 12.0) - 0.5)) * wheel * smoothstep(5.0, 1.5, length(vViewPosition));
            diffuseColor.rgb *= 1.0 - 0.35 * tread;
            diffuseColor.a = max(wheel * 0.9, worn * 0.62) * ends * (1.0 - smoothstep(0.1, 0.5, tileInfo.b));
          `,
          opaque_fragment: 'outgoingLight = fogOfWar(foreign(outgoingLight, vAt), tileInfo.r, vAt);\ndiffuseColor.a *= smoothstep(0.2, 0.5, tileInfo.r);\n@',
        },
      }),
    );
    this.object = new Mesh(geometry, material);
    // Before the water, so the ruts show through the shallows.
    this.object.renderOrder = -11;
    this.object.receiveShadow = true;
    this.object.frustumCulled = false;
    this.object.matrixAutoUpdate = false;
    this.object.visible = index.length > 0;
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}
