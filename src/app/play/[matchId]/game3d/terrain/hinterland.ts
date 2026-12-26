/** The country round the map: real elevation and satellite colour out to the horizon. Nothing happens there. */

import { BufferGeometry, DoubleSide, Mesh, MeshStandardMaterial } from 'three';
import type { Climate } from './climate';
import { NODES_PER_TILE, PAD, type Heightfield, type ReliefSource } from './heightfield';
import { fbm, noise2, smoothstep } from './noise';
import { LAND_GLSL, LAYERS, NOISE_GLSL, ROCK_LAYER, SNOW_GLSL, TILE_GLSL, floats, patchMaterial, patchShader, rgb, type DetailTextures, type SharedUniforms } from './shading';

/** Tiles between grid lines beside the battlefield's own ground, and how that grows outwards. */
const FIRST_STEP = 0.7;
const GROWTH = 1.055;
const LAST_STEP = 4;
const UNDER_WATER = -1.7;
/** Rise from the water's edge to a point of the grid with nothing but land round it, twice over. */
const BEACH = 0.9;
/** How far the edge hangs down behind the battlefield's finer ground, to close the gaps between the two. */
const SKIRT = 1.5;
/** Steepest rise per tile from the shore and from the battlefield's own ground: gentle in some places, bluffs in others. */
const steepest = (x: number, z: number) => 0.4 + 0.28 * noise2(x * 0.11, z * 0.11, 94) + 0.16 * noise2(x * 0.6, z * 0.6, 95);

/** Grid lines across one side: outwards from the ground of the battlefield to `reach` tiles off the map, and every other tile along it. */
function lines(size: number, reach: number): number[] {
  const out: number[] = [];
  let step = FIRST_STEP;
  for (let d = PAD; d < reach; d += step, step = Math.min(LAST_STEP, step * GROWTH)) out.push(d);
  out.push(reach);
  const inner = Array.from({ length: Math.ceil((size + PAD * 2) / 2) - 1 }, (_, i) => (i + 1) * 2 - PAD);
  return [...out.map((d) => -d).reverse(), ...inner, ...out.map((d) => size + d)];
}

/** How much of the ground round a point of the grid is land, 0..1; `dx` and `dz` = the way to the next point. */
export function landShare(x: number, z: number, dx: number, dz: number, land: ((x: number, z: number) => boolean) | undefined): number {
  if (!land) return 0;
  const N = 3;
  let dry = 0;
  for (let j = -N; j <= N; j++) for (let i = -N; i <= N; i++) if (land(x + (i / N) * dx * 0.8, z + (j / N) * dz * 0.8)) dry++;
  return dry / (2 * N + 1) ** 2;
}

const tiles = (layer: number) => LAYERS[layer].tiles.toFixed(3);
const mean = (layer: number) => `vec3(${LAYERS[layer].mean.join(', ')})`;

/** Hang a strip down from the edge along the battlefield. */
function hang(geometry: BufferGeometry, xs: readonly number[], zs: readonly number[], right: number, bottom: number): void {
  const [at, up] = [geometry.attributes.position, geometry.attributes.normal];
  const position = Array.from(at.array);
  const normal = Array.from(up.array);
  const hollow = Array.from(geometry.attributes.hollow.array);
  const index = Array.from(geometry.index!.array);
  const strip = (line: number[]) => {
    for (let k = 0; k < line.length; k++) {
      const v = line[k];
      position.push(at.getX(v), at.getY(v) - SKIRT, at.getZ(v));
      normal.push(up.getX(v), up.getY(v), up.getZ(v));
      hollow.push(hollow[v]);
      const low = position.length / 3 - 1;
      if (k) index.push(line[k - 1], low - 1, v, v, low - 1, low);
    }
  };
  const [i0, i1, j0, j1] = [xs.indexOf(-PAD), xs.indexOf(right), zs.indexOf(-PAD), zs.indexOf(bottom)];
  const across = Array.from({ length: i1 - i0 + 1 }, (_, k) => i0 + k);
  const down = Array.from({ length: j1 - j0 + 1 }, (_, k) => j0 + k);
  for (const j of [j0, j1]) strip(across.map((i) => j * xs.length + i));
  for (const i of [i0, i1]) strip(down.map((j) => j * xs.length + i));
  geometry.setAttribute('position', floats(position, 3));
  geometry.setAttribute('normal', floats(normal, 3));
  geometry.setAttribute('hollow', floats(hollow, 1));
  geometry.setIndex(index);
}

/** How far each point lies below (1) or above (0) the land some tiles round it: gullies and foots of slopes against crests. */
function hollows(heights: Float32Array, xs: readonly number[], zs: readonly number[]): number[] {
  const [nx, nz] = [xs.length, zs.length];
  const out: number[] = [];
  const h = (i: number, j: number) => Math.max(0, heights[Math.min(nz - 1, Math.max(0, j)) * nx + Math.min(nx - 1, Math.max(0, i))]);
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      let sum = 0;
      for (const [k, share] of [[1, 0.5], [3, 0.5]])
        sum += (share * ((h(i - k, j) + h(i + k, j) + h(i, j - k) + h(i, j + k)) / 4 - h(i, j))) / (k * 0.35);
      out.push(Math.min(1, Math.max(0, 0.5 + sum)));
    }
  return out;
}

/** What the elevation data is too coarse for: spurs and gullies down the sides of the hills, and knolls. */
function spurs(relief: ReliefSource, x: number, z: number, off: number): number {
  const bold = 0.5 + 1.6 * relief.at(x, z);
  const ridge = 1 - Math.abs(noise2(x * 0.16 + 2.5 * noise2(x * 0.05, z * 0.05, 91), z * 0.16, 92));
  return smoothstep(0, 9, off) * bold * (1.5 * (ridge * ridge - 0.45) + 0.7 * fbm(x * 0.42, z * 0.42, 3, 93) * (1 - smoothstep(12, 40, off)));
}

/**
 * Ease the hills down to the sea and to the ground of the battlefield, so that no wall stands where they meet.
 * `firm` vertices (the battlefield's) keep their height; `wet` ones are sea.
 */
export function ease(heights: Float32Array, xs: readonly number[], zs: readonly number[], firm: Uint8Array, wet: Uint8Array): void {
  const [nx, nz] = [xs.length, zs.length];
  const ceiling = Float32Array.from(heights, (h, p) => (wet[p] ? 0 : firm[p] ? Math.max(0, h) : Infinity));
  const floor = Float32Array.from(heights, (h, p) => (firm[p] ? h : -Infinity));
  const reach = (p: number, q: number, run: number, grade: number) => {
    ceiling[p] = Math.min(ceiling[p], ceiling[q] + run * grade);
    floor[p] = Math.max(floor[p], floor[q] - run * grade);
  };
  for (let round = 0; round < 2; round++)
    for (const way of [1, -1])
      for (let b = 0; b < nz; b++)
        for (let a = 0; a < nx; a++) {
          const [i, j] = way > 0 ? [a, b] : [nx - 1 - a, nz - 1 - b];
          const p = j * nx + i;
          if (firm[p] || wet[p]) continue;
          const grade = steepest(xs[i], zs[j]);
          for (const [di, dj] of [[-way, 0], [0, -way], [-way, -way], [way, -way]]) {
            const [k, l] = [i + di, j + dj];
            if (k >= 0 && l >= 0 && k < nx && l < nz) reach(p, l * nx + k, Math.hypot(xs[k] - xs[i], zs[l] - zs[j]), grade);
          }
        }
  for (let p = 0; p < heights.length; p++) if (!firm[p] && !wet[p]) heights[p] = Math.max(0.06, floor[p], Math.min(heights[p], ceiling[p]));
  // Round off the creases where slope meets hill.
  for (let round = 0; round < 2; round++) {
    const before = heights.slice();
    for (let j = 1; j + 1 < nz; j++)
      for (let i = 1; i + 1 < nx; i++) {
        const p = j * nx + i;
        if (firm[p] || wet[p] || [p - 1, p + 1, p - nx, p + nx].some((q) => wet[q])) continue;
        heights[p] = before[p] * 0.5 + (before[p - 1] + before[p + 1] + before[p - nx] + before[p + nx]) * 0.125;
      }
  }
}

export class Hinterland {
  readonly object: Mesh<BufferGeometry, MeshStandardMaterial>;

  constructor(field: Heightfield, relief: ReliefSource, climate: Climate, shared: SharedUniforms, detail: DetailTextures) {
    const { width, height, landBeyond } = field.grid;
    const xs = lines(width, width);
    const zs = lines(height, height);
    const heights = new Float32Array(xs.length * zs.length);
    const firm = new Uint8Array(heights.length);
    const wet = new Uint8Array(heights.length);
    const shore = new Map<number, number>();
    zs.forEach((z, j) =>
      xs.forEach((x, i) => {
        const p = j * xs.length + i;
        const rim = x >= -PAD && z >= -PAD && x <= width + PAD && z <= height + PAD;
        firm[p] = rim ? 1 : 0;
        const dry = rim ? 1 : landShare(x, z, Math.max(xs[i] - (xs[i - 1] ?? x), (xs[i + 1] ?? x) - x), Math.max(z - (zs[j - 1] ?? z), (zs[j + 1] ?? z) - z), landBeyond);
        wet[p] = dry < 0.5 ? 1 : 0;
        if (dry > 0 && dry < 1) shore.set(p, (dry - 0.5) * BEACH);
        heights[p] = rim
          ? field.heights[Math.round((z + PAD) * NODES_PER_TILE) * field.nx + Math.round((x + PAD) * NODES_PER_TILE)]
          : !wet[p]
            ? Math.max(0.12, field.openHeight(relief, x, z) + spurs(relief, x, z, Math.hypot(Math.max(-x, x - width, 0), Math.max(-z, z - height, 0)) - PAD))
            : (shore.get(p) ?? UNDER_WATER);
      }),
    );
    ease(heights, xs, zs, firm, wet);
    // The line between land and sea runs where the shares say, not from one grid line to the next.
    for (const [p, h] of shore) if (h > 0) heights[p] = Math.min(heights[p], h);
    const position: number[] = [];
    zs.forEach((z, j) => xs.forEach((x, i) => position.push(x, heights[j * xs.length + i], z)));
    const index: number[] = [];
    for (let j = 0; j + 1 < zs.length; j++)
      for (let i = 0; i + 1 < xs.length; i++) {
        if (xs[i] >= -PAD && xs[i + 1] <= width + PAD && zs[j] >= -PAD && zs[j + 1] <= height + PAD) continue;
        const a = j * xs.length + i;
        const c = a + xs.length;
        if ([a, a + 1, c, c + 1].every((v) => wet[v])) continue;
        index.push(a, c, a + 1, a + 1, c, c + 1);
      }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', floats(position, 3));
    geometry.setAttribute('hollow', floats(hollows(heights, xs, zs), 1));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    hang(geometry, xs, zs, width + PAD, height + PAD);
    const material = new MeshStandardMaterial({ roughness: 0.95, metalness: 0, side: DoubleSide });
    patchMaterial(material, 'hinterland', (shader) =>
      patchShader(shader, { ...shared, uAlbedo: { value: detail.albedo }, uGrass: { value: rgb(climate.grass) }, uArid: { value: rgb(climate.arid) }, uSand: { value: rgb(climate.sand) } }, {
        vertexHead: 'attribute float hollow;\nvarying float vHollow;\nvarying vec3 vGround;\nvarying vec3 vUp;',
        vertex: { begin_vertex: '@\nvGround = position;\nvUp = normal;\nvHollow = hollow;' },
        fragmentHead: `varying float vHollow;\nvarying vec3 vGround;\nvarying vec3 vUp;\nuniform vec3 uSun;\nuniform vec3 uGrass;\nuniform vec3 uArid;\nuniform vec3 uSand;\nuniform highp sampler2DArray uAlbedo;\n${TILE_GLSL}\n${NOISE_GLSL}\n${LAND_GLSL}\n${SNOW_GLSL}`,
        fragment: {
          map_fragment: /* glsl */ `
            vec2 P = vGround.xz;
            // The points of the shape lie some tiles apart: the water's edge winds in and out between them.
            float bays = (vnoise(P * 0.42 + 70.0) - 0.5) * 0.5 + (vnoise(P * 1.3 + 20.0) - 0.5) * 0.22 + (vnoise(P * 4.1) - 0.5) * 0.07;
            float ashore = vGround.y - 0.02 - max(0.0, bays) * smoothstep(${PAD.toFixed(1)}, ${(PAD + 3).toFixed(1)}, offMap(P));
            if (ashore < 0.0 && offMap(P) > ${(PAD + 0.01).toFixed(2)}) discard;
            // The picture is coarse and hangs down steep slopes in streaks unless its edges are broken up.
            vec3 c = satellite(P + 1.6 * (vec2(vnoise(P * 0.45), vnoise(P * 0.45 + 31.0)) - 0.5) + 0.7 * (vec2(vnoise(P * 1.7), vnoise(P * 1.7 + 17.0)) - 0.5));
            c *= 0.5 / max(0.5, max(c.r, max(c.g, c.b)));
            // The picture's own shadows and haze are blue: there the country's grass or dust, as on the battlefield.
            float leafy = smoothstep(-0.01, 0.02, c.g - c.r);
            float lit = clamp(dot(c, vec3(0.3, 0.6, 0.1)) / 0.09, 0.55, 1.3);
            c = mix(mix(uArid, uGrass, leafy) * lit, c, smoothstep(0.06, -0.06, (c.b - c.r) / max(0.01, c.r + c.g + c.b)) * smoothstep(0.01, 0.04, c.r + c.g));
            // Turf from above and rock from all three sides, so nothing is drawn out down a slope.
            vec3 Up = normalize(vUp);
            vec3 side = pow(abs(Up), vec3(4.0));
            side /= side.x + side.y + side.z;
            vec3 q = vGround * ${tiles(ROCK_LAYER)};
            vec3 stone = (texture(uAlbedo, vec3(q.zy, ${ROCK_LAYER}.0)).rgb * side.x + texture(uAlbedo, vec3(q.xz, ${ROCK_LAYER}.0)).rgb * side.y + texture(uAlbedo, vec3(q.xy, ${ROCK_LAYER}.0)).rgb * side.z) / ${mean(ROCK_LAYER)};
            vec3 turf = mix(texture(uAlbedo, vec3(P * ${tiles(0)}, 0.0)).rgb, texture(uAlbedo, vec3(mat2(0.83, 0.56, -0.56, 0.83) * P * 0.21, 0.0)).rgb, 0.5) / ${mean(0)};
            float steep = smoothstep(0.93, 0.8, Up.y + 0.12 * (vnoise(P * 0.9 + vGround.y) - 0.5) + 0.06 * (vnoise(P * 3.7) - 0.5));
            float away = distance(vGround, cameraPosition);
            float near = 1.0 - smoothstep(45.0, 160.0, away);
            // Rills and spurs too small for the shape itself, finer than what lies between two points of the picture; they fade before they flicker.
            vec2 bent = P + 1.8 * (vec2(vnoise(P * 0.33 + 5.0), vnoise(P * 0.33 + 47.0)) - 0.5);
            float rills = 1.0 - abs(2.0 * vnoise(bent * 0.62 + vGround.y * 0.25) - 1.0);
            float fine = 1.0 - abs(2.0 * vnoise(bent * 1.75 + vGround.y * 0.6) - 1.0);
            float slope = smoothstep(0.995, 0.93, Up.y);
            float carved = (rills * 0.65 + fine * 0.35 * near) * (0.35 + 0.65 * slope);
            float hollowed = clamp(vHollow + (carved - 0.4) * 0.5, 0.0, 1.0);
            // The picture's bare glare is one flat tone: hold it nearer to the country's own.
            float bright = dot(c, vec3(0.3, 0.6, 0.1));
            c = mix(c, uArid * (bright / dot(uArid, vec3(0.3, 0.6, 0.1))), 0.6 * smoothstep(0.16, 0.34, bright));
            c *= mix(1.0, 0.2 / max(0.2, bright), 0.8);
            float green = smoothstep(0.0, 0.03, c.g - max(c.r * 0.96, c.b));
            // Woods where it is green, thickest where water gathers; on dry land single shrubs, along the gullies and up the slopes.
            float woods = max(green * 0.9, 0.25 * smoothstep(0.55, 0.8, hollowed)) * (1.0 - steep) * smoothstep(0.42, 0.62, vnoise(P * 0.3) * 0.5 + vnoise(P * 0.9) * 0.25 + hollowed * 0.32);
            float crowns = vnoise(P * 3.1 + vGround.y * 2.0) * 0.45 + vnoise(P * 6.5 + vGround.y * 3.0) * 0.35 + vnoise(P * 13.0 + vGround.y * 7.0) * 0.2;
            float shrubs = smoothstep(0.62, 0.74, vnoise(P * 2.6 + 9.0) * 0.6 + vnoise(P * 5.3) * 0.22 + hollowed * 0.22) * (1.0 - 0.6 * steep) * (1.0 - woods);
            float patches = 0.76 + 0.3 * vnoise(P * 0.6) + 0.22 * vnoise(P * 2.3);
            // Beds of rock crop out along the slope, pale and dark by turns.
            float beds = vnoise(vec2(vGround.y * 3.4 + 1.6 * vnoise(P * 0.4), 0.5)) * 0.6 + vnoise(vec2(vGround.y * 9.0 + 2.0 * vnoise(P * 0.7), 7.5)) * 0.4;
            float outcrop = max(steep, slope * smoothstep(0.62, 0.8, beds * 0.6 + (1.0 - hollowed) * 0.5) * 0.8);
            bright = dot(c, vec3(0.3, 0.6, 0.1));
            vec3 cliff = mix(c, bright * vec3(1.2, 1.0, 0.78), 0.55) * mix(vec3(0.85), stone, 0.3 + 0.6 * near) * mix(0.62, 1.22, beds);
            vec3 land = mix(c * mix(vec3(1.0), turf, 0.75 * near), cliff, outcrop);
            land *= patches * mix(1.18, 0.62, smoothstep(0.2, 0.85, hollowed));
            land = mix(land, land * vec3(0.52, 0.58, 0.42), shrubs * 0.9);
            diffuseColor.rgb = mix(land, land * vec3(0.5, 0.62, 0.5) * mix(1.0, 0.45 + 1.1 * crowns, 0.35 + 0.65 * near), woods * 0.85);
            // 0 beside the battlefield's own ground, 1 some way out, along a ragged line.
            float drawnIn = smoothstep(${PAD.toFixed(1)}, ${(PAD + 14).toFixed(1)}, offMap(P) + 9.0 * (vnoise(P * 0.17) - 0.5) + 4.0 * (vnoise(P * 0.6) - 0.5));
            if (uMapped > 0.5 && uAtEyeLevel < 1.0) {
              // Seen from above in a theatre it goes on as the battlefield's own ground; what is drawn into it out here sets in by and by.
              vec3 picture = satellite(P);
              vec3 macro = countryside(picture, picture, uArid);
              macro = mix(uArid * (dot(macro, vec3(0.3, 0.6, 0.1)) / dot(uArid, vec3(0.3, 0.6, 0.1))), macro, 0.45 + 0.4 * drawnIn);
              float mottled = vnoise(P * 1.7) * 0.6 + vnoise(P * 5.3) * 0.4;
              float dusty = smoothstep(0.36, 0.64, 0.6 + 0.5 * (vnoise(P * 0.13 + 60.0) - 0.5) + (mottled - 0.5) * 0.45);
              float soil = 0.8 * smoothstep(0.63, 0.83, vnoise(P * 0.55 + 7.0) * 0.6 + mottled * 0.45);
              vec3 same = mix(turfColor(macro, uGrass, uArid, 0.6) * (1.0 - 0.2 * thicket(P)), dustColor(macro, uArid), dusty);
              float scrub = smoothstep(0.54, 0.7, vnoise(P * 3.3 + 5.0) * 0.6 + vnoise(P * 1.1 + 9.0) * 0.4 + (vnoise(P * 8.3) - 0.5) * 0.3);
              same = mix(same, same * vec3(0.5, 0.56, 0.42), scrub * dusty * (1.0 - soil) * 0.75);
              same = mix(same, mix(mix(uGrass, uArid, 0.65), macro, 0.35) * 0.62, soil) * broadPatches(P);
              same *= mix(1.0, mix(0.85, 1.0, dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)) / max(0.01, bright)), drawnIn);
              // A rim of sand, as along the battlefield's own shore.
              same = mix(same, uSand * 0.8, smoothstep(0.16, 0.04, ashore) * 0.8);
              diffuseColor.rgb = mix(same * vec3(0.95, 0.93, 0.87) * mix(1.0, 0.92, drawnIn) * mix(1.0, dot(turf, vec3(0.333)), 0.6), diffuseColor.rgb, uAtEyeLevel);
            }
            diffuseColor.rgb = mix(diffuseColor.rgb, SNOW, fallen(Up, P) * (1.0 - 0.45 * woods) * (1.0 - 0.5 * shrubs));
          `,
          normal_fragment_begin: /* glsl */ `@
            {
              float bump = (crowns * 0.09 * woods + vnoise(P * 2.3) * 0.05 + shrubs * 0.04) * near + (rills * 0.26 * (1.0 - smoothstep(120.0, 260.0, away)) + fine * 0.09 * near) * (0.25 + 0.75 * slope) * (1.0 - 0.6 * woods);
              bump *= mix(1.0, 0.3, uMapped * (1.0 - uAtEyeLevel));
              vec3 across = dFdx(-vViewPosition), up = dFdy(-vViewPosition);
              vec3 tilt = cross(up, normal) * dFdx(bump) + cross(normal, across) * dFdy(bump);
              normal = normalize(abs(dot(across, cross(up, normal))) * normal - sign(dot(across, cross(up, normal))) * tilt);
              // Slopes begin to show in the light only away from the join.
              normal = normalize(mix(normal, normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz), uMapped * (1.0 - uAtEyeLevel) * (0.35 + 0.6 * (1.0 - drawnIn))));
            }
          `,
          // Range after range stands paler in the air between.
          // From above it is the chart's country, with the shape of the hills and what covers them drawn in.
          opaque_fragment: `
            vec3 charted = chart(P);
            float drawn = smoothstep(${PAD.toFixed(1)}, ${(PAD + 7).toFixed(1)}, offMap(P));
            charted *= mix(1.0, (0.62 + 0.55 * max(0.0, dot(Up, uSun))) * dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)) / max(0.01, bright) * 1.1, drawn);
            if (uMapped > 0.5) charted = mapped(outgoingLight);
            outgoingLight = mix(charted, outgoingLight, uAtEyeLevel);
            #ifdef USE_FOG
              outgoingLight = mix(outgoingLight, fogColor, uAtEyeLevel * 0.7 * (1.0 - exp(-max(0.0, distance(vGround, cameraPosition) - 20.0) / 120.0)));
            #endif
            @`,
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
