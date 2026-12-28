/** The ground mesh: chunks that share one index buffer holding every level of detail, and its material. */

import { BufferAttribute, BufferGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, Sphere, Vector2, Vector3, type Texture } from 'three';
import type { Frame } from '../contract';
import type { Climate } from './climate';
import { NODES_PER_TILE, WATER_LEVEL, type Heightfield, type NodeArea } from './heightfield';
import { SEAM_GLSL } from './ore';
import { LAND_GLSL, LAYERS, NODE_UV_GLSL, NOISE_GLSL, ORE_GLSL, ROCK_LAYER, SNOW_GLSL, TILE_GLSL, patchMaterial, patchShader, rgb, type DetailTextures, type SharedUniforms } from './shading';

const SNOW_LAYER = LAYERS.length - 1;
const CHUNK_TILES = 16;
const CHUNK = CHUNK_TILES * NODES_PER_TILE;
const STRIDES = [1, 2, 4, 8, 16];
/** Largest height error on screen, in pixels, before a chunk takes a finer level. */
const MAX_ERROR_PX = 5;
/** Largest height error, in tiles, of the ground as it throws shadows: a shadow's edge hides more than the eye does. */
const SHADOW_ERROR = 0.07;
const SHADOW_ERROR_FAR = 0.0025;
/** From here on a shadow's texels are wider than the third level's steps. */
const SHADOW_FAR = 28;
const SKIRT = 0.7;
/** Below this height the sea hides the ground (water.ts), whatever its shape. */
const OPAQUE_WATER = -1.45;
/** Nodes a slope must run over to throw a shadow worth drawing beyond SHADOW_FAR. */
const LONG_SLOPE = 4;
/** Chunks across a block, whose shadows are drawn as one from afar. */
const BLOCK = 3;
/** Ground flatter than this throws no shadow under any sun worth the name. */
const FLAT = 0.1;

export interface Chunk {
  i0: number;
  j0: number;
  mesh: Mesh<BufferGeometry, MeshStandardMaterial>;
  center: Vector3;
  radius: number;
  /** Largest height error of each level. */
  error: number[];
  level: number;
  /** Steepest slope between two nodes. */
  steep: number;
  /** Its highest point. */
  top: number;
  /** From the eye to its near side. */
  distance: number;
}

/** What throws the shadows of a block of chunks: its slopes alone, coarser than they are drawn. */
interface Block {
  i0: number;
  j0: number;
  mesh: Mesh;
  chunks: Chunk[];
  steep: number;
}

export interface GroundTextures {
  detail: DetailTextures;
  splat: Texture;
  shape: Texture;
}

export class Ground {
  readonly object = new Group();
  private readonly chunks: Chunk[] = [];
  private readonly blocks: Block[] = [];
  /** Blocks whose slopes have moved since they were shaped. */
  private readonly due = new Set<Block>();
  private readonly slopes = new MeshBasicMaterial();
  private readonly ranges: { start: number; count: number }[] = [];
  private readonly material: MeshStandardMaterial;

  constructor(
    private readonly field: Heightfield,
    climate: Climate,
    shared: SharedUniforms,
    textures: GroundTextures,
  ) {
    this.material = groundMaterial(field, climate, shared, textures);
    const index = this.buildIndex();
    const across = (field.nx - 1) / CHUNK;
    const down = (field.nz - 1) / CHUNK;
    for (let cz = 0; cz < down; cz++) for (let cx = 0; cx < across; cx++) this.addChunk(cx * CHUNK, cz * CHUNK, index);
    for (let cz = 0; cz < down; cz += BLOCK) for (let cx = 0; cx < across; cx += BLOCK) this.addBlock(cx * CHUNK, cz * CHUNK);
  }

  /** Every level over the same (CHUNK + 1)^2 grid plus a skirt that hides the cracks between levels. */
  private buildIndex(): BufferAttribute {
    const side = CHUNK + 1;
    const skirt = side * side;
    const out: number[] = [];
    for (const s of STRIDES) {
      const start = out.length;
      for (let j = 0; j < CHUNK; j += s) {
        for (let i = 0; i < CHUNK; i += s) {
          const a = j * side + i;
          const b = a + s;
          const c = a + s * side;
          out.push(a, c, b, b, c, c + s);
        }
      }
      // Skirt vertices follow the grid: north, south, west and east edges, `side` each.
      for (let k = 0; k < CHUNK; k += s) {
        const n = [k, k + s];
        const south = [CHUNK * side + k, CHUNK * side + k + s];
        const west = [k * side, (k + s) * side];
        const east = [k * side + CHUNK, (k + s) * side + CHUNK];
        const wall = (top: number[], row: number, flip: boolean) => {
          const lo = [skirt + row * side + k, skirt + row * side + k + s];
          if (flip) out.push(top[0], lo[0], top[1], top[1], lo[0], lo[1]);
          else out.push(top[0], top[1], lo[0], top[1], lo[1], lo[0]);
        };
        wall(n, 0, false);
        wall(south, 1, true);
        wall(west, 2, true);
        wall(east, 3, false);
      }
      this.ranges.push({ start, count: out.length - start });
    }
    return new BufferAttribute(new Uint16Array(out), 1);
  }

  private addChunk(i0: number, j0: number, index: BufferAttribute): void {
    const { field } = this;
    const side = CHUNK + 1;
    const position = new Float32Array((side * side + side * 4) * 3);
    const [low, high] = this.fill(position, i0, j0);
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setIndex(index);
    const half = CHUNK_TILES / 2;
    const center = new Vector3(field.nodeX(i0) + half, (low + high) / 2, field.nodeX(j0) + half);
    const radius = Math.hypot(half, half, (high - low) / 2);
    geometry.boundingSphere = new Sphere(center, radius);
    const mesh = new Mesh(geometry, this.material);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.object.add(mesh);
    const chunk: Chunk = { i0, j0, mesh, center, radius, error: STRIDES.map((s) => this.levelError(i0, j0, s)), level: 0, steep: this.steepest(i0, j0), top: high, distance: 0 };
    this.chunks.push(chunk);
    // The shadow map draws every chunk around the view twice: it takes the coarsest level that keeps the hills' outline.
    mesh.onBeforeShadow = () => {
      let level = STRIDES.length - 1;
      const slack = Math.max(SHADOW_ERROR, chunk.distance * SHADOW_ERROR_FAR);
      const finest = chunk.distance > SHADOW_FAR ? 2 : 1;
      while (level > finest && chunk.error[level] > slack) level--;
      this.show(chunk, Math.max(level, chunk.level));
    };
    mesh.onAfterShadow = () => this.show(chunk, chunk.level);
  }

  private addBlock(i0: number, j0: number): void {
    const mesh = new Mesh(new BufferGeometry(), this.slopes);
    mesh.matrixAutoUpdate = false;
    // It is there for the shadow map only.
    mesh.onBeforeShadow = () => mesh.geometry.setDrawRange(0, Infinity);
    mesh.onAfterShadow = () => mesh.geometry.setDrawRange(0, 0);
    const chunks = this.chunks.filter((c) => c.i0 >= i0 && c.j0 >= j0 && c.i0 < i0 + BLOCK * CHUNK && c.j0 < j0 + BLOCK * CHUNK);
    const block: Block = { i0, j0, mesh, chunks, steep: 0 };
    this.shapeBlock(block);
    this.blocks.push(block);
    this.object.add(mesh);
  }

  private shapeBlock(block: Block): void {
    const { field } = this;
    const { nx, nz } = field;
    const position: number[] = [];
    block.steep = 0;
    const s = LONG_SLOPE;
    for (let j = block.j0; j < Math.min(nz - 1, block.j0 + BLOCK * CHUNK); j += s)
      for (let i = block.i0; i < Math.min(nx - 1, block.i0 + BLOCK * CHUNK); i += s) {
        const p = j * nx + i;
        const [a, b, c, d] = [field.groundUnder(p), field.groundUnder(p + s), field.groundUnder(p + s * nx), field.groundUnder(p + s * nx + s)];
        const near = (Math.hypot(b - a, c - a) * NODES_PER_TILE) / s;
        const far = (Math.hypot(d - c, d - b) * NODES_PER_TILE) / s;
        const [nearShows, farShows] = [near >= FLAT && Math.max(a, b, c) > WATER_LEVEL, far >= FLAT && Math.max(b, c, d) > WATER_LEVEL];
        if (!nearShows && !farShows) continue;
        const [x0, x1, z0, z1] = [field.nodeX(i), field.nodeX(i + s), field.nodeX(j), field.nodeX(j + s)];
        if (nearShows) {
          block.steep = Math.max(block.steep, near);
          position.push(x0, a, z0, x0, c, z1, x1, b, z0);
        }
        if (farShows) {
          block.steep = Math.max(block.steep, far);
          position.push(x1, b, z0, x0, c, z1, x1, d, z1);
        }
      }
    const { geometry } = block.mesh;
    geometry.dispose();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
    geometry.setDrawRange(0, 0);
    if (position.length) geometry.computeBoundingSphere();
    else geometry.boundingSphere = new Sphere();
  }

  /** The chunks an area touches, if only with an edge. */
  chunksIn({ i0, j0, i1, j1 }: NodeArea): Chunk[] {
    return this.chunks.filter((c) => c.i0 <= i1 && c.j0 <= j1 && c.i0 + CHUNK >= i0 && c.j0 + CHUNK >= j0);
  }

  /** The box round these areas, as far as it lies in a chunk. */
  within({ i0, j0 }: Chunk, areas: readonly NodeArea[]): NodeArea {
    return {
      i0: Math.max(i0, Math.min(...areas.map((a) => a.i0))),
      j0: Math.max(j0, Math.min(...areas.map((a) => a.j0))),
      i1: Math.min(i0 + CHUNK, Math.max(...areas.map((a) => a.i1))),
      j1: Math.min(j0 + CHUNK, Math.max(...areas.map((a) => a.j1))),
    };
  }

  nearest(chunks: Iterable<Chunk>, eye: Readonly<{ x: number; z: number }>): Chunk {
    let best: Chunk | null = null;
    let least = Infinity;
    for (const c of chunks) {
      const d = Math.hypot(Math.max(0, Math.abs(eye.x - c.center.x) - CHUNK_TILES / 2), Math.max(0, Math.abs(eye.z - c.center.z) - CHUNK_TILES / 2));
      if (d < least) [best, least] = [c, d];
    }
    return best!;
  }

  /** Follow a change of the heightfield in one chunk. What throws its shadows from afar follows in shapeSlopes(). */
  reshape(c: Chunk): void {
    const position = c.mesh.geometry.attributes.position as BufferAttribute;
    c.top = this.fill(position.array as Float32Array, c.i0, c.j0)[1];
    position.needsUpdate = true;
    c.error = STRIDES.map((s) => this.levelError(c.i0, c.j0, s));
    c.steep = this.steepest(c.i0, c.j0);
    for (const b of this.blocks) if (b.i0 <= c.i0 + CHUNK && b.j0 <= c.j0 + CHUNK && b.i0 + BLOCK * CHUNK >= c.i0 && b.j0 + BLOCK * CHUNK >= c.j0) this.due.add(b);
  }

  /** The slopes of one block that is due; false when there is none. */
  shapeSlopes(): boolean {
    for (const b of this.due) {
      this.due.delete(b);
      this.shapeBlock(b);
      return true;
    }
    return false;
  }

  /** Steepest slope above the water. */
  private steepest(i0: number, j0: number): number {
    const { field } = this;
    let most = 0;
    for (let j = j0; j < j0 + CHUNK; j++)
      for (let i = i0; i < i0 + CHUNK; i++) {
        const p = j * field.nx + i;
        const h = field.groundUnder(p);
        if (h <= WATER_LEVEL) continue;
        const [dx, dz] = [field.groundUnder(p + 1) - h, field.groundUnder(p + field.nx) - h];
        most = Math.max(most, dx * dx + dz * dz);
      }
    return Math.sqrt(most) * NODES_PER_TILE;
  }

  /** Write a chunk's vertices; returns its lowest and highest point. */
  private fill(position: Float32Array, i0: number, j0: number): [number, number] {
    const { field } = this;
    const side = CHUNK + 1;
    let low = Infinity;
    let high = -Infinity;
    const put = (q: number, i: number, j: number, drop: number) => {
      const h = field.groundUnder((j0 + j) * field.nx + i0 + i);
      position[q * 3] = field.nodeX(i0 + i);
      position[q * 3 + 1] = h - drop;
      position[q * 3 + 2] = field.nodeX(j0 + j);
      low = Math.min(low, h - drop);
      high = Math.max(high, h);
    };
    for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) put(j * side + i, i, j, 0);
    for (let k = 0; k < side; k++) {
      put(side * side + k, k, 0, SKIRT);
      put(side * side + side + k, k, CHUNK, SKIRT);
      put(side * side + side * 2 + k, 0, k, SKIRT);
      put(side * side + side * 3 + k, CHUNK, k, SKIRT);
    }
    return [low, high];
  }

  /** How far a level's surface strays from the finest one, at worst. */
  private levelError(i0: number, j0: number, s: number): number {
    if (s === 1) return 0;
    const { field } = this;
    const { nx } = field;
    let worst = 0;
    for (let j = 0; j < CHUNK; j += s) {
      for (let i = 0; i < CHUNK; i += s) {
        const p = (j0 + j) * nx + i0 + i;
        const a = field.groundUnder(p);
        const b = field.groundUnder(p + s);
        const c = field.groundUnder(p + s * nx);
        const d = field.groundUnder(p + s * nx + s);
        for (let y = 0; y <= s; y++) {
          for (let x = 0; x <= s; x++) {
            const u = x / s;
            const v = y / s;
            const flat = u + v <= 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
            const h = field.groundUnder(p + y * nx + x);
            if (h > OPAQUE_WATER || flat > OPAQUE_WATER) worst = Math.max(worst, Math.abs(flat - h));
          }
        }
      }
    }
    return worst;
  }

  update({ camera, viewH }: Frame, sun: Readonly<Vector3>): void {
    // Only slopes that turn away from the sun throw a shadow: under a high sun, the crags alone.
    const climb = (sun.y / Math.max(0.01, Math.hypot(sun.x, sun.z))) * 0.95;
    const pxAtOne = viewH / (2 * Math.tan((camera.fov * Math.PI) / 360));
    const { x, y, z } = camera.position;
    const half = CHUNK_TILES / 2;
    for (const c of this.chunks) {
      c.mesh.visible = c.top > OPAQUE_WATER;
      const d = Math.max(0.5, Math.hypot(Math.max(0, Math.abs(x - c.center.x) - half), Math.max(0, y - c.top), Math.max(0, Math.abs(z - c.center.z) - half)));
      let level = STRIDES.length - 1;
      while (level > 0 && (c.error[level] * pxAtOne) / d > MAX_ERROR_PX) level--;
      c.level = level;
      c.distance = d;
      c.mesh.castShadow = c.steep > climb;
      this.show(c, level);
    }
    for (const b of this.blocks) {
      let far = true;
      for (const c of b.chunks) far &&= c.distance > SHADOW_FAR;
      b.mesh.castShadow = far && b.steep > climb;
      if (far) for (const c of b.chunks) c.mesh.castShadow = false;
    }
  }

  private show(c: Chunk, level: number): void {
    const r = this.ranges[level];
    c.mesh.geometry.setDrawRange(r.start, r.count);
  }

  dispose(): void {
    for (const c of this.chunks) c.mesh.geometry.dispose();
    for (const b of this.blocks) b.mesh.geometry.dispose();
    this.slopes.dispose();
    this.material.dispose();
  }
}

function groundMaterial(field: Heightfield, climate: Climate, shared: SharedUniforms, t: GroundTextures): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ roughness: 1, metalness: 0 });
  const uniforms = {
    ...shared,
    uAlbedo: { value: t.detail.albedo },
    uRelief: { value: t.detail.relief },
    uSplat: { value: t.splat },
    uShape: { value: t.shape },
    uNodes: { value: new Vector2(field.nx, field.nz) },
    uGrass: { value: rgb(climate.grass) },
    uArid: { value: rgb(climate.arid) },
    uSand: { value: rgb(climate.sand) },
    uRock: { value: rgb(climate.rock) },
  };
  /**
   * The same lines for every layer but snow, `#` its number. Written out, with plain variables: arrays indexed in a loop live in
   * memory on many graphics cards, and cost more there than all the textures.
   */
  const each = (code: string) => LAYERS.slice(0, -1).map((l, i) => code.replaceAll('SCALE', l.tiles.toFixed(3)).replaceAll('ROUGH', l.roughness.toFixed(3)).replaceAll('MEAN', mean(i)).replaceAll('#', String(i))).join('\n');
  const mean = (i: number) => `vec3(${LAYERS[i].mean.map((v) => v.toFixed(4)).join(', ')})`;
  const snowLayer = LAYERS[SNOW_LAYER];
  patchMaterial(material, 'ground', (shader) =>
    patchShader(shader, uniforms, {
      vertexHead: 'varying vec3 vGround;',
      vertex: { begin_vertex: '@\nvGround = position;', beginnormal_vertex: 'vec3 objectNormal = vec3(0.0, 1.0, 0.0);' },
      fragmentHead: /* glsl */ `
        precision highp sampler2DArray;
        varying vec3 vGround;
        uniform sampler2DArray uAlbedo;
        uniform sampler2DArray uRelief;
        uniform sampler2D uSplat;
        uniform sampler2D uShape;
        uniform vec2 uNodes;
        uniform vec3 uGrass;
        uniform vec3 uArid;
        uniform vec3 uSand;
        uniform vec3 uRock;
        // How far under the strongest layer another one still shows.
        const float EDGE_BLEND = 0.22;
        // Repeats a tile of the finest grain, and of the stones on a road.
        const float GRAIN = 2.7;
        const float ROADSTONE = 0.95;
        ${TILE_GLSL}
        ${NODE_UV_GLSL}
        ${NOISE_GLSL}
        ${SNOW_GLSL}
        ${LAND_GLSL}
        ${ORE_GLSL}
        ${SEAM_GLSL}
        uniform sampler2D uScars;
        uniform sampler2D uUse;
        uniform float uPaving;
        // Dried mud: how near a point is to the crack between two plates.
        float crackle(vec2 p) {
          vec2 c = floor(p);
          vec2 f = p - c;
          float a = 9.0;
          float b = 9.0;
          for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
            vec2 g = vec2(float(i), float(j));
            vec2 o = g + vec2(hash12(c + g), hash12(c + g + 57.0)) * 0.86 - f;
            float d = length(o);
            if (d < a) { b = a; a = d; } else if (d < b) b = d;
          }
          return b - a;
        }
        // One material seen from above: a fine and a coarse copy, so the repeat never shows. rgb = colour over mean, a = height.
        vec4 layerTop(float i, float s, vec3 mean, vec2 p, vec2 dx, vec2 dy, float far, out vec2 bump) {
          vec2 q = mat2(0.83, 0.56, -0.56, 0.83) * p * 0.31 + 0.37;
          vec3 wide = textureGrad(uAlbedo, vec3(q * s, i), dx * s * 0.31, dy * s * 0.31).rgb;
          vec3 nw = textureGrad(uRelief, vec3(q * s, i), dx * s * 0.31, dy * s * 0.31).rgb;
          // From afar the fine copy is a flat tone.
          if (far >= 0.75) {
            bump = nw.xy * 2.0 - 1.0;
            return vec4(wide / mean, nw.z);
          }
          vec3 near = textureGrad(uAlbedo, vec3(p * s, i), dx * s, dy * s).rgb;
          vec3 nh = textureGrad(uRelief, vec3(p * s, i), dx * s, dy * s).rgb;
          float k = far / 0.75;
          bump = mix(nh.xy, nw.xy, 0.25 + 0.75 * k) * 2.0 - 1.0;
          return vec4(mix(near, wide, 0.35 + 0.65 * k) / mean, mix(nh.z, nw.z, 0.3 + 0.7 * k));
        }
      `,
      fragment: {
        map_fragment: /* glsl */ `
          vec2 P = vGround.xz;
          float eyeDist = length(vViewPosition);
          float far = smoothstep(5.0, 42.0, eyeDist);
          vec2 dPx = dFdx(P);
          vec2 dPy = dFdy(P);
          vec4 tileInfo = tileData(P);
          vec2 nuv = nodeUv(P, uNodes);
          vec4 splat = texture2D(uSplat, nuv);
          vec4 shape = texture2D(uShape, nuv);
          vec3 N = vec3(shape.x * 2.0 - 1.0, 0.0, shape.y * 2.0 - 1.0);
          N.y = sqrt(max(0.02, 1.0 - dot(N.xz, N.xz)));
          N = normalize(N);
          float shoreDist = (shape.a * 255.0 - 128.0) / 32.0;
          float patches = vnoise(P * 1.7) * 0.6 + vnoise(P * 5.3) * 0.4;

          vec3 picture = satellite(P);
          vec3 calm = mix(texture2D(uMacro, P / uSize, 4.5).rgb, picture, smoothstep(0.0, 1.0, offMap(P)));
          float dryness = splat.a;
          vec3 macro = countryside(picture, calm, mix(uGrass, uArid, smoothstep(0.3, 0.75, dryness)));

          float w0, w1, w2, w3, w4;
          float scar = texture2D(uScars, nuv).r;
          scar = smoothstep(0.12, 0.8, scar + (patches - 0.5) * 0.35 * step(0.01, scar));
          // Dug ground: seams of ore where any is left, spoil round it and where all is gone.
          float dug = smoothstep(0.03, 0.17, tileInfo.g + (patches - 0.5) * 0.1);
          float ore = smoothstep(0.03, 0.3, oreLeft(tileInfo.g) + (patches - 0.5) * 0.12);
          float bare = smoothstep(0.35, 0.9, tileInfo.b);
          float arid = smoothstep(0.36, 0.64, dryness + (patches - 0.5) * 0.45);
          w3 = smoothstep(0.25, 0.7, splat.g + (patches - 0.5) * 0.3);
          // Snow thins out over drifts and tussocks instead of ending at a line.
          float drift = splat.b > 0.0 ? vnoise(P * 0.8 + 11.0) * 0.34 + vnoise(P * 2.6) * 0.3 + vnoise(P * 9.0) * 0.22 + vnoise(P * 27.0) * 0.14 : 0.0;
          float snow = splat.b <= 0.0 ? 0.0 : smoothstep(0.02, 0.66, splat.b * 1.62 - drift * 0.95) * (1.0 - 0.75 * w3 * smoothstep(0.96, 0.8, N.y));
          w4 = smoothstep(0.25, 0.7, splat.r + (patches - 0.5) * 0.4) * (1.0 - w3);
          float soil = smoothstep(0.63, 0.83, vnoise(P * 0.55 + 7.0) * 0.6 + patches * 0.45);
          soil = max(max(soil * 0.8, bare * 0.85), max(dug * (1.0 - ore), scar) * 0.95);
          // Banks of mud, broad on one side and narrow on the other.
          float river = smoothstep(0.08, 0.4, tileInfo.a);
          float mud = river <= 0.0 ? 0.0 : river * smoothstep(mix(0.12, 0.5, vnoise(P * 0.7 + 21.0)), 0.0, shoreDist + (patches - 0.5) * 0.22);
          soil = max(soil, mud);
          snow = max(snow, fallen(N, P));
          snow *= 1.0 - mud * 0.85;
          snow *= (1.0 - scar) * (1.0 - dug * 0.85);
          w4 *= 1.0 - dug;
          w3 = max(w3, ore * 0.95);
          float open = max(0.0, 1.0 - max(w3, w4));
          w1 = open * soil;
          w2 = open * (1.0 - soil) * arid;
          w0 = open * (1.0 - soil) * (1.0 - arid);
          float w0Open = w0;
          float w2Open = w2;

          float peak = 0.0;
          // Its relief moves a weight by this much at most: a layer that even so stays under the strongest one's edge is never seen.
          float least = 0.0;
          ${each(`
            vec4 L# = vec4(0.0);
            vec2 B# = vec2(0.0);
            float sway# = 0.225 * min(1.0, w# * 5.0) * (1.0 - far * 0.6);
            least = max(least, w# - sway#);
          `)}
          ${each(`
            if (w# < 0.02 || w# + sway# <= least - EDGE_BLEND) w# = 0.0;
            else {
              L# = layerTop(#.0, SCALE, MEAN, P, dPx, dPy, far, B#);
              w# += (L#.a - 0.5) * 2.0 * sway#;
              peak = max(peak, w#);
            }
          `)}
          // Rock faces: the same material projected from the sides.
          vec3 rockBump = vec3(B${ROCK_LAYER}.x, 0.0, -B${ROCK_LAYER}.y);
          float wall = smoothstep(0.93, 0.72, N.y);
          if (w${ROCK_LAYER} > 0.0 && wall > 0.0) {
            float s = ${LAYERS[ROCK_LAYER].tiles.toFixed(3)};
            vec3 dx3 = dFdx(vGround) * s;
            vec3 dy3 = dFdy(vGround) * s;
            vec3 q = vGround * s;
            vec2 side = abs(N.xz) + 0.001;
            side = side * side;
            side /= side.x + side.y;
            vec3 cx = textureGrad(uAlbedo, vec3(q.zy, ${ROCK_LAYER}.0), dx3.zy, dy3.zy).rgb;
            vec3 cz = textureGrad(uAlbedo, vec3(q.xy, ${ROCK_LAYER}.0), dx3.xy, dy3.xy).rgb;
            vec3 nx = textureGrad(uRelief, vec3(q.zy, ${ROCK_LAYER}.0), dx3.zy, dy3.zy).rgb;
            vec3 nz = textureGrad(uRelief, vec3(q.xy, ${ROCK_LAYER}.0), dx3.xy, dy3.xy).rgb;
            vec3 face = (cx * side.x + cz * side.y) / ${mean(ROCK_LAYER)};
            L${ROCK_LAYER}.rgb = mix(L${ROCK_LAYER}.rgb, face, wall);
            vec3 faceBump = vec3(0.0, nx.y * 2.0 - 1.0, nx.x * 2.0 - 1.0) * side.x + vec3(nz.x * 2.0 - 1.0, nz.y * 2.0 - 1.0, 0.0) * side.y;
            rockBump = mix(rockBump, faceBump, wall);
          }

          float total = 0.0;
          vec3 color = vec3(0.0);
          vec3 bump = vec3(0.0);
          float rough = 0.0;
          float detailLight = 0.0;
          vec3 base0 = turfColor(macro, uGrass, uArid, dryness);
          vec3 base1 = mix(mix(uGrass, uArid, 0.2 + 0.6 * arid), macro, 0.35) * 0.62;
          vec3 base2 = dustColor(macro, uArid);
          vec3 base3 = mix(uRock, macro, 0.3) * mix(0.55, 1.25, smoothstep(0.25, 0.75, L3.a));
          vec3 base4 = mix(uSand, macro, 0.12);
          vec3 bump0 = vec3(B0.x, 0.0, -B0.y) * 0.85;
          vec3 bump1 = vec3(B1.x, 0.0, -B1.y) * 0.85;
          vec3 bump2 = vec3(B2.x, 0.0, -B2.y) * 0.85;
          vec3 bump3 = rockBump * 1.7;
          vec3 bump4 = vec3(B4.x, 0.0, -B4.y) * 0.45;
          // The layer on top, for the finest grain.
          float top = 0.0;
          ${each(`
            if (w# > 0.0 && w# > peak - EDGE_BLEND) {
              float k = w# - peak + EDGE_BLEND;
              // The photos' own hues stay as small variations around the map's colour.
              float grey = dot(L#.rgb, vec3(0.33));
              if (w# >= peak) top = #.0;
              // What lies deep between the stones and stalks gets less light.
              color += base# * mix(vec3(grey), L#.rgb, #.0 < 0.5 ? 0.6 : 0.8) * (0.72 + 0.56 * L#.a) * k;
              detailLight += grey * k;
              bump += bump# * k;
              rough += ROUGH * k;
              total += k;
            }
          `)}
          color /= total;
          float relief = clamp(dot(bump, bump) / (total * total), 0.0, 1.0);
          bump /= total;
          rough /= total;
          detailLight /= total;
          // Underfoot the photos run out of detail: their own relief once more, much smaller.
          float close = smoothstep(5.5, 1.0, eyeDist);
          if (close > 0.0) {
            vec3 grain = textureGrad(uRelief, vec3(P * GRAIN + 0.13, top), dPx * GRAIN, dPy * GRAIN).rgb;
            color *= mix(1.0, 0.5 + 1.0 * grain.b, 0.8 * close);
            bump += vec3(grain.r * 2.0 - 1.0, 0.0, 1.0 - grain.g * 2.0) * 0.55 * close;
          }
          color *= broadPatches(P);
          // Beyond the single tufts the drifts of grass and the scrub on dry land still show, as tone.
          float thick = thicket(P);
          color *= 1.0 - 0.2 * thick * w0Open;
          float scrub = smoothstep(0.54, 0.7, vnoise(P * 3.3 + 5.0) * 0.6 + vnoise(P * 1.1 + 9.0) * 0.4 + (vnoise(P * 8.3) - 0.5) * 0.3);
          color = mix(color, color * vec3(0.5, 0.56, 0.42), scrub * w2Open * far * 0.75);
          // Layers in the rock.
          if (w3 > 0.0 && wall > 0.0) color *= mix(1.0, 0.7 + 0.58 * vnoise(vec2(vGround.y * 7.0 + vnoise(P * 0.8) * 2.0, 3.7)), wall);
          vec4 use = texture2D(uUse, nuv);
          // Fields: rows of a crop, and the wheel marks of whoever tends them.
          float tilled = smoothstep(0.05, 0.13, use.g + (patches - 0.5) * 0.08) * (1.0 - bare) * (1.0 - dug);
          float paddy = 0.0;
          float faded = 0.0;
          if (tilled > 0.0) {
            int crop = int(use.b * 7.97);
            float turn = use.a * PI;
            vec2 over = vec2(-sin(turn), cos(turn));
            float across = dot(P, over) + (vnoise(P * 1.3) - 0.5) * 0.03;
            float spacing = crop == 2 ? 0.11 : 0.15;
            // Out of sight and from above only its colour is left: pale rows without it are a sheet of corrugated iron.
            faded = tilled * (1.0 - uAtEyeLevel) * (1.0 - uMapped) * (1.0 - smoothstep(0.55, 0.95, tileInfo.r));
            float fine = smoothstep(0.55, 0.16, fwidth(across) / spacing) * (1.0 - 0.85 * faded);
            float phase = across / spacing * 6.2832;
            float ridge = mix(0.5, 0.5 + 0.5 * cos(phase), fine);
            float lane = abs(abs(fract(across / 1.05) - 0.5) * 1.05 - 0.075);
            float tram = smoothstep(0.035 + fwidth(across), 0.012, lane) * step(1.5, float(crop) + 1.5 * step(float(crop), 1.5));
            float tone = 0.82 + 0.36 * vnoise(P * 0.35 + 40.0) + 0.16 * (patches - 0.5);
            vec3 earth = mix(vec3(0.115, 0.074, 0.043), uArid * 0.62, 0.45 * arid + 0.15) * mix(0.72, 1.18, ridge);
            vec3 plants = crop == 0 ? vec3(0.43, 0.3, 0.095) * mix(0.8, 1.08, ridge)
              : crop == 1 ? mix(earth, vec3(0.062, 0.135, 0.022), smoothstep(0.3, 0.62, ridge + (patches - 0.5) * 0.35))
              : crop == 2 ? earth
              : crop == 3 ? mix(vec3(0.1, 0.17, 0.02), vec3(0.6, 0.47, 0.018), smoothstep(0.2, 0.6, 0.55 + (vnoise(P * 9.0) - 0.5) * (1.0 - far)))
              : crop == 4 ? mix(vec3(0.045, 0.048, 0.03), vec3(0.085, 0.2, 0.026), smoothstep(0.4, 0.7, ridge * 0.75 + patches * 0.35))
              : mix(earth * 1.25, mix(uGrass, uArid, 0.55), 0.55 * smoothstep(0.3, 0.7, patches));
            plants = mix(plants, earth * 0.85, tram * (crop == 4 ? 0.0 : mix(0.7, 0.3, far)));
            color = mix(color, plants * tone * mix(1.0, detailLight, 0.65), tilled);
            float stir = crop == 2 ? 0.75 : crop == 4 ? 0.0 : 0.4;
            bump += vec3(over.x, 0.0, over.y) * sin(phase) * stir * fine * tilled;
            // A paddy is water between low banks.
            paddy = crop == 4 ? smoothstep(0.14, 0.24, use.g) * tilled * smoothstep(0.75, 0.45, ridge * fine + patches * 0.3) : 0.0;
          }
          // Roads, broken at the edges and marked by wheels.
          float middle = (1.0 - use.r) * 2.5;
          float road = smoothstep(1.1, 0.86, middle + (patches - 0.5) * mix(0.55, 0.25, step(1.5, uPaving))) * (1.0 - bare) * (1.0 - ore);
          if (road > 0.0) {
            float wheels = smoothstep(0.3, 0.08, abs(middle - 0.52) + (patches - 0.5) * 0.12);
            vec3 dirt = mix(mix(vec3(0.2, 0.15, 0.095), uArid, 0.25 + 0.5 * arid), macro, 0.12);
            vec3 way = dirt * mix(1.0, detailLight, 0.7) * mix(1.12, 0.72, wheels);
            if (uPaving < 1.5) {
              // Trodden stones, thrown to the sides and pressed into the wheel ruts.
              vec2 stoneBump;
              vec4 stones = layerTop(1.0, ROADSTONE, ${mean(1)}, P, dPx, dPy, far, stoneBump);
              float loose = 1.0 - 0.45 * wheels;
              vec3 gravel = mix(dirt * 0.9, vec3(0.2, 0.184, 0.158), uPaving * 0.7);
              way = gravel * mix(vec3(1.0), stones.rgb * stones.rgb, 0.5 + 0.25 * loose) * (0.62 + 0.76 * stones.a) * mix(1.14, 0.7, wheels);
              bump = mix(bump, vec3(stoneBump.x, 0.0, -stoneBump.y) * loose * 1.1, road);
              if (far < 1.0) {
                vec2 t = 1.0 / uNodes;
                vec2 rise = vec2(texture2D(uUse, nuv + vec2(t.x, 0.0)).r - texture2D(uUse, nuv - vec2(t.x, 0.0)).r, texture2D(uUse, nuv + vec2(0.0, t.y)).r - texture2D(uUse, nuv - vec2(0.0, t.y)).r);
                // The sides of the ruts.
                float side = clamp((0.52 - middle) * 5.0, -1.0, 1.0) * wheels * 4.0 * (1.0 - wheels) * (1.0 - far);
                bump += vec3(rise.x, 0.0, rise.y) / max(length(rise), 0.02) * side * 0.5 * road;
              }
            }
            if (uPaving > 1.5) {
              float near = smoothstep(22.0, 6.0, eyeDist);
              float tar = 0.062 + 0.02 * vnoise(P * 2.1) + 0.022 * wheels + 0.02 * (vnoise(P * 90.0) - 0.5) * near;
              float gap = crackle(P * 3.1 + patches * 0.7);
              tar *= mix(1.0, mix(0.45, 1.0, smoothstep(0.0, 0.05, gap)), near * smoothstep(0.5, 0.62, vnoise(P * 0.8 + 90.0)));
              // Mended with darker squares, and dust blown in from the sides.
              tar *= 1.0 - 0.3 * step(0.86, hash12(floor(P * 1.7)));
              float dust = smoothstep(0.62, 1.0, middle + (patches - 0.5) * 0.5);
              way = mix(vec3(tar, tar * 1.01, tar * 1.03), way, max(dust, 0.12));
              rough = mix(rough, 0.82, road);
            }
            else if (middle < 0.3) way = mix(way, mix(uGrass, uArid, arid) * detailLight, 0.6 * smoothstep(0.24, 0.05, middle) * smoothstep(0.4, 0.62, patches));
            color = mix(color, way, road);
            bump *= 1.0 - 0.6 * road * step(1.5, uPaving);
            paddy *= 1.0 - road;
          }
          // Snow lies over all of it: thin where the ground shows through, deep where it is smooth.
          // Traffic and furrows wear through what has just fallen.
          snow *= 1.0 - uFallen * max(0.42 * road, 0.3 * tilled);
          if (snow > 0.01) {
            vec2 snowBump;
            vec4 grain = layerTop(${SNOW_LAYER}.0, ${snowLayer.tiles.toFixed(3)}, ${mean(SNOW_LAYER)}, P, dPx, dPy, far, snowBump);
            float cover = snow * smoothstep(0.0, 0.5, snow * 1.4 - 0.35 * dot(color, vec3(1.0)) + (grain.a - 0.5) * 0.3 * (1.0 - far));
            vec3 pack = mix(vec3(0.56, 0.63, 0.75), vec3(0.76, 0.79, 0.84), smoothstep(0.2, 0.8, vnoise(P * 0.45 + 5.0) * 0.6 + patches * 0.4));
            color = mix(color, pack * mix(vec3(1.0), grain.rgb, 0.35), cover);
            bump = mix(bump, vec3(snowBump.x, 0.0, -snowBump.y) * 0.45, cover);
            rough = mix(rough, ${snowLayer.roughness.toFixed(3)}, cover);
            snow = cover;
          }
          // Open seams: bands of dark and rusty rock with threads of gold, wider from afar so the field still shines.
          float gold = 0.0;
          if (dug > 0.01) {
            vec3 spoil = vec3(0.17, 0.105, 0.055) * (0.55 + 0.7 * patches) * (0.7 + 0.6 * vnoise(P * 19.0));
            float worn = max(mix(detailLight, detailLight * detailLight, 0.6 * (1.0 - far)), 0.22);
            color = mix(color, spoil * worn, dug * 0.85);
            vec2 warp = vec2(vnoise(P * 0.7 + 3.0), vnoise(P * 0.7 + 29.0)) * 1.5;
            vec4 rock = seam((P.x * 0.72 + P.y * 0.42 + warp.x) * 0.55 + vGround.y * 1.4, vec2(P.y * 0.86 - P.x * 0.5, P.x * 0.86 + P.y * 0.5 + warp.x * 0.6), 0.035 * far);
            // Benches break off in dark faces.
            float face = smoothstep(0.985, 0.9, N.y);
            color = mix(color, rock.rgb * worn * mix(1.3, 0.7, face), ore * 0.92);
            gold = rock.a * ore;
            color = mix(color, vec3(1.0, 0.54, 0.11) * (0.75 + 0.5 * vnoise(P * 41.0)), gold * mix(0.85, 1.0, far));
            // Fallen ore between the ledges.
            float crumbs = smoothstep(0.84, 0.95, vnoise(P * 190.0)) * ore * smoothstep(9.0, 2.0, eyeDist) * smoothstep(0.45, 0.75, vnoise(P * 2.3 + 61.0));
            gold = max(gold, crumbs * 0.8);
            color = mix(color, vec3(0.8, 0.42, 0.09), crumbs * 0.6);
          }
          // Plates of dried mud in dry country.
          float cracked = arid * open * (1.0 - soil) * smoothstep(0.95, 0.985, N.y) * smoothstep(16.0, 6.0, eyeDist);
          if (cracked > 0.01) cracked *= smoothstep(0.56, 0.7, vnoise(P * 0.31 + 53.0) * 0.8 + patches * 0.2);
          if (cracked > 0.01) {
            float edge = min(crackle(P * 8.0 + patches * 0.9), crackle(P * 21.0) * 1.8 + 0.05) + (vnoise(P * 47.0) - 0.5) * 0.05;
            color *= mix(1.0, mix(0.42, 1.06, smoothstep(0.015, 0.075, edge)), cracked);
            bump *= 1.0 - 0.5 * cracked;
          }
          // Burnt earth of a blast.
          if (scar > 0.0) {
            vec3 char3 = mix(vec3(0.075, 0.058, 0.042), vec3(0.017, 0.015, 0.014), smoothstep(0.3, 0.95, scar + (patches - 0.5) * 0.5));
            color = mix(color, char3 * (0.55 + 0.9 * vnoise(P * 15.0)) * max(detailLight, 0.4), scar * 0.9);
          }
          // Rain stands in the hollows of bare, level ground where the country is green.
          float damp = smoothstep(0.55, 0.3, dryness) * max(soil * (1.0 - ore), dug * 0.8) * smoothstep(0.988, 0.997, N.y) * (1.0 - mud);
          float hollow = damp > 0.0 ? vnoise(P * 1.15 + 71.0) * 0.72 + vnoise(P * 4.1 + 9.0) * 0.28 : 0.0;
          float puddle = max(damp * (1.0 - 0.7 * tilled) * smoothstep(0.6, 0.66, hollow - relief * 0.05), paddy) * (1.0 - snow);
          float moist = damp * smoothstep(0.48, 0.64, hollow);
          color *= (1.0 - 0.4 * moist) * (1.0 - 0.45 * puddle);
          bump *= 1.0 - puddle;
          rough = mix(mix(rough, 0.6, moist * 0.7), 0.05, puddle);
          // Wet strand and seabed.
          float wet = smoothstep(mix(0.24, 0.1, river), 0.02, shoreDist);
          color *= 1.0 - 0.5 * wet;
          // Wet gravel is dull between the stones; only sand and mud shine.
          float gravel = river * smoothstep(0.1, 0.5, splat.g);
          rough = mix(rough, mix(0.34, 0.78, gravel), wet * 0.8);
          bump *= 1.0 - 0.7 * gravel;
          color = mix(color, macro * (0.7 + 0.3 * color / max(macro, vec3(0.02))), smoothstep(45.0, 170.0, eyeDist) * 0.6 * open * (1.0 - snow) * (1.0 - 0.8 * max(tilled, road)));
          float openness = shape.b;
          diffuseColor.rgb = color * mix(0.45, 1.0, openness);
        `,
        roughnessmap_fragment: 'float roughnessFactor = clamp(mix(rough, 0.32, gold), 0.04, 1.0);',
        metalnessmap_fragment: 'float metalnessFactor = gold * 0.7;',
        emissivemap_fragment: /* glsl */ `
          if (gold > 0.01) {
            float glint = pow(max(0.0, sin(hash12(floor(P * 34.0)) * 40.0 + dot(normalize(vViewPosition), vec3(31.0, 23.0, 17.0)) + uTime * 0.5)), 30.0);
            totalEmissiveRadiance += vec3(1.0, 0.6, 0.16) * gold * (glint * 1.3 * (1.0 - far) + 0.05 + 0.06 * far) * (0.2 + 0.8 * uDaylight);
          }
        `,
        normal_fragment_begin: /* glsl */ `
          vec3 groundNormal = normalize(N + bump * mix(1.0, 0.45, far));
          vec3 normal = normalize((viewMatrix * vec4(groundNormal, 0.0)).xyz);
          vec3 nonPerturbedNormal = normalize((viewMatrix * vec4(N, 0.0)).xyz);
        `,
        normal_fragment_maps: '',
        // Dull ground turns grey towards the horizon with a full mirror edge; only what is wet or icy keeps one.
        lights_physical_fragment: '@\nmaterial.specularF90 = mix(0.22, 1.0, max(max(puddle, wet), max(snow, gold)));',
        aomap_fragment: /* glsl */ `
          reflectedLight.indirectDiffuse *= openness;
          // Snow in the shade takes the colour of the sky.
          reflectedLight.indirectDiffuse *= mix(vec3(1.0), vec3(0.66, 0.86, 1.3), snow);
          reflectedLight.indirectSpecular *= openness * openness;
        `,
        opaque_fragment: /* glsl */ `
          // Where sight ends the shade is ragged, as over the sea.
          float veil = uMapped * (vnoise(P * 0.55) - 0.5) * 0.3 + uMapped * (vnoise(P * 1.9) - 0.5) * 0.16;
          float seenHere = tileInfo.r + veil * smoothstep(0.5, 0.62, tileInfo.r) * smoothstep(1.0, 0.88, tileInfo.r);
          // The fog takes most of a colour: a field brings more of it, and less light, so that it stays a field.
          if (faded > 0.0) outgoingLight = mix(outgoingLight, max(mix(vec3(dot(outgoingLight, vec3(0.2126, 0.7152, 0.0722))), outgoingLight, 2.2) * 0.6, 0.0), faded);
          outgoingLight = fogOfWar(foreign(outgoingLight, P), seenHere, P);
          @
        `,
      },
    }),
  );
  return material;
}

