/**
 * Takes the stills behind the main menu from the live scene, and draws the emblems on its flags.
 *
 *   npx tsx scripts/menuStills.ts                      all nations into public/menu/
 *   npx tsx scripts/menuStills.ts --only=iran,russia   some of them
 *   npx tsx scripts/menuStills.ts --try=DIR --shape=wide --size=1440x810   pictures to look at, as PNG, elsewhere
 *
 * Run it after any change to src/app/menu/scene/ or to what the battle's render modules look like. `npm run test:menus -- --only=stills`
 * fails while a still is not the picture of the live scene.
 */
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import sharp from 'sharp';
import NationEmblem from '../src/app/components/NationEmblem';
import { STILL_SIZE, type StillShape } from '../src/app/menu/scene/poster';
import { MENU_NATIONS, type MenuNation } from '../src/app/menu/scene/posters';
import { emblemUrl, stillUrl } from '../src/app/menu/scene/stills';
import { GPU_ARGS, ORIGIN, ROOT, ensureServer, ignoreHotUpdates } from './devServer';
import { acquireLock } from './processLock';

/** The menu's first picture is loaded by everybody, on slow lines too: the most bytes of each. */
const MOST_BYTES: Readonly<Record<MenuNation, Record<StillShape, number>>> = {
  usa: { wide: 157_800, tall: 144_400 },
  china: { wide: 151_900, tall: 98_100 },
  united_kingdom: { wide: 146_600, tall: 111_200 },
  russia: { wide: 100_900, tall: 47_800 },
  iran: { wide: 149_800, tall: 124_300 },
};
const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const only = flag('only')?.split(',');
const nations = MENU_NATIONS.filter((n) => !only || only.includes(n));
const trial = flag('try');
const shapes = (['wide', 'tall'] as const).filter((s) => !flag('shape') || flag('shape') === s);
const inPublic = (url: string) => path.join(ROOT, 'public', url);

/** The best quality that fits. */
async function webp(png: Buffer, [w, h]: readonly [number, number], most: number): Promise<Buffer> {
  for (let quality = 86; quality > 30; quality -= 2) {
    const out = await sharp(png).resize(w, h).webp({ quality, effort: 6, smartSubsample: true }).toBuffer();
    if (out.length <= most) return out;
  }
  throw new Error(`no quality fits ${most} bytes: raise MOST_BYTES or show less`);
}

async function main(): Promise<void> {
  mkdirSync(trial ?? inPublic('menu'), { recursive: true });
  for (const n of nations) {
    const mark = renderToStaticMarkup(createElement(NationEmblem, { nation: n, color: '#e9e4d6', size: 256 }));
    writeFileSync(inPublic(emblemUrl(n)), mark.replace('<svg ', '<svg xmlns="http://www.w3.org/2000/svg" '));
  }
  const release = await acquireLock('shot');
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
  try {
    await ensureServer();
    for (const nation of nations)
      for (const shape of shapes) {
        const still: readonly [number, number] = STILL_SIZE[shape satisfies StillShape];
        const asked = flag('size')?.split('x').map(Number);
        // Twice the pixels a tall still keeps, as phones have them.
        const scale = asked ? 1 : shape === 'tall' ? 2 : 1;
        const [width, height] = asked ?? [still[0] / scale, still[1] / scale];
        const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: scale });
        page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && !/404|GPU stall|preload/.test(m.text()) && console.log(`  ${m.text().slice(0, 400)}`));
        page.on('pageerror', (e) => console.log(`  uncaught: ${e.message}`));
        await ignoreHotUpdates(page);
        await page.goto(`${ORIGIN}/menu/scene?nation=${nation}&posed=1`, { waitUntil: 'load', timeout: 60_000 });
        const t0 = Date.now();
        await page.waitForFunction('window.__menuScene', undefined, { timeout: 60_000 });
        const got = await page.evaluate('window.__menuScene.ready');
        if (got !== 'live') throw new Error(`${nation}: the live scene did not come`);
        if (flag('eval')) console.log(JSON.stringify(await page.evaluate(flag('eval')!)));
        await page.waitForTimeout(Number(flag('wait') ?? 0));
        const png = await page.screenshot();
        await page.close();
        const file = trial ? path.join(trial, `${nation}-${shape}.png`) : inPublic(stillUrl(nation, shape));
        writeFileSync(file, trial ? png : await webp(png, still, MOST_BYTES[nation][shape]));
        console.log(`${file} ${Math.round(statSync(file).size / 1000)} KB (live after ${Date.now() - t0} ms)`);
      }
  } finally {
    await browser.close();
    await release();
  }
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e);
    process.exit(1);
  },
);
