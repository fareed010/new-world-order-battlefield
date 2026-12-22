/** Textures of the Earth (public/geo, baked by scripts/buildMapGeo.ts), decoded off the main thread. */

import { ClampToEdgeWrapping, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RedFormat, RepeatWrapping, SRGBColorSpace, Texture, type WebGLRenderer } from 'three';
import type { Quality } from '../contract';
import { offThread } from '../offthread';
import { NationField, chartNations, type NationOutlines } from './nations';

const DIR = '/geo/earth';
/** Widths the pictures are kept at in memory; smaller screens gain nothing from the full ones. */
const DETAIL_WIDTH: Readonly<Record<Quality, number>> = { low: 2048, medium: 2048, high: 4096 };
const DAY: Readonly<Record<Quality, string>> = { low: 'day-4k.webp', medium: 'day-4k.webp', high: 'day.webp' };

/** Width the picture of the lit side is brought down to; undefined = as it comes. On a phone the whole globe is a few hundred pixels wide. */
const DAY_WIDTH: Readonly<Record<Quality, number | undefined>> = { low: 2048, medium: undefined, high: undefined };

export interface EarthTextures {
  day: Texture;
  night: Texture;
  clouds: Texture;
  normals: Texture;
  ocean: Texture;
}

interface Request {
  color: boolean;
  /** Only its red channel says anything. */
  grey?: boolean;
  wrap: boolean;
  width?: number;
}

async function loadPicture(renderer: WebGLRenderer, url: string, { color, grey, wrap, width }: Request, signal: AbortSignal): Promise<Texture> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const options: ImageBitmapOptions = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' };
  const picture = await createImageBitmap(await res.blob(), width ? { ...options, resizeWidth: width, resizeQuality: 'high' } : options);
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
  if (signal.aborted) {
    picture.close();
    throw new DOMException('disposed', 'AbortError');
  }
  return t;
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
  const names = ['day', 'night', 'clouds', 'normals', 'ocean'] as const;
  const files = small ? names.map((n) => `${n === 'normals' ? 'normal' : n}-1k.webp`) : [DAY[size === 'whole' ? 'medium' : quality], 'night.webp', 'clouds.webp', 'normal.webp', 'ocean.webp'];
  const loaded = await Promise.allSettled(
    files.map((f, i) => loadPicture(renderer, `${DIR}/${f}`, { color: i < 2, grey: names[i] === 'clouds' || names[i] === 'ocean', wrap: true, width: i === 0 ? (small ? undefined : DAY_WIDTH[quality]) : names[i] === 'clouds' || small ? width : plain }, signal)),
  );
  const failed = loaded.find((r) => r.status === 'rejected');
  if (failed) {
    for (const r of loaded) if (r.status === 'fulfilled') r.value.dispose();
    throw failed.reason;
  }
  return Object.fromEntries(names.map((n, i) => [n, (loaded[i] as PromiseFulfilledResult<Texture>).value])) as unknown as EarthTextures;
}

/** The map's own satellite picture. */
export function loadMapPicture(renderer: WebGLRenderer, mapId: string, quality: Quality, signal: AbortSignal): Promise<Texture> {
  return loadPicture(renderer, `/geo/maps/${mapId}/albedo.webp`, { color: true, wrap: false, width: quality === 'low' ? 1024 : undefined }, signal);
}

export async function loadNations(signal: AbortSignal): Promise<NationField> {
  const res = await fetch('/geo/nations.json', { signal });
  if (!res.ok) throw new Error(`/geo/nations.json: HTTP ${res.status}`);
  const outlines = (await res.json()) as NationOutlines;
  return new NationField(await offThread(() => new Worker(new URL('./nations.worker.ts', import.meta.url), { type: 'module' }), outlines, chartNations));
}
