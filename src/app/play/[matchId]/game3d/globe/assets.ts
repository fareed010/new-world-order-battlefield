/** Textures of the Earth (public/geo, baked by scripts/buildMapGeo.ts), decoded off the main thread. */

import { ClampToEdgeWrapping, LinearFilter, LinearMipmapLinearFilter, NoColorSpace, RepeatWrapping, SRGBColorSpace, Texture, type WebGLRenderer } from 'three';
import type { Quality } from '../contract';

const DIR = '/geo/earth';
/** Widths the pictures are kept at in memory; smaller screens gain nothing from the full ones. */
const DETAIL_WIDTH: Readonly<Record<Quality, number>> = { low: 2048, medium: 2048, high: 4096 };
const DAY: Readonly<Record<Quality, string>> = { low: 'day-4k.webp', medium: 'day-4k.webp', high: 'day.webp' };

export interface EarthTextures {
  day: Texture;
  night: Texture;
  clouds: Texture;
  normals: Texture;
  ocean: Texture;
}

interface Request {
  color: boolean;
  wrap: boolean;
  width?: number;
}

async function loadPicture(renderer: WebGLRenderer, url: string, { color, wrap, width }: Request, signal: AbortSignal): Promise<Texture> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const options: ImageBitmapOptions = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' };
  const picture = await createImageBitmap(await res.blob(), width ? { ...options, resizeWidth: width, resizeQuality: 'high' } : options);
  const t = new Texture(picture);
  t.flipY = false;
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

export async function loadEarth(renderer: WebGLRenderer, quality: Quality, signal: AbortSignal): Promise<EarthTextures> {
  const width = DETAIL_WIDTH[quality];
  const names = ['day', 'night', 'clouds', 'normals', 'ocean'] as const;
  const files = [DAY[quality], 'night.webp', 'clouds.webp', 'normal.webp', 'ocean.webp'];
  const loaded = await Promise.allSettled(
    files.map((f, i) => loadPicture(renderer, `${DIR}/${f}`, { color: i < 2, wrap: true, width: i === 0 ? undefined : width }, signal)),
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
