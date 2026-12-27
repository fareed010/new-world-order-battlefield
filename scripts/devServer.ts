/**
 * The development server for scripts that drive a browser: on port 3100, or on DEV_PORT, so that each worktree tests its own code.
 * One that serves another folder is refused: its pages would say nothing about this one.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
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
/** The first visit of a page also builds it, which takes over 30 s on a busy machine. */
const FIRST_VISIT_MS = 120_000;
/** A dev server keeps what it built: after nine hours of tests one held 14 GB, and pages no longer opened. */
const SERVER_MAX_MB = 6000;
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

/** What `top` calls a megabyte count: '14G' is 14336. NaN when it is no size. */
export function megabytes(text: string): number {
  const m = /^(\d+(?:\.\d+)?)([KMG])[+-]?$/.exec(text.trim());
  return m ? Number(m[1]) * { K: 1 / 1024, M: 1, G: 1024 }[m[2] as 'K' | 'M' | 'G'] : NaN;
}

const PID_FILE = path.join(LOG_DIR, `next-dev-${PORT}.pid`);

/** Stops the server when these scripts started it, nobody is connected to it and it has grown too large. Its memory is mostly compressed, which only `top` of macOS counts. */
async function stopOvergrown(): Promise<void> {
  if (process.platform !== 'darwin') return;
  const out = (cmd: string, args: string[]) => spawnSync(cmd, args, { encoding: 'utf8' }).stdout ?? '';
  let ours: string;
  try {
    ours = readFileSync(PID_FILE, 'utf8').trim();
  } catch {
    return;
  }
  const pid = out('lsof', ['-nP', `-tiTCP:${PORT}`, '-sTCP:LISTEN']).split('\n')[0];
  if (!pid || out('ps', ['-o', 'pgid=', '-p', pid]).trim() !== ours || !servesFolder(ROOT, PORT)) return;
  const size = megabytes(out('top', ['-l', '1', '-pid', pid, '-stats', 'mem']).trim().split('\n').pop() ?? '');
  if (!(size > SERVER_MAX_MB) || out('lsof', ['-nP', `-tiTCP:${PORT}`, '-sTCP:ESTABLISHED']).trim()) return;
  console.log(`the dev server on ${ORIGIN} holds ${Math.round(size)} MB: starting a new one`);
  process.kill(-Number(ours), 'SIGTERM');
  for (let i = 0; i < 100 && out('lsof', ['-nP', `-tiTCP:${PORT}`, '-sTCP:LISTEN']).trim(); i++) await sleep(200);
}

/** Starts it when nothing answers; it keeps running. */
export async function ensureServer(): Promise<void> {
  await stopOvergrown();
  if (await running()) return;
  const release = await acquireLock('devServer');
  try {
    if (await running()) return;
    mkdirSync(LOG_DIR, { recursive: true });
    const log = path.join(LOG_DIR, `next-dev-${PORT}.log`);
    const fd = openSync(log, 'w');
    const child = spawn(path.join(ROOT, 'node_modules', '.bin', 'next'), ['dev', '-p', String(PORT)], { cwd: ROOT, detached: true, stdio: ['ignore', fd, fd] });
    child.unref();
    writeFileSync(PID_FILE, String(child.pid));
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

/** A file another agent saves must not refresh or reload the page mid-run. The first visit gets the time to build the page. */
export async function ignoreHotUpdates(page: Page): Promise<void> {
  page.setDefaultNavigationTimeout(FIRST_VISIT_MS);
  await page.routeWebSocket(/\/_next\//, (ws) => {
    const server = ws.connectToServer();
    server.onMessage((m) => {
      if (!HOT_UPDATE.test(String(m).slice(0, 200))) ws.send(m);
    });
  });
}
