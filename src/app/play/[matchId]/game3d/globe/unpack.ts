/** Unpacks pictures: for the sharp Earth in a worker (unpack.worker.ts), as each of its pictures holds the page for 40 ms. */

export interface Packed {
  readonly url: string;
  /** Brought down to this width; undefined = as it comes. */
  readonly width?: number;
}

export async function unpack({ url, width }: Packed, signal?: AbortSignal): Promise<ImageBitmap> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const options: ImageBitmapOptions = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' };
  return createImageBitmap(await res.blob(), width ? { ...options, resizeWidth: width, resizeQuality: 'high' } : options);
}

/** One after the other: all at once they take every core from the picture on the screen. */
export async function unpackInTurn(all: readonly Packed[], signal?: AbortSignal): Promise<ImageBitmap[]> {
  const pictures: ImageBitmap[] = [];
  for (const packed of all) pictures.push(await unpack(packed, signal));
  return pictures;
}
