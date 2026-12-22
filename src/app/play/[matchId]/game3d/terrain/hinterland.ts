/** The country round the map: real elevation and satellite colour out to the horizon. Nothing happens there. */

import { BufferGeometry, Mesh, MeshStandardMaterial } from 'three';
import { NODES_PER_TILE, PAD, type Heightfield, type ReliefSource } from './heightfield';
import { fbm, noise2, smoothstep } from './noise';
import { TILE_GLSL, NOISE_GLSL, floats, patchMaterial, patchShader, type SharedUniforms } from './shading';

/** Tiles between grid lines beside the battlefield's own ground, and how that grows outwards. */
const FIRST_STEP = 0.7;
const GROWTH = 1.055;
const LAST_STEP = 4;
const UNDER_WATER = -1.7;

/** Grid lines across one side: outwards from the ground of the battlefield to `reach` tiles off the map, and every other tile along it. */
function lines(size: number, reach: number): number[] {
  const out: number[] = [];
  let step = FIRST_STEP;
  for (let d = PAD; d < reach; d += step, step = Math.min(LAST_STEP, step * GROWTH)) out.push(d);
  out.push(reach);
  const inner = Array.from({ length: Math.ceil((size + PAD * 2) / 2) - 1 }, (_, i) => (i + 1) * 2 - PAD);
  return [...out.map((d) => -d).reverse(), ...inner, ...out.map((d) => size + d)];
}

/** What the elevation data is too coarse for: spurs and gullies down the sides of the hills, and knolls. */
function spurs(relief: ReliefSource, x: number, z: number, off: number): number {
  const bold = 0.5 + 1.6 * relief.at(x, z);
  const ridge = 1 - Math.abs(noise2(x * 0.16 + 2.5 * noise2(x * 0.05, z * 0.05, 91), z * 0.16, 92));
  return smoothstep(0, 9, off) * bold * (1.5 * (ridge * ridge - 0.45) + 0.7 * fbm(x * 0.42, z * 0.42, 3, 93) * (1 - smoothstep(12, 40, off)));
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
            ? Math.max(0.12, field.openHeight(relief, x, z) + spurs(relief, x, z, Math.hypot(Math.max(-x, x - width, 0), Math.max(-z, z - height, 0)) - PAD))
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
            // The picture is coarse and hangs down steep slopes in streaks unless its edges are broken up.
            vec3 c = satellite(P + 1.6 * (vec2(vnoise(P * 0.45), vnoise(P * 0.45 + 31.0)) - 0.5) + 0.7 * (vec2(vnoise(P * 1.7), vnoise(P * 1.7 + 17.0)) - 0.5));
            c *= 0.5 / max(0.5, max(c.r, max(c.g, c.b)));
            // Woods where the picture is green: crowns of trees, close together on some slopes and open on others.
            float near = 1.0 - smoothstep(35.0, 110.0, distance(vGround, cameraPosition));
            float green = smoothstep(0.0, 0.03, c.g - max(c.r * 0.96, c.b));
            float woods = green * smoothstep(0.35, 0.6, vnoise(P * 0.3) * 0.7 + vnoise(P * 0.9) * 0.3);
            float crowns = vnoise(P * 5.5 + vGround.y * 3.0) * 0.6 + vnoise(P * 13.0 + vGround.y * 7.0) * 0.4;
            diffuseColor.rgb = c * (0.8 + 0.25 * vnoise(P * 0.6) + 0.2 * vnoise(P * 2.3));
            diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.5, 0.6, 0.55) * mix(1.0, 0.35 + 1.3 * crowns, near), woods);
          `,
          normal_fragment_begin: /* glsl */ `@
            {
              float bump = (crowns * 0.16 * woods + vnoise(P * 2.3) * 0.08) * near;
              vec3 across = dFdx(-vViewPosition), up = dFdy(-vViewPosition);
              vec3 tilt = cross(up, normal) * dFdx(bump) + cross(normal, across) * dFdy(bump);
              normal = normalize(abs(dot(across, cross(up, normal))) * normal - sign(dot(across, cross(up, normal))) * tilt);
            }
          `,
          // Range after range stands paler in the air between.
          opaque_fragment: 'outgoingLight = mix(fogOfWar(outgoingLight, 1.0, P), fogColor, uAtEyeLevel * 0.7 * (1.0 - exp(-distance(vGround, cameraPosition) / 120.0)));\n@',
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
