/** A headless page with one bundled script of this folder and the game's sound files, for renders without a sound card. It needs Chrome and no server. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { build } from 'esbuild';
import { chromium, type Page } from 'playwright-core';
import { ROOT } from '../devServer';
import { acquireLock } from '../processLock';
import { SOUNDS_MISSING, hasGeneratedSounds } from './generated';

const HOST = 'http://localhost:9';

/** `script`: a file of scripts/sound. `run` gets one fresh page for each of its turns. */
export async function inSoundPage<T>(script: string, turns: readonly ((page: Page) => Promise<T>)[]): Promise<T[]> {
  if (!hasGeneratedSounds(ROOT)) {
    console.error(`Not measured: ${SOUNDS_MISSING}.`);
    process.exit(1);
  }
  const bundle = await build({ entryPoints: [path.join(ROOT, 'scripts/sound', script)], bundle: true, write: false, format: 'iife', platform: 'browser', tsconfig: path.join(ROOT, 'tsconfig.json'), define: { 'process.env.NODE_ENV': '"production"', process: '{"env":{}}' }, logLevel: 'error' });
  const release = await acquireLock('shot', (pids) => console.log(`two browsers are at work (pids ${pids.join(', ')}); waiting`));
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    const out: T[] = [];
    for (const turn of turns) {
      const page = await browser.newPage();
      page.on('pageerror', (e) => console.error(`page: ${e.message}`));
      await page.route(`${HOST}/**`, async (route) => {
        const { pathname } = new URL(route.request().url());
        if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><script src="/page.js"></script>' });
        if (pathname === '/page.js') return route.fulfill({ contentType: 'text/javascript; charset=utf-8', body: bundle.outputFiles[0].text });
        if (pathname.startsWith('/audio/')) return route.fulfill({ body: await readFile(path.join(ROOT, 'public', path.normalize(pathname))) });
        return route.fulfill({ status: 404 });
      });
      await page.goto(`${HOST}/`);
      out.push(await turn(page));
      await page.close();
    }
    return out;
  } finally {
    await browser.close();
    await release();
  }
}
