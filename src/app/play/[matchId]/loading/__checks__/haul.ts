/** A slow line gets the small pictures, in the menu and in the battle alike, and the bar of a loading battle fills with what has really come. */
import assert from 'node:assert/strict';
import { statSync } from 'node:fs';
import config from '../../../../../../next.config';
import type { Arrival } from '../../game3d/line';

for (const kind of ['.css', '.webp', '.png', '.jpg']) require.extensions[kind] = (module, file) => void (module.exports = { src: file });

/** Files of these sizes, one after the other, over a line of so many Mbit/s; `ramp`: a line far away, which starts slowly. */
function over(mbit: number, sizes: readonly number[], ramp = 0): Arrival[] {
  let t = 300;
  return sizes.map((bytes, i) => {
    const startMs = t;
    t += (bytes * 8) / (mbit * 1000) + (i < 3 ? ramp : 0);
    return { startMs, endMs: t, bytes };
  });
}
const PAGE = [30_000, 158_000, 74_000, 47_000, 102_000, 87_000, 60_000, 99_000];

interface File {
  name: string;
  responseStart: number;
  responseEnd: number;
  transferSize: number;
  encodedBodySize: number;
}
let timed: File[] = [];
let tell: (files: File[]) => void = () => {};
const at = (path: string, bytes: number): File => ({ name: `http://here${path}`, responseStart: 0, responseEnd: 0, transferSize: bytes, encodedBodySize: bytes });
const store = new Map<string, string>();
let now = 0;

async function main() {
  const canvas = { getContext: () => ({ getExtension: () => null, getParameter: () => 'a card' }) };
  Object.assign(globalThis, {
    window: { matchMedia: () => ({ matches: false }), addEventListener() {}, localStorage: { getItem: () => null, setItem() {} } },
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v) },
    location: { origin: 'http://here' },
    document: { createElement: () => canvas, addEventListener() {} },
    PerformanceObserver: class {
      constructor(heard: (list: { getEntries: () => File[] }) => void) {
        tell = (files) => heard({ getEntries: () => files });
      }
      observe() {}
    },
  });
  Object.assign(performance, { getEntriesByType: () => timed, now: () => now });
  process.env.NEXT_PUBLIC_WEIGHTS = config.env!.NEXT_PUBLIC_WEIGHTS;

  const { lineSpeed, smallPictures, tooSlowFor } = await import('../../game3d/line');
  assert.ok(lineSpeed(over(1.6, PAGE))! < 2, 'a line of 1.6 Mbit/s is measured as one');
  assert.ok(lineSpeed(over(4, PAGE))! < 5 && lineSpeed(over(8, PAGE))! > 5, 'the limit lies at 5');
  assert.ok(lineSpeed(over(50, PAGE, 150))! > 5, 'a fast line far away is not slow');
  assert.equal(lineSpeed(over(1.6, [30_000, 60_000])), null, 'two small files tell nothing');
  const line = (mbit: number) => lineSpeed(over(mbit, PAGE))!;
  assert.deepEqual([tooSlowFor('ground', line(8)), tooSlowFor('loadingEarth', line(8))], [false, true], 'at 8 Mbit/s the ground is sharp, and the Earth of the loading screen leaves it the line');
  assert.deepEqual([tooSlowFor('ground', line(50)), tooSlowFor('loadingEarth', line(50))], [false, false], 'a fast line has both sharp');
  assert.equal(tooSlowFor('loadingEarth', lineSpeed([{ startMs: 0, endMs: 1, bytes: 400_000 }])!), false, 'also when hardly enough came to measure it');

  timed = over(1.6, PAGE).map((f) => ({ ...at('/x', f.bytes), responseStart: f.startMs, responseEnd: f.endMs }));
  assert.equal(smallPictures(), true, 'a computer on a slow line gets the small pictures');
  timed = [];
  assert.equal(smallPictures(), true, 'and keeps to them, though the page has gone quiet');
  assert.ok(JSON.parse(store.get('rts.line')!).mbit < 2, 'the next visit knows it as well');

  const { landPictures, landSize } = await import('../../game3d/terrain/shading');
  const { PICTURES } = await import('../../game3d/structures/textures');
  assert.equal(landSize('high'), 'half', 'the land');
  assert.ok(PICTURES.every((p) => p.includes('-half')), 'and the walls follow the same rule');

  // The build's weights are those of the files a battle asks for.
  const weights = JSON.parse(config.env!.NEXT_PUBLIC_WEIGHTS as string);
  const weightOf = (urls: readonly string[]) => urls.reduce((sum, url) => sum + statSync(`public${url}`).size, 0);
  assert.deepEqual(weights.land, { full: weightOf(landPictures('full')), half: weightOf(landPictures('half')) });
  assert.ok(weights.walls.half > 1e5 && weights.walls.full > 1e6 && weights.maps.deu > 5e5, JSON.stringify(weights));

  const { loadingShare } = await import('../share');
  const shares: number[] = [];
  loadingShare.subscribe(() => shares.push(loadingShare.get()));
  // The menu's own script was here before the press.
  tell([at('/_next/static/chunks/menu.js', 700_000)]);
  loadingShare.reach('m1', 'pressed', 'deu');
  const { came, total } = loadingShare.brought()!;
  assert.equal(came, 0, 'nothing has come since the press');
  assert.ok(total > 2.5e6 && total < 4e6, `the small pictures, the land and the rest of the script: ${total}`);
  tell([at('/_next/static/chunks/battle.js', 780_000)]);
  loadingShare.reach('m1', 'page', 'deu');
  loadingShare.reach('m1', 'code', 'deu');
  const early = loadingShare.get();
  assert.ok(early > 0.2 && early < 0.45, `the script alone is no half of the way: ${early}`);
  tell(landPictures('full').map((url) => at(url, 300_000)));
  assert.equal(loadingShare.get(), early, 'files this battle does not draw count for nothing');
  for (const url of landPictures('half')) tell([at(url, statSync(`public${url}`).size)]);
  const landed = loadingShare.get();
  assert.ok(landed > early + 0.1, 'the pictures of the land move the bar as they come');
  tell([at('/_next/static/media/color-half.0abc.webp', weights.walls.half * 0.4), at('/_next/static/media/surface-half.0abc.jpg', weights.walls.half * 0.6)]);
  loadingShare.parts('m1', 0.2);
  const brought = loadingShare.brought()!;
  assert.ok(brought.total - brought.came < 1e4, `once the ground stands all is here: ${JSON.stringify(brought)}`);
  loadingShare.parts('m1', 1);
  assert.ok(loadingShare.get() > 0.9 && loadingShare.get() < 1, 'nearly full before the battle opens');
  now = 30_000;
  assert.equal(loadingShare.waitedMs(), 30_000);
  loadingShare.reach('m1', 'open');
  assert.equal(loadingShare.get(), 1);
  assert.equal(loadingShare.waitedMs(), 0, 'nobody waits for a battle that is open');
  assert.ok(shares.every((s, i) => i === 0 || s > shares[i - 1]), `the bar only rises: ${shares.map((s) => s.toFixed(2)).join(' ')}`);

  // The next one on the same land: everything is here.
  loadingShare.reach('m2', 'pressed', 'deu');
  assert.ok(loadingShare.get() < 0.1, 'a new battle begins at its own start');
  loadingShare.reach('m2', 'code', 'deu');
  assert.ok(loadingShare.get() > 0.25, 'and with everything in the store the steps alone move the bar');
  console.log(`haul: ok, ${(total / 1e6).toFixed(1)} MB to come on a slow line, the bar ${shares.map((s) => s.toFixed(2)).join(' ')}`);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
