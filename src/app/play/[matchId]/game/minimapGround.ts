/**
 * The ground of the minimap as a picture of one pixel a tile. Land nobody has scouted is there too, dim and with its
 * coast, as the battlefield itself shows it: only what stands or lies on it is hidden.
 */

import { Terrain, Visibility, type SimState } from '@/engine';
import { TERRAIN_COLORS } from './colors';

export type Rgb = readonly [number, number, number];
export const hex = (s: string): Rgb => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];

const GRASS = hex(TERRAIN_COLORS.grass[1]);
const SEEN: Readonly<Record<number, Rgb>> = {
  [Terrain.Rock]: hex(TERRAIN_COLORS.rock),
  [Terrain.Water]: hex(TERRAIN_COLORS.water),
  [Terrain.Ore]: hex(TERRAIN_COLORS.oreMid),
  [Terrain.Beach]: hex(TERRAIN_COLORS.beach),
  [Terrain.River]: hex(TERRAIN_COLORS.river),
  [Terrain.Ford]: hex(TERRAIN_COLORS.ford),
};
/** Unscouted. Ore is not told of: it looks like the ground round it. */
const DIM = { land: hex('#38434a'), rock: hex('#47525a'), water: hex('#0c141c'), coast: hex('#8a9aa3') } as const;
/** Scouted, but nobody of the player's is looking now. */
const MIST: Rgb = [52, 58, 66];
const MIST_SHARE = 0.42;

const wet = (t: number) => t === Terrain.Water || t === Terrain.River;

export class MinimapGround {
  private readonly canvas: HTMLCanvasElement = document.createElement('canvas');
  private image: ImageData | null = null;

  /** `edge(i)`: the colour of the border that runs over tile `i`, or null. */
  paint(st: SimState, vis: Uint8Array, edge: (i: number, x: number, y: number) => Rgb | null): HTMLCanvasElement {
    const { width: w, height: h, tiles } = st;
    const ctx = this.canvas.getContext('2d')!;
    if (!this.image || this.image.width !== w || this.image.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.image = ctx.createImageData(w, h);
      this.image.data.fill(255);
    }
    const { data } = this.image;
    const seaAt = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && tiles[y * w + x] === Terrain.Water;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const t = tiles[i];
        const v = vis[i];
        let [r, g, b] = GRASS;
        if (v === Visibility.Unexplored) {
          const coast = !wet(t) && (seaAt(x - 1, y) || seaAt(x + 1, y) || seaAt(x, y - 1) || seaAt(x, y + 1));
          [r, g, b] = wet(t) ? DIM.water : coast ? DIM.coast : t === Terrain.Rock ? DIM.rock : DIM.land;
        } else {
          const border = edge(i, x, y);
          [r, g, b] = border ?? SEEN[t] ?? GRASS;
          if (v === Visibility.Explored) [r, g, b] = [r + (MIST[0] - r) * MIST_SHARE, g + (MIST[1] - g) * MIST_SHARE, b + (MIST[2] - b) * MIST_SHARE];
        }
        const at = i * 4;
        data[at] = r;
        data[at + 1] = g;
        data[at + 2] = b;
      }
    }
    ctx.putImageData(this.image, 0, 0);
    return this.canvas;
  }
}
