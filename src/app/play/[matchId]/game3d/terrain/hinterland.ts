/** The country round the map: real elevation and satellite colour out to the horizon. Nothing happens there. */

import { BufferGeometry, Mesh, MeshStandardMaterial } from 'three';
import { NODES_PER_TILE, PAD, type Heightfield, type ReliefSource } from './heightfield';
import { TILE_GLSL, NOISE_GLSL, floats, patchMaterial, patchShader, type SharedUniforms } from './shading';

/** Tiles between grid lines beside the battlefield's own ground, and how that grows outwards. */
const FIRST_STEP = 1.5;
const GROWTH = 1.09;
const UNDER_WATER = -1.7;

/** Grid lines across one side: outwards from the ground of the battlefield to `reach` tiles off the map, and every other tile along it. */
function lines(size: number, reach: number): number[] {
  const out: number[] = [];
  let step = FIRST_STEP;
  for (let d = PAD; d < reach; d += step, step *= GROWTH) out.push(d);
  out.push(reach);
  const inner = Array.from({ length: Math.ceil((size + PAD * 2) / 2) - 1 }, (_, i) => (i + 1) * 2 - PAD);
  return [...out.map((d) => -d).reverse(), ...inner, ...out.map((d) => size + d)];
}

export class Hinterland {
  readonly object: Mesh<BufferGeometry, MeshStandardMaterial>;

  constructor(field: Heightfield, relief: ReliefSource, shared: SharedUniforms) {
    const { width, height, landBeyond } = field.grid;
    const xs = lines(width, width);
    const zs = lines(height, height);
    const position: number[] = [];
    for (const z of zs)
      for (const x of xs) {
        const rim = x >= -PAD && z >= -PAD && x <= width + PAD && z <= height + PAD;
        const y = rim
          ? field.heights[Math.round((z + PAD) * NODES_PER_TILE) * field.nx + Math.round((x + PAD) * NODES_PER_TILE)]
          : landBeyond?.(x, z)
            ? Math.max(0.12, field.openHeight(relief, x, z))
            : UNDER_WATER;
        position.push(x, y, z);
      }
    const index: number[] = [];
    for (let j = 0; j + 1 < zs.length; j++)
      for (let i = 0; i + 1 < xs.length; i++) {
        if (xs[i] >= -PAD && xs[i + 1] <= width + PAD && zs[j] >= -PAD && zs[j + 1] <= height + PAD) continue;
        const a = j * xs.length + i;
        const c = a + xs.length;
        if ([a, a + 1, c, c + 1].every((v) => position[v * 3 + 1] === UNDER_WATER)) continue;
        index.push(a, c, a + 1, a + 1, c, c + 1);
      }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', floats(position, 3));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    const material = new MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
    patchMaterial(material, 'hinterland', (shader) =>
      patchShader(shader, shared, {
        vertexHead: 'varying vec3 vGround;',
        vertex: { begin_vertex: '@\nvGround = position;' },
        fragmentHead: `varying vec3 vGround;\n${TILE_GLSL}\n${NOISE_GLSL}`,
        fragment: {
          map_fragment: /* glsl */ `
            vec2 P = vGround.xz;
            vec3 c = satellite(P);
            c *= 0.5 / max(0.5, max(c.r, max(c.g, c.b)));
            diffuseColor.rgb = c * (0.8 + 0.25 * vnoise(P * 0.6) + 0.2 * vnoise(P * 2.3));
          `,
          opaque_fragment: 'outgoingLight = fogOfWar(outgoingLight, 1.0, P);\n@',
        },
      }),
    );
    this.object = new Mesh(geometry, material);
    this.object.matrixAutoUpdate = false;
    this.object.visible = index.length > 0;
  }

  dispose(): void {
    this.object.geometry.dispose();
    this.object.material.dispose();
  }
}
