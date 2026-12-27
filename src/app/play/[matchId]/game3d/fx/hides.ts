/**
 * The empty position a strike on a launcher found: its camouflage net half down, boxes and drums left behind, and the ruts of a heavy
 * lorry that drove off. Shown only after the blow, so that a miss tells what happened; which way the ruts go is no news of where it is.
 */

import { BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DataTexture, DoubleSide, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, type Material } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { THEATRE_MAP_IDS } from '@/config/maps/catalog';
import { TICK_RATE_HZ } from '@/shared/types';
import type { Frame, ModuleContext } from '../contract';
import type { StruckPlace } from '../crisis';

/** Ticks after the blow it lies there, the last of them sinking out of sight, and how many there are at most. */
const LIES = 90 * TICK_RATE_HZ;
const SINKS = 4 * TICK_RATE_HZ;
const MOST = 6;
/** The net: tiles long and wide, its height over the ground, and its meshes along and across. */
const NET = { long: 2.5, wide: 1.6, high: 0.62, nx: 40, nz: 26 } as const;
/** It stood this far beside the middle of the blow, in tiles. */
const BESIDE = 1.25;
/** Ruts: half their distance from each other, their width, how far they go, in tiles, and pieces along them. */
const RUTS = { apart: 0.17, wide: 0.16, long: 10, pieces: 44 } as const;
/** The four colours of its strips, and its pattern: pixels, and how often it repeats over a tile. */
const CLOTH = [new Color(0.43, 0.38, 0.31), new Color(0.55, 0.49, 0.4), new Color(0.33, 0.33, 0.26), new Color(0.25, 0.22, 0.18)] as const;
const WEAVE = { size: 256, strips: 2600, perTile: 1.1 } as const;
/** Directions tried for level ground to stand on. */
const TURNS = 16;
const LEFT = [
  { box: [0.2, 0.12, 0.13], at: [-1.5, 0.35], turn: 0.4, color: [0.13, 0.15, 0.08] },
  { box: [0.2, 0.12, 0.13], at: [-1.42, 0.6], turn: 1.1, color: [0.15, 0.16, 0.09] },
  { box: [0.34, 0.05, 0.12], at: [-1.2, -0.75], turn: -0.5, color: [0.24, 0.16, 0.08] },
  { drum: true, at: [1.45, -0.55], turn: 0, color: [0.2, 0.09, 0.05] },
  { drum: true, at: [1.6, -0.38], turn: 0, color: [0.1, 0.13, 0.1] },
] as const;

/** The same place always looks the same. */
const chance = (seed: number): (() => number) => {
  let n = seed | 0;
  return () => {
    n = (Math.imul(n, 1103515245) + 12345) & 0x7fffffff;
    return n / 0x7fffffff;
  };
};
const tinted = (g: BufferGeometry, r: number, gr: number, b: number): BufferGeometry => {
  const n = g.attributes.position.count;
  g.setAttribute('color', new BufferAttribute(Float32Array.from({ length: n * 3 }, (_, i) => [r, gr, b][i % 3]), 3));
  g.deleteAttribute('uv');
  return g;
};

/** Short strips of cloth knotted into a mesh, with the ground showing between them. */
function weave(): DataTexture {
  const { size, strips } = WEAVE;
  const random = chance(4711);
  const px = new Uint8Array(size * size * 4);
  const dot = (x: number, y: number, c: Color, light: number) => {
    const i = (((y + size) % size) * size + ((x + size) % size)) * 4;
    px.set([Math.min(255, c.r * light * 255), Math.min(255, c.g * light * 255), Math.min(255, c.b * light * 255), 255], i);
  };
  for (let i = 0; i < size * size; i++) px.set([70, 62, 44, 0], i * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (x % 16 === 0 || y % 16 === 0) dot(x, y, CLOTH[3], 0.8);
  for (let n = 0; n < strips; n++) {
    const [x, y, way, long] = [random() * size, random() * size, random() * Math.PI, 5 + random() * 9];
    // Neighbours have the same colour, so that it is blotched and not speckled.
    const c = CLOTH[Math.floor(2 + 1.1 * Math.sin((x / size) * Math.PI * 4 + 1) + 0.9 * Math.sin((y / size) * Math.PI * 6) + random() * 0.8) & 3];
    const light = 0.7 + random() * 0.5;
    for (let s = 0; s < long; s++) for (let w = 0; w < 3; w++) dot(Math.round(x + Math.cos(way) * s - Math.sin(way) * w), Math.round(y + Math.sin(way) * s + Math.cos(way) * w), c, light);
  }
  const t = new DataTexture(px, size, size);
  t.colorSpace = SRGBColorSpace;
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

export class Hides {
  readonly object = new Group();
  private readonly cloth = new MeshStandardMaterial({ alphaTest: 0.45, roughness: 1, side: DoubleSide });
  private readonly things = new MeshStandardMaterial({ vertexColors: true, roughness: 0.8 });
  private readonly earth = new MeshStandardMaterial({ vertexColors: true, roughness: 1, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  private readonly shown = new Map<StruckPlace, Group>();
  private readonly sample: Group | null = null;

  constructor(private readonly ctx: ModuleContext) {
    if (!(THEATRE_MAP_IDS as readonly string[]).includes(ctx.mapId)) return;
    // Never drawn: with it the programs and the picture of the net are made behind the loading screen and not at the first miss.
    this.cloth.map = weave();
    const g = this.build(ctx.width / 2, ctx.height / 2);
    g.visible = false;
    this.object.add(g);
    this.sample = g;
  }

  update({ theatre, state: { tick } }: Frame): void {
    if (!theatre) return;
    for (const p of theatre.struck) {
      if (!p.missed || this.shown.has(p)) continue;
      const g = this.build(p.x, p.z);
      this.shown.set(p, g);
      this.object.add(g);
    }
    for (const [p, g] of this.shown) {
      const left = p.blowTick + LIES - tick;
      if (left > 0 && this.shown.size <= MOST) {
        g.position.y = -NET.high * 1.3 * Math.max(0, 1 - left / SINKS);
        continue;
      }
      this.drop(g);
      this.shown.delete(p);
    }
  }

  private build(x: number, z: number): Group {
    const random = chance(Math.round(x * 97 + z * 1013));
    const yaw = this.level(x, z, random() * Math.PI * 2);
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    const ground = (wx: number, wz: number) => this.ctx.terrain.heightAt(wx, wz);
    /** From the position's own axes, long side first, to the world. */
    const world = (lx: number, lz: number): [number, number] => [x + c * lx - s * (lz + BESIDE), z + s * lx + c * (lz + BESIDE)];
    const group = new Group();
    const add = (g: BufferGeometry, m: Material, shadow: boolean) => {
      const mesh = new Mesh(g, m);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      group.add(mesh);
    };

    // The net hangs from its poles, sags between them, and lies on the ground where they were torn out.
    const { long, wide, high, nx, nz } = NET;
    const net = new BufferGeometry();
    const [at, uv, index]: [number[], number[], number[]] = [[], [], []];
    /** It hangs level between the poles, whatever the ground does. */
    const floor = [-0.4, 0, 0.4].map((l) => ground(...world(l * long, 0))).reduce((a, b) => a + b, 0) / 3;
    for (let j = 0; j <= nz; j++)
      for (let i = 0; i <= nx; i++) {
        const [u, v] = [i / nx, j / nz];
        const rim = Math.min(1, 4.5 * Math.min(u, 1 - u, v, 1 - v));
        const poles = 0.7 + 0.3 * Math.abs(Math.cos(u * Math.PI * 2)) * Math.abs(Math.cos(v * Math.PI * 2));
        const down = Math.min(1, Math.max(0, (u - 0.42) * 3.2));
        const h = high * Math.sqrt(rim) * poles * (1 - 0.8 * down) + 0.05 * down * Math.sin(u * 31 + v * 9) * Math.sin(v * 23) + random() * 0.012;
        const [wx, wz] = world((u - 0.5) * long + (random() - 0.5) * 0.02, (v - 0.5) * wide + (random() - 0.5) * 0.02);
        at.push(wx, Math.max(ground(wx, wz) + 0.03, floor + h), wz);
        uv.push(u * long * WEAVE.perTile, v * wide * WEAVE.perTile);
        if (i === nx || j === nz) continue;
        // The blast tore a hole into it.
        if (Math.hypot((u - 0.46) * long, (v - 0.3) * wide) < 0.2 + 0.08 * Math.sin(i * 2.1 + j * 3.7)) continue;
        const a = j * (nx + 1) + i;
        index.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
      }
    net.setAttribute('position', new BufferAttribute(new Float32Array(at), 3));
    net.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
    net.setIndex(index);
    net.computeVertexNormals();
    add(net, this.cloth, true);

    const parts: BufferGeometry[] = [];
    const put = (g: BufferGeometry, lx: number, lz: number, turn: number, up: number, color: readonly number[]) => {
      const [wx, wz] = world(lx, lz);
      parts.push(tinted(g, color[0], color[1], color[2]).rotateY(-yaw - turn).translate(wx, ground(wx, wz) + up, wz));
    };
    for (const o of LEFT) {
      if ('box' in o) put(new BoxGeometry(...o.box), o.at[0], o.at[1], o.turn, o.box[1] / 2, o.color);
      else put(new CylinderGeometry(0.06, 0.06, 0.17, 12), o.at[0], o.at[1], o.turn, 0.085, o.color);
    }
    for (const [lx, lz, lean] of [[-0.5 * long + 0.3, -0.42, 0], [-0.5 * long + 0.3, 0.42, 0.08], [-0.02, 0.42, 0.12], [0.75, 0.95, 1.5]] as const) put(new CylinderGeometry(0.014, 0.014, high, 6).rotateZ(lean), lx, lz, 0, (high * 0.5) * Math.cos(lean) + 0.02, [0.12, 0.11, 0.09]);
    add(mergeGeometries(parts)!, this.things, true);
    for (const p of parts) p.dispose();

    // Off it went: out of the open end, in a wide bend.
    const bend = (random() < 0.5 ? -1 : 1) * (0.05 + random() * 0.09);
    const ruts = new BufferGeometry();
    const [track, soil, faces]: [number[], number[], number[]] = [[], [], []];
    let [rx, rz, dir] = [-0.35, 0, 0];
    const step = RUTS.long / RUTS.pieces;
    for (let i = 0; i <= RUTS.pieces; i++) {
      const fade = Math.min(1, i / 4) * (1 - (i / RUTS.pieces) ** 2);
      for (const side of [-1, 1])
        for (const edge of [-0.5, 0, 0.5]) {
          const off = side * RUTS.apart + edge * RUTS.wide;
          const [wx, wz] = world(rx - Math.sin(dir) * off, rz + Math.cos(dir) * off);
          track.push(wx, ground(wx, wz) + 0.015, wz);
          soil.push(0.06, 0.042, 0.027, edge === 0 ? fade * (0.8 + 0.2 * random()) : 0);
        }
      if (i < RUTS.pieces) for (const k of [0, 1, 3, 4]) faces.push(i * 6 + k, i * 6 + k + 1, i * 6 + k + 6, i * 6 + k + 1, i * 6 + k + 7, i * 6 + k + 6);
      dir += bend * step * 1.6;
      rx += Math.cos(dir) * step;
      rz += Math.sin(dir) * step;
    }
    ruts.setAttribute('position', new BufferAttribute(new Float32Array(track), 3));
    ruts.setAttribute('color', new BufferAttribute(new Float32Array(soil), 4));
    ruts.setAttribute('normal', new BufferAttribute(Float32Array.from({ length: track.length }, (_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    ruts.setIndex(faces);
    add(ruts, this.earth, false);
    return group;
  }

  /** The direction, of some from `from` on, in which the net and the way out lie on the most level ground. */
  private level(x: number, z: number, from: number): number {
    let [best, least] = [from, Infinity];
    for (let n = 0; n < TURNS; n++) {
      const yaw = from + (n / TURNS) * Math.PI * 2;
      const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
      let [low, high] = [Infinity, -Infinity];
      for (const lx of [-1.4, -0.7, 0, 0.7, 1.4, 2.8])
        for (const lz of [-0.9, 0, 0.9]) {
          const h = this.ctx.terrain.heightAt(x + c * lx - s * (lz + BESIDE), z + s * lx + c * (lz + BESIDE));
          low = Math.min(low, h);
          high = Math.max(high, h);
        }
      if (high - low < least - 0.02) [best, least] = [yaw, high - low];
    }
    return best;
  }

  private drop(g: Group): void {
    this.object.remove(g);
    for (const m of g.children) (m as Mesh).geometry.dispose();
  }

  dispose(): void {
    for (const g of this.shown.values()) this.drop(g);
    this.shown.clear();
    if (this.sample) this.drop(this.sample);
    this.cloth.map?.dispose();
    for (const m of [this.cloth, this.things, this.earth]) m.dispose();
  }
}
