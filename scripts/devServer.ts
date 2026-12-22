/** The development server on port 3100, shared by everyone on this machine, for scripts that drive a browser. */
import { spawn } from 'node:child_process';
import { mkdirSync, openSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright-core';
import { acquireLock } from './processLock';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 3100;
export const ORIGIN = `http://localhost:${PORT}`;
/** Headless Chrome on the real graphics card. */
export const GPU_ARGS = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'];
const SERVER_START_MS = 60_000;
/** The dev server's messages that patch, refresh or reload an open page. */
const HOT_UPDATE = /"type":"(turbopack-message|reloadPage|serverComponentChanges|clientChanges|serverOnlyChanges)"/;
const LOG_DIR = process.env.SHOT_LOG_DIR ?? path.join(os.tmpdir(), 'multiplayer-dev3d');

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function answers(): Promise<boolean> {
  try {
    await fetch(`${ORIGIN}/icon.svg`, { signal: AbortSignal.timeout(5000) });
    return true;
  } catch {
    return false;
  }
}

/** Starts it when nothing answers; it keeps running. */
export async function ensureServer(): Promise<void> {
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

/** A file another agent saves must not refresh or reload the page mid-run. */
export async function ignoreHotUpdates(page: Page): Promise<void> {
  await page.routeWebSocket(/\/_next\//, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((m) => {
      if (!HOT_UPDATE.test(String(m).slice(0, 200))) ws.send(m);
    });
  });
}
