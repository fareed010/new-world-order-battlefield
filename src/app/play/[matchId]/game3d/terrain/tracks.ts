/** Wheel ruts that lead through every ford: where the river can be crossed, seen from any height. */

import { BufferGeometry, Mesh, MeshStandardMaterial, Vector2 } from 'three';
import { Terrain as Tile } from '@/engine';
import type { Heightfield } from './heightfield';
import { NODE_UV_GLSL, NOISE_GLSL, TILE_GLSL, floats, patchMaterial, patchShader, type SharedUniforms } from './shading';

const HALF_LENGTH = 2.7;
const HALF_WIDTH = 0.42;
const ROWS = 22;
const COLUMNS = 4;

export class Tracks {
  readonly object: Mesh<BufferGeometry, MeshStandardMaterial>;

  constructor(field: Heightfield, shared: SharedUniforms) {
    const { width, height, tiles } = field.grid;
    const position: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    const blocked = (x: number, z: number) => {
      const [tx, tz] = [Math.floor(x), Math.floor(z)];
      if (tx < 0 || tz < 0 || tx >= width || tz >= height) return true;
      const t = tiles[tz * width + tx];
      return t === Tile.Water || t === Tile.River || t === Tile.Rock;
    };
    for (const c of field.crossings) {
      // As far as the ground is open on each side.
      const reach = [-1, 1].map((side) => {
        // The river's own corner tiles do not count: the track leaves between them.
        let d = 1.1;
        while (d < HALF_LENGTH && !blocked(c.x + c.dx * side * d, c.z + c.dz * side * d)) d += 0.1;
        return d;
      });
      const start = position.length / 3;
      for (let j = 0; j <= ROWS; j++) {
        const v = -reach[0] + ((reach[0] + reach[1]) * j) / ROWS;
        const bend = 0.12 * Math.sin(v * 1.3 + c.x);
        for (let i = 0; i <= COLUMNS; i++) {
          const u = ((i / COLUMNS) * 2 - 1) * HALF_WIDTH;
          position.push(c.x + c.dx * v - c.dz * (u + bend), 0, c.z + c.dz * v + c.dx * (u + bend));
          uv.push(u, Math.min(reach[0] + v, reach[1] - v));
        }
      }
      for (let j = 0; j < ROWS; j++)
        for (let i = 0; i < COLUMNS; i++) {
          const a = start + j * (COLUMNS + 1) + i;
          const b = a + COLUMNS + 1;
          index.push(a, a + 1, b, b, a + 1, b + 1);
        }
    }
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
