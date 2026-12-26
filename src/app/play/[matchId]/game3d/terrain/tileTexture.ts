/**
 * What changes tile by tile during a match, as one small texture every terrain material reads:
 * R fog of war (0 unexplored, 128 explored, 255 visible; eased over time), G ore left (ORE_SPENT = mined out, 0 = never any), B cleared of plants,
 * A river, as it is drawn (borders.ts).
 */

import { ClampToEdgeWrapping, DataTexture, LinearFilter } from 'three';
import { Terrain as Tile } from '@/engine';
import type { Frame, MapState } from '../contract';
import { ORE_SPENT } from './shading';

const FOG_TARGET = [0, 0.5, 1];
/** The land of a theatre is on every map: nothing of it is unexplored, only out of sight. */
const FOG_MAPPED = [0.5, 0.5, 1];
/** Where an own strike comes down: how far into full sight the ground comes (1 = as if somebody stood there), and over how many tiles. */
const STRUCK = { light: 0.9, full: 5, reach: 10 } as const;
/** Seconds for a tile to go from dark to clear. */
const REVEAL_SECONDS = 0.5;

/** Ground a building of this nation's knowledge stands on, in tiles. */
export interface Site {
  x: number;
  z: number;
  w: number;
  d: number;
}

export class TileTexture {
  readonly texture: DataTexture;
  /** 1 where no plant may stand: under buildings, seen now or remembered. Never grows back. */
  readonly cleared: Uint8Array;
  /** Building sites cleared since the last call to takeSites. */
  private sites: Site[] = [];
  private readonly pixels: Uint8Array;
  private readonly fog: Float32Array;
  /** What `fog` is on its way to, and room to soften it in. */
  private readonly goal: Float32Array;
  private readonly spare: Float32Array;
  private readonly maxOre: number;
  /** 1 where ore lay when the match loaded. */
  private readonly dug: Uint8Array;
  private tick = -2;
  private settled = false;
  private started = false;

  constructor(state: MapState, drawn: Uint8Array) {
    const { width, height, ore } = state;
    const n = width * height;
    this.pixels = new Uint8Array(n * 4);
    this.fog = new Float32Array(n);
    this.goal = new Float32Array(n);
    this.spare = new Float32Array(n);
    this.cleared = new Uint8Array(n);
    let max = 1;
    for (let i = 0; i < n; i++) {
      if (ore[i] > max) max = ore[i];
      if (drawn[i] === Tile.River || drawn[i] === Tile.Ford) this.pixels[i * 4 + 3] = 255;
    }
    this.maxOre = max;
    this.dug = Uint8Array.from(ore, (left, i) => (left > 0 || drawn[i] === Tile.Ore ? 1 : 0));
    this.texture = new DataTexture(this.pixels, width, height);
    this.texture.magFilter = LinearFilter;
    this.texture.minFilter = LinearFilter;
    this.texture.wrapS = this.texture.wrapT = ClampToEdgeWrapping;
  }

  /** Where buildings cleared new tiles since the last call. */
  takeSites(): readonly Site[] {
    if (!this.sites.length) return this.sites;
    const { sites } = this;
    this.sites = [];
    return sites;
  }

  private clear(state: MapState, x: number, y: number, w: number, h: number): void {
    let fresh = false;
    for (let ty = Math.max(0, y); ty < Math.min(state.height, y + h); ty++) {
      for (let tx = Math.max(0, x); tx < Math.min(state.width, x + w); tx++) {
        const i = ty * state.width + tx;
        if (this.cleared[i]) continue;
        this.cleared[i] = 1;
        this.pixels[i * 4 + 2] = 255;
        fresh = true;
      }
    }
    if (fresh) this.sites.push({ x, z: y, w, d: h });
  }

  /** Where the fog is to lie: over the tiles that are out of sight; in a theatre with a soft edge, and lifted where own strikes come down. */
  private aim({ state, vis, theatre }: Frame): void {
    const { goal, spare } = this;
    const { width, height } = state;
    if (!theatre) {
      for (let i = 0; i < goal.length; i++) goal[i] = FOG_TARGET[vis[i]];
      return;
    }
    for (let i = 0; i < goal.length; i++) goal[i] = FOG_MAPPED[vis[i]];
    // Three tiles across and down, each way once.
    for (let y = 0; y < height; y++) for (let x = 0, i = y * width; x < width; x++, i++) spare[i] = (goal[x ? i - 1 : i] + goal[i] * 2 + goal[x < width - 1 ? i + 1 : i]) / 4;
    for (let y = 0; y < height; y++) for (let x = 0, i = y * width; x < width; x++, i++) goal[i] = (spare[y ? i - width : i] + spare[i] * 2 + spare[y < height - 1 ? i + width : i]) / 4;
    for (const p of theatre.struck)
      for (let y = Math.max(0, Math.floor(p.z - STRUCK.reach)); y < Math.min(height, p.z + STRUCK.reach); y++)
        for (let x = Math.max(0, Math.floor(p.x - STRUCK.reach)); x < Math.min(width, p.x + STRUCK.reach); x++) {
          const d = (Math.hypot(x + 0.5 - p.x, y + 0.5 - p.z) - STRUCK.full) / (STRUCK.reach - STRUCK.full);
          const i = y * width + x;
          goal[i] = Math.max(goal[i], 0.5 + (STRUCK.light - 0.5) * (1 - Math.min(1, Math.max(0, d))));
        }
  }

  update(frame: Frame): void {
    const { state } = frame;
    const { pixels, fog, goal, maxOre } = this;
    const newTick = state.tick !== this.tick;
    if (newTick) {
      this.tick = state.tick;
      this.settled = false;
      this.aim(frame);
      const { ore } = state;
      for (let i = 0; i < ore.length; i++) pixels[i * 4 + 1] = this.dug[i] ? ORE_SPENT + Math.min(255 - ORE_SPENT, Math.ceil((ore[i] * (255 - ORE_SPENT)) / maxOre)) : 0;
      // Only buildings this nation knows of: a hole in the woods must not give away a hidden one.
      for (const s of frame.structures) this.clear(state, s.x >> 8, s.y >> 8, s.tileW, s.tileH);
      for (const s of frame.remembered) this.clear(state, s.x >> 8, s.y >> 8, s.tileW, s.tileH);
    }
    if (this.settled) return;
    const step = this.started ? frame.dt / REVEAL_SECONDS : 1;
    this.started = true;
    let moving = false;
    for (let i = 0; i < fog.length; i++) {
      const target = goal[i];
      const gap = target - fog[i];
      if (gap === 0) continue;
      if (Math.abs(gap) <= step) fog[i] = target;
      else {
        fog[i] += gap > 0 ? step : -step;
        moving = true;
      }
      pixels[i * 4] = Math.round(fog[i] * 255);
    }
    this.settled = !moving;
    this.texture.needsUpdate = true;
  }

  dispose(): void {
    this.texture.dispose();
  }
}
