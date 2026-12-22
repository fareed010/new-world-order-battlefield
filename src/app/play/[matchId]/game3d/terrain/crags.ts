/**
 * Bedded rock. The heightfield gives a crag its mass; here that mass is cut into tilted beds, each a slab with an
 * upright broken face and a tread on top, which a grid of heights cannot show. Every bed is the part of the mass
 * that rises above its level, so the slabs follow the ground wherever it moves, and none leaves the rock tiles.
 */

import { BufferGeometry, Float32BufferAttribute, Group, Mesh, MeshStandardMaterial, Vector2, type Texture } from 'three';
import type { Climate } from './climate';
import { BED_RIM, NODES_PER_TILE, PAD, type Heightfield, type NodeArea } from './heightfield';
import { clamp01, lerp, noise2, smoothstep } from './noise';
import { LAYERS, NODE_UV_GLSL, NOISE_GLSL, ROCK_LAYER, TILE_GLSL, patchMaterial, patchShader, rgb, type DetailTextures, type SharedUniforms } from './shading';

/** Tiles along one side of a mesh. */
export const CHUNK = 10;
/** Samples per tile. */
const FINE = 6;
/** Samples beyond the mesh, so that neighbours agree along their seam. */
const MARGIN = 4;
/** Level planes climb this much per tile east and south: the dip of the beds. */
const DIP_X = 0.09;
const DIP_Z = -0.055;
/** Most that a joint lets a face stand out from the mass, as height of the mass. */
const JOINT_OUT = 0.22;
/** Beds that weather back together, as one cliff. */
const CLIFF = 4;

/** Lower faces of the beds before they tilt, over every height a map can have, thick and thin by turns. */
const LEVELS: readonly number[] = (() => {
  const out = [-20];
  while (out[out.length - 1] < 28) out.push(out[out.length - 1] + 0.12 + 0.34 * (0.5 + 0.5 * noise2(out.length * 1.37, 4.2, 61)) ** 1.6);
  return out;
})();
const untilted = (x: number, h: number, z: number) => h - x * DIP_X - z * DIP_Z;

/** How far a block between joints stands out. */
function joint(x: number, z: number, bed: number, seed: number): number {
  const along = x * 0.83 + z * 0.56 + 0.09 * noise2(x * 2.1, z * 2.1, seed + 41);
  const across = z * 0.83 - x * 0.56 + 0.09 * noise2(x * 2.1, z * 2.1, seed + 42);
  const row = Math.floor(across * 2.3 + bed * 0.31);
  // Most joints run through two beds.
  const block = 0.5 + 0.5 * noise2(Math.floor(along * 1.8 + row * 0.43) * 7.31 + 0.5, row * 5.17 + Math.floor(bed / 2) * 3.7 + 0.5, seed + 43);
  const chips = 0.5 + 0.5 * noise2(x * 6.3, z * 6.3 + bed * 9.1, seed + 44);
  return JOINT_OUT * clamp01(block * 0.95 + chips * 0.35 - 0.15);
}

/** Whether a bed reaches a point (above 0), given the height of the mass there. In places several beds end in one cliff, in others each has its tread. */
function reach(x: number, z: number, mass: number, bed: number, seed: number): number {
  const foot = LEVELS[bed - (bed % CLIFF)];
  const sheer = smoothstep(-0.35, 0.25, noise2(x * 0.7, z * 0.7 + Math.floor(bed / CLIFF) * 5.3, seed + 46));
  const over = mass - lerp(LEVELS[bed], foot, sheer * 0.85) + 0.03;
  return over > 0.02 || over < -JOINT_OUT - 0.02 ? over : over + joint(x, z, bed, seed);
}

function shareOfRock({ nx, rock }: Heightfield, x: number, z: number): number {
  const [gx, gz] = [(x + PAD) * NODES_PER_TILE, (z + PAD) * NODES_PER_TILE];
  const [a, b] = [Math.floor(gx), Math.floor(gz)];
  const [u, v] = [gx - a, gz - b];
  const at = b * nx + a;
  return (rock[at] * (1 - u) + rock[at + 1] * u) * (1 - v) + (rock[at + nx] * (1 - u) + rock[at + nx + 1] * u) * v;
}

/** Height of the drawn surface: the tread of the highest bed at a point, or the ground where there is none. */
export function surfaceAt(field: Heightfield, x: number, z: number, seed: number): number {
  const ground = field.heightAt(x, z);
  if (shareOfRock(field, x, z) <= BED_RIM) return ground;
  const mass = untilted(x, ground, z);
  let top = ground;
  for (let bed = firstBed(mass); reach(x, z, mass, bed, seed) > 0; bed++) top = Math.max(top, LEVELS[bed + 1] + ground - mass);
  return top;
}

function firstBed(low: number): number {
  let bed = 0;
  while (LEVELS[bed + CLIFF] < low) bed++;
  return bed - (bed % CLIFF);
}

interface Sheet {
  position: number[];
  normal: number[];
  look: number[];
}

/**
 * The beds of one block of the map, or null where there is no rock. Positions, normals, and per vertex: light left in the corner it lies in, tone of its bed.
 * The upright faces come first, `userData.faces` vertices of them; the treads follow.
 */
export function bedded(field: Heightfield, cx: number, cz: number, seed: number): BufferGeometry | null {
  const side = CHUNK * FINE + 1 + 2 * MARGIN;
  const mass = new Float32Array(side * side);
  const rim = new Float32Array(side * side);
  /** The ground mesh at the foot of the beds. */
  const ground = new Float32Array(side * side);
  const { grid } = field;
  let low = Infinity;
  let high = -Infinity;
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      const [x, z] = [cx * CHUNK + (i - MARGIN) / FINE, cz * CHUNK + (j - MARGIN) / FINE];
      const p = j * side + i;
      rim[p] = -1;
      if (x < 0 || z < 0 || x > grid.width || z > grid.height) continue;
      rim[p] = (shareOfRock(field, x, z) - BED_RIM) * 1.2;
      mass[p] = untilted(x, field.heightAt(x, z), z);
      ground[p] = untilted(x, field.groundUnder(Math.round((z + PAD) * NODES_PER_TILE) * field.nx + Math.round((x + PAD) * NODES_PER_TILE)), z);
      if (rim[p] <= 0) continue;
      low = Math.min(low, mass[p]);
      high = Math.max(high, mass[p]);
    }
  if (low > high) return null;

  const faces: Sheet = { position: [], normal: [], look: [] };
  const treads: Sheet = { position: [], normal: [], look: [] };
  /** Where a bed is: only on top of the one below, and nowhere as a splinter. */
  const inside = (bed: number, below: Float32Array | null) => {
    const raw = new Float32Array(side * side).fill(-1);
    for (let p = 0; p < raw.length; p++) {
      if (rim[p] < -0.5) continue;
      raw[p] = Math.min(rim[p], reach(cx * CHUNK + ((p % side) - MARGIN) / FINE, cz * CHUNK + (Math.floor(p / side) - MARGIN) / FINE, mass[p], bed, seed), below ? below[p] : 1);
    }
    const out = raw.slice();
    for (let j = 2; j < side - 2; j++)
      for (let i = 2; i < side - 2; i++) {
        const p = j * side + i;
        if (raw[p] <= 0) continue;
        let round = 0;
        for (const d of [2, -2, 2 * side, -2 * side, side + 1, side - 1, 1 - side, -1 - side]) round += Math.min(0.1, Math.max(-0.1, raw[p + d]));
        if (round < -0.45) out[p] = Math.max(round, -0.1);
      }
    return out;
  };
  let bed = firstBed(low);
  let here = inside(bed, null);
  const upLength = Math.hypot(DIP_X, 1, DIP_Z);
  const up = [-DIP_X / upLength, 1 / upLength, -DIP_Z / upLength];
  for (; bed + 1 < LEVELS.length && LEVELS[bed - (bed % CLIFF)] < high + JOINT_OUT; bed++) {
    const above = inside(bed + 1, here);
    const top = LEVELS[bed + 1];
    const sole = LEVELS[bed] - (bed % CLIFF ? 0.03 : JOINT_OUT + 0.3);
    const tone = 0.5 + 0.5 * noise2(bed * 3.7, 1.3, seed + 45);
    // A point on the grid, or between two points of it where the bed ends.
    type Spot = { x: number; z: number; ground: number; above: number; gx: number; gz: number; end: boolean };
    const spot = (p: number, q: number, t: number): Spot => {
      const mix = (f: (at: number) => number) => (t ? f(p) + (f(q) - f(p)) * t : f(p));
      const slope = (d: number) => (at: number) => here[at + d] - here[at - d];
      const [gx, gz] = [mix(slope(1)), mix(slope(side))];
      const l = Math.hypot(gx, gz) || 1;
      return {
        x: cx * CHUNK + (mix((at) => at % side) - MARGIN) / FINE,
        z: cz * CHUNK + (mix((at) => Math.floor(at / side)) - MARGIN) / FINE,
        ground: mix((at) => ground[at]),
        above: mix((at) => above[at]),
        gx: gx / l,
        gz: gz / l,
        end: t > 0,
      };
    };
    const put = (sheet: Sheet, x: number, h: number, z: number, n: readonly number[], light: number) => {
      sheet.position.push(x, h + x * DIP_X + z * DIP_Z, z);
      sheet.normal.push(n[0], n[1], n[2]);
      sheet.look.push(light, tone);
    };
    const triangle = (a: number, b: number, c: number) => {
      if (here[a] <= 0 && here[b] <= 0 && here[c] <= 0) return;
      const around: Spot[] = [];
      for (const [p, q] of [[a, b], [b, c], [c, a]]) {
        if (here[p] > 0) around.push(spot(p, q, 0));
        if (here[p] > 0 !== here[q] > 0) {
          const [from, to] = p < q ? [p, q] : [q, p];
          around.push(spot(from, to, Math.max(1e-4, here[from] / (here[from] - here[to]))));
        }
      }
      if (around.every((s) => s.ground > top)) return;
      // Not where the next bed lies on it.
      if (around.some((s) => s.above <= 0))
        for (let k = 1; k + 1 < around.length; k++) for (const s of [around[0], around[k], around[k + 1]]) put(treads, s.x, top, s.z, up, 0.35 + 0.65 * clamp01(-s.above / 0.22));
      for (let k = 0; k < around.length; k++) {
        const [s, e] = [around[k], around[(k + 1) % around.length]];
        if (!s.end || !e.end || (s.ground > top && e.ground > top)) continue;
        const run = Math.hypot(e.x - s.x, e.z - s.z);
        if (run < 1e-5) continue;
        const n = [-(e.z - s.z) / run, 0.18, (e.x - s.x) / run];
        if (n[0] * (s.gx + e.gx) + n[2] * (s.gz + e.gz) > 0) [n[0], n[2]] = [-n[0], -n[2]];
        put(faces, s.x, sole, s.z, n, 0.3);
        put(faces, e.x, top, e.z, n, 1);
        put(faces, s.x, top, s.z, n, 1);
        put(faces, s.x, sole, s.z, n, 0.3);
        put(faces, e.x, sole, e.z, n, 0.3);
        put(faces, e.x, top, e.z, n, 1);
      }
    };
    for (let j = MARGIN; j < side - MARGIN - 1; j++)
      for (let i = MARGIN; i < side - MARGIN - 1; i++) {
        const p = j * side + i;
        // Seen from above, counter-clockwise.
        triangle(p, p + side, p + 1);
        triangle(p + 1, p + side, p + side + 1);
      }
    here = above;
  }
  const all = (key: keyof Sheet) => [...faces[key], ...treads[key]];
  if (!faces.position.length && !treads.position.length) return null;
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(all('position'), 3));
  g.setAttribute('normal', new Float32BufferAttribute(all('normal'), 3));
  g.setAttribute('look', new Float32BufferAttribute(all('look'), 2));
  g.userData.faces = faces.position.length / 3;
  g.computeBoundingSphere();
  return g;
}

export class Crags {
  readonly object = new Group();
  private readonly meshes = new Map<number, Mesh<BufferGeometry, MeshStandardMaterial>>();
  private readonly material: MeshStandardMaterial;
  private readonly across: number;
  private readonly down: number;

  constructor(private readonly field: Heightfield, climate: Climate, shared: SharedUniforms, textures: { detail: DetailTextures; splat: Texture }, private readonly seed: number) {
    this.across = Math.ceil(field.grid.width / CHUNK);
    this.down = Math.ceil(field.grid.height / CHUNK);
    this.material = cragMaterial(field, climate, shared, textures);
    for (let cz = 0; cz < this.down; cz++) for (let cx = 0; cx < this.across; cx++) this.build(cx, cz);
  }

  private build(cx: number, cz: number): void {
    const key = cz * this.across + cx;
    const old = this.meshes.get(key);
    old?.geometry.dispose();
    const geometry = bedded(this.field, cx, cz, this.seed);
    if (!geometry) {
      if (old) this.object.remove(old);
      this.meshes.delete(key);
      return;
    }
    if (old) {
      old.geometry = geometry;
      return;
    }
    const mesh = new Mesh(geometry, this.material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    // Shadows are drawn from the sides turned away from the sun, which treads never are.
    mesh.onBeforeShadow = () => mesh.geometry.setDrawRange(0, mesh.geometry.userData.faces);
    mesh.onAfterShadow = () => mesh.geometry.setDrawRange(0, Infinity);
    this.meshes.set(key, mesh);
    this.object.add(mesh);
  }

  /** Cut the beds again where the ground under them moved. */
  settle({ i0, j0, i1, j1 }: NodeArea): void {
    const { field } = this;
    for (const key of [...this.meshes.keys()]) {
      const [x, z] = [(key % this.across) * CHUNK, Math.floor(key / this.across) * CHUNK];
      if (field.nodeX(i0) > x + CHUNK || field.nodeX(i1) < x || field.nodeX(j0) > z + CHUNK || field.nodeX(j1) < z) continue;
      if (touchesRock(field, { i0, j0, i1, j1 })) this.build(key % this.across, Math.floor(key / this.across));
    }
  }

  dispose(): void {
    for (const m of this.meshes.values()) m.geometry.dispose();
    this.material.dispose();
  }
}

function touchesRock({ nx, rock }: Heightfield, { i0, j0, i1, j1 }: NodeArea): boolean {
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (rock[j * nx + i] > BED_RIM) return true;
  return false;
}

function cragMaterial(field: Heightfield, climate: Climate, shared: SharedUniforms, t: { detail: DetailTextures; splat: Texture }): MeshStandardMaterial {
  const { mean, tiles, roughness } = LAYERS[ROCK_LAYER];
  const material = new MeshStandardMaterial({ roughness, metalness: 0 });
  const uniforms = { ...shared, uAlbedo: { value: t.detail.albedo }, uRelief: { value: t.detail.relief }, uSplat: { value: t.splat }, uNodes: { value: new Vector2(field.nx, field.nz) }, uRock: { value: rgb(climate.rock) } };
  patchMaterial(material, 'crag', (shader) =>
    patchShader(shader, uniforms, {
      vertexHead: 'attribute vec2 look;\nvarying vec3 vAt;\nvarying vec3 vFace;\nvarying vec2 vLook;',
      vertex: { begin_vertex: '@\nvAt = position;\nvFace = normal;\nvLook = look;' },
      fragmentHead: /* glsl */ `
        precision highp sampler2DArray;
        varying vec3 vAt;
        varying vec3 vFace;
        varying vec2 vLook;
        uniform sampler2DArray uAlbedo;
        uniform sampler2DArray uRelief;
        uniform sampler2D uSplat;
        uniform vec2 uNodes;
        uniform vec3 uRock;
        ${TILE_GLSL}
        ${NODE_UV_GLSL}
        ${NOISE_GLSL}
      `,
      fragment: {
        map_fragment: /* glsl */ `
          vec3 face = normalize(vFace);
          vec3 k = pow(abs(face), vec3(4.0));
          k /= k.x + k.y + k.z;
          vec3 q = vAt * ${(tiles * 1.5).toFixed(3)};
          vec3 stone = texture(uAlbedo, vec3(q.zy, ${ROCK_LAYER}.0)).rgb * k.x + texture(uAlbedo, vec3(q.xz, ${ROCK_LAYER}.0)).rgb * k.y + texture(uAlbedo, vec3(q.xy, ${ROCK_LAYER}.0)).rgb * k.z;
          stone /= vec3(${mean.map((v) => v.toFixed(4)).join(', ')});
          vec3 rx = texture(uRelief, vec3(q.zy, ${ROCK_LAYER}.0)).rgb;
          vec3 ry = texture(uRelief, vec3(q.xz, ${ROCK_LAYER}.0)).rgb;
          vec3 rz = texture(uRelief, vec3(q.xy, ${ROCK_LAYER}.0)).rgb;
          vec3 dent = vec3(0.0, rx.y * 2.0 - 1.0, rx.x * 2.0 - 1.0) * k.x + vec3(ry.x * 2.0 - 1.0, 0.0, 1.0 - ry.y * 2.0) * k.y + vec3(rz.x * 2.0 - 1.0, rz.y * 2.0 - 1.0, 0.0) * k.z;
          float pit = rx.z * k.x + ry.z * k.y + rz.z * k.z;
          vec3 land = satellite(vAt.xz);
          land *= 0.5 / max(0.5, max(land.r, max(land.g, land.b)));
          vec3 stoneColor = mix(uRock, land, 0.25) * mix(vec3(dot(stone, vec3(0.33))), stone, 0.7) * mix(0.6, 1.2, smoothstep(0.25, 0.75, pit));
          // Thin layers inside each bed, stained where water runs down; treads gather dust.
          float upright = 1.0 - k.y;
          float layer = vnoise(vec2((vAt.y - vAt.x * ${DIP_X.toFixed(3)} + vAt.z * ${(-DIP_Z).toFixed(3)}) * 26.0 + vnoise(vAt.xz * 1.3) * 1.5, 3.7));
          stoneColor *= mix(1.0, 0.74 + 0.5 * layer, upright * 0.8);
          stoneColor *= mix(1.0, 0.72 + 0.56 * vnoise(vec2((vAt.x + vAt.z * 0.7) * 5.0, vAt.y * 0.8)), upright * 0.6);
          stoneColor *= mix(vec3(0.8, 0.78, 0.76), vec3(1.16, 1.1, 1.02), vLook.y);
          stoneColor = mix(stoneColor, land * 0.9, (1.0 - upright) * 0.35 * smoothstep(0.35, 0.7, vnoise(vAt.xz * 2.3)));
          float corner = smoothstep(0.1, 0.8, vLook.x);
          stoneColor *= mix(0.42, 1.0, corner);
          float lying = smoothstep(0.35, 0.75, face.y);
          float snow = clamp(texture2D(uSplat, nodeUv(vAt.xz, uNodes)).b * 1.7 - vnoise(vAt.xz * 3.1) * 0.5, 0.0, 1.0) * lying;
          stoneColor = mix(stoneColor, vec3(0.7, 0.75, 0.82), snow);
          diffuseColor.rgb = stoneColor;
        `,
        normal_fragment_begin: 'vec3 normal = normalize((viewMatrix * vec4(normalize(face + dent * 1.1 * (1.0 - 0.8 * snow)), 0.0)).xyz);\nvec3 nonPerturbedNormal = normal;',
        normal_fragment_maps: '',
        lights_physical_fragment: '@\nmaterial.specularF90 = 0.22;',
        aomap_fragment: 'reflectedLight.indirectDiffuse *= mix(0.5, 1.0, corner);\nreflectedLight.indirectSpecular *= mix(0.3, 1.0, corner);',
        opaque_fragment: 'outgoingLight = fogOfWar(foreign(outgoingLight, vAt.xz), tileData(vAt.xz).r, vAt.xz, formOf(face, dot(stoneColor, vec3(0.2126, 0.7152, 0.0722)) / dot(uRock, vec3(0.2126, 0.7152, 0.0722))));\n@',
      },
    }),
  );
  return material;
}
