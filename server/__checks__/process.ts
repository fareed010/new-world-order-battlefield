/** The relay as a process: it says goodbye when it is stopped, and does not wait for a connection that asks for nothing. */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { MAX_OPEN_SOCKETS } from '../address';
import { TICK_LOG_BUDGET_BYTES } from '../relay';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const within = <T>(what: string, ms: number, p: Promise<T>) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(new Error(`${what}: not within ${ms} ms`)), ms).unref())]);

/** What the image starts, after `node`. */
const IMAGE_ARGS = (JSON.parse(/^CMD (\[.+\])$/m.exec(readFileSync(path.join(ROOT, 'Dockerfile'), 'utf8'))![1]) as string[]).slice(1);
const FLY = readFileSync(path.join(ROOT, 'fly.toml'), 'utf8');

async function start() {
  const port = await new Promise<number>((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port: free } = s.address() as net.AddressInfo;
      s.close(() => resolve(free));
    });
  });
  // As the image runs it: the signal reaches the relay itself.
  const child = spawn(process.execPath, IMAGE_ARGS, { cwd: ROOT, env: { ...process.env, PORT: String(port), ALLOWED_ORIGINS: '' } });
  await within('the relay listens', 20_000, new Promise<void>((ok) => child.stdout.on('data', (d) => String(d).includes('listening') && ok())));
  return { port, child, ended: new Promise<number | null>((ok) => child.on('exit', (code) => ok(code))) };
}

async function goodbye(signal: NodeJS.Signals): Promise<void> {
  const { port, child, ended } = await start();
  const ws = new WebSocket(`ws://127.0.0.1:${port}`);
  await within('the socket opens', 5000, new Promise((ok) => ws.on('open', ok)));
  const closed = new Promise<number>((ok) => ws.on('close', (code) => ok(code)));
  child.kill(signal);
  assert.equal(await within('the goodbye', 3000, closed), 1012, `${signal}: a player's page must hear "service restart", not a broken line`);
  assert.equal(await within('the end', 3000, ended), 0, `${signal}: the relay ends by itself`);
}

async function silent(): Promise<void> {
  const { port, child, ended } = await start();
  const open = (first: string) => new Promise<void>((gone, no) => {
    const s = net.connect(port, '127.0.0.1', () => first && s.write(first));
    s.on('close', () => gone()).on('error', no).resume();
  });
  await within('a silent and a half-spoken connection are put down', 9000, Promise.all([open(''), open('GET / HTTP/1.1\r\nHost: x\r\n')]));
  child.kill('SIGTERM');
  await ended;
}

/**
 * The machine holds what the relay may keep. The relay's own size is measured here; the rest was measured once:
 * the system of a 512 MB machine keeps about 50 MB to itself, an open socket takes 14 kB (6000 took 82 MB), and
 * JavaScript needs half as much again as it keeps, or it does nothing but collect.
 */
const MB = 1024 * 1024;
const SYSTEM_MB = 50;
const SOCKETS_MB = (MAX_OPEN_SOCKETS * 14) / 1024;
async function memory(): Promise<void> {
  const machine = Number(/^\s*memory = '(\d+)mb'$/m.exec(FLY)?.[1]);
  const heap = Number(IMAGE_ARGS.map((a) => /^--max-old-space-size=(\d+)$/.exec(a)?.[1]).find(Boolean));
  assert.ok(machine > 0, 'fly.toml says how much memory the machine has');
  assert.ok(heap > 0, 'the Dockerfile starts the relay with --max-old-space-size: without it V8 may take more than the machine has');
  const { child, ended } = await start();
  const base = Number(execFileSync('ps', ['-o', 'rss=', '-p', String(child.pid)], { encoding: 'utf8' })) / 1024;
  child.kill('SIGTERM');
  await ended;
  const logs = TICK_LOG_BUDGET_BYTES / MB;
  const sum = `relay ${base.toFixed(0)} MB, sockets ${SOCKETS_MB.toFixed(0)} MB, tick logs ${logs} MB, system ${SYSTEM_MB} MB; heap limit ${heap} MB, machine ${machine} MB`;
  console.log(`memory: ${sum}`);
  assert.ok(base > 20, `the relay's own size was read (${base})`);
  assert.ok((SOCKETS_MB + logs) * 1.5 <= heap, `the heap limit is too low for what the relay keeps: ${sum}`);
  assert.ok(base + SYSTEM_MB + heap <= machine, `the relay may grow past the machine: ${sum}`);
}

const host = Number(/^\s*soft_limit = (\d+)$/m.exec(FLY)?.[1]);
assert.ok(host > MAX_OPEN_SOCKETS, `fly.toml turns people away at ${host}, before the relay's own limit of ${MAX_OPEN_SOCKETS} can answer`);

Promise.all([goodbye('SIGTERM'), goodbye('SIGINT'), silent(), memory()]).then(
  () => {
    console.log('relay process: ok');
    process.exit(0);
  },
  (e: Error) => {
    console.error(`FAIL: ${e.message}`);
    process.exit(1);
  },
);
