/**
 * Screenshot a page of the running app in headless Chrome.
 *
 *   npm run shot -- '/dev3d?module=units&map=irn&view=third&t=12' out.png
 *     --size=1600x900   viewport in CSS pixels
 *     --wait=0          extra ms between ready (and --eval) and the picture
 *     --eval=js         runs in the page once it is ready; its value is printed (window.__world, window.__battle)
 *
 * Uses the dev server on port 3100, shared by everyone on this machine, and starts it when nothing
 * answers (it keeps running; its log path is printed). /dev3d is ready when window.__ready is true, other
 * pages when the network goes quiet. Prints window.__stats and every console error. At most two shots
 * run at once; a third waits. Exits 1 when the page fails or is not ready within 45 s.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, openSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser } from 'playwright-core';
import { acquireLock } from './processLock';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3100;
const ORIGIN = `http://localhost:${PORT}`;
const TIMEOUT_MS = 45_000;
const SERVER_START_MS = 60_000;
/** World3D measures its frame rate over half a second. */
const STATS_MS = 700;
/** The dev server's messages that patch, refresh or reload an open page. */
const HOT_UPDATE = /"type":"(turbopack-message|reloadPage|serverComponentChanges|clientChanges|serverOnlyChanges)"/;
const LOG_DIR = process.env.SHOT_LOG_DIR ?? path.join(os.tmpdir(), 'multiplayer-dev3d');

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const flag = (name: string) => {
  const arg = process.argv.find((a) => a.startsWith(`--${name}=`));
  return arg?.slice(name.length + 3);
};

function usage(message: string): never {
  console.error(`${message}\nusage: npm run shot -- <url path> <out.png> [--size=WxH] [--wait=ms] [--eval=js]`);
  process.exit(2);
}

async function answers(): Promise<boolean> {
  try {
    await fetch(`${ORIGIN}/icon.svg`, { signal: AbortSignal.timeout(5000) });
    return true;
  } catch {
    return false;
  }
}

async function ensureServer(): Promise<void> {
  if (await answers()) return;
  const release = await acquireLock('devServer');
  try {
    if (await answers()) return;
    mkdirSync(LOG_DIR, { recursive: true });
    const log = path.join(LOG_DIR, 'next-dev.log');
    const fd = openSync(log, 'w');
    const child = spawn(path.join(ROOT, 'node_modules', '.bin', 'next'), ['dev', '-p', String(PORT)], { cwd: ROOT, detached: true, stdio: ['ignore', fd, fd] });
    child.unref();
    let ended = false;
    child.on('exit', () => (ended = true));
    console.log(`started the dev server on ${ORIGIN} (pid ${child.pid}, log ${log})`);
    for (const until = Date.now() + SERVER_START_MS; Date.now() < until; await sleep(300)) {
      if (await answers()) return;
      if (ended) break;
    }
    throw new Error(`the dev server did not start:\n${readFileSync(log, 'utf8').split('\n').slice(-20).join('\n')}`);
  } finally {
    await release();
  }
}

async function shoot(browser: Browser, url: string, out: string, size: { width: number; height: number }): Promise<boolean> {
  const page = await browser.newPage({ viewport: size });
  // A file another agent saves must not refresh or reload the page mid-shot.
  await page.routeWebSocket(/\/_next\//, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((m) => {
      if (!HOT_UPDATE.test(String(m).slice(0, 200))) ws.send(m);
    });
  });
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
    const js = flag('eval');
    if (js) console.log('eval:', JSON.stringify(await page.evaluate(js)));
    await page.waitForTimeout(Math.max(Number(flag('wait') ?? 0), workbench ? STATS_MS : 0));
    if (workbench) console.log('stats:', JSON.stringify(await page.evaluate('window.__stats()')));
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
  const guard = setTimeout(() => {
    console.error(`gave up after ${TIMEOUT_MS / 1000} s`);
    void Promise.race([browser?.close(), sleep(3000)]).finally(() => process.exit(1));
  }, TIMEOUT_MS + wait);
  let ok = false;
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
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
