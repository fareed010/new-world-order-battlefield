/** Textures of the Earth (public/geo, baked by scripts/buildMapGeo.ts), decoded off the main thread. */

import { Box2, ClampToEdgeWrapping, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RedFormat, RepeatWrapping, SRGBColorSpace, Texture, type WebGLRenderer } from 'three';
import type { Quality } from '../contract';
import { breathe, nextFrame, offThread } from '../offthread';
import { NationField, chartNations, type NationOutlines } from './nations';
import { unpack, unpackInTurn, type Packed } from './unpack';

const DIR = '/geo/earth';
/** Widths the pictures are kept at in memory; smaller screens gain nothing from the full ones. */
const DETAIL_WIDTH: Readonly<Record<Quality, number>> = { low: 2048, medium: 2048, high: 4096 };
const DAY: Readonly<Record<Quality, string>> = { low: 'day-4k.webp', medium: 'day-4k.webp', high: 'day.webp' };

/** Width the picture of the lit side is brought down to; undefined = as it comes. On a phone the whole globe is a few hundred pixels wide. */
const DAY_WIDTH: Readonly<Record<Quality, number | undefined>> = { low: 2048, medium: undefined, high: undefined };

const NAMES = ['day', 'night', 'clouds', 'normals', 'ocean'] as const;
const SMALL = ['day-1k.webp', 'night-1k.webp', 'clouds-1k.webp', 'normal-1k.webp', 'ocean-1k.webp'];
const sharp = (day: string) => [day, 'night.webp', 'clouds.webp', 'normal.webp', 'ocean.webp'];

/** What a battle's globe turns sharp with (`whole`, below), to be fetched ahead of one that opens on it. A phone's stays small. */
export const sharpPictures = (quality: Quality): string[] => (quality === 'low' ? [] : sharp(DAY.medium).map((file) => `${DIR}/${file}`));

/** Points of a picture that go to the graphics card in one frame: 2 MB. All 32 MB of the largest at once hold the page for several frames. */
const STRIP_PX = 2 ** 19;

export interface EarthTextures {
  day: Texture;
  night: Texture;
  clouds: Texture;
  normals: Texture;
  ocean: Texture;
}

interface Look {
  color: boolean;
  /** Only its red channel says anything. */
  grey?: boolean;
  wrap: boolean;
}

function textureOf(renderer: WebGLRenderer, picture: ImageBitmap, { color, grey, wrap }: Look): Texture {
  const t = new Texture(picture);
  t.flipY = false;
  if (grey) t.format = RedFormat;
  t.colorSpace = color ? SRGBColorSpace : NoColorSpace;
  t.wrapS = wrap ? RepeatWrapping : ClampToEdgeWrapping;
  t.wrapT = ClampToEdgeWrapping;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  t.needsUpdate = true;
  // The decoded copy is as big as the texture itself: let go of it once it is on the graphics card.
  t.onUpdate = () => picture.close();
  return t;
}

/** Puts a picture on the graphics card: a large one in strips, one a frame, so that whatever is on the screen moves on evenly. */
export async function upload(renderer: WebGLRenderer, t: Texture, over: () => boolean): Promise<void> {
  const picture = t.image as ImageBitmap;
  const { width, height } = picture;
  if (width * height <= STRIP_PX) {
    await breathe();
    if (!over()) renderer.initTexture(t);
    return;
  }
  // Room for all of it first; closing the picture has to wait for its last strip.
  const { onUpdate } = t;
  t.onUpdate = null;
  t.source.dataReady = t.mipmapsAutoUpdate = false;
  renderer.initTexture(t);
  t.source.dataReady = true;
  const from = new Texture(picture);
  const strip = new Box2();
  const rows = Math.max(1, Math.floor(STRIP_PX / width));
  for (let y = 0; y < height; y += rows) {
    await nextFrame();
    if (over()) break;
    strip.min.set(0, y);
    strip.max.set(width, Math.min(height, y + rows));
    t.mipmapsAutoUpdate = strip.max.y === height;
    renderer.copyTextureToTexture(from, t, strip, strip.min);
  }
  onUpdate?.(t);
}

/**
 * `size`: `small` is the same pictures at 1024 x 512, 150 KB in all, to show the Earth at once on a slow connection.
 * `whole` is for a globe that stays whole in the picture: a battle comes down to its own map's picture long before
 * the finest one of the Earth would show, and that one alone takes 180 MB on the graphics card.
 */
export async function loadEarth(renderer: WebGLRenderer, quality: Quality, signal: AbortSignal, size: 'small' | 'whole' | 'close'): Promise<EarthTextures> {
  const small = size === 'small';
  const width = small ? undefined : DETAIL_WIDTH[quality];
  const plain = size === 'whole' ? 2048 : width;
  const files = small ? SMALL : sharp(DAY[size === 'whole' ? 'medium' : quality]);
  const packed = files.map((f, i): Packed => ({ url: new URL(`${DIR}/${f}`, location.href).href, width: small ? undefined : i === 0 ? DAY_WIDTH[quality] : NAMES[i] === 'clouds' ? width : plain }));
  const pictures = small
    ? await Promise.all(packed.map((p) => unpack(p, signal)))
    : await offThread(() => new Worker(new URL('./unpack.worker.ts', import.meta.url), { type: 'module' }), packed, (all) => unpackInTurn(all, signal), signal);
  if (signal.aborted) {
    for (const p of pictures) p.close();
    throw new DOMException('disposed', 'AbortError');
  }
  return Object.fromEntries(NAMES.map((n, i) => [n, textureOf(renderer, pictures[i], { color: i < 2, grey: n === 'clouds' || n === 'ocean', wrap: true })])) as unknown as EarthTextures;
}

/** The map's own satellite picture. */
export async function loadMapPicture(renderer: WebGLRenderer, mapId: string, quality: Quality, signal: AbortSignal): Promise<Texture> {
  const picture = await unpack({ url: `/geo/maps/${mapId}/albedo.webp`, width: quality === 'low' ? 1024 : undefined }, signal);
  return textureOf(renderer, picture, { color: true, wrap: false });
}

export async function loadNations(signal: AbortSignal): Promise<NationField> {
  const res = await fetch('/geo/nations.json', { signal });
  if (!res.ok) throw new Error(`/geo/nations.json: HTTP ${res.status}`);
  const outlines = (await res.json()) as NationOutlines;
  return new NationField(await offThread(() => new Worker(new URL('./nations.worker.ts', import.meta.url), { type: 'module' }), outlines, chartNations));
}
