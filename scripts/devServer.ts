/**
 * The development server for scripts that drive a browser: on port 3100, or on DEV_PORT, so that each worktree tests its own code.
 * One that serves another folder is refused: its pages would say nothing about this one.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, openSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from 'playwright-core';
import { acquireLock } from './processLock';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.DEV_PORT || 3100);
if (!Number.isInteger(PORT) || PORT < 1024 || PORT > 65535) throw new Error(`DEV_PORT=${process.env.DEV_PORT} is no port: give a number from 1024 to 65535`);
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

/** Whether the server on a port is the one of this folder. `next dev` says so in a file of the folder it serves, and leaves it behind when it is killed. */
export function servesFolder(root: string, port: number): boolean {
  try {
    const lock = JSON.parse(readFileSync(path.join(root, '.next', 'dev', 'lock'), 'utf8')) as { pid: number; port: number };
    process.kill(lock.pid, 0);
    return lock.port === port;
  } catch {
    return false;
  }
}

/** The folder a port is served from, for the message; '' where the system does not tell. */
function folderBehind(port: number): string {
  const lsof = (...args: string[]) => spawnSync('lsof', args, { encoding: 'utf8' }).stdout ?? '';
  const pid = lsof('-nP', `-tiTCP:${port}`, '-sTCP:LISTEN').split('\n')[0];
  return pid ? (/^n(.+)$/m.exec(lsof('-a', '-p', pid, '-d', 'cwd', '-Fn'))?.[1] ?? '') : '';
}

/** True when this folder's server answers, false when nothing does. */
async function running(): Promise<boolean> {
  if (!(await answers())) return false;
  if (servesFolder(ROOT, PORT)) return true;
  throw new Error(`the server on port ${PORT} serves another folder (${folderBehind(PORT) || 'unknown'}), not ${ROOT}: run this again with a free port of your own, as in DEV_PORT=${PORT + 17}`);
}

/** Starts it when nothing answers; it keeps running. */
export async function ensureServer(): Promise<void> {
  if (await running()) return;
  const release = await acquireLock('devServer');
  try {
    if (await running()) return;
    mkdirSync(LOG_DIR, { recursive: true });
    const log = path.join(LOG_DIR, `next-dev-${PORT}.log`);
    const fd = openSync(log, 'w');
    const child = spawn(path.join(ROOT, 'node_modules', '.bin', 'next'), ['dev', '-p', String(PORT)], { cwd: ROOT, detached: true, stdio: ['ignore', fd, fd] });
    child.unref();
    let ended = false;
    child.on('exit', () => (ended = true));
    console.log(`started the dev server on ${ORIGIN} (pid ${child.pid}, log ${log})`);
    for (const until = Date.now() + SERVER_START_MS; Date.now() < until; await sleep(300)) {
      if (await running()) return;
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
