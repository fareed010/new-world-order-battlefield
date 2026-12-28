/** A strip of pictures laid out below each other, unpacked to its bytes. In a worker (strips.worker.ts): it takes a tenth of a second and more on a weak machine. */

export interface StripJob {
  readonly url: string;
  /** Size to unpack it at: a phone's strip is smaller than that. */
  readonly width: number;
  readonly height: number;
}

async function unpack({ url, width, height }: StripJob): Promise<Uint8ClampedArray> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  const picture = await createImageBitmap(await response.blob());
  const g = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('no 2D canvas for structure textures');
  g.drawImage(picture, 0, 0, width, height);
  picture.close();
  return g.getImageData(0, 0, width, height).data;
}

export const unpackStrips = (jobs: readonly StripJob[]): Promise<Uint8ClampedArray[]> => Promise.all(jobs.map(unpack));
