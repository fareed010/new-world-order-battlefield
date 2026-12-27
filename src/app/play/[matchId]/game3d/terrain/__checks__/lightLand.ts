/** A phone and low quality get the land at half size, from the menu and in the battle alike, and every one of its pictures is there. */
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import { loadFoliage } from '../flora';
import { landPictures, landSize, loadDetail } from '../shading';

let coarse = false;
const asked = new Set<string>();
Object.assign(globalThis, {
  window: { matchMedia: () => ({ matches: coarse }) },
  // Only what is asked for matters here: nothing is drawn.
  fetch: async (url: string) => (asked.add(url), { ok: true, blob: async () => new Blob() }),
  createImageBitmap: async () => ({ close() {} }),
  OffscreenCanvas: class {
    getContext = () => ({ drawImage() {}, getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }) });
  },
});

async function main() {
  for (const [quality, touch, size] of [['low', false, 'half'], ['medium', true, 'half'], ['high', true, 'half'], ['medium', false, 'full'], ['high', false, 'full']] as const) {
    coarse = touch;
    asked.clear();
    assert.equal(landSize(quality), size);
    await Promise.all([loadDetail(quality, 1), loadFoliage(1, quality)]);
    assert.deepEqual([...asked].sort(), landPictures(size).sort(), `${quality}, ${touch ? 'phone' : 'desktop'}: the battle and the menu ask for the same pictures`);
  }
  const weight = (size: 'full' | 'half') => landPictures(size).reduce((sum, url) => sum + statSync(`public${url}`).size, 0);
  assert.ok(weight('half') < weight('full') / 3, 'the light land is a third of the whole at most: npx tsx scripts/buildLightLand.ts');
  console.log(`light land: ok, ${Math.round(weight('half') / 1024)} KB for ${Math.round(weight('full') / 1024)} KB`);
}
void main();
