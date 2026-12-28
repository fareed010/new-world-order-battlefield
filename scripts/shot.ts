/**
 * Screenshot a page of the running app in headless Chrome.
 *
 *   npm run shot -- '/dev3d?module=units&map=irn&view=third&t=12' out.png
 *     --size=1600x900   viewport in CSS pixels
 *     --touch           a touch screen without a mouse, as a phone has: other buttons, larger ones, no key hints
 *     --wait=0          extra ms between ready (and --eval) and the picture
 *     --do=STEP         what a player does once the page is ready; may be given many times, done in order:
 *                         click:NAME (a button, link, tab or choice by its accessible name), key:KeyB (hold:KeyW:2000 = held for 2 s),
 *                         tap:X,Y and swipe:X,Y,X,Y (with --touch), type:words, wait:ms, reload:, see:TEXT and gone:TEXT (fail when it is not so within 15 s)
 *     --eval=js         runs in the page once it is ready; its value is printed (window.__world, window.__battle)
 *
 * Uses this folder's dev server on port 3100, or on DEV_PORT in a worktree of its own, and starts it when nothing
 * answers (it keeps running; its log path is printed). /dev3d is ready when window.__ready is true, other
 * pages when the network goes quiet. Prints window.__stats and every console error. At most two shots
 * run at once; a third waits. Exits 1 when the page fails or is not ready within 45 s.
 */
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { GPU_ARGS, ORIGIN, ensureServer, ignoreHotUpdates, sleep } from './devServer';
import { acquireLock } from './processLock';

const TIMEOUT_MS = 45_000;
/** World3D measures its frame rate over half a second. */
const STATS_MS = 700;

const flag = (name: string) => {
  const arg = process.argv.find((a) => a.startsWith(`--${name}=`));
  return arg?.slice(name.length + 3);
};

const STEP_MS = 15_000;
const STEPS: Readonly<Record<string, (page: Page, what: string) => Promise<void>>> = {
  click: async (page, name) => {
    // The exact name wins; a button's name often goes on ("Play", then what will be played), so its start is enough.
    const named = (exact: boolean) => {
      const start = new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
      const [button, ...others] = (['button', 'link', 'tab', 'radio', 'menuitem'] as const).map((role) => page.getByRole(role, { name: exact ? name : start, exact }));
      return others.reduce((all, one) => all.or(one), button).filter({ visible: true });
    };
    await named(false).first().waitFor({ timeout: STEP_MS });
    await ((await named(true).count()) > 0 ? named(true) : named(false)).first().click({ timeout: STEP_MS });
  },
  tap: async (page, at) => {
    const [x, y] = at.split(',').map(Number);
    await page.touchscreen.tap(x, y);
  },
  swipe: async (page, what) => {
    const [x0, y0, x1, y1] = what.split(',').map(Number);
    const line = await page.context().newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: number) =>
      line.send('Input.dispatchTouchEvent', { type, touchPoints: at === undefined ? [] : [{ x: x0 + (x1 - x0) * at, y: y0 + (y1 - y0) * at }] });
    await touch('touchStart', 0);
    for (let i = 1; i <= 12; i++) {
      await touch('touchMove', i / 12);
      await page.waitForTimeout(16);
    }
    await touch('touchEnd');
    await line.detach();
  },
  reload: async (page) => {
    // The question whether to leave, which a battle asks.
    page.once('dialog', (d) => void d.accept());
    await page.reload({ waitUntil: 'load' });
  },
  key: (page, key) => page.keyboard.press(key),
  hold: async (page, what) => {
    const [key, ms] = what.split(':');
    await page.keyboard.down(key);
    await page.waitForTimeout(Number(ms) || 1000);
    await page.keyboard.up(key);
  },
  type: (page, words) => page.keyboard.type(words),
  wait: (page, ms) => page.waitForTimeout(Number(ms)),
  see: (page, text) => page.getByText(text).filter({ visible: true }).first().waitFor({ timeout: STEP_MS }),
  gone: (page, text) => page.getByText(text).filter({ visible: true }).first().waitFor({ state: 'detached', timeout: STEP_MS }),
};
const steps = process.argv.filter((a) => a.startsWith('--do=')).map((a) => {
  const [, kind, what] = /^--do=(\w+):([\s\S]*)$/.exec(a) ?? [];
  if (!(kind in STEPS)) usage(`${a}: a step is one of ${Object.keys(STEPS).join(', ')}, then a colon`);
  return { kind, what };
});

const TOUCH = process.argv.includes('--touch');
const FLAGS = /^--(touch|(size|wait|do|eval)=[^]*)$/;

function usage(message: string): never {
  console.error(`${message}\nusage: npm run shot -- <url path> <out.png> [--size=WxH] [--touch] [--wait=ms] [--do=step]... [--eval=js]`);
  process.exit(2);
}

async function shoot(browser: Browser, url: string, out: string, size: { width: number; height: number }): Promise<boolean> {
  const page = await browser.newPage(TOUCH ? { viewport: size, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { viewport: size });
  await ignoreHotUpdates(page);
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
    else if (m.type() === 'warning' && m.text().startsWith('[dev3d]')) console.log(m.text());
  });
  page.on('pageerror', (e) => errors.push(`uncaught: ${e.message}`));
  let ok = true;
  const workbench = new URL(url).pathname === '/dev3d';
  try {
    const response = await page.goto(url, { waitUntil: 'load', timeout: TIMEOUT_MS });
    if (response && response.status() >= 400) throw new Error(`HTTP ${response.status()}`);
    if (workbench) await page.waitForFunction('window.__ready || window.__error', undefined, { timeout: TIMEOUT_MS });
    else await page.waitForLoadState('networkidle', { timeout: TIMEOUT_MS });
    const failed = await page.evaluate<string | undefined>('window.__error');
    if (failed) throw new Error(failed);
    for (const { kind, what } of steps) {
      await STEPS[kind](page, what);
      console.log(`did ${kind}: ${what}`);
    }
    const js = flag('eval');
    if (js) console.log('eval:', JSON.stringify(await page.evaluate(js)));
    await page.waitForTimeout(Math.max(Number(flag('wait') ?? 0), workbench ? STATS_MS : 0));
    if (workbench) console.log('stats:', JSON.stringify(await page.evaluate('window.__stats?.()')));
  } catch (e) {
    ok = false;
    console.error(`not ready: ${e instanceof Error ? e.message : String(e)}`);
  }
  await page.screenshot({ path: out, timeout: 10_000 });
  console.log(`${ok ? 'saved' : 'saved (as it was)'} ${out}`);
  if (errors.length) console.log(`console errors (${errors.length}):\n${[...new Set(errors)].map((e) => `  ${e.slice(0, 800)}`).join('\n')}`);
  else console.log('console errors: none');
  return ok;
}

async function main(): Promise<void> {
  const unknown = process.argv.slice(2).find((a) => a.startsWith('--') && !FLAGS.test(a));
  if (unknown) usage(`there is no option ${unknown}`);
  const [urlPath, outArg] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  if (!urlPath?.startsWith('/') || !outArg) usage('a url path and an output file are needed');
  const size = /^(\d+)x(\d+)$/.exec(flag('size') ?? '1600x900');
  if (!size) usage('--size must look like 1600x900');
  const wait = Number(flag('wait') ?? 0);
  if (!Number.isFinite(wait) || wait < 0) usage('--wait must be milliseconds');
  const out = path.resolve(outArg);
  mkdirSync(path.dirname(out), { recursive: true });

  const release = await acquireLock('shot', (pids) => console.log(`two shots are running (pids ${pids.join(', ')}); waiting`));
  await ensureServer();
  let browser: Browser | null = null;
  // A hung page or browser never holds the slot: kill the browser, then leave.
  const limit = TIMEOUT_MS + wait + steps.reduce((ms, { kind, what }) => ms + STEP_MS + (Number(kind === 'hold' ? what.split(':')[1] : kind === 'wait' ? what : 0) || 0), 0);
  const guard = setTimeout(() => {
    console.error(`gave up after ${limit / 1000} s`);
    void Promise.race([browser?.close(), sleep(3000)]).finally(() => process.exit(1));
  }, limit);
  let ok = false;
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: GPU_ARGS });
    ok = await shoot(browser, `${ORIGIN}${urlPath}`, out, { width: Number(size[1]), height: Number(size[2]) });
  } finally {
    clearTimeout(guard);
    await browser?.close();
    await release();
  }
  process.exit(ok ? 0 : 1);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
