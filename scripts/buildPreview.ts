/**
 * Bakes public/menu/preview.jpg, what a chat or a search engine shows for a link to the game (src/lib/preview.ts): the menu's picture,
 * the logo and one sentence. A JPEG of about 120 KB: some chats show nothing for a picture over 600 KB.
 *
 *   npx tsx scripts/buildPreview.ts     (needs Chrome)
 */
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import Logo from '../src/app/menu/Logo';
import { PREVIEW } from '../src/lib/preview';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', PREVIEW.url);
const picture = readFileSync(path.join(ROOT, 'public/menu/usa-wide.webp'), 'base64');

const page = `<style>
  @import url('https://fonts.googleapis.com/css2?family=Saira+Extra+Condensed:wght@600&display=block');
  :root { --cta: #f2b544 }
  body { margin: 0; width: ${PREVIEW.width}px; height: ${PREVIEW.height}px; background: url(data:image/webp;base64,${picture}) 50% 60% / cover; font: 600 46px 'Saira Extra Condensed'; text-transform: uppercase; letter-spacing: 1px }
  .shade { position: absolute; inset: 0; background: linear-gradient(90deg, #07090ce6, #07090c99 45%, #07090c00 78%) }
  .words { position: absolute; left: 60px; bottom: 56px; width: 700px }
  svg { display: block; width: 700px; margin-bottom: 26px }
  p { margin: 0; line-height: 54px; color: #f8fafc }
  p + p { color: var(--cta) }
</style><div class="shade"></div><div class="words">${renderToStaticMarkup(createElement(Logo))}<p>Real-time strategy on a real 3D Earth</p><p>Free in your browser</p></div>`;

async function main(): Promise<void> {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  const tab = await browser.newPage({ viewport: { width: PREVIEW.width, height: PREVIEW.height } });
  await tab.setContent(page, { waitUntil: 'networkidle' });
  await tab.evaluate(() => document.fonts.ready);
  await tab.screenshot({ path: OUT, type: 'jpeg', quality: 84 });
  await browser.close();
  console.log(`${path.relative(ROOT, OUT)}: ${Math.round(statSync(OUT).size / 1024)} KB`);
}
void main();
