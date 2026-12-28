/**
 * The full check suite as parallel processes: `npm run check:all`.
 *
 * Runs exactly what typecheck, lint, test:determinism and test:relay run, split into parts that do not
 * depend on each other. test:relay is this program with --only=relay:, its parts are the files in the `__checks__` folders
 * (checkList.ts), and determinism parts come from `determinism.ts --parts`, so a new check is picked up by itself. All of them are compiled once at the start
 * (checkBundle.ts). ESLint keeps its result per file, by content, in node_modules/.cache: its rules look at one file at
 * a time, so an unchanged file has the same result. The first run without that cache takes longer.
 *
 *   npm run check:all                 everything
 *   npm run check:all -- --jobs=4     at most 4 processes at once (default: 6)
 *   npm run check:all -- --only=det   only parts whose name contains 'det'
 *   npm run check:all -- --shard=1/4 the first of four shares that together are everything (.github/workflows/check.yml)
 *   npm run check:all -- --times      also print every part's duration
 *
 * One run at a time per machine: a second one queues until the first ends (processLock.ts).
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundleChecks, type CheckBundle } from './checkBundle';
import { checkFiles } from './checkList';
import { acquireLock } from './processLock';
import { ensureRouteTypes } from './routeTypes';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = path.join(ROOT, 'node_modules', '.bin');
const flag = (name: string) => process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1];
const jobs = Math.max(1, Number(flag('jobs')) || Math.min(6, Math.max(1, os.cpus().length - 4)));
const only = flag('only') ?? '';
const [share, shares] = (flag('shard') ?? '1/1').split('/').map(Number);
if (!(share >= 1 && share <= shares)) throw new Error('--shard=1/4 to --shard=4/4');

interface Part {
  name: string;
  /** A program of node_modules/.bin, or a check's source file. */
  run: string;
  args: string[];
}
/** A fresh copy of one module per case needs `require`'s own cache, and a page's styles and pictures its extensions: a compiled program has neither. */
const UNCOMPILED: readonly string[] = ['src/app/play/[matchId]/game3d/__checks__/drawnAt.ts', 'src/app/audio/__checks__/settings.ts', 'src/app/earth/__checks__/warm.ts', 'src/app/home/__checks__/campaignLevel.ts'];
const DET = 'src/engine/__checks__/determinism.ts';
const relayFiles = checkFiles(ROOT);
const detParts = execFileSync(path.join(BIN, 'tsx'), [DET, '--parts'], { cwd: ROOT, encoding: 'utf8' }).trim().split('\n');

/** Seconds each part took last time, so that the longest start first; a part never timed goes before all. */
const TIMES = path.join(ROOT, 'node_modules', '.cache', 'check-times.json');
function lastTimes(): Record<string, number> {
  try {
    return JSON.parse(readFileSync(TIMES, 'utf8')) as Record<string, number>;
  } catch {
    return {};
  }
}
const times = lastTimes();
const rank = (p: Part) => times[p.name] ?? Infinity;
const parts: Part[] = [
  ...detParts.map((p) => ({ name: `det:${p}`, run: DET, args: [`--part=${p}`] })),
  { name: 'typecheck:app', run: 'tsc', args: ['--noEmit'] },
  { name: 'typecheck:server', run: 'tsc', args: ['--noEmit', '-p', 'server/tsconfig.json'] },
  { name: 'lint', run: 'eslint', args: ['--max-warnings', '0', '--cache', '--cache-strategy', 'content', '--cache-location', 'node_modules/.cache/eslint/'] },
  { name: 'crisis', run: 'tsx', args: ['scripts/crisis.ts', '--matches=1', '--ticks=9600', '--check'] },
  ...relayFiles.map((f) => ({ name: `relay:${f}`, run: f, args: [] })),
]
  .filter((p) => p.name.includes(only))
  .filter((_, i) => i % shares === share - 1)
  .sort((a, b) => (rank(a) === rank(b) ? 0 : rank(b) - rank(a)));

const done: { name: string; ok: boolean; s: number }[] = [];
const command = (p: Part, bundle: CheckBundle): [string, string[]] => {
  if (!/\.tsx?$/.test(p.run)) return [path.join(BIN, p.run), p.args];
  if (UNCOMPILED.includes(p.run)) return [path.join(BIN, 'tsx'), [p.run, ...p.args]];
  return [process.execPath, ['--enable-source-maps', bundle.program(p.run), ...p.args]];
};
const run = (p: Part, bundle: CheckBundle) =>
  new Promise<void>((resolve) => {
    const t0 = performance.now();
    let out = '';
    const child = spawn(...command(p, bundle), { cwd: ROOT });
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    const end = (ok: boolean) => {
      const s = (performance.now() - t0) / 1000;
      done.push({ name: p.name, ok, s });
      if (!ok) console.log(`FAIL ${p.name} (${s.toFixed(1)}s)\n${out.split('\n').slice(-40).join('\n')}`);
      resolve();
    };
    child.on('error', (e) => {
      out += String(e);
      end(false);
    });
    child.on('close', (code) => end(code === 0));
  });

async function main(): Promise<void> {
  await acquireLock('check', ([pid]) => console.log(`waiting for another check:all (pid ${pid}) to finish`));
  ensureRouteTypes(ROOT);
  const t0 = performance.now();
  const bundle = await bundleChecks(ROOT, [DET, ...relayFiles.filter((f) => !UNCOMPILED.includes(f))]);
  process.on('exit', () => bundle.dispose());
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.on(signal, () => process.exit(1));
  const queue = [...parts];
  await Promise.all(Array.from({ length: jobs }, async () => {
    for (let p = queue.shift(); p; p = queue.shift()) await run(p, bundle);
  }));
  mkdirSync(path.dirname(TIMES), { recursive: true });
  writeFileSync(TIMES, JSON.stringify({ ...times, ...Object.fromEntries(done.map((d) => [d.name, Math.round(d.s * 10) / 10])) }));
  const failed = done.filter((d) => !d.ok);
  const listed = [...done].sort((a, b) => b.s - a.s).slice(0, process.argv.includes('--times') ? done.length : 5);
  console.log(`slowest: ${listed.map((d) => `${d.name} ${d.s.toFixed(1)}s`).join(', ')}`);
  console.log(`${failed.length ? 'FAIL' : 'PASS'}: ${done.length - failed.length}/${parts.length} parts in ${((performance.now() - t0) / 1000).toFixed(1)}s (${jobs} jobs)`);
  if (parts.length === 0) console.log(`no part matches --only=${only}`);
  process.exit(failed.length || parts.length === 0 ? 1 : 0);
}
void main();
