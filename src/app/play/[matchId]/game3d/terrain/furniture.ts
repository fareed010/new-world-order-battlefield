/**
 * Villages, farm walls, bales, power lines and wrecks. All of one part of the map is one mesh; what has
 * fallen, and how high each thing stands, is in a small texture the shader looks up by the thing's number.
 */

import { DataTexture, DoubleSide, FloatType, Group, Mesh, MeshDepthMaterial, MeshStandardMaterial, NearestFilter, Sphere, Vector3, type BufferGeometry } from 'three';
import { Terrain as Tile } from '@/engine';
import type { Frame, Quality } from '../contract';
import { GLAZING_GLSL } from '../glazing';
import type { Cover } from './cover';
import { NODES_PER_TILE, PAD, type Heightfield, type NodeArea } from './heightfield';
import { POLE_ARMS, POLE_HEIGHT, bale, barn, bound, house, landmark, pole, wreck } from './homeModels';
import type { Living } from './living';
import { Mason } from './masonry';
import { noise2, randomFrom } from './noise';
import { along, edges, opensTo, type Country } from './places';
import { Solids } from './solids';
import { GROUND_GLSL, MATT_GLSL, NOISE_GLSL, SNOW_GLSL, TILE_GLSL, patchMaterial, patchShader, type SharedUniforms } from './shading';
import type { TileTexture } from './tileTexture';

/** Tiles along one side of a part of the map drawn as one mesh. */
const PART = 32;
const ROW = 64;
/** How near a vehicle must pass to a thing to flatten it, beyond the thing's own half width. */
const TRACKS = 0.2;
/** How far fine shapes are drawn, and how far anything throws a shadow. */
const FINE: Readonly<Record<Quality, number>> = { low: 9, medium: 20, high: 34 };
const SHADED: Readonly<Record<Quality, number>> = { low: 25, medium: 60, high: 110 };

interface Thing {
  x: number;
  z: number;
  /** Half its width; 0 = nothing on the ground brings it down. */
  half: number;
}
interface Part {
  mesh: Mesh<BufferGeometry, MeshStandardMaterial>;
  large: number;
  all: number;
  sphere: Sphere;
}

export class Furniture {
  readonly object = new Group();
  private readonly things: Thing[] = [];
  private readonly solids = new Solids();
  /** Per thing: height of its foot, time it fell (-1 = standing), direction it fell, 1 = gone. */
  private readonly state: Float32Array;
  private readonly texture: DataTexture;
  private readonly byTile = new Map<number, number[]>();
  private readonly parts: Part[] = [];
  private readonly material: MeshStandardMaterial;
  private readonly depth: MeshDepthMaterial;
  private readonly fine: number;
  private readonly shaded: number;
  private first = true;

  constructor(private readonly field: Heightfield, cover: Cover, living: Living, country: Country, private readonly shared: SharedUniforms, quality: Quality, seed: number) {
    this.fine = FINE[quality];
    this.shaded = SHADED[quality];
    const masons = this.furnish(cover, living, country, seed);
    const rows = Math.max(1, Math.ceil(this.things.length / ROW));
    this.state = new Float32Array(ROW * rows * 4);
    this.things.forEach((t, id) => {
      this.state.set([this.foot(t), -1, 0, 0], id * 4);
      const tile = this.tileOf(t.x, t.z);
      const list = this.byTile.get(tile);
      if (list) list.push(id);
      else this.byTile.set(tile, [id]);
    });
    this.texture = new DataTexture(this.state, ROW, rows, undefined, FloatType);
    this.texture.magFilter = this.texture.minFilter = NearestFilter;
    this.texture.needsUpdate = true;
    const uniforms = { ...shared, uThings: { value: this.texture } };
    this.material = homeMaterial(uniforms);
    this.depth = new MeshDepthMaterial({ side: DoubleSide });
    patchMaterial(this.depth, 'home-depth', (shader) => patchShader(shader, uniforms, { vertexHead: `${TILE_GLSL}\n${THING_GLSL}`, vertex: { begin_vertex: 'vec3 transformed = standing(position, step(7.5, look.x) * step(look.x, 8.4));' } }));
    for (const [key, mason] of masons) {
      const built = mason.build();
      if (!built) continue;
      const mesh = new Mesh(built.geometry, this.material);
      mesh.customDepthMaterial = this.depth;
      const [px, pz] = [key % 100, Math.floor(key / 100)];
      const centre = new Vector3((px + 0.5) * PART, 0, (pz + 0.5) * PART);
      let [low, high] = [Infinity, -Infinity];
      for (const t of this.things) {
        if (this.partOf(t.x, t.z) !== key) continue;
        const y = field.heightAt(t.x, t.z);
        low = Math.min(low, y);
        high = Math.max(high, y + 1.8);
      }
      centre.y = (low + high) / 2;
      const sphere = new Sphere(centre, Math.hypot(PART * 0.75, (high - low) / 2));
      built.geometry.boundingSphere = sphere;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      // Shutters, steps and poles' caps are lost in a shadow.
      const { drawRange } = built.geometry;
      let shown = 0;
      mesh.onBeforeShadow = () => {
        shown = drawRange.count;
        built.geometry.setDrawRange(0, built.large);
      };
      mesh.onAfterShadow = () => built.geometry.setDrawRange(0, shown);
      this.object.add(mesh);
      this.parts.push({ mesh, large: built.large, all: built.geometry.index!.count, sphere });
    }
  }

  private tileOf(x: number, z: number): number {
    return Math.floor(z) * this.field.grid.width + Math.floor(x);
  }
  private partOf(x: number, z: number): number {
    return Math.floor(x / PART) + Math.floor(z / PART) * 100;
  }

  /** Houses stand on the mean height under them; the rest on the ground at its middle. */
  private foot({ x, z, half }: Thing): number {
    const { field } = this;
    if (half) return field.heightAt(x, z);
    return (field.heightAt(x - 0.3, z - 0.25) + field.heightAt(x + 0.3, z - 0.25) + field.heightAt(x - 0.3, z + 0.25) + field.heightAt(x + 0.3, z + 0.25)) / 4 + 0.03;
  }

  private furnish(cover: Cover, living: Living, country: Country, seed: number): Map<number, Mason> {
    const { homes, roads, fields, use } = country;
    const { field, things } = this;
    const { width, height, tiles, spawns } = field.grid;
    const roll = randomFrom(seed + 701);
    const masons = new Map<number, Mason>();
    const node = (x: number, z: number) => (Math.round((z + PAD) * NODES_PER_TILE) * field.nx + Math.round((x + PAD) * NODES_PER_TILE)) * 4;
    const snowy = (x: number, z: number) => cover.splat[node(x, z) + 2] > 110;
    const place = (x: number, z: number, yaw: number, half: number, fall: 'topple' | 'flatten' | 'collapse'): Mason => {
      const key = this.partOf(x, z);
      let mason = masons.get(key);
      if (!mason) masons.set(key, (mason = new Mason(this.solids)));
      // A pole is too thin to stand in anybody's way.
      if (fall !== 'topple') this.solids.begin(things.length, x, z, yaw);
      mason.begin(things.length, x, z, yaw, fall, roll());
      things.push({ x, z, half });
      return mason;
    };
    const border = (x: number, z: number, yaw: number, kind: Living['bounds']) => {
      const m = place(x, z, yaw, 0.2, 'flatten');
      const [dx, dz] = [Math.cos(yaw) * 0.25, Math.sin(yaw) * 0.25];
      m.snowy = snowy(x, z);
      m.climb = (field.heightAt(x + dx, z + dz) - field.heightAt(x - dx, z - dz)) * 2;
      bound(m, kind, 0.5, roll);
    };
    const open = (x: number, z: number) => {
      const [tx, tz] = [Math.floor(x), Math.floor(z)];
      if (tx < 1 || tz < 1 || tx >= width - 1 || tz >= height - 1) return false;
      const i = tz * width + tx;
      return tiles[i] === Tile.Grass && !homes.built[i] && field.shore[node(x, z) / 4] > 0.3 && !spawns.some((s) => Math.hypot(s.x + 0.5 - x, s.y + 0.5 - z) < 6);
    };

    for (const village of homes.villages) {
      const heading = Math.floor(roll() * 4);
      const chief = village.length >= 3 ? village[Math.floor(roll() * village.length)] : -1;
      for (const i of village) {
        const [x, z] = [(i % width) + 0.5, Math.floor(i / width) + 0.5];
        // A house turns its front to a road or to open ground, not to its neighbour.
        let turn = heading;
        for (let k = 0, best = Infinity; k < 4; k++) {
          const a = ((heading + k) * Math.PI) / 2;
          const [dx, dz] = [Math.round(-Math.sin(a)), Math.round(Math.cos(a))];
          const facing = homes.built[i + dx + dz * width] ? 5 : 1 - use[node(x + dx * 0.9, z + dz * 0.9)] / 255;
          if (facing < best) [turn, best] = [heading + k, facing];
        }
        const yaw = (turn * Math.PI) / 2 + (roll() - 0.5) * 0.2;
        const m = place(x + (roll() - 0.5) * 0.06, z + (roll() - 0.5) * 0.06, yaw, 0, 'collapse');
        m.snowy = snowy(x, z);
        const kind = roll();
        if (i === chief) landmark(m, living, roll);
        else if (kind < 0.16) barn(m, living, roll);
        else house(m, living, roll);
        // The yard ends where the open tiles begin.
        const fence = living.bounds === 'none' || living.bounds === 'hedge' ? (living.bounds === 'none' ? 'mud' : 'fence') : living.bounds;
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (homes.built[i + dx + dz * width] || opensTo(country, field, i, dx, dz) || roll() < 0.15) continue;
          for (const k of [-0.25, 0.25]) {
            if (roll() < 0.2) continue;
            const [bx, bz] = [x + dx * 0.485 + dz * k, z + dz * 0.485 + dx * k];
            border(bx, bz, dx ? Math.PI / 2 : 0, fence);
          }
        }
      }
    }

    const fenced = living.bounds !== 'none' && living.bounds !== 'hedge';
    for (const f of fields) {
      if (fenced && !f.round && roll() < 0.75) {
        for (const e of edges(f, 0.5, 0.1)) {
          // Gates, gaps and stretches that are gone.
          if (!open(e.x, e.z) || use[node(e.x, e.z)] > 90 || use[node(e.x, e.z) + 1] > 60 || noise2(e.x * 0.7, e.z * 0.7, seed + 83) > 0.3) continue;
          border(e.x, e.z, e.heading, living.bounds);
        }
      }
      if (f.crop !== 0 && f.crop !== 5) continue;
      const [c, s] = [Math.cos(f.angle), Math.sin(f.angle)];
      if (roll() < 0.45) continue;
      for (let n = Math.round(f.long * f.wide * 1.1); n > 0; n--) {
        const [a, b] = [(roll() * 1.6 - 0.8) * f.long * (f.round ? 0.65 : 1), (Math.round(roll() * 3) / 3 - 0.5) * 1.5 * f.wide * (f.round ? 0.65 : 1)];
        const [x, z] = [f.x + c * a - s * b, f.z + s * a + c * b];
        if (open(x, z)) bale(place(x, z, f.angle + (roll() - 0.5) * 0.7, 0.09, 'flatten'), roll);
      }
    }

    for (const r of roads) {
      if (!r.main) continue;
      let since = 0;
      let last: { x: number; z: number; id: number; yaw: number } | null = null;
      for (const p of along(r.line, 0.2)) {
        since += 0.2;
        // Now and then something burnt out at the roadside.
        if (roll() < 0.006) {
          const side = roll() < 0.5 ? -1 : 1;
          const off = 0.3 + roll() * 0.25;
          const [x, z] = [p.x - Math.sin(p.heading) * off * side, p.z + Math.cos(p.heading) * off * side];
          if (open(x, z)) wreck(place(x, z, p.heading + (roll() - 0.5) * 1.6, 0.15, 'flatten'), roll);
        }
        if (since < 2.3) continue;
        const [x, z] = [p.x - Math.sin(p.heading) * 0.62, p.z + Math.cos(p.heading) * 0.62];
        if (!open(x, z) || use[node(x, z)] > 110) {
          if (since > 3.4) last = null;
          continue;
        }
        since = 0;
        const id = things.length;
        const mason = place(x, z, p.heading, 0.05, 'topple');
        pole(mason);
        if (last && Math.hypot(x - last.x, z - last.z) < 3.8) {
          const [cos, sin] = [Math.cos(last.yaw), Math.sin(last.yaw)];
          const [cos2, sin2] = [Math.cos(p.heading), Math.sin(p.heading)];
          for (const arm of POLE_ARMS) {
            // The wire belongs to the pole it starts from.
            const [ax, az] = [-sin * arm, cos * arm];
            const [bx, bz] = [x - sin2 * arm - last.x, z + cos2 * arm - last.z];
            mason.begin(last.id, last.x, last.z, last.yaw, 'topple', 0);
            mason.wire(0, POLE_HEIGHT + 0.012, arm, bx - ax, bz - az, id, [0.02, 0.02, 0.02]);
          }
        }
        last = { x, z, id, yaw: p.heading };
      }
    }
    return masons;
  }

  /** Y of the top of the house, wall or wreck at a point; -Infinity where nothing stands. */
  topAt(x: number, z: number): number {
    const { state } = this;
    const { width } = this.field.grid;
    const tile = this.tileOf(x, z);
    let top = -Infinity;
    // Every thing reaches less than a tile from its middle.
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        const list = this.byTile.get(tile + dx + dz * width);
        if (!list) continue;
        for (let k = 0; k < list.length; k++) {
          const p = list[k] * 4;
          if (state[p + 3]) continue;
          const over = this.solids.over(list[k], x, z, state[p + 1] >= 0);
          if (over) top = Math.max(top, state[p] + over);
        }
      }
    return top;
  }

  settle({ i0, j0, i1, j1 }: NodeArea): void {
    const { field, state } = this;
    const [x0, z0, x1, z1] = [field.nodeX(i0) - 1, field.nodeX(j0) - 1, field.nodeX(i1) + 1, field.nodeX(j1) + 1];
    this.things.forEach((t, id) => {
      if (t.x < x0 || t.x > x1 || t.z < z0 || t.z > z1) return;
      state[id * 4] = this.foot(t);
      this.texture.needsUpdate = true;
    });
  }

  /** Walls and poles near the middle are gone, everything further out comes down, houses too. */
  blast(x: number, z: number, radius: number): void {
    this.things.forEach((t, id) => {
      const d = Math.hypot(t.x - x, t.z - z);
      if (d < radius * 0.6 && t.half) this.state[id * 4 + 3] = 1;
      else if (d < radius * (t.half ? 1.9 : 1.6)) this.bringDown(id, x, z);
      else return;
      this.texture.needsUpdate = true;
    });
  }

  private bringDown(id: number, x: number, z: number): void {
    const p = id * 4;
    if (this.state[p + 1] >= 0) return;
    const t = this.things[id];
    this.state[p + 1] = this.first ? 0 : this.shared.uTime.value;
    this.state[p + 2] = Math.atan2(t.z - z, t.x - x);
    this.texture.needsUpdate = true;
  }

  update(frame: Frame, tiles: TileTexture, buildingsAppeared: boolean): void {
    const { state, things, field } = this;
    if (buildingsAppeared) {
      things.forEach((t, id) => {
        if (!t.half || state[id * 4 + 3]) return;
        const reach = t.half + 0.05;
        for (const [dx, dz] of [[-reach, -reach], [reach, -reach], [-reach, reach], [reach, reach]])
          if (tiles.cleared[this.tileOf(t.x + dx, t.z + dz)]) {
            state[id * 4 + 3] = 1;
            this.texture.needsUpdate = true;
          }
      });
    }
    const { width } = field.grid;
    for (let i = 0; i < frame.units.length; i++) {
      const u = frame.units[i];
      if (u.category !== 'vehicle' || u.layer === 'air') continue;
      const x = (u.prevX + (u.x - u.prevX) * frame.alpha) / 256;
      const z = (u.prevY + (u.y - u.prevY) * frame.alpha) / 256;
      const tile = this.tileOf(x, z);
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          const list = this.byTile.get(tile + dx + dz * width);
          if (!list) continue;
          for (let k = 0; k < list.length; k++) {
            const t = things[list[k]];
            if (t.half && Math.hypot(t.x - x, t.z - z) < TRACKS + t.half) this.bringDown(list[k], x, z);
          }
        }
    }
    this.first = false;
    for (const part of this.parts) {
      const away = part.sphere.center.distanceTo(frame.camera.position) - part.sphere.radius;
      part.mesh.geometry.setDrawRange(0, away < this.fine ? part.all : part.large);
      part.mesh.castShadow = away < this.shaded;
    }
  }

  dispose(): void {
    for (const p of this.parts) p.mesh.geometry.dispose();
    this.material.dispose();
    this.depth.dispose();
    this.texture.dispose();
  }
}

/** Where a vertex of a thing is now: `standing` puts it in the world, on its feet or fallen. */
const THING_GLSL = /* glsl */ `
attribute vec4 base;
attribute vec4 face;
attribute vec2 look;
uniform sampler2D uThings;
${GROUND_GLSL}
vec4 thing(float id) { int k = int(id + 0.5); return texelFetch(uThings, ivec2(k % ${ROW}, k / ${ROW}), 0); }
float jitter(vec3 p) { return fract(sin(dot(floor(p * 200.0 + 0.5), vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
vec3 standing(vec3 p, float wire) {
  vec4 s = thing(base.z);
  float shown = step(0.08, tileData(base.xy).r) * (1.0 - s.w);
  vec3 v = p;
  if (wire > 0.5) {
    vec4 mate = thing(face.w);
    vec3 way = p + vec3(base.x, 0.0, base.y) - cameraPosition;
    way.y += s.x;
    float broad = max(0.0045, length(way) * 0.00042);
    v.xz += face.xy * broad;
    v.y += (mate.x - s.x) * face.z;
    float cut = max(s.y, mate.y);
    // A wire comes down with either of its poles.
    if (cut >= 0.0) v.y = mix(v.y, ground(v.xz + base.xy) - s.x + 0.012, smoothstep(0.0, 1.0, clamp((uTime - cut) / 0.7, 0.0, 1.0)));
    shown *= 1.0 - mate.w;
  } else if (s.y >= 0.0) {
    float t = uTime - s.y;
    if (base.w < 0.5) {
      float k = clamp(t / 0.8, 0.0, 1.0);
      float a = 1.5 * k * k;
      vec2 d = vec2(cos(s.z), sin(s.z));
      float side = dot(v.xz, d);
      v = vec3(v.xz + d * (side * cos(a) + v.y * sin(a) - side), v.y * cos(a) - side * sin(a)).xzy;
    } else if (base.w < 1.5) {
      float k = smoothstep(0.0, 0.3, t);
      float r = jitter(p);
      v.y = mix(v.y, max(v.y * 0.14, 0.0) + 0.022 * r, k);
      v.xz *= 1.0 + 0.16 * k * r;
      v.xz += vec2(cos(s.z), sin(s.z)) * 0.05 * k * r;
    } else {
      // A house drops into itself, the top last.
      float r = jitter(p);
      float k = smoothstep(0.0, 1.0, clamp((t - 0.25 * r) / 1.1, 0.0, 1.0));
      v.y = v.y < 0.05 ? v.y : mix(v.y, 0.02 + 0.15 * r * r + 0.07 * v.y, k * k);
      v.xz *= 1.0 + (0.22 * r - 0.14) * k;
    }
  }
  return v * shown + vec3(base.x, s.x, base.y);
}
`;

function homeMaterial(uniforms: SharedUniforms): MeshStandardMaterial {
  const material = new MeshStandardMaterial({ roughness: 0.9, metalness: 0, side: DoubleSide });
  patchMaterial(material, 'home', (shader) =>
    patchShader(shader, uniforms, {
      vertexHead: `${TILE_GLSL}\n${THING_GLSL}\nattribute vec3 tint;\nattribute vec4 rim;\nvarying vec4 vRim;\nvarying vec3 vOut;\nvarying vec4 vWhere;\nvarying vec3 vTint;\nvarying vec4 vFace;\nvarying vec4 vLook;\nvarying vec3 vOwn;\nvarying vec2 vAt;`,
      vertex: {
        begin_vertex: /* glsl */ `
          vec3 transformed = standing(position, step(7.5, look.x) * step(look.x, 8.4));
          vTint = tint;
          vFace = face;
          vRim = rim;
          vOut = normal;
          vOwn = position;
          vAt = base.xy;
          // Walls and fences go or stay by the length, houses by the point.
          vWhere = vec4(transformed, base.w > 1.5 || look.x > 7.5 && look.x < 8.4 ? 1.0 : wallLeft(vec3(base.x, thing(base.z).x + 0.1, base.y), 0.3));
          vLook = vec4(look, tileData(base.xy).r, step(0.0, thing(base.z).y) * step(1.5, base.w));
        `,
      },
      fragmentHead: /* glsl */ `
        varying vec4 vWhere;
        varying vec3 vTint;
        varying vec4 vFace;
        varying vec4 vLook;
        varying vec3 vOwn;
        varying vec2 vAt;
        varying vec4 vRim;
        varying vec3 vOut;
        uniform vec3 uSun;
        ${TILE_GLSL}
        ${NOISE_GLSL}
        ${SNOW_GLSL}
        ${GLAZING_GLSL}
        // 1 inside a box, 0 outside, with soft edges as wide as a pixel.
        float box(vec2 p, vec2 half2, vec2 px) { vec2 d = smoothstep(half2 + px, half2 - px, abs(p)); return d.x * d.y; }
      `,
      fragment: {
        map_fragment: /* glsl */ `
          if (min(vWhere.w, vLook.x < 7.5 || vLook.x > 8.4 ? wallLeft(vWhere.xyz, 0.12) : 1.0) < sieve()) discard;
          int finish = int(vLook.x + 0.01);
          bool snowy = fract(vLook.x * 2.0 + 0.01) > 0.4;
          vec2 uv2 = vFace.xy;
          vec2 px = fwidth(uv2) * 0.5 + 0.0005;
          float eyeAway = length(vViewPosition);
          float close2 = smoothstep(14.0, 4.0, eyeAway);
          float own2 = vLook.y;
          vec3 facing2 = normalize(vOut) * (gl_FrontFacing ? 1.0 : -1.0);
          bool upright2 = abs(facing2.y) < 0.3;
          // From the edges of the face: sideways, and down from its top.
          float corner = vRim.z - abs(vRim.x);
          float top = vRim.w - vRim.y;
          float coarse = vnoise(uv2 * vec2(9.0, 5.0) + own2 * 60.0);
          float grain2 = vnoise(uv2 * 37.0 + own2 * 20.0);
          float stain = coarse * 0.6 + grain2 * 0.4;
          vec3 hue = vTint * (0.86 + 0.28 * stain);
          float rough2 = 0.92;
          float metal2 = 0.0;
          vec3 lit = vec3(0.0);
          float glass2 = 0.0;
          // Height of the surface over its flat face, in tiles: joints, boards and frames catch the light by it.
          float rise = 0.0;
          if (finish == 1 || finish == 2 || finish == 3) {
            vec3 trim = mix(vec3(0.5, 0.48, 0.44), hue, 0.35);
            float course = floor(uv2.y / 0.014);
            vec2 brick = vec2(uv2.x / 0.036 + 0.5 * mod(course, 2.0), uv2.y / 0.014);
            vec2 b = abs(fract(brick) - 0.5);
            float seen = smoothstep(0.75, 0.2, fwidth(uv2.y) / 0.014);
            float mortar = max(smoothstep(0.42, 0.47, b.x), smoothstep(0.34, 0.42, b.y));
            // How far the parts of a wall that stand out keep its dirt off.
            float raised = 0.0;
            if (finish == 2) {
              float batch = hash12(floor(brick) + 3.0);
              hue *= mix(1.0, 0.72 + 0.56 * batch, 0.35 + 0.65 * seen);
              hue = mix(hue, hue * vec3(0.55, 0.6, 0.72), step(0.9, batch) * seen);
              hue = mix(hue, vec3(0.3, 0.27, 0.23), mortar * seen * 0.55);
              rise -= 0.0007 * mortar * seen;
            } else if (finish == 3) {
              float board = uv2.y / 0.034;
              float lap = fract(board);
              float end = floor(uv2.x * 2.2 + 7.0 * hash12(vec2(floor(board), 9.0)));
              hue *= 0.84 + 0.26 * hash12(vec2(floor(board), 5.0 + end));
              hue *= mix(1.0, smoothstep(0.0, 0.16, lap) * 0.5 + 0.5, smoothstep(0.7, 0.2, fwidth(board)));
              rise += 0.0018 * (1.0 - lap) * smoothstep(0.0, 0.14, lap) * smoothstep(0.3, 0.1, fwidth(board));
              // Paint peels off in flakes along the grain.
              float peel = smoothstep(0.66, 0.74, vnoise(uv2 * vec2(38.0, 190.0) + own2 * 40.0) * 0.45 + vnoise(uv2 * vec2(7.0, 12.0) + own2 * 70.0) * 0.55 + 0.1 * smoothstep(0.14, 0.0, uv2.y));
              hue = mix(hue, vec3(0.24, 0.2, 0.16) * (0.7 + 0.5 * grain2), peel * 0.8);
              rise -= 0.0006 * peel;
            } else {
              // Plaster has come off in ragged pieces and shows the masonry it was put on.
              float loss = vnoise(uv2 * 4.3 + own2 * 90.0) * 0.62 + vnoise(uv2 * 15.0 + own2 * 30.0) * 0.23 + vnoise(uv2 * 52.0) * 0.15 + 0.07 * smoothstep(0.12, 0.0, uv2.y) + 0.05 * smoothstep(0.05, 0.0, corner);
              float gone = smoothstep(0.715 - px.x, 0.722 + px.x, loss);
              vec3 under = vec3(0.27, 0.145, 0.095) * (0.65 + 0.6 * hash12(floor(brick) + 11.0)) * (0.8 + 0.4 * grain2);
              under = mix(under, vec3(0.34, 0.31, 0.26), mortar * seen * 0.8);
              hue = mix(hue, hue * 1.12 + 0.03, smoothstep(0.675, 0.715, loss) * (1.0 - gone) * 0.7);
              hue = mix(hue, under, gone);
              rise -= gone * (0.004 + 0.0014 * mortar * seen);
              // Cracks run from the corners of the openings, more of them on old houses.
              float crack = abs(vnoise(uv2 * vec2(5.0, 8.0) + own2 * 33.0) * 0.8 + vnoise(uv2 * 31.0) * 0.2 - 0.5);
              hue *= 1.0 - 0.5 * close2 * (1.0 - gone) * smoothstep(0.006, 0.001, crack) * smoothstep(0.5, 0.65, coarse);
            }
            bool facade = upright2 && vRim.w > 0.05 && vRim.w < 8.0 && gl_FrontFacing;
            if (facade) {
              if (finish == 3) {
                // Boards cover the corners.
                float board2 = smoothstep(0.02 + px.x, 0.02 - px.x, corner);
                hue = mix(hue, (vFace.z > 0.0 ? trim : hue * 1.15) * (0.85 + 0.25 * grain2), board2);
                rise = mix(rise, 0.005, board2);
                raised = board2;
              } else if (own2 > 0.6) {
                // Dressed stones at the corners, long and short by turns.
                float stone2 = uv2.y / 0.042;
                float broad = 0.028 + 0.018 * step(0.5, fract(stone2 * 0.5));
                float quoin = smoothstep(broad + px.x, broad - px.x, corner) * step(0.09, vRim.z);
                float joint = smoothstep(0.06, 0.12, min(fract(stone2), 1.0 - fract(stone2)));
                hue = mix(hue, mix(vec3(0.36, 0.325, 0.265), vTint, finish == 1 ? 0.35 : 0.1) * (0.75 + 0.35 * hash12(vec2(floor(stone2), own2 * 50.0))) * mix(0.55, 1.0, joint) * (0.85 + 0.3 * grain2), quoin);
                rise = mix(rise, 0.004 * joint, quoin);
                raised = quoin * 0.5;
              }
              // Rain draws the dirt of the eaves down the wall, mud splashes up its foot, moss follows the damp.
              float run2 = vnoise(vec2(uv2.x * 30.0 + own2 * 50.0, uv2.y * 1.8)) * 0.65 + vnoise(vec2(uv2.x * 85.0, uv2.y * 3.0 + 5.0)) * 0.35;
              hue *= 1.0 - 0.34 * smoothstep(0.42, 0.78, run2) * (0.35 + 0.65 * smoothstep(0.3, 0.0, top));
              hue *= mix(0.6, 1.0, smoothstep(-0.01, 0.07, top));
              float splash = smoothstep(0.13, 0.0, uv2.y + (stain - 0.5) * 0.1);
              hue = mix(hue, vec3(0.15, 0.118, 0.08) * (0.75 + 0.5 * grain2), splash * 0.72);
              hue = mix(hue, vec3(0.08, 0.095, 0.045), 0.5 * splash * smoothstep(0.55, 0.75, coarse));
              // Splinters and rifle fire have pocked some of the walls.
              if (close2 > 0.0 && finish != 3) {
                vec2 hit = uv2 / 0.045 + own2 * 13.0;
                vec2 cellAt = floor(hit);
                float luck2 = hash12(cellAt + 0.7);
                float from2 = length(fract(hit) - 0.5 - 0.5 * (vec2(hash12(cellAt + 3.1), hash12(cellAt + 8.3)) - 0.5)) * 0.045 + 0.0016 * (grain2 - 0.5);
                float size2 = (0.0025 + 0.005 * fract(luck2 * 37.0)) * step(0.85, luck2) * step(0.6, vnoise(uv2 * 2.6 + own2 * 77.0));
                if (size2 > 0.0) {
                  float hole = smoothstep(size2, size2 * 0.6, from2) * close2;
                  hue = mix(hue, hue * 1.25 + 0.04, smoothstep(size2 * 2.0, size2, from2) * (1.0 - hole) * 0.6 * close2);
                  hue = mix(hue, vec3(0.09, 0.075, 0.06), hole * 0.85);
                  rise -= 0.003 * hole;
                }
              }
            } else hue *= mix(0.52, 1.0, smoothstep(-0.02, 0.1, uv2.y + (stain - 0.5) * 0.06));
            if (vFace.z > 0.0 && uv2.y > 0.0) {
              vec2 cell = uv2 * vFace.zw;
              vec2 at = fract(cell) - 0.5;
              vec2 id = floor(cell);
              float luck = hash12(id * 7.3 + own2 * 97.0 + dot(floor(vOut.xz * 2.5 + 0.5), vec2(3.1, 5.7)));
              bool door = fract(vLook.x) > 0.45 && id.y < 0.5 && abs(id.x - 1.0) < 0.5;
              // In tiles from the middle of the opening.
              vec2 p = at / vFace.zw;
              vec2 half2 = door ? vec2(0.046, 0.115) : vec2(0.042, 0.06);
              p.y -= door ? -0.5 / vFace.w + 0.115 : 0.012;
              float pane = box(p, half2, px);
              // What frames the opening: boards round it, a band of plaster, or a lintel of stone over it.
              bool lintelled = finish == 2 || finish == 1 && own2 > 0.45;
              float band = lintelled ? box(p - vec2(0.0, half2.y + 0.009), vec2(half2.x + 0.014, 0.009), px) : box(p, half2 + 0.011, px);
              vec3 bandHue = lintelled ? vec3(0.37, 0.335, 0.275) * (0.8 + 0.35 * grain2) : trim * (0.9 + 0.2 * grain2);
              vec2 fromSill = p + vec2(0.0, half2.y + 0.0055);
              float sill = door ? 0.0 : box(fromSill, vec2(half2.x + 0.016, 0.0055), px);
              if (!door) {
                // Shade under the sill, and where the water drips off its ends.
                float below = -fromSill.y - 0.0055;
                float beside = smoothstep(half2.x + 0.018, half2.x + 0.008, abs(p.x));
                hue *= 1.0 - 0.55 * beside * smoothstep(0.016, 0.0, below) * step(0.0, below);
                hue *= 1.0 - 0.45 * smoothstep(0.012, 0.0, abs(abs(p.x) - half2.x - 0.006) + 0.004 * (grain2 - 0.5)) * smoothstep(0.1, 0.0, below) * step(0.0, below);
              }
              hue = mix(hue, bandHue, band);
              hue = mix(hue, (finish == 3 ? trim : vec3(0.36, 0.33, 0.28)) * (0.85 + 0.25 * grain2), sill);
              rise = mix(rise, 0.005, max(band, sill));
              if (pane > 0.0) {
                if (gl_FrontFacing) {
                  // The way of the eye along the wall as the pattern runs on it, up, and into it.
                  vec3 along2 = vec3(-facing2.z, 0.0, facing2.x);
                  vec3 step2 = dFdx(vWhere.xyz), step3 = dFdy(vWhere.xyz);
                  if (dFdx(uv2.x) * dot(step2, along2) + dFdy(uv2.x) * dot(step3, along2) < 0.0) along2 = -along2;
                  vec3 eye2 = normalize(vWhere.xyz - cameraPosition);
                  vec3 ray = vec3(dot(eye2, along2), eye2.y, max(-dot(eye2, facing2), 0.06));
                  float into = dot(uSun, facing2);
                  float deep = door ? 0.02 : 0.015;
                  // The wall's own shadow on what stands back in it.
                  float sunny = 1.0;
                  if (into > 0.02) {
                    vec2 from = p + ray.xy / ray.z * deep + vec2(dot(uSun, along2), uSun.y) / into * deep;
                    sunny = 1.0 - 0.6 * smoothstep(-px.x, px.x + 0.001, max(abs(from.x) - half2.x, abs(from.y) - half2.y));
                  }
                  vec3 inside;
                  if (door) {
                    vec2 q = p + ray.xy / ray.z * deep;
                    float leaf = step(abs(q.x), half2.x) * step(abs(q.y), half2.y);
                    float plank = fract(q.x * 54.0);
                    vec3 wood = mix(vec3(0.15, 0.088, 0.048), vec3(0.09, 0.12, 0.085), step(0.6, fract(own2 * 7.7))) * (0.72 + 0.4 * hash12(vec2(floor(q.x * 54.0), own2 * 90.0))) * mix(0.45, 1.0, smoothstep(0.0, 0.12, plank));
                    wood = mix(wood, vec3(0.05), box(q - vec2(0.0, 0.06), vec2(0.04, 0.004), px) * 0.7);
                    wood = mix(wood, vec3(0.05), box(q + vec2(0.0, 0.07), vec2(0.04, 0.004), px) * 0.7);
                    wood = mix(wood, vec3(0.3, 0.26, 0.17), smoothstep(0.005, 0.003, length(q - vec2(0.034, -0.012))));
                    inside = mix(hue * 0.5, wood * mix(0.4, 1.0, smoothstep(0.0, 0.03, half2.y - q.y)), leaf);
                  } else if (luck > 0.93) {
                    // Nailed up with boards.
                    vec2 q = vec2(p.x + p.y * 0.12, p.y - p.x * 0.09);
                    float row2 = q.y / 0.03;
                    float gap = smoothstep(0.03, 0.08, min(fract(row2), 1.0 - fract(row2)));
                    inside = mix(vec3(0.012), vec3(0.24, 0.185, 0.125) * (0.65 + 0.6 * hash12(vec2(floor(row2), own2 * 60.0))) * (0.75 + 0.5 * vnoise(q * vec2(40.0, 400.0))), gap);
                    sunny = 1.0;
                  } else {
                    bool broken = luck < 0.16;
                    Glazing g = glazing(p, half2, ray, luck * 0.999, px.x, deep, trim * 1.05, mix(hue, bandHue, 0.5), broken);
                    inside = g.color;
                    glass2 = g.pane * pane;
                    rough2 = mix(rough2, g.rough, pane);
                    lit = luck < 0.55 ? vec3(0.0) : g.glow * g.pane * pane;
                  }
                  hue = mix(hue, inside * sunny, pane);
                  rise = mix(rise, 0.0, pane);
                } else hue = mix(hue, door ? vec3(0.03) : vec3(0.16, 0.18, 0.19), pane);
                raised = max(raised, pane);
              }
              // Smoke has blackened the wall above windows that burnt.
              if (!door && luck < 0.1) {
                float lick = smoothstep(0.075, 0.02, abs(p.x) - (p.y - 0.05) * 0.14 + 0.03 * (stain - 0.5)) * smoothstep(0.34, 0.03, p.y - 0.05) * step(0.045, p.y);
                hue *= 1.0 - 0.88 * lick * (1.0 - pane);
              }
            }
          } else if (finish == 4) {
            float row = uv2.y / 0.036;
            float col = uv2.x / 0.03 + 0.5 * mod(floor(row), 2.0);
            float soft = smoothstep(0.7, 0.2, fwidth(row));
            float tile2 = hash12(floor(vec2(col, row)) + own2 * 31.0);
            float bow = fract(col) - 0.5;
            // Fired unevenly, bleached and sooted in broad patches.
            hue = mix(vec3(dot(hue, vec3(0.3, 0.6, 0.1))) * vec3(1.15, 1.0, 0.86), hue, 0.72);
            hue *= 0.72 + 0.5 * vnoise(uv2 * 3.1 + own2 * 44.0);
            hue *= mix(1.0, (0.66 + 0.6 * tile2) * mix(0.4, 1.1, smoothstep(0.0, 0.3, fract(row))) * mix(0.62, 1.06, smoothstep(0.5, 0.3, abs(bow))), soft);
            hue = mix(hue, vec3(0.03, 0.026, 0.022), step(0.988, tile2) * soft * 0.9);
            rise += soft * (0.0045 * (1.0 - fract(row)) + 0.0035 * (1.0 - 4.0 * bow * bow) + 0.002 * step(0.93, tile2));
            // Moss settles towards the eaves, where the roof stays wet.
            float moss = smoothstep(0.52, 0.74, stain * 0.7 + 0.3 * vnoise(uv2 * 90.0) + 0.16 * smoothstep(0.4, 0.0, uv2.y));
            hue = mix(hue, vec3(0.085, 0.1, 0.04) * (0.7 + 0.6 * grain2), 0.7 * moss);
            hue *= 1.0 - 0.25 * smoothstep(0.45, 0.8, vnoise(vec2(uv2.x * 24.0, uv2.y * 1.6 + own2 * 9.0)));
            rough2 = 0.78;
          } else if (finish == 5) {
            float wave = sin(uv2.x / 0.026 * 6.2832);
            float seen5 = smoothstep(0.6, 0.15, fwidth(uv2.x) / 0.026);
            hue *= mix(1.0, 0.86 + 0.18 * wave, seen5) * (1.0 - 0.3 * smoothstep(0.02, 0.0, abs(fract(uv2.y / 0.3) - 0.5) * 0.3));
            hue *= 0.86 + 0.28 * hash12(vec2(floor(uv2.x / 0.2), floor(uv2.y / 0.3 + 0.5)));
            float rusty = smoothstep(0.5, 0.78, stain * 0.6 + 0.4 * vnoise(vec2(uv2.x * 40.0, uv2.y * 3.0 + own2 * 30.0)));
            hue = mix(hue, vec3(0.17, 0.075, 0.034) * (0.7 + 0.6 * grain2), 0.8 * rusty);
            rise += 0.002 * wave * seen5;
            rough2 = 0.55 + 0.35 * rusty;
            metal2 = 0.35 * (1.0 - rusty);
          } else if (finish == 6) {
            vec2 s = vec2(uv2.x / 0.055 + 0.5 * mod(floor(uv2.y / 0.032), 2.0) + 0.35 * vnoise(uv2 * 24.0), uv2.y / 0.032 + 0.4 * vnoise(uv2 * 19.0 + 7.0));
            vec2 b = abs(fract(s) - 0.5);
            float seen6 = smoothstep(0.8, 0.2, fwidth(s.x));
            float joint = max(smoothstep(0.38, 0.49, b.x), smoothstep(0.34, 0.48, b.y));
            hue *= mix(1.0, (0.7 + 0.6 * hash12(floor(s))) * mix(1.0, 0.5, joint), seen6) * (0.8 + 0.4 * grain2);
            hue = mix(hue, vec3(0.075, 0.09, 0.04), 0.5 * smoothstep(0.55, 0.8, stain));
            rise -= 0.0018 * joint * seen6;
          } else if (finish == 7) {
            hue *= mix(1.0, 0.55 + 0.9 * vnoise(uv2 * vec2(60.0, 190.0)), smoothstep(0.012, 0.004, fwidth(uv2.y)));
          } else if (finish == 9) {
            hue = mix(hue, vec3(0.1, 0.042, 0.02) * (0.5 + stain), smoothstep(0.35, 0.7, vnoise(vec2(vOwn.x + vOwn.z * 0.7, vOwn.y - vOwn.z) * 30.0 + own2 * 40.0) * 0.6 + vnoise(vec2(vOwn.x - vOwn.y, vOwn.z + vOwn.y) * 95.0) * 0.4));
            rough2 = 0.8;
          } else if (finish == 10) {
            // A painted door: four panels, worn where hands and boots touch it, and a knob.
            vec2 half3 = vRim.zw;
            vec2 q = abs(vec2(abs(vRim.x) - half3.x * 0.48, abs(vRim.y) - half3.y * 0.47)) - vec2(half3.x * 0.3, half3.y * 0.33);
            float sunk = smoothstep(0.002 + px.x, 0.002 - px.x, max(q.x, q.y));
            float groove = smoothstep(0.004 + px.x, 0.001, abs(max(q.x, q.y)));
            hue *= mix(1.0, 0.86, sunk) * (1.0 - 0.45 * groove);
            hue = mix(hue, vec3(0.2, 0.14, 0.09), smoothstep(0.62, 0.75, grain2 * 0.6 + coarse * 0.4 + 0.2 * smoothstep(0.06, 0.0, uv2.y)));
            hue = mix(hue, vec3(0.34, 0.28, 0.16), smoothstep(0.0055, 0.0035, length(vRim.xy - vec2(half3.x * 0.76, -0.008))));
            rise -= 0.002 * sunk;
            rough2 = 0.6;
          }
          // Chipped and rubbed along the edges of blocks and slabs.
          if (close2 > 0.0 && vRim.z < 8.0 && finish != 3 && finish != 10 && finish != 7) {
            float edge2 = upright2 ? corner : min(corner, vRim.w - abs(vRim.y));
            float worn = smoothstep(0.0, 0.12, grain2 * 0.6 + coarse * 0.4 - 0.45 - edge2 / 0.016) * close2;
            hue = mix(hue, hue * 1.3 + 0.025, worn * 0.7);
            rise -= max(0.0, 0.004 - edge2) * 0.7;
          }
          // Snow that lies all winter, and what is falling now.
          float white = max(fallen(facing2, vWhere.xz), snowy ? smoothstep(0.3, 0.6, facing2.y + 0.25 * (stain - 0.5)) * smoothstep(-0.12, 0.12, vnoise(uv2 * 6.0 + own2 * 20.0) - 0.16 + 0.5 * smoothstep(0.0, 0.05, corner)) : 0.0);
          if (white > 0.0) {
            hue = mix(hue, SNOW * (0.94 + 0.1 * grain2), white);
            rough2 = mix(rough2, 0.7, white);
            metal2 *= 1.0 - white;
            rise = mix(rise, 0.006 * coarse, white);
          }
          // What has come down is dust and splinters.
          hue = mix(hue, vec3(0.16, 0.14, 0.12) * (0.4 + 0.9 * stain), vLook.w * 0.75);
          lit *= 1.0 - vLook.w;
          glass2 *= 1.0 - vLook.w;
          rise *= 1.0 - vLook.w;
          diffuseColor.rgb = hue;
        `,
        roughnessmap_fragment: 'float roughnessFactor = rough2;',
        metalnessmap_fragment: 'float metalnessFactor = metal2;',
        normal_fragment_maps: /* glsl */ `
          if (close2 > 0.0) {
            vec3 across = dFdx(-vViewPosition), up = dFdy(-vViewPosition);
            vec3 r0 = cross(up, normal), r1 = cross(normal, across);
            float area = dot(across, r0);
            normal = normalize(abs(area) * normal - sign(area) * close2 * clamp(1.4 - px.x * 260.0, 0.0, 1.0) * (dFdx(rise) * r0 + dFdy(rise) * r1));
          }
        `,
        emissivemap_fragment: 'totalEmissiveRadiance += vec3(1.0, 0.6, 0.26) * lit * 2.6 * smoothstep(0.45, 0.1, uDaylight);',
        // Panes mirror the sky more than the one sheet the light model knows.
        lights_fragment_end: '@\nreflectedLight.indirectSpecular *= 1.0 + 1.4 * glass2;',
        lights_physical_fragment: `@\nif (roughnessFactor > 0.7) {\n${MATT_GLSL.replace('@', '')}\n}`,
        opaque_fragment: 'outgoingLight = fogOfWar(foreign(outgoingLight, vAt), vLook.z, vAt, formOf((vec4(normal, 0.0) * viewMatrix).xyz, 0.5 + 1.6 * dot(hue, vec3(0.2126, 0.7152, 0.0722))));\n@',
      },
    }),
  );
  return material;
}
