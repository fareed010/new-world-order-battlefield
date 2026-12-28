/** Texture arrays shared by every structure: photographed surfaces (docs/loops/credits.md) plus stencils drawn here. */

import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RedFormat,
  RepeatWrapping,
  SRGBColorSpace,
  UnsignedByteType,
} from 'three';
import colorStrip from './textures/color.webp';
import colorHalf from './textures/color-half.webp';
import surfaceStrip from './textures/surface.jpg';
import surfaceHalf from './textures/surface-half.jpg';
import { smallPictures } from '../line';
import { offThread } from '../offthread';
import { LAYER, LAYER_COUNT, PHOTO_LAYERS, SHADE_SIZE, STENCIL_ROWS, type Stencil } from './kit';
import { unpackStrips, type StripJob } from './strips';

/** Photographed colours and surfaces, a strip each. A phone or a slow line gets them at half size: 0.3 MB in place of 1.4 MB (scripts/buildLightWalls.ts). */
const SMALL = typeof window !== 'undefined' && smallPictures();
const [COLOR_URL, SURFACE_URL] = (SMALL ? [colorHalf, surfaceHalf] : [colorStrip, surfaceStrip]).map((picture) => picture.src);

/** What SurfaceTextures reads (ModuleExports.pictures). */
export const PICTURES: readonly string[] = [COLOR_URL, SURFACE_URL];

const SIZE = 512;
/** Mean linear value every photo is normalised to; the shader divides by it so that a tint is the real colour. */
export const TEXTURE_MEAN = 0.35;
/** sRGB byte of TEXTURE_MEAN. */
const MEAN_BYTE = 160;

const STENCIL_TEXT: Readonly<Partial<Record<Stencil, string>>> = {
  highVoltage: 'HIGH VOLTAGE',
  digits: '0123456789',
  restricted: 'RESTRICTED',
  hospital: 'HOSPITAL',
  checkpoint: 'CHECKPOINT',
  flammable: 'FLAMMABLE',
};

function context(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('no 2D canvas for structure textures');
  return g;
}

function drawStencils(): Uint8ClampedArray {
  const g = context(SIZE, SIZE);
  const row = SIZE / STENCIL_ROWS.length;
  g.fillStyle = '#fff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  STENCIL_ROWS.forEach((name, i) => {
    const y = i * row;
    g.save();
    g.beginPath();
    g.rect(0, y + 1, SIZE, row - 2);
    g.clip();
    if (name === 'hazard') {
      for (let x = -row; x < SIZE; x += row) {
        g.beginPath();
        g.moveTo(x, y + row);
        g.lineTo(x + row / 2, y + row);
        g.lineTo(x + row * 1.5, y);
        g.lineTo(x + row, y);
        g.fill();
      }
    } else if (name === 'plusH') {
      // A plus, then a landing H in a ring: each one row square.
      const c = y + row / 2;
      g.fillRect(row * 0.36, y + row * 0.08, row * 0.28, row * 0.84);
      g.fillRect(row * 0.08, y + row * 0.36, row * 0.84, row * 0.28);
      g.fillRect(row * 1.28, y + row * 0.22, row * 0.12, row * 0.56);
      g.fillRect(row * 1.6, y + row * 0.22, row * 0.12, row * 0.56);
      g.fillRect(row * 1.28, y + row * 0.44, row * 0.44, row * 0.12);
      g.lineWidth = row * 0.06;
      g.strokeStyle = '#fff';
      g.beginPath();
      g.arc(row * 1.5, c, row * 0.45, 0, Math.PI * 2);
      g.stroke();
    } else if (name === 'digits') {
      g.font = `bold ${row * 0.92}px "Arial Narrow", Arial, sans-serif`;
      for (let d = 0; d < 10; d++) g.fillText(String(d), (d + 0.5) * (SIZE / 10), y + row * 0.54);
    } else {
      g.font = `bold ${row * 0.86}px "Arial Narrow", Arial, sans-serif`;
      g.fillText(STENCIL_TEXT[name]!, SIZE / 2, y + row * 0.54, SIZE * 0.96);
    }
    g.restore();
  });
  return g.getImageData(0, 0, SIZE, SIZE).data;
}

/** Rows of curved clay tiles, laid from the eaves (v = 0) up, each row over the one below it. */
const TILES = { across: 8, up: 8 } as const;

function drawTiles(color: Uint8Array, surface: Uint8Array): void {
  const [w, h] = [SIZE / TILES.across, SIZE / TILES.up];
  for (let y = 0; y < SIZE; y++) {
    const row = Math.floor(y / h);
    const f = (y % h) / h;
    for (let x = 0; x < SIZE; x++) {
      const column = Math.floor(x / w);
      const across = ((x % w) / w) * 2 - 1;
      const hump = Math.sqrt(Math.max(0, 1 - across * across));
      const fired = Math.sin(column * 12.9898 + row * 78.233) * 43758.5453;
      const tone = 0.86 + 0.28 * (fired - Math.floor(fired));
      // Dark in the channels and in the shadow under each row's lower edge.
      const shade = tone * (0.5 + 0.5 * hump) * (f > 0.86 ? 0.45 : 1);
      const i = (y * SIZE + x) * 4;
      color[i] = color[i + 1] = color[i + 2] = Math.min(255, MEAN_BYTE * 1.12 * shade ** 0.5);
      surface[i] = 128 + across * 92;
      surface[i + 1] = 128 + (f > 0.86 ? 60 : -14);
      surface[i + 2] = 190;
    }
  }
}

/** Colours and surfaces, unpacked away from the page. */
function photos(): Promise<Uint8ClampedArray[]> {
  const jobs = PICTURES.map((url): StripJob => ({ url, width: SIZE, height: SIZE * PHOTO_LAYERS }));
  return offThread(() => new Worker(new URL('./strips.worker.ts', import.meta.url), { type: 'module' }), jobs, unpackStrips);
}

export class SurfaceTextures {
  /** RGB colour around TEXTURE_MEAN, alpha = stencil coverage. */
  readonly color = array(SIZE, LAYER_COUNT);
  /** RG normal, B roughness. */
  readonly surface = array(SIZE, LAYER_COUNT);
  readonly ready: Promise<void>;
  private disposed = false;

  constructor(anisotropy: number) {
    this.color.colorSpace = SRGBColorSpace;
    this.color.anisotropy = this.surface.anisotropy = anisotropy;
    const c = this.color.image.data as Uint8Array;
    const s = this.surface.image.data as Uint8Array;
    c.fill(MEAN_BYTE);
    for (let i = 0; i < s.length; i += 4) {
      s[i] = s[i + 1] = 128;
      s[i + 2] = 200;
      c[i + 3] = s[i + 3] = 255;
    }
    const layer = SIZE * SIZE * 4;
    const stencils = drawStencils();
    for (let i = 0; i < layer; i += 4) c[LAYER.decal * layer + i + 3] = stencils[i + 3];
    drawTiles(c.subarray(LAYER.tile * layer, (LAYER.tile + 1) * layer), s.subarray(LAYER.tile * layer, (LAYER.tile + 1) * layer));
    this.color.needsUpdate = this.surface.needsUpdate = true;
    this.ready = this.load(c, s);
  }

  /** Until the photos arrive, and if they never do, surfaces are plain paint. */
  private async load(c: Uint8Array, s: Uint8Array): Promise<void> {
    try {
      const [color, surface] = await photos();
      if (this.disposed) return;
      c.set(color);
      s.set(surface);
      this.color.needsUpdate = this.surface.needsUpdate = true;
    } catch (e) {
      console.error('[structures] surface photos did not load; using plain paint:', e);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.color.dispose();
    this.surface.dispose();
  }
}

function array(size: number, layers: number): DataArrayTexture {
  const t = new DataArrayTexture(new Uint8Array(size * size * layers * 4), size, size, layers);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  return t;
}

/** Height a full byte of the contact-shade map stands for, in tiles. */
export const SHADE_TOP = 3;

/** One blurred height map per type: how much stands around a point, for baked contact shade. */
export function shadeTexture(maps: readonly Float32Array[]): DataArrayTexture {
  const n = SHADE_SIZE;
  const data = new Uint8Array(n * n * maps.length);
  let src = new Float32Array(n * n);
  let dst = new Float32Array(n * n);
  maps.forEach((map, layer) => {
    src.set(map);
    for (let pass = 0; pass < 6; pass++) {
      const step = pass % 2 === 0 ? 1 : n;
      for (let z = 0; z < n; z++) {
        for (let x = 0; x < n; x++) {
          const i = z * n + x;
          const pos = step === 1 ? x : z;
          let sum = 0;
          for (let k = -2; k <= 2; k++) if (pos + k >= 0 && pos + k < n) sum += src[i + k * step];
          dst[i] = sum / 5;
        }
      }
      [src, dst] = [dst, src];
    }
    for (let i = 0; i < n * n; i++) data[layer * n * n + i] = Math.min(255, (src[i] / SHADE_TOP) * 255);
  });
  const t = new DataArrayTexture(data, n, n, maps.length);
  t.format = RedFormat;
  t.type = UnsignedByteType;
  t.magFilter = t.minFilter = LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}
