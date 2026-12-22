/** Small tiling fractal noise textures, made once at load. */

import { Data3DTexture, DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat, RepeatWrapping, UnsignedByteType } from 'three';

function hash(x: number, y: number): number {
  let h = Math.imul(x ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(y + 0x632be5ab, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 12)) >>> 0) / 4294967296;
}

export function cloudNoise(size = 256): DataTexture {
  const data = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sum = 0;
      let weight = 0.5;
      for (let cells = 4; cells <= 128; cells *= 2, weight *= 0.52) {
        const fx = (x / size) * cells;
        const fy = (y / size) * cells;
        const ix = Math.floor(fx);
        const iy = Math.floor(fy);
        const u = (fx - ix) ** 2 * (3 - 2 * (fx - ix));
        const v = (fy - iy) ** 2 * (3 - 2 * (fy - iy));
        const at = (i: number, j: number) => hash(((ix + i) % cells) + cells * 977, (iy + j) % cells);
        sum += weight * ((at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v);
      }
      data[y * size + x] = Math.round(Math.min(1, sum) * 255);
    }
  }
  const texture = new DataTexture(data, size, size, RedFormat, UnsignedByteType);
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

/** The same in three dimensions, for mist that is as uneven upwards as it is sideways. */
export function cloudVolume(size = 48): Data3DTexture {
  const data = new Uint8Array(size ** 3);
  const sum = new Float32Array(size ** 3);
  let weight = 0.56;
  for (const cells of [4, 8, 16]) {
    const value = (x: number, y: number, z: number) => hash((x % cells) + cells * 977 + (z % cells) * 131, y % cells);
    const at = Array.from({ length: size }, (_, i) => {
      const f = (i / size) * cells;
      const k = Math.floor(f);
      return { k, s: (f - k) ** 2 * (3 - 2 * (f - k)) };
    });
    let i = 0;
    for (const z of at) {
      for (const y of at) {
        for (const x of at) {
          const row = (j: number, l: number) => value(x.k, y.k + j, z.k + l) * (1 - x.s) + value(x.k + 1, y.k + j, z.k + l) * x.s;
          sum[i++] += weight * ((row(0, 0) * (1 - y.s) + row(1, 0) * y.s) * (1 - z.s) + (row(0, 1) * (1 - y.s) + row(1, 1) * y.s) * z.s);
        }
      }
    }
    weight *= 0.5;
  }
  for (let i = 0; i < data.length; i++) data[i] = Math.round(Math.min(1, sum[i]) * 255);
  const texture = new Data3DTexture(data, size, size, size);
  texture.format = RedFormat;
  texture.wrapS = texture.wrapT = texture.wrapR = RepeatWrapping;
  texture.magFilter = texture.minFilter = LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}
